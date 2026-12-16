import { MAX_PORTABLE_BACKUP_BYTES, resolvePortableAttachmentUris } from '@/src/chat/portable-backup';
type PortableMessage = {
  attachments?: Array<{ type: string; name?: string; data: { uri?: string; name?: string; mimeType?: string; [key: string]: any }; [key: string]: any }>;
  [key: string]: any;
};
type DataEnvelope = {
  version: 2;
  conversations: Array<{ messages: PortableMessage[]; branches?: Array<{ messages: PortableMessage[]; [key: string]: any }>; [key: string]: any }>;
  modelSettings: Record<string, any>;
};
type PortableBackupFile = { uri: string; name: string; mimeType: string; bytes: Uint8Array };
type RestoredPortableBackup = { data: DataEnvelope; files: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }> };

export type PortableBackupFileSystem = {
  documentDirectory: string | null;
  getInfoAsync(uri: string): Promise<{ exists: boolean; size?: number; isDirectory?: boolean }>;
  makeDirectoryAsync(uri: string, options?: { intermediates?: boolean }): Promise<void>;
  readAsStringAsync(uri: string, options: { encoding: 'base64' }): Promise<string>;
  writeAsStringAsync(uri: string, contents: string, options: { encoding: 'base64' }): Promise<void>;
  deleteAsync(uri: string, options?: { idempotent?: boolean }): Promise<void>;
};

function attachmentUris(data: DataEnvelope): Map<string, { name: string; mimeType: string }> {
  const found = new Map<string, { name: string; mimeType: string }>();
  const scan = (messages: DataEnvelope['conversations'][number]['messages']) => {
    for (const message of messages) for (const attachment of message.attachments ?? []) {
      const uri = attachment.data.uri;
      if (!uri || attachment.type === 'link' || uri.startsWith('gassar-attachment://')) continue;
      found.set(uri, { name: attachment.name || attachment.data.name || 'attachment.bin', mimeType: attachment.data.mimeType || 'application/octet-stream' });
    }
  };
  for (const conversation of data.conversations) {
    scan(conversation.messages);
    conversation.branches?.forEach(branch => scan(branch.messages));
  }
  return found;
}
export function decodeBase64String(value: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(value); const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const buffer = (globalThis as typeof globalThis & { Buffer?: { from(value: string, encoding: string): Uint8Array } }).Buffer;
  if (buffer) return Uint8Array.from(buffer.from(value, 'base64'));
  throw new Error('ترميز Base64 غير متاح في بيئة التطبيق.');
}
export function encodeBase64Bytes(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let result = ''; const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) result += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)));
    return btoa(result);
  }
  const buffer = (globalThis as typeof globalThis & { Buffer?: { from(value: Uint8Array): { toString(encoding: string): string } } }).Buffer;
  if (buffer) return buffer.from(bytes).toString('base64');
  throw new Error('ترميز Base64 غير متاح في بيئة التطبيق.');
}
function extension(name: string): string {
  const match = name.match(/\.([a-zA-Z0-9]{1,10})$/);
  return match ? `.${match[1].toLowerCase()}` : '.bin';
}

/** Read only referenced attachments; fail closed if any source file is missing or unreadable. */
export async function collectPortableBackupFiles(data: DataEnvelope, fileSystem: PortableBackupFileSystem): Promise<PortableBackupFile[]> {
  const references = attachmentUris(data);
  const files: PortableBackupFile[] = [];
  let total = 0;
  for (const [uri, metadata] of references) {
    const info = await fileSystem.getInfoAsync(uri);
    if (!info.exists || info.isDirectory) throw new Error(`المرفق «${metadata.name}» غير متاح؛ أعد اختياره قبل إنشاء النسخة المحمولة.`);
    if (typeof info.size !== 'number' || !Number.isFinite(info.size) || info.size < 0) {
      throw new Error(`تعذر التحقق من حجم المرفق «${metadata.name}».`);
    }
    total += info.size;
    if (total > MAX_PORTABLE_BACKUP_BYTES) throw new Error('إجمالي أحجام المرفقات يتجاوز 64 MB.');
    const encoded = await fileSystem.readAsStringAsync(uri, { encoding: 'base64' });
    const bytes = decodeBase64String(encoded);
    if (bytes.byteLength !== info.size) throw new Error(`تعذر التحقق من اكتمال قراءة المرفق «${metadata.name}».`);
    files.push({ uri, name: metadata.name, mimeType: metadata.mimeType, bytes });
  }
  return files;
}

/** Materialize validated archive files under app-owned documents storage, rolling back partial writes on failure. */
export async function persistPortableBackupFiles(
  backup: RestoredPortableBackup,
  fileSystem: PortableBackupFileSystem,
  idFactory: () => string = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
): Promise<{ data: DataEnvelope; createdUris: string[] }> {
  const root = fileSystem.documentDirectory;
  if (!root) throw new Error('التخزين الدائم غير متاح لاستعادة المرفقات.');
  const directory = `${root}gassar-attachments/`;
  await fileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const created: string[] = [];
  const idToUri = new Map<string, string>();
  try {
    for (const file of backup.files) {
      if (!/^file-[0-9]{6}$/.test(file.id)) throw new Error('معرف مرفق غير صالح داخل النسخة.');
      const uri = `${directory}restored-${idFactory()}-${file.id}${extension(file.name)}`;
      const existing = await fileSystem.getInfoAsync(uri);
      if (existing.exists) throw new Error('تعارض في اسم ملف أثناء استعادة المرفقات؛ أعد المحاولة.');
      created.push(uri);
      await fileSystem.writeAsStringAsync(uri, encodeBase64Bytes(file.bytes), { encoding: 'base64' });
      const written = await fileSystem.getInfoAsync(uri);
      if (!written.exists || written.size !== file.bytes.byteLength) throw new Error(`تعذر تأكيد استعادة المرفق «${file.name}».`);
      idToUri.set(file.id, uri);
    }
    return { data: resolvePortableAttachmentUris(backup.data, idToUri), createdUris: [...created] };
  } catch (error) {
    await Promise.all(created.map(uri => fileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
    throw error;
  }
}

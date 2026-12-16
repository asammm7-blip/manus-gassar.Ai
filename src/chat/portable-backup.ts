import { sha256 } from '@noble/hashes/sha2';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import { envelopeSchema, type DataEnvelope } from './chat-repository';

export const PORTABLE_BACKUP_FORMAT = 'gassar-chat-portable-backup' as const;
export const PORTABLE_BACKUP_VERSION = 1;
export const MAX_PORTABLE_BACKUP_BYTES = 64 * 1024 * 1024;
const URI_PREFIX = 'gassar-attachment://';
const manifestSchema = z.object({
  format: z.literal(PORTABLE_BACKUP_FORMAT),
  version: z.literal(PORTABLE_BACKUP_VERSION),
  createdAt: z.string().datetime(),
  data: envelopeSchema,
  files: z.array(z.object({
    id: z.string().regex(/^file-[0-9]{6}$/),
    path: z.string().regex(/^attachments\/file-[0-9]{6}$/),
    name: z.string().max(1024),
    mimeType: z.string().max(256),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })).max(10000),
});
export type PortableBackupFile = { uri: string; name: string; mimeType: string; bytes: Uint8Array };
export type RestoredPortableBackup = { data: DataEnvelope; files: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }> };

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}
function mapMessages(messages: DataEnvelope['conversations'][number]['messages'], uriToId: Map<string, string>) {
  return messages.map(message => ({
    ...message,
    attachments: message.attachments?.map(attachment => {
      const uri = attachment.data.uri;
      if (!uri || attachment.type === 'link') return attachment;
      const id = uriToId.get(uri);
      if (!id) throw new Error(`الملف «${attachment.name || attachment.data.name || 'مرفق'}» غير متوفر لإضافته إلى النسخة المحمولة.`);
      return { ...attachment, data: { ...attachment.data, uri: `${URI_PREFIX}${id}` } };
    }),
  }));
}

/** Build a ZIP archive with validated relative paths and content hashes; source files are never modified. */
export function createPortableBackupArchive(data: DataEnvelope, sourceFiles: PortableBackupFile[]): Uint8Array {
  const validated = envelopeSchema.parse(data);
  const uriToId = new Map<string, string>();
  const filesById = new Map<string, PortableBackupFile>();
  sourceFiles.forEach((file, index) => {
    if (!file.uri || uriToId.has(file.uri)) return;
    const id = `file-${String(uriToId.size + 1).padStart(6, '0')}`;
    uriToId.set(file.uri, id);
    filesById.set(id, file);
  });
  const conversations = validated.conversations.map(conversation => ({
    ...conversation,
    messages: mapMessages(conversation.messages, uriToId),
    branches: conversation.branches?.map(branch => ({ ...branch, messages: mapMessages(branch.messages, uriToId) })),
  }));
  const files = Array.from(filesById, ([id, file]) => ({
    id, path: `attachments/${id}`, name: file.name.slice(0, 1024), mimeType: file.mimeType.slice(0, 256),
    size: file.bytes.byteLength, sha256: hex(sha256(file.bytes)),
  }));
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_PORTABLE_BACKUP_BYTES) throw new Error('إجمالي أحجام المرفقات في النسخة المحمولة يتجاوز 64 MB.');
  const manifest = manifestSchema.parse({
    format: PORTABLE_BACKUP_FORMAT, version: PORTABLE_BACKUP_VERSION, createdAt: new Date().toISOString(),
    data: { ...validated, conversations }, files,
  });
  const entries: Record<string, Uint8Array> = { 'manifest.json': strToU8(JSON.stringify(manifest)) };
  for (const file of files) entries[file.path] = filesById.get(file.id)!.bytes;
  const archive = zipSync(entries, { level: 6 });
  if (archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) throw new Error('حجم ملف النسخة المحمولة يتجاوز الحد المسموح 64 MB.');
  return archive;
}

/** Validate every archive entry, manifest reference, byte count and digest before returning import data. */
export function parsePortableBackupArchive(archive: Uint8Array): RestoredPortableBackup {
  if (!(archive instanceof Uint8Array) || archive.byteLength === 0 || archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) {
    throw new Error('حجم أو محتوى النسخة المحمولة غير صالح.');
  }
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(archive); } catch { throw new Error('ملف النسخة المحمولة تالف أو ليس أرشيف ZIP صالحاً.'); }
  if (!entries['manifest.json']) throw new Error('ملف النسخة المحمولة لا يحتوي على manifest.');
  let manifest: z.infer<typeof manifestSchema>;
  try { manifest = manifestSchema.parse(JSON.parse(strFromU8(entries['manifest.json']))); }
  catch { throw new Error('بيانات manifest في النسخة المحمولة غير صالحة.'); }
  const expectedPaths = new Set(['manifest.json', ...manifest.files.map(file => file.path)]);
  if (Object.keys(entries).some(path => !expectedPaths.has(path)) || expectedPaths.size !== Object.keys(entries).length) {
    throw new Error('الأرشيف يحتوي على ملفات غير متوقعة أو مكررة.');
  }
  const totalBytes = manifest.files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > MAX_PORTABLE_BACKUP_BYTES) throw new Error('إجمالي الملفات داخل النسخة يتجاوز 64 MB.');
  const files = manifest.files.map(file => {
    const bytes = entries[file.path];
    if (!bytes || bytes.byteLength !== file.size || hex(sha256(bytes)) !== file.sha256) {
      throw new Error(`تعذر التحقق من سلامة المرفق «${file.name}»؛ لم يتم استيراد النسخة.`);
    }
    return { id: file.id, name: file.name, mimeType: file.mimeType, bytes };
  });
  const knownIds = new Set(files.map(file => file.id));
  const verifyMessages = (messages: DataEnvelope['conversations'][number]['messages']) => {
    for (const message of messages) for (const attachment of message.attachments ?? []) {
      const uri = attachment.data.uri;
      if (uri?.startsWith(URI_PREFIX) && !knownIds.has(uri.slice(URI_PREFIX.length))) {
        throw new Error('مرجع مرفق غير موجود داخل النسخة المحمولة.');
      }
      if (uri?.startsWith(URI_PREFIX) && attachment.type === 'link') throw new Error('نوع مرجع مرفق غير متوافق.');
    }
  };
  for (const conversation of manifest.data.conversations) {
    verifyMessages(conversation.messages);
    conversation.branches?.forEach(branch => verifyMessages(branch.messages));
  }
  return { data: manifest.data, files };
}

/** Replace archive-only references after files have been copied into app-owned storage. */
export function resolvePortableAttachmentUris(data: DataEnvelope, idToUri: Map<string, string>): DataEnvelope {
  const resolveMessages = (messages: DataEnvelope['conversations'][number]['messages']) => messages.map(message => ({
    ...message,
    attachments: message.attachments?.map(attachment => {
      const uri = attachment.data.uri;
      if (!uri?.startsWith(URI_PREFIX)) return attachment;
      const resolved = idToUri.get(uri.slice(URI_PREFIX.length));
      if (!resolved) throw new Error('تعذر ربط أحد المرفقات المستعادة.');
      return { ...attachment, data: { ...attachment.data, uri: resolved } };
    }),
  }));
  return {
    ...data,
    conversations: data.conversations.map(conversation => ({
      ...conversation,
      messages: resolveMessages(conversation.messages),
      branches: conversation.branches?.map(branch => ({ ...branch, messages: resolveMessages(branch.messages) })),
    })),
  };
}

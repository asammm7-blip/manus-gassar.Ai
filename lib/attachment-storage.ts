import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_TOTAL_ATTACHMENT_BYTES,
  type ChatAttachment,
} from './attachment-service';

type AttachmentFileInfo = { exists: boolean; isDirectory?: boolean; size?: number };
export type AttachmentFileSystem = {
  documentDirectory: string | null;
  getInfoAsync(uri: string): Promise<AttachmentFileInfo>;
  makeDirectoryAsync(uri: string, options?: { intermediates?: boolean }): Promise<void>;
  copyAsync(options: { from: string; to: string }): Promise<void>;
  deleteAsync(uri: string, options?: { idempotent?: boolean }): Promise<void>;
  readDirectoryAsync(uri: string): Promise<string[]>;
};
export type AttachmentReferenceStorage = {
  getAllKeys(): Promise<readonly string[]>;
  getItem(key: string): Promise<string | null>;
};

const PERSISTENT_DIRECTORY = 'gassar-attachments/';

function extensionFor(name: string | undefined, mimeType: string | undefined): string {
  const namedExtension = name?.match(/\.([a-z0-9]{1,10})$/i)?.[1]?.toLowerCase();
  if (namedExtension) return `.${namedExtension}`;
  const mimeExtension = mimeType?.split('/')[1]?.split(/[;+]/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return mimeExtension ? `.${mimeExtension.slice(0, 10)}` : '.bin';
}

function createAttachmentId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Copies picker/cache files into the app's non-evictable documents directory. */
export async function persistAttachmentFiles(
  attachments: ChatAttachment[],
  options: { fileSystem: AttachmentFileSystem; idFactory?: () => string; shouldCommit?: () => boolean },
): Promise<ChatAttachment[]> {
  if (attachments.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new Error(`الحد الأقصى للمرفقات في الرسالة الواحدة هو ${MAX_ATTACHMENTS_PER_MESSAGE} ملفاً. أزل بعض الملفات أو أرسلها على دفعات.`);
  }
  const fileSystem = options.fileSystem;
  const root = fileSystem.documentDirectory;
  if (!root) throw new Error('تعذر الوصول إلى التخزين الدائم للمرفقات.');
  const shouldCommit = options.shouldCommit ?? (() => true);
  if (!shouldCommit()) return attachments;
  const directory = `${root}${PERSISTENT_DIRECTORY}`;
  const idFactory = options.idFactory ?? createAttachmentId;
  await fileSystem.makeDirectoryAsync(directory, { intermediates: true });

  let totalBytes = 0;
  const output: ChatAttachment[] = [];
  const createdFiles: string[] = [];
  try {
    for (const attachment of attachments) {
      if (!shouldCommit()) throw new AttachmentPersistenceSkipped();
      if (attachment.type === 'link') {
        output.push(attachment);
        continue;
      }
      const source = attachment.data.uri;
      const name = attachment.name || attachment.data.name || 'المرفق';
      if (!source) throw new Error(`تعذر حفظ «${name}» لعدم وجود مسار ملف.`);
      const info = await fileSystem.getInfoAsync(source);
      if (!info.exists) throw new Error(`الملف «${name}» لم يعد متاحاً. أعد اختياره.`);
      const size = info.size ?? attachment.data.size;
      if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
        throw new Error(`تعذر التحقق من حجم «${name}». أعد اختيار الملف قبل إرساله.`);
      }
      if (typeof size === 'number' && size > MAX_ATTACHMENT_BYTES) {
        throw new Error(`الملف «${name}» أكبر من الحد المدعوم (512 MB).`);
      }
      if (typeof size === 'number') {
        totalBytes += size;
        if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
          throw new Error('إجمالي أحجام المرفقات يتجاوز الحد المدعوم (64 MB). أرسل الملفات على دفعات.');
        }
      }

      const destination = source.startsWith(directory)
        ? source
        : `${directory}attachment-${idFactory()}${extensionFor(attachment.name || attachment.data.name, attachment.data.mimeType)}`;
      if (destination !== source) {
        createdFiles.push(destination);
        await fileSystem.copyAsync({ from: source, to: destination });
      }
      if (!shouldCommit()) throw new AttachmentPersistenceSkipped();

      const durableInfo = await fileSystem.getInfoAsync(destination);
      if (!durableInfo.exists || typeof durableInfo.size !== 'number' || !Number.isFinite(durableInfo.size) || durableInfo.size !== size) {
        throw new Error(`تعذر التحقق من اكتمال حفظ «${name}»؛ الحجم المحفوظ لا يطابق حجم الملف الأصلي.`);
      }
      output.push({
        ...attachment,
        data: { ...attachment.data, uri: destination, size: size ?? durableInfo.size },
      });
    }
  } catch (error) {
    await Promise.all(createdFiles.map(uri => fileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
    if (error instanceof AttachmentPersistenceSkipped) return attachments;
    throw error;
  }
  if (!shouldCommit()) {
    await Promise.all(createdFiles.map(uri => fileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined)));
    return attachments;
  }
  return output;
}

class AttachmentPersistenceSkipped extends Error {}

function collectManagedUris(value: unknown, directory: string, refs: Set<string>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach(item => collectManagedUris(item, directory, refs));
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.uri === 'string' && record.uri.startsWith(directory)) refs.add(record.uri);
  Object.values(record).forEach(item => collectManagedUris(item, directory, refs));
}

/**
 * Removes only files owned by this app that have no persisted or in-memory
 * message reference. If an owner record is unreadable, skip deletion entirely.
 */
export async function cleanupOrphanedAttachmentFiles(options: {
  fileSystem: AttachmentFileSystem;
  storage: AttachmentReferenceStorage;
  currentData?: unknown;
}): Promise<number> {
  const root = options.fileSystem.documentDirectory;
  if (!root) return 0;
  const directory = `${root}${PERSISTENT_DIRECTORY}`;
  const refs = new Set<string>();
  const keys = await options.storage.getAllKeys().catch(() => null);
  if (!keys) return 0;
  const ownerKeys = keys.filter(key => key.startsWith('gassar_data_v2:')
    || key === 'conversations' || key === 'conversationHistory' || key.startsWith('gassar_conversation_'));
  try {
    for (const key of ownerKeys) {
      const raw = await options.storage.getItem(key);
      if (raw) collectManagedUris(JSON.parse(raw), directory, refs);
    }
  } catch {
    return 0;
  }
  collectManagedUris(options.currentData, directory, refs);
  let entries: string[];
  try { entries = await options.fileSystem.readDirectoryAsync(directory); }
  catch { return 0; }
  let removed = 0;
  for (const name of entries) {
    if (!name || name.includes('/') || name.includes('\\')) continue;
    const uri = `${directory}${name}`;
    if (refs.has(uri)) continue;
    try {
      const info = await options.fileSystem.getInfoAsync(uri);
      if (!info.exists || info.isDirectory) continue;
      await options.fileSystem.deleteAsync(uri, { idempotent: true });
      removed += 1;
    } catch {
      // Cleanup is best-effort; a failed removal must not turn data deletion into data loss.
    }
  }
  return removed;
}

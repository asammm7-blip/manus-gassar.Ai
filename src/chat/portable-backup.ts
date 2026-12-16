import { sha256 } from '@noble/hashes/sha2';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import { envelopeSchema } from './chat-repository';
import type { DataEnvelope } from './chat-repository';
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 as sha256Hash } from '@noble/hashes/sha2';
import { getRandomBytes } from 'expo-crypto';
type PortableManifest = {
  format: string;
  version: number;
  createdAt: string;
  data: DataEnvelope;
  files: Array<{ id: string; path: string; name: string; mimeType: string; size: number; sha256: string }>;
};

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
  })).max(10000).superRefine((files, ctx) => {
    const ids = files.map(file => file.id);
    const paths = files.map(file => file.path);
    if (new Set(ids).size !== ids.length || new Set(paths).size !== paths.length) ctx.addIssue({ code: 'custom', message: 'معرفات أو مسارات ملفات مكررة.' });
  }),
});
export type PortableBackupFile = { uri: string; name: string; mimeType: string; bytes: Uint8Array };
export type RestoredPortableBackup = { data: DataEnvelope; files: Array<{ id: string; name: string; mimeType: string; bytes: Uint8Array }> };

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}
function mapMessages(messages: DataEnvelope['conversations'][number]['messages'], uriToId: Map<string, string>) {
  return messages.map((message: any) => ({
    ...message,
    attachments: message.attachments?.map((attachment: any) => {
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
  sourceFiles.forEach((file) => {
    if (!file.uri || uriToId.has(file.uri)) return;
    const id = `file-${String(uriToId.size + 1).padStart(6, '0')}`;
    uriToId.set(file.uri, id);
    filesById.set(id, file);
  });
  const conversations = validated.conversations.map(conversation => ({
    ...conversation,
    messages: mapMessages(conversation.messages, uriToId),
    branches: conversation.branches?.map((branch: any) => ({ ...branch, messages: mapMessages(branch.messages, uriToId) })),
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
  // Store entries without compression: archive size then bounds uncompressed size and prevents ZIP-bomb expansion.
  const archive = zipSync(entries, { level: 0 });
  if (archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) throw new Error('حجم ملف النسخة المحمولة يتجاوز الحد المسموح 64 MB.');
  return archive;
}

/** Reject compressed ZIP entries before unzipSync can expand attacker-controlled data. Portable archives are emitted with STORE (no compression). */
function assertBoundedStoredZip(archive: Uint8Array): void {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const minEocd = Math.max(0, archive.byteLength - 22 - 0xffff);
  let eocd = -1;
  for (let offset = archive.byteLength - 22; offset >= minEocd; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) { eocd = offset; break; }
  }
  if (eocd < 0 || eocd + 22 > archive.byteLength) throw new Error('بنية ZIP غير صالحة.');
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const commentLength = view.getUint16(eocd + 20, true);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries || totalEntries > 10001
    || centralOffset + centralSize !== eocd || eocd + 22 + commentLength !== archive.byteLength
    || totalEntries === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
    throw new Error('بنية ZIP متعددة الأقراص أو ZIP64 أو غير صالحة.');
  }
  let cursor = centralOffset;
  let expandedTotal = 0;
  const names = new Set<string>();
  for (let index = 0; index < totalEntries; index++) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('فهرس ZIP غير صالح.');
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const entryCommentLength = view.getUint16(cursor + 32, true);
    const recordLength = 46 + nameLength + extraLength + entryCommentLength;
    if (cursor + recordLength > eocd || method !== 0 || (flags & 0x0009) !== 0
      || compressedSize !== uncompressedSize || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new Error('الأرشيف المضغوط أو غير المدعوم مرفوض لحماية الذاكرة.');
    }
    const nameBytes = archive.subarray(cursor + 46, cursor + 46 + nameLength);
    let name = '';
    for (const byte of nameBytes) name += String.fromCharCode(byte);
    if (!name || names.has(name)) throw new Error('الأرشيف يحتوي على أسماء ملفات فارغة أو مكررة.');
    names.add(name);
    expandedTotal += uncompressedSize;
    if (expandedTotal > MAX_PORTABLE_BACKUP_BYTES) throw new Error('إجمالي البيانات داخل الأرشيف يتجاوز 64 MB.');
    cursor += recordLength;
  }
  if (cursor !== eocd || names.size !== totalEntries) throw new Error('فهرس ZIP غير مكتمل.');
}

/** Validate every archive entry, manifest reference, byte count and digest before returning import data. */
export function parsePortableBackupArchive(archive: Uint8Array): RestoredPortableBackup {
  if (!(archive instanceof Uint8Array) || archive.byteLength === 0 || archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) {
    throw new Error('حجم أو محتوى النسخة المحمولة غير صالح.');
  }
  let entries: Record<string, Uint8Array>;
  try { assertBoundedStoredZip(archive); entries = unzipSync(archive); } catch { throw new Error('ملف النسخة المحمولة تالف أو ليس أرشيف ZIP صالحاً.'); }
  if (!entries['manifest.json']) throw new Error('ملف النسخة المحمولة لا يحتوي على manifest.');
  let manifest: PortableManifest;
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
    conversation.branches?.forEach((branch: any) => verifyMessages(branch.messages));
  }
  return { data: manifest.data, files };
}

/** Replace archive-only references after files have been copied into app-owned storage. */
export function resolvePortableAttachmentUris(data: DataEnvelope, idToUri: Map<string, string>): DataEnvelope {
  const resolveMessages = (messages: DataEnvelope['conversations'][number]['messages']) => messages.map((message: any) => ({
    ...message,
    attachments: message.attachments?.map((attachment: any) => {
      const uri = attachment.data.uri;
      if (!uri?.startsWith(URI_PREFIX)) return attachment;
      const resolved = idToUri.get(uri.slice(URI_PREFIX.length));
      if (!resolved) throw new Error('تعذر ربط أحد المرفقات المستعادة.');
      return { ...attachment, data: { ...attachment.data, uri: resolved } };
    }),
  }));
  return {
    ...data,
    conversations: data.conversations.map((conversation: any) => ({
      ...conversation,
      messages: resolveMessages(conversation.messages),
      branches: conversation.branches?.map((branch: any) => ({ ...branch, messages: resolveMessages(branch.messages) })),
    })),
  };
}


export const PORTABLE_ENCRYPTED_FORMAT = 'gassar-chat-portable-backup-encrypted' as const;
const PORTABLE_KDF_ITERATIONS = 150_000;
const PORTABLE_SALT_BYTES = 16;
const PORTABLE_NONCE_BYTES = 12;
const PORTABLE_PASSWORD_MIN_LENGTH = 8;
const MAX_ENCRYPTED_PORTABLE_BACKUP_BYTES = Math.ceil((MAX_PORTABLE_BACKUP_BYTES + 16) / 3) * 4 + 2048;
function bytesToBase64(bytes: Uint8Array): string {
  const btoaFn = (globalThis as unknown as { btoa?: (value: string) => string }).btoa;
  if (btoaFn) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
    return btoaFn(binary);
  }
  const buffer = (globalThis as unknown as { Buffer?: { from(value: Uint8Array): { toString(encoding: string): string } } }).Buffer;
  if (buffer) return buffer.from(bytes).toString('base64');
  throw new Error('ترميز Base64 غير متاح في بيئة التطبيق.');
}
function base64ToBytes(value: string): Uint8Array {
  const atobFn = (globalThis as unknown as { atob?: (value: string) => string }).atob;
  if (atobFn) {
    const binary = atobFn(value); const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const buffer = (globalThis as unknown as { Buffer?: { from(value: string, encoding: string): Uint8Array } }).Buffer;
  if (buffer) return Uint8Array.from(buffer.from(value, 'base64'));
  throw new Error('ترميز Base64 غير متاح في بيئة التطبيق.');
}
function portableKey(password: string, salt: Uint8Array, iterations: number): Uint8Array {
  return pbkdf2(sha256Hash, new TextEncoder().encode(password), salt, { c: iterations, dkLen: 32 });
}
/** Password-protect the complete ZIP archive, including attachment bytes, with AES-256-GCM. */
export function encryptPortableBackupArchive(archive: Uint8Array, password: string): string {
  if (password.length < PORTABLE_PASSWORD_MIN_LENGTH) throw new Error('كلمة مرور النسخة الاحتياطية يجب أن تحتوي 8 أحرف على الأقل.');
  if (archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) throw new Error('حجم النسخة المحمولة يتجاوز 64 MB.');
  const salt = getRandomBytes(PORTABLE_SALT_BYTES);
  const nonce = getRandomBytes(PORTABLE_NONCE_BYTES);
  const ciphertext = gcm(portableKey(password, salt, PORTABLE_KDF_ITERATIONS), nonce).encrypt(archive);
  const result = JSON.stringify({
    format: PORTABLE_ENCRYPTED_FORMAT, version: 1, kdf: 'pbkdf2-sha256', iterations: PORTABLE_KDF_ITERATIONS,
    salt: bytesToBase64(salt), nonce: bytesToBase64(nonce), ciphertext: bytesToBase64(ciphertext),
  });
  if (new TextEncoder().encode(result).byteLength > MAX_ENCRYPTED_PORTABLE_BACKUP_BYTES) {
    throw new Error('حجم النسخة المحمولة المشفرة يتجاوز الحد المسموح.');
  }
  return result;
}
/** Reject malformed/tampered envelopes before exposing the decrypted archive to ZIP parsing. */
export function decryptPortableBackupArchive(text: string, password: string): Uint8Array {
  if (password.length < PORTABLE_PASSWORD_MIN_LENGTH) throw new Error('كلمة مرور النسخة الاحتياطية يجب أن تحتوي 8 أحرف على الأقل.');
  if (new TextEncoder().encode(text).byteLength > MAX_ENCRYPTED_PORTABLE_BACKUP_BYTES) throw new Error('حجم النسخة المشفرة يتجاوز الحد المسموح.');
  let envelope: { format: string; version: number; kdf: string; iterations: number; salt: string; nonce: string; ciphertext: string };
  try {
    envelope = JSON.parse(text);
    if (envelope.format !== PORTABLE_ENCRYPTED_FORMAT || envelope.version !== 1 || envelope.kdf !== 'pbkdf2-sha256'
      || !Number.isInteger(envelope.iterations) || envelope.iterations < 100_000 || envelope.iterations > 1_000_000
      || Object.prototype.toString.call(envelope.salt) !== '[object String]' || Object.prototype.toString.call(envelope.nonce) !== '[object String]' || Object.prototype.toString.call(envelope.ciphertext) !== '[object String]') throw new Error('invalid');
  } catch { throw new Error('صيغة النسخة المحمولة المشفرة غير صالحة.'); }
  try {
    const archive = gcm(portableKey(password, base64ToBytes(envelope.salt), envelope.iterations), base64ToBytes(envelope.nonce)).decrypt(base64ToBytes(envelope.ciphertext));
    if (archive.byteLength > MAX_PORTABLE_BACKUP_BYTES) throw new Error('oversized');
    return archive;
  } catch { throw new Error('تعذر فك النسخة المحمولة: كلمة المرور خاطئة أو الملف عُدّل.'); }
}

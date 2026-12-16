import { gcm } from '@noble/ciphers/aes';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha2';
import { getRandomBytes } from 'expo-crypto';
import { z } from 'zod';
import { envelopeSchema, type DataEnvelope } from './chat-repository';

export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;
// AES-GCM adds a 16-byte tag and Base64 expands ciphertext by roughly one third.
// Keep the plaintext limit stable while allowing the encoded encrypted envelope its full size.
export const MAX_ENCRYPTED_BACKUP_BYTES = Math.ceil((MAX_BACKUP_BYTES + 16) / 3) * 4 + 2048;
const PASSWORD_MIN_LENGTH = 8;
const KDF_ITERATIONS = 150_000;
const SALT_BYTES = 16;
const NONCE_BYTES = 12;
const ENCRYPTED_FORMAT = 'gassar-chat-backup-encrypted' as const;
const schema = z.object({ format: z.literal('gassar-chat-backup'), version: z.literal(1), exportedAt: z.string().datetime(),
  scope: z.literal('conversations-and-model-settings'), data: envelopeSchema });
const encryptedSchema = z.object({ format: z.literal(ENCRYPTED_FORMAT), version: z.literal(1),
  kdf: z.literal('pbkdf2-sha256'), iterations: z.number().int().min(100_000).max(1_000_000),
  salt: z.string().min(1), nonce: z.string().min(1), ciphertext: z.string().min(1) });
export type ChatBackup = z.infer<typeof schema>;
export type EncryptedChatBackup = z.infer<typeof encryptedSchema>;

/** Allowlisted schema strips tokens, profiles, credentials, arbitrary model metadata and picker File objects. */
function createBackup(data: DataEnvelope): ChatBackup {
  return schema.parse({ format: 'gassar-chat-backup', version: 1, exportedAt: new Date().toISOString(), scope: 'conversations-and-model-settings', data });
}
function byteLength(text: string): number { return new TextEncoder().encode(text).byteLength; }
function assertPassword(password: string): void {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) throw new Error(`كلمة مرور النسخة الاحتياطية يجب أن تحتوي ${PASSWORD_MIN_LENGTH} أحرف على الأقل`);
}
function toBase64(bytes: Uint8Array): string {
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === 'function') return btoa(binary);
  return (globalThis as typeof globalThis & { Buffer?: { from(data: string, encoding: string): { toString(encoding: string): string } } }).Buffer?.from(binary, 'binary').toString('base64') ?? '';
}
function fromBase64(value: string): Uint8Array {
  const binary = typeof atob === 'function' ? atob(value) : ((globalThis as typeof globalThis & { Buffer?: { from(data: string, encoding: string): Uint8Array } }).Buffer?.from(value, 'base64') ? String.fromCharCode(...((globalThis as typeof globalThis & { Buffer?: { from(data: string, encoding: string): Uint8Array } }).Buffer!.from(value, 'base64'))) : '');
  if (!binary) throw new Error('بيانات النسخة المشفرة غير صالحة');
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function deriveKey(password: string, salt: Uint8Array, iterations: number): Uint8Array {
  return pbkdf2(sha256, new TextEncoder().encode(password), salt, { c: iterations, dkLen: 32 });
}
function assertBackupSize(text: string): void { if (byteLength(text) > MAX_BACKUP_BYTES) throw new Error('حجم بيانات النسخة الاحتياطية يتجاوز الميزانية القصوى 64MB'); }
function assertEncryptedBackupSize(text: string): void {
  if (byteLength(text) > MAX_ENCRYPTED_BACKUP_BYTES) throw new Error('حجم ملف النسخة المشفرة يتجاوز الحد المسموح');
}

export function exportBackup(data: DataEnvelope): string {
  const text = JSON.stringify(createBackup(data)); assertBackupSize(text); return text;
}

/** Encrypts the allowlisted backup with PBKDF2-SHA256 + AES-256-GCM. The password is never persisted. */
export function exportEncryptedBackup(data: DataEnvelope, password: string): string {
  assertPassword(password);
  const payload = new TextEncoder().encode(JSON.stringify(createBackup(data)));
  if (payload.byteLength > MAX_BACKUP_BYTES) throw new Error('حجم بيانات النسخة الاحتياطية يتجاوز الحد الأقصى 64MB قبل التشفير');
  // Use Expo's native cryptographically-secure RNG; noble's helper depends on
  // globalThis.crypto.getRandomValues, which is not guaranteed in Hermes.
  const salt = getRandomBytes(SALT_BYTES);
  const nonce = getRandomBytes(NONCE_BYTES);
  const key = deriveKey(password, salt, KDF_ITERATIONS);
  const ciphertext = gcm(key, nonce).encrypt(payload);
  const result = JSON.stringify({ format: ENCRYPTED_FORMAT, version: 1, kdf: 'pbkdf2-sha256', iterations: KDF_ITERATIONS,
    salt: toBase64(salt), nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) });
  assertEncryptedBackupSize(result); return result;
}

export function parseBackup(text: string): ChatBackup {
  assertBackupSize(text);
  let parsed: ChatBackup;
  try { parsed = schema.parse(JSON.parse(text)); } catch { throw new Error('صيغة النسخة الاحتياطية غير صالحة'); }
  if (new Set(parsed.data.conversations.map(c => c.id)).size !== parsed.data.conversations.length) throw new Error('معرف محادثة مكرر');
  return parsed;
}

/** Decrypts and validates an encrypted backup; wrong passwords and tampering are rejected identically. */
export function parseEncryptedBackup(text: string, password: string): ChatBackup {
  assertPassword(password); assertEncryptedBackupSize(text);
  let envelope: EncryptedChatBackup;
  try { envelope = encryptedSchema.parse(JSON.parse(text)); } catch { throw new Error('صيغة النسخة الاحتياطية المشفرة غير صالحة'); }
  try {
    const key = deriveKey(password, fromBase64(envelope.salt), envelope.iterations);
    const plaintext = gcm(key, fromBase64(envelope.nonce)).decrypt(fromBase64(envelope.ciphertext));
    return parseBackup(new TextDecoder().decode(plaintext));
  } catch { throw new Error('تعذر فك النسخة الاحتياطية: كلمة المرور خاطئة أو الملف عُدّل'); }
}

export function previewBackup(text: string) { const b = parseBackup(text); return { conversations: b.data.conversations.length,
  messages: b.data.conversations.reduce((n, c) => n + c.messages.length, 0), branches: b.data.conversations.reduce((n, c) => n + (c.branches?.length ?? 0), 0),
  modelSettings: Object.keys(b.data.modelSettings).length, exportedAt: b.exportedAt, media: 'snapshots-only-external-uri-not-portable' as const }; }

import { describe, expect, it, vi } from 'vitest';
import { exportEncryptedBackup, parseEncryptedBackup, exportBackup, parseBackup, MAX_BACKUP_BYTES, MAX_ENCRYPTED_BACKUP_BYTES } from '@/src/chat/backup';
import type { DataEnvelope } from '@/src/chat/chat-repository';

const random = vi.hoisted(() => ({ calls: [] as number[], next: 0 }));
vi.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => {
    random.calls.push(length);
    return Uint8Array.from({ length }, () => (++random.next) & 0xff);
  },
}));

const data: DataEnvelope = { version: 2, conversations: [], modelSettings: {} };

describe('encrypted chat backups', () => {
  it('allows the Base64 envelope overhead without increasing the plaintext backup budget', () => {
    expect(MAX_BACKUP_BYTES).toBe(64 * 1024 * 1024);
    expect(MAX_ENCRYPTED_BACKUP_BYTES).toBeGreaterThan(MAX_BACKUP_BYTES);
    expect(MAX_ENCRYPTED_BACKUP_BYTES).toBeLessThan(MAX_BACKUP_BYTES * 1.34);
  });

  it('uses Expo secure random bytes and round-trips an allowlisted backup', () => {
    random.calls = [];
    const encrypted = exportEncryptedBackup(data, 'strong-pass-123');
    expect(random.calls).toEqual([16, 12]);
    expect(encrypted).toContain('gassar-chat-backup-encrypted');
    expect(parseEncryptedBackup(encrypted, 'strong-pass-123').data).toEqual(data);
  });

  it('rejects a wrong password and tampered ciphertext', () => {
    const encrypted = exportEncryptedBackup(data, 'strong-pass-123');
    expect(() => parseEncryptedBackup(encrypted, 'wrong-pass-123')).toThrow('كلمة المرور خاطئة');
    const tampered = encrypted.replace(/"ciphertext":"[^"]+"/, '"ciphertext":"AAAA"');
    expect(() => parseEncryptedBackup(tampered, 'strong-pass-123')).toThrow('كلمة المرور خاطئة');
  });

  it('requires a sufficiently strong password and keeps legacy backups readable', () => {
    expect(() => exportEncryptedBackup(data, 'short')).toThrow('8 أحرف');
    const legacy = exportBackup(data);
    expect(parseBackup(legacy).data).toEqual(data);
  });
});

import { describe, expect, it } from 'vitest';
import { exportEncryptedBackup, parseEncryptedBackup, exportBackup, parseBackup } from '@/src/chat/backup';
import type { DataEnvelope } from '@/src/chat/chat-repository';

const data: DataEnvelope = { version: 2, conversations: [], modelSettings: {} };

describe('encrypted chat backups', () => {
  it('round-trips an allowlisted backup with the correct password', () => {
    const encrypted = exportEncryptedBackup(data, 'strong-pass-123');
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

import { describe, expect, it, vi } from 'vitest';

// expo-crypto includes React Native/Expo runtime code that Rollup cannot parse in Node tests.
// Mirror the existing encrypted-backup test and keep secure-random behavior deterministic.
const random = vi.hoisted(() => ({ next: 0 }));
vi.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => Uint8Array.from({ length }, () => (++random.next) & 0xff),
}));
import { unzipSync, zipSync } from 'fflate';
import { emptyEnvelope } from '@/src/chat/chat-repository';
import { collectPortableBackupFiles, persistPortableBackupFiles } from '@/lib/portable-backup-files';
import {
  createPortableBackupArchive,
  parsePortableBackupArchive,
  resolvePortableAttachmentUris,
  encryptPortableBackupArchive,
  decryptPortableBackupArchive,
} from '@/src/chat/portable-backup';

const data = {
  ...emptyEnvelope(),
  conversations: [{
    id: 'c1', title: 'محادثة', messages: [{
      id: 'm1', role: 'user' as const, content: 'راجع هذا الملف', timestamp: 1,
      attachments: [{ type: 'file' as const, name: 'report.pdf', data: { uri: 'file:///private/report.pdf', mimeType: 'application/pdf', size: 4 } }],
    }],
    branches: [{
      id: 'b1', label: 'فرع', createdAt: 2, messages: [{
        id: 'm2', role: 'user' as const, content: 'الصورة', timestamp: 2,
        attachments: [{ type: 'image' as const, name: 'photo.png', data: { uri: 'file:///private/photo.png', mimeType: 'image/png', size: 3 } }],
      }],
    }],
    model: null, createdAt: 1, updatedAt: 2,
  }],
};

describe('portable attachment backup archive', () => {
  it('packages attachment bytes and resolves references in conversations and branches', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const restored = parsePortableBackupArchive(archive);
    expect(restored.files).toHaveLength(2);
    expect(restored.data.conversations[0].messages[0].attachments?.[0].data.uri).toBe('gassar-attachment://file-000001');
    expect(restored.data.conversations[0].branches?.[0].messages[0].attachments?.[0].data.uri).toBe('gassar-attachment://file-000002');
    const resolved = resolvePortableAttachmentUris(restored.data, new Map([
      ['file-000001', 'file:///app/gassar-attachments/report.pdf'],
      ['file-000002', 'file:///app/gassar-attachments/photo.png'],
    ]));
    expect(resolved.conversations[0].messages[0].attachments?.[0].data.uri).toBe('file:///app/gassar-attachments/report.pdf');
    expect(resolved.conversations[0].branches?.[0].messages[0].attachments?.[0].data.uri).toBe('file:///app/gassar-attachments/photo.png');
  });

  it('rejects compressed ZIP entries before extraction', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const compressed = zipSync(unzipSync(archive), { level: 9 });
    expect(() => parsePortableBackupArchive(compressed)).toThrow('ملف النسخة المحمولة تالف');
  });

  it('rejects missing source files rather than creating a partial backup', () => {
    expect(() => createPortableBackupArchive(data, [])).toThrow('غير متوفر');
  });

  it('rejects archives with corrupted attachment bytes', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const restored = parsePortableBackupArchive(archive);
    expect(restored.files[0].bytes).toEqual(new Uint8Array([1, 2, 3, 4]));
    const corrupt = new Uint8Array(archive);
    corrupt[corrupt.length - 1] ^= 0xff;
    expect(() => parsePortableBackupArchive(corrupt)).toThrow();
  });

  it('encrypts and decrypts the entire portable archive and rejects a wrong password', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const encrypted = encryptPortableBackupArchive(archive, 'strong-passphrase');
    expect(parsePortableBackupArchive(decryptPortableBackupArchive(encrypted, 'strong-passphrase')).files).toHaveLength(2);
    expect(() => decryptPortableBackupArchive(encrypted, 'wrong-password')).toThrow('كلمة المرور خاطئة');
  });

  it('collects referenced source files and restores them into app-owned storage', async () => {
    const files = new Map<string, Uint8Array>([
      ['file:///private/report.pdf', new Uint8Array([1, 2, 3, 4])],
      ['file:///private/photo.png', new Uint8Array([5, 6, 7])],
    ]);
    const fs = {
      documentDirectory: 'file:///app/',
      getInfoAsync: async (uri: string): Promise<{ exists: boolean; size?: number; isDirectory?: boolean }> => ({ exists: files.has(uri), size: files.get(uri)?.byteLength }),
      makeDirectoryAsync: async (_uri: string, _options?: { intermediates?: boolean }): Promise<void> => undefined,
      readAsStringAsync: async (uri: string, _options: { encoding: 'base64' }): Promise<string> => {
        const bytes = files.get(uri)!; let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
      },
      writeAsStringAsync: async (uri: string, value: string, _options: { encoding: 'base64' }): Promise<void> => {
        const binary = atob(value); files.set(uri, Uint8Array.from(binary, char => char.charCodeAt(0)));
      },
      deleteAsync: async (uri: string, _options?: { idempotent?: boolean }): Promise<void> => { files.delete(uri); },
    };
    const sourceFiles = await collectPortableBackupFiles(data, fs);
    const archive = createPortableBackupArchive(data, sourceFiles);
    const restored = parsePortableBackupArchive(archive);
    const materialized = await persistPortableBackupFiles(restored, fs, () => 'unique');
    expect(materialized.createdUris).toHaveLength(2);
    expect(materialized.data.conversations[0].messages[0].attachments?.[0].data.uri).toContain('gassar-attachments/');
    expect(files.get(materialized.createdUris[0])).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('rolls back restored files when read-back bytes differ despite matching size', async () => {
    const sourceFiles = [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ];
    const restored = parsePortableBackupArchive(createPortableBackupArchive(data, sourceFiles));
    const files = new Map<string, Uint8Array>();
    const fs = {
      documentDirectory: 'file:///app/',
      getInfoAsync: async (uri: string): Promise<{ exists: boolean; size?: number; isDirectory?: boolean }> => ({
        exists: files.has(uri), size: files.get(uri)?.byteLength,
      }),
      makeDirectoryAsync: async (_uri: string, _options?: { intermediates?: boolean }): Promise<void> => undefined,
      readAsStringAsync: async (uri: string, _options: { encoding: 'base64' }): Promise<string> => {
        const bytes = files.get(uri)!; let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
      },
      writeAsStringAsync: async (uri: string, value: string, _options: { encoding: 'base64' }): Promise<void> => {
        const binary = atob(value);
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        if (uri.includes('restored-')) bytes[0] ^= 0xff; // Corrupt content without changing its size.
        files.set(uri, bytes);
      },
      deleteAsync: async (uri: string, _options?: { idempotent?: boolean }): Promise<void> => { files.delete(uri); },
    };
    await expect(persistPortableBackupFiles(restored, fs, () => 'readback')).rejects.toThrow('التحقق من محتوى المرفق');
    expect([...files.keys()].filter(uri => uri.includes('restored-'))).toHaveLength(0);
  });

  it('does not modify the original attachment references', () => {
    const before = data.conversations[0].messages[0].attachments?.[0].data.uri;
    createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    expect(data.conversations[0].messages[0].attachments?.[0].data.uri).toBe(before);
  });
});

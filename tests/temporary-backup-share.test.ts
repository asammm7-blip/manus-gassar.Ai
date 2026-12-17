import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  files: new Map<string, string>(),
  receivedCopies: new Map<string, string>(),
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  getInfoAsync: vi.fn(),
  deleteAsync: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///documents/',
  EncodingType: { UTF8: 'utf8' },
  writeAsStringAsync: m.writeAsStringAsync,
  getInfoAsync: m.getInfoAsync,
  deleteAsync: m.deleteAsync,
}));
vi.mock('expo-sharing', () => ({
  isAvailableAsync: m.isAvailableAsync,
  shareAsync: m.shareAsync,
}));

import {
  BackupTemporaryFileCleanupError,
  shareTemporaryBackupText,
} from '@/lib/temporary-backup-share';

describe('temporary JSON backup sharing', () => {
  beforeEach(() => {
    m.files.clear();
    m.receivedCopies.clear();
    m.isAvailableAsync.mockReset().mockResolvedValue(true);
    m.writeAsStringAsync.mockReset().mockImplementation(async (uri: string, text: string) => {
      m.files.set(uri, text);
    });
    m.getInfoAsync.mockReset().mockImplementation(async (uri: string) => {
      const text = m.files.get(uri);
      return { exists: text !== undefined, size: text?.length ?? 0 };
    });
    m.deleteAsync.mockReset().mockImplementation(async (uri: string) => {
      m.files.delete(uri);
    });
    m.shareAsync.mockReset().mockImplementation(async (uri: string) => {
      const text = m.files.get(uri);
      if (text === undefined) throw new Error('Shared file is unavailable');
      m.receivedCopies.set('user-selected-destination', text);
    });
  });

  it('keeps the cache file readable until the share UI resolves, then removes only the temporary file', async () => {
    const payload = '{"format":"gassar-backup","private":"conversation"}';
    await shareTemporaryBackupText(payload, true);

    const [uri] = m.writeAsStringAsync.mock.calls[0];
    expect(uri).toMatch(/^file:\/\/\/cache\/gassar-backup-\d+-\d+\.json$/);
    expect(m.files.has(uri)).toBe(false);
    expect(m.receivedCopies.get('user-selected-destination')).toBe(payload);
    expect(m.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
    expect(m.shareAsync).toHaveBeenCalledWith(uri, {
      mimeType: 'application/json',
      dialogTitle: 'مشاركة النسخة المشفرة',
    });
  });

  it('cleans up a successful unencrypted legacy export', async () => {
    const payload = '{"legacy":true}';
    await shareTemporaryBackupText(payload, false);

    const [uri] = m.writeAsStringAsync.mock.calls[0];
    expect(m.files.has(uri)).toBe(false);
    expect(m.receivedCopies.get('user-selected-destination')).toBe(payload);
    expect(m.shareAsync).toHaveBeenCalledWith(uri, {
      mimeType: 'application/json',
      dialogTitle: 'مشاركة النسخة الاحتياطية',
    });
  });

  it('removes the temporary file and preserves the sharing error when sharing fails', async () => {
    const shareError = new Error('share cancelled');
    m.shareAsync.mockRejectedValue(shareError);

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toBe(shareError);
    const [uri] = m.writeAsStringAsync.mock.calls[0];
    expect(m.files.has(uri)).toBe(false);
    expect(m.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
  });

  it('checks sharing availability before creating a file', async () => {
    m.isAvailableAsync.mockResolvedValue(false);

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toThrow('ميزة مشاركة الملفات غير متاحة');
    expect(m.writeAsStringAsync).not.toHaveBeenCalled();
    expect(m.shareAsync).not.toHaveBeenCalled();
    expect(m.deleteAsync).not.toHaveBeenCalled();
    expect(m.files.size).toBe(0);
  });

  it('cleans up a partially written file when writing fails', async () => {
    const writeError = new Error('write failed');
    m.writeAsStringAsync.mockImplementationOnce(async (uri: string) => {
      m.files.set(uri, 'partial');
      throw writeError;
    });

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toBe(writeError);
    const [uri] = m.writeAsStringAsync.mock.calls[0];
    expect(m.files.has(uri)).toBe(false);
    expect(m.shareAsync).not.toHaveBeenCalled();
  });

  it('surfaces a cleanup failure instead of reporting a clean export', async () => {
    m.deleteAsync.mockRejectedValue(new Error('delete failed'));

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toMatchObject({
      name: BackupTemporaryFileCleanupError.name,
      shareUiResolved: true,
    });
    expect(m.receivedCopies.get('user-selected-destination')).toBe('{"legacy":true}');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  files: new Map<string, string>(),
  modificationTimes: new Map<string, number>(),
  directories: new Set<string>(),
  receivedCopies: new Map<string, string>(),
  isAvailableAsync: vi.fn(),
  shareAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
  getInfoAsync: vi.fn(),
  readDirectoryAsync: vi.fn(),
  deleteAsync: vi.fn(),
}));

vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///documents/',
  EncodingType: { UTF8: 'utf8', Base64: 'base64' },
  writeAsStringAsync: m.writeAsStringAsync,
  getInfoAsync: m.getInfoAsync,
  readDirectoryAsync: m.readDirectoryAsync,
  deleteAsync: m.deleteAsync,
}));
vi.mock('expo-sharing', () => ({
  isAvailableAsync: m.isAvailableAsync,
  shareAsync: m.shareAsync,
}));

import {
  BackupTemporaryFileCleanupError,
  shareTemporaryBackupArchive,
  shareTemporaryBackupText,
} from '@/lib/temporary-backup-share';

const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_NOW = 1_800_000_000_000;

afterEach(() => vi.restoreAllMocks());

function seedFile(uri: string, ageMs: number, contents = 'private backup') {
  m.files.set(uri, contents);
  m.modificationTimes.set(uri, (TEST_NOW - ageMs) / 1000);
}

describe('temporary JSON backup sharing', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(TEST_NOW);
    m.files.clear();
    m.modificationTimes.clear();
    m.directories.clear();
    m.receivedCopies.clear();
    m.isAvailableAsync.mockReset().mockResolvedValue(true);
    m.writeAsStringAsync.mockReset().mockImplementation(async (uri: string, text: string) => {
      m.files.set(uri, text);
      m.modificationTimes.set(uri, Date.now() / 1000);
    });
    m.getInfoAsync.mockReset().mockImplementation(async (uri: string) => {
      if (uri === 'file:///cache/' || uri === 'file:///documents/') {
        return { exists: true, isDirectory: true, modificationTime: TEST_NOW / 1000 };
      }
      if (m.directories.has(uri)) {
        return { exists: true, isDirectory: true, modificationTime: m.modificationTimes.get(uri) ?? 0 };
      }
      const text = m.files.get(uri);
      if (text === undefined) return { exists: false, isDirectory: false };
      return {
        exists: true,
        isDirectory: false,
        size: text.length,
        modificationTime: m.modificationTimes.get(uri) ?? TEST_NOW / 1000,
      };
    });
    m.readDirectoryAsync.mockReset().mockImplementation(async (root: string) => {
      return [...new Set([
        ...[...m.files.keys()].filter(uri => uri.startsWith(root)).map(uri => uri.slice(root.length)),
        ...[...m.directories].filter(uri => uri.startsWith(root)).map(uri => uri.slice(root.length)),
      ])];
    });
    m.deleteAsync.mockReset().mockImplementation(async (uri: string) => {
      m.files.delete(uri);
      m.modificationTimes.delete(uri);
      m.directories.delete(uri);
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

  it('shares a portable ZIP from Base64 through the shared cleanup path', async () => {
    const expiredZip = 'file:///cache/gassar-portable-backup-1700000000000.zip';
    seedFile(expiredZip, 3 * DAY_MS);

    await shareTemporaryBackupArchive('UEsDBA==');

    const [uri, contents, options] = m.writeAsStringAsync.mock.calls[0];
    expect(uri).toMatch(/^file:\/\/\/cache\/gassar-portable-backup-\d+-\d+\.zip$/);
    expect(contents).toBe('UEsDBA==');
    expect(options).toEqual({ encoding: 'base64' });
    expect(m.files.has(expiredZip)).toBe(false);
    expect(m.files.has(uri)).toBe(false);
    expect(m.receivedCopies.get('user-selected-destination')).toBe('UEsDBA==');
    expect(m.shareAsync).toHaveBeenCalledWith(uri, {
      mimeType: 'application/zip',
      dialogTitle: 'مشاركة النسخة المحمولة مع المرفقات',
    });
    expect(m.deleteAsync.mock.invocationCallOrder[0]).toBeLessThan(m.writeAsStringAsync.mock.invocationCallOrder[0]);
  });

  it('removes only expired matching backup files from cache and documents', async () => {
    const expiredCache = 'file:///cache/gassar-backup-1700000000000.json';
    const expiredDocuments = 'file:///documents/gassar-backup-1700000000000-2.json';
    const recent = 'file:///cache/gassar-backup-1799999999000-3.json';
    const atThreshold = 'file:///cache/gassar-backup-1799999998000-6.json';
    const unknownTime = 'file:///cache/gassar-backup-1700000000000-5.json';
    const unrelated = 'file:///documents/user-selected-backup-1700000000000.zip';
    const expiredZip = 'file:///cache/gassar-portable-backup-1700000000000-7.zip';
    const expiredDocumentsZip = 'file:///documents/gassar-portable-backup-1700000000000-11.zip';
    const recentZip = 'file:///documents/gassar-portable-backup-1799999999000-8.zip';
    const unknownZipTime = 'file:///documents/gassar-portable-backup-1700000000000-9.zip';
    const zipAtThreshold = 'file:///cache/gassar-portable-backup-1799999998000-10.zip';
    const directory = 'file:///cache/gassar-backup-1700000000000-4.json';
    seedFile(expiredCache, DAY_MS + 60_000);
    seedFile(expiredDocuments, 3 * DAY_MS);
    seedFile(recent, 10 * 60_000);
    seedFile(atThreshold, DAY_MS);
    seedFile(unknownTime, 3 * DAY_MS);
    m.modificationTimes.set(unknownTime, Number.NaN);
    seedFile(unrelated, 3 * DAY_MS);
    seedFile(expiredZip, 3 * DAY_MS);
    seedFile(expiredDocumentsZip, 3 * DAY_MS);
    seedFile(recentZip, 5 * 60_000);
    seedFile(unknownZipTime, 3 * DAY_MS);
    m.modificationTimes.set(unknownZipTime, Number.NaN);
    seedFile(zipAtThreshold, DAY_MS);
    m.directories.add(directory);

    await shareTemporaryBackupText('{"new":true}', true);

    expect(m.files.has(expiredCache)).toBe(false);
    expect(m.files.has(expiredDocuments)).toBe(false);
    expect(m.files.has(recent)).toBe(true);
    expect(m.files.has(atThreshold)).toBe(true);
    expect(m.files.has(unknownTime)).toBe(true);
    expect(m.files.has(unrelated)).toBe(true);
    expect(m.files.has(expiredZip)).toBe(false);
    expect(m.files.has(expiredDocumentsZip)).toBe(false);
    expect(m.files.has(recentZip)).toBe(true);
    expect(m.files.has(unknownZipTime)).toBe(true);
    expect(m.files.has(zipAtThreshold)).toBe(true);
    expect(m.directories.has(directory)).toBe(true);
  });

  it('continues when a listed backup file has already disappeared', async () => {
    m.readDirectoryAsync.mockImplementationOnce(async (root: string) => (
      root === 'file:///cache/' ? ['gassar-backup-1700000000000.json'] : []
    ));

    await expect(shareTemporaryBackupText('{"new":true}', false)).resolves.toBeUndefined();
    expect(m.writeAsStringAsync).toHaveBeenCalledOnce();
    expect(m.shareAsync).toHaveBeenCalledOnce();
  });

  it('surfaces orphan cleanup failures before creating or sharing a new export', async () => {
    const expired = 'file:///cache/gassar-backup-1700000000000.json';
    seedFile(expired, 3 * DAY_MS);
    m.deleteAsync.mockRejectedValueOnce(new Error('delete failed'));

    await expect(shareTemporaryBackupText('{"new":true}', false)).rejects.toMatchObject({
      name: BackupTemporaryFileCleanupError.name,
      shareUiResolved: false,
      cleanupPhase: 'orphan-recovery',
    });
    expect(m.files.has(expired)).toBe(true);
    expect(m.writeAsStringAsync).not.toHaveBeenCalled();
    expect(m.shareAsync).not.toHaveBeenCalled();
  });

  it('removes the temporary file and preserves the sharing error when sharing fails', async () => {
    const shareError = new Error('share cancelled');
    m.shareAsync.mockRejectedValue(shareError);

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toBe(shareError);
    const [uri] = m.writeAsStringAsync.mock.calls[0];
    expect(m.files.has(uri)).toBe(false);
    expect(m.deleteAsync).toHaveBeenCalledWith(uri, { idempotent: true });
  });

  it('checks sharing availability before creating or cleaning files', async () => {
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

  it('surfaces current temporary-file cleanup failure instead of reporting a clean export', async () => {
    m.deleteAsync.mockRejectedValue(new Error('delete failed'));

    await expect(shareTemporaryBackupText('{"legacy":true}', false)).rejects.toMatchObject({
      name: BackupTemporaryFileCleanupError.name,
      shareUiResolved: true,
    });
    expect(m.receivedCopies.get('user-selected-destination')).toBe('{"legacy":true}');
  });

  it('rejects a ZIP export when the share sheet resolves but cleanup fails', async () => {
    m.deleteAsync.mockRejectedValueOnce(new Error('delete failed'));

    await expect(shareTemporaryBackupArchive('UEsDBA==')).rejects.toMatchObject({
      name: BackupTemporaryFileCleanupError.name,
      shareUiResolved: true,
      cleanupPhase: 'share',
    });
    expect(m.receivedCopies.get('user-selected-destination')).toBe('UEsDBA==');
  });

  it('preserves the original ZIP sharing error when temporary cleanup also fails', async () => {
    const shareError = new Error('share failed');
    m.shareAsync.mockRejectedValue(shareError);
    m.deleteAsync.mockRejectedValueOnce(new Error('delete failed'));

    await expect(shareTemporaryBackupArchive('UEsDBA==')).rejects.toMatchObject({
      name: BackupTemporaryFileCleanupError.name,
      shareUiResolved: false,
      cleanupPhase: 'share',
      originalError: shareError,
    });
  });
});

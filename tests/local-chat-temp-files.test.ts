import { describe, expect, it, vi } from 'vitest';
import { cleanupLocalChatTempFiles, type LocalChatTempFileSystem } from '../lib/local-chat-temp-files';

function createFileSystem(overrides: Partial<LocalChatTempFileSystem> = {}) {
  return {
    readDirectoryAsync: vi.fn(async () => ['gassar-chat-old.jpg', 'keep-me.txt', 'gassar-chat-audio.wav']),
    deleteAsync: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe('local chat temporary media cleanup', () => {
  it('removes only app-owned local-chat files discovered in the staging directory', async () => {
    const fileSystem = createFileSystem();
    const report = await cleanupLocalChatTempFiles(fileSystem, 'file:///cache/');

    expect(fileSystem.readDirectoryAsync).toHaveBeenCalledWith('file:///cache/');
    expect(fileSystem.deleteAsync).toHaveBeenCalledTimes(2);
    expect(fileSystem.deleteAsync).toHaveBeenNthCalledWith(1, 'file:///cache/gassar-chat-old.jpg', { idempotent: true });
    expect(fileSystem.deleteAsync).toHaveBeenNthCalledWith(2, 'file:///cache/gassar-chat-audio.wav', { idempotent: true });
    expect(report).toEqual({ scanned: 2, deleted: 2, failed: [], scanFailed: false });
  });

  it('normalizes a staging directory without a trailing slash', async () => {
    const fileSystem = createFileSystem();
    await cleanupLocalChatTempFiles(fileSystem, 'file:///cache');

    expect(fileSystem.readDirectoryAsync).toHaveBeenCalledWith('file:///cache');
    expect(fileSystem.deleteAsync).toHaveBeenNthCalledWith(1, 'file:///cache/gassar-chat-old.jpg', { idempotent: true });
    expect(fileSystem.deleteAsync).toHaveBeenNthCalledWith(2, 'file:///cache/gassar-chat-audio.wav', { idempotent: true });
  });

  it('retries transient delete failures and reports files that remain unavailable', async () => {
    const fileSystem = createFileSystem({
      deleteAsync: vi.fn()
        .mockRejectedValueOnce(new Error('temporary filesystem failure'))
        .mockRejectedValueOnce(new Error('permission denied')),
    });
    const report = await cleanupLocalChatTempFiles(fileSystem, 'file:///cache/', ['file:///cache/gassar-chat-stuck.jpg']);

    expect(fileSystem.deleteAsync).toHaveBeenCalledTimes(2);
    expect(report.deleted).toBe(0);
    expect(report.failed).toEqual(['file:///cache/gassar-chat-stuck.jpg']);
  });

  it('does not delete paths outside the local-chat filename namespace', async () => {
    const fileSystem = createFileSystem();
    const report = await cleanupLocalChatTempFiles(fileSystem, null, [
      'file:///cache/gassar-chat-owned.jpg',
      'file:///cache/user-selected-original.pdf',
    ]);

    expect(fileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    expect(fileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/gassar-chat-owned.jpg', { idempotent: true });
    expect(report).toMatchObject({ scanned: 1, deleted: 1, failed: [], scanFailed: false });
  });

  it('reports a directory scan failure without attempting broad deletion', async () => {
    const fileSystem = createFileSystem({
      readDirectoryAsync: vi.fn().mockRejectedValue(new Error('directory unavailable')),
    });
    const report = await cleanupLocalChatTempFiles(fileSystem, 'file:///cache/');

    expect(fileSystem.deleteAsync).not.toHaveBeenCalled();
    expect(report).toEqual({ scanned: 0, deleted: 0, failed: [], scanFailed: true });
  });
});

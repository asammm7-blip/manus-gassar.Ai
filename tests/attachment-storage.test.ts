import { describe, expect, it, vi } from 'vitest';
import { cleanupOrphanedAttachmentFiles, persistAttachmentFiles, type AttachmentFileSystem } from '../lib/attachment-storage';
import { MAX_ATTACHMENTS_PER_MESSAGE, type ChatAttachment } from '../lib/attachment-service';
import { ChatRepository, dataKey } from '../src/chat/chat-repository';

function createFileSystem() {
  const files = new Map<string, number>([
    ['file:///cache/photo.png', 120],
    ['file:///documents/gassar-attachments/attachment-existing.png', 120],
  ]);
  const fileSystem: AttachmentFileSystem = {
    documentDirectory: 'file:///documents/',
    getInfoAsync: vi.fn(async (uri: string) => ({ exists: files.has(uri), size: files.get(uri) })),
    makeDirectoryAsync: vi.fn(async () => undefined),
    copyAsync: vi.fn(async ({ from, to }) => {
      const size = files.get(from);
      if (size === undefined) throw new Error('source missing');
      files.set(to, size);
    }),
    deleteAsync: vi.fn(async (uri: string) => { files.delete(uri); }),
    readDirectoryAsync: vi.fn(async () => [...files.keys()].filter(uri => uri.startsWith('file:///documents/gassar-attachments/')).map(uri => uri.slice('file:///documents/gassar-attachments/'.length))),
  };
  return { fileSystem, files };
}

describe('persistent attachment storage', () => {
  it('enforces the message attachment count before creating the storage directory', async () => {
    const { fileSystem } = createFileSystem();
    const attachments = Array.from({ length: MAX_ATTACHMENTS_PER_MESSAGE + 1 }, (_, index) => ({
      type: 'file' as const,
      name: `file-${index}.txt`,
      data: { uri: `file:///cache/file-${index}.txt`, mimeType: 'text/plain', size: 1 },
    }));
    await expect(persistAttachmentFiles(attachments, { fileSystem })).rejects.toThrow('الحد الأقصى للمرفقات');
    expect(fileSystem.makeDirectoryAsync).not.toHaveBeenCalled();
    expect(fileSystem.copyAsync).not.toHaveBeenCalled();
  });
  it('copies cache files into a collision-resistant app documents path and preserves metadata', async () => {
    const { fileSystem, files } = createFileSystem();
    const attachment: ChatAttachment = {
      type: 'image', name: 'صورة الإيصال.png',
      data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: 120, width: 640, height: 480 },
    };
    const [saved] = await persistAttachmentFiles([attachment], { fileSystem, idFactory: () => 'unit-test-id' });
    expect(saved.data.uri).toBe('file:///documents/gassar-attachments/attachment-unit-test-id.png');
    expect(saved.data).toMatchObject({ size: 120, width: 640, height: 480, mimeType: 'image/png' });
    expect(files.get(saved.data.uri!)).toBe(120);
    expect(fileSystem.copyAsync).toHaveBeenCalledWith({ from: 'file:///cache/photo.png', to: saved.data.uri });
  });

  it('rolls back a durable copy when the destination size differs from the source', async () => {
    const { fileSystem, files } = createFileSystem();
    fileSystem.copyAsync = vi.fn(async ({ from, to }) => {
      files.set(to, Math.max(0, files.get(from)! - 1));
    });
    await expect(persistAttachmentFiles([
      { type: 'image', name: 'photo.png', data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: 120 } },
    ], { fileSystem, idFactory: () => 'truncated-copy' })).rejects.toThrow('الحجم المحفوظ لا يطابق');
    expect(files.has('file:///documents/gassar-attachments/attachment-truncated-copy.png')).toBe(false);
    expect(fileSystem.deleteAsync).toHaveBeenCalledWith(
      'file:///documents/gassar-attachments/attachment-truncated-copy.png',
      { idempotent: true },
    );
  });

  it('does not copy links or recopy files already in managed durable storage', async () => {
    const { fileSystem } = createFileSystem();
    const uri = 'file:///documents/gassar-attachments/attachment-existing.png';
    const existing: ChatAttachment = { type: 'image', data: { uri, name: 'existing.png', mimeType: 'image/png', size: 120 } };
    const link: ChatAttachment = { type: 'link', data: { url: 'https://example.com' } };
    const result = await persistAttachmentFiles([existing, link], { fileSystem, idFactory: () => 'unused' });
    expect(result[0].data.uri).toBe(uri);
    expect(result[1]).toEqual(link);
    expect(fileSystem.copyAsync).not.toHaveBeenCalled();
  });

  it('rolls back earlier durable copies when a later file exceeds the aggregate budget', async () => {
    const { fileSystem, files } = createFileSystem();
    const size = 35 * 1024 * 1024;
    files.set('file:///cache/a.pdf', size);
    files.set('file:///cache/b.pdf', size);
    let id = 0;
    await expect(persistAttachmentFiles([
      { type: 'file', name: 'a.pdf', data: { uri: 'file:///cache/a.pdf', mimeType: 'application/pdf', size: 1 } },
      { type: 'file', name: 'b.pdf', data: { uri: 'file:///cache/b.pdf', mimeType: 'application/pdf', size: 1 } },
    ], { fileSystem, idFactory: () => `rollback-${++id}` })).rejects.toThrow('إجمالي أحجام');
    expect(files.has('file:///documents/gassar-attachments/attachment-rollback-1.pdf')).toBe(false);
    expect(fileSystem.deleteAsync).toHaveBeenCalledWith('file:///documents/gassar-attachments/attachment-rollback-1.pdf', { idempotent: true });
  });

  it('deletes both the in-progress and earlier files when a filesystem copy fails partially', async () => {
    const { fileSystem, files } = createFileSystem();
    files.set('file:///cache/a.pdf', 20);
    files.set('file:///cache/b.pdf', 20);
    fileSystem.copyAsync = vi.fn(async ({ from, to }) => {
      files.set(to, files.get(from)!);
      if (from.endsWith('b.pdf')) throw new Error('copy failed midway');
    });
    let id = 0;
    await expect(persistAttachmentFiles([
      { type: 'file', name: 'a.pdf', data: { uri: 'file:///cache/a.pdf', mimeType: 'application/pdf' } },
      { type: 'file', name: 'b.pdf', data: { uri: 'file:///cache/b.pdf', mimeType: 'application/pdf' } },
    ], { fileSystem, idFactory: () => `partial-${++id}` })).rejects.toThrow('copy failed midway');
    expect(files.has('file:///documents/gassar-attachments/attachment-partial-1.pdf')).toBe(false);
    expect(files.has('file:///documents/gassar-attachments/attachment-partial-2.pdf')).toBe(false);
    expect(fileSystem.deleteAsync).toHaveBeenCalledTimes(2);
  });

  it('rejects files whose actual and declared sizes cannot be validated', async () => {
    const { fileSystem } = createFileSystem();
    fileSystem.getInfoAsync = vi.fn(async () => ({ exists: true, size: Number.NaN }));
    await expect(persistAttachmentFiles([
      { type: 'file', data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: Number.POSITIVE_INFINITY } },
    ], { fileSystem })).rejects.toThrow('تعذر التحقق من حجم');
    expect(fileSystem.copyAsync).not.toHaveBeenCalled();
  });

  it('rejects expired picker URIs before persisting a message', async () => {
    const { fileSystem } = createFileSystem();
    await expect(persistAttachmentFiles([
      { type: 'file', data: { uri: 'file:///cache/expired.pdf', name: 'expired.pdf', mimeType: 'application/pdf' } },
    ], { fileSystem })).rejects.toThrow('لم يعد متاحاً');
  });

  it('does not make durable copies after retention is disabled, including during a copy', async () => {
    const { fileSystem, files } = createFileSystem();
    const attachment: ChatAttachment = { type: 'file', name: 'report.pdf', data: { uri: 'file:///cache/photo.png', mimeType: 'application/pdf', size: 120 } };
    await expect(persistAttachmentFiles([attachment], { fileSystem, shouldCommit: () => false })).resolves.toEqual([attachment]);
    expect(fileSystem.copyAsync).not.toHaveBeenCalled();

    let allowed = true;
    fileSystem.copyAsync = vi.fn(async ({ from, to }) => { files.set(to, files.get(from)!); allowed = false; });
    await expect(persistAttachmentFiles([attachment], { fileSystem, idFactory: () => 'private-copy', shouldCommit: () => allowed })).resolves.toEqual([attachment]);
    expect(files.has('file:///documents/gassar-attachments/attachment-private-copy.pdf')).toBe(false);
  });

  it('removes only unreferenced app-owned files across saved data, branches, and current memory', async () => {
    const { fileSystem, files } = createFileSystem();
    const branchPath = 'file:///documents/gassar-attachments/attachment-existing.png';
    const currentPath = 'file:///documents/gassar-attachments/attachment-current.png';
    const orphanPath = 'file:///documents/gassar-attachments/attachment-orphan.png';
    files.set(currentPath, 20); files.set(orphanPath, 30);
    const stored = new Map([['gassar_data_v2:guest', JSON.stringify({ conversations: [{ messages: [], branches: [{ messages: [{ attachments: [{ data: { uri: branchPath } }] }] }] }] })]]);
    const storage = { getAllKeys: vi.fn(async () => [...stored.keys()]), getItem: vi.fn(async (key: string) => stored.get(key) ?? null) };
    const removed = await cleanupOrphanedAttachmentFiles({ fileSystem, storage, currentData: { conversations: [{ messages: [{ attachments: [{ data: { uri: currentPath } }] }] }] } });
    expect(removed).toBe(1);
    expect(files.has(branchPath)).toBe(true);
    expect(files.has(currentPath)).toBe(true);
    expect(files.has(orphanPath)).toBe(false);
  });

  it('removes only the deleted conversation attachment after repository persistence updates', async () => {
    const { fileSystem, files } = createFileSystem();
    const removedPath = 'file:///documents/gassar-attachments/attachment-deleted.png';
    const keptPath = 'file:///documents/gassar-attachments/attachment-kept.png';
    files.set(removedPath, 10);
    files.set(keptPath, 10);
    const key = dataKey('guest');
    const stored = new Map<string, string>([[key, JSON.stringify({
      version: 2,
      modelSettings: {},
      conversations: [
        { id: 'deleted', title: 'deleted', model: null, createdAt: 1, updatedAt: 1, retention: 'saved',
          messages: [{ id: 'u1', role: 'user', content: 'file', timestamp: 1, attachments: [{ type: 'image', data: { uri: removedPath, mimeType: 'image/png' } }] }] },
        { id: 'kept', title: 'kept', model: null, createdAt: 1, updatedAt: 1, retention: 'saved',
          messages: [{ id: 'u2', role: 'user', content: 'file', timestamp: 1, attachments: [{ type: 'image', data: { uri: keptPath, mimeType: 'image/png' } }] }] },
      ],
    })]]);
    const storage = {
      getItem: vi.fn(async (keyName: string) => stored.get(keyName) ?? null),
      setItem: vi.fn(async (keyName: string, value: string) => { stored.set(keyName, value); }),
      removeItem: vi.fn(async (keyName: string) => { stored.delete(keyName); }),
      getAllKeys: vi.fn(async () => [...stored.keys()]),
    };
    const repository = new ChatRepository(storage);
    await repository.hydrate('guest');
    await repository.deleteConversation('guest', 'deleted');
    await cleanupOrphanedAttachmentFiles({ fileSystem, storage });
    expect(files.has(removedPath)).toBe(false);
    expect(files.has(keptPath)).toBe(true);
    expect(JSON.parse(stored.get(key)!).conversations.map((item: { id: string }) => item.id)).toEqual(['kept']);
  });

  it('keeps all files when a persisted owner record cannot be parsed safely', async () => {
    const { fileSystem, files } = createFileSystem();
    const before = [...files.keys()].filter(uri => uri.includes('/gassar-attachments/'));
    const storage = { getAllKeys: async () => ['gassar_data_v2:guest'], getItem: async () => '{broken' };
    await expect(cleanupOrphanedAttachmentFiles({ fileSystem, storage })).resolves.toBe(0);
    expect([...files.keys()].filter(uri => uri.includes('/gassar-attachments/'))).toEqual(before);
    expect(fileSystem.deleteAsync).not.toHaveBeenCalled();
  });

  it('clears only the selected namespace attachment files and preserves another namespace', async () => {
    const { fileSystem, files } = createFileSystem();
    const selectedPath = 'file:///documents/gassar-attachments/attachment-selected.png';
    const otherPath = 'file:///documents/gassar-attachments/attachment-other.png';
    files.set(selectedPath, 10);
    files.set(otherPath, 10);
    const selectedKey = dataKey('local:A');
    const otherKey = dataKey('local:B');
    const stored = new Map<string, string>([
      [selectedKey, JSON.stringify({ version: 2, conversations: [{ messages: [{ attachments: [{ data: { uri: selectedPath } }] }] }] })],
      [otherKey, JSON.stringify({ version: 2, conversations: [{ messages: [{ attachments: [{ data: { uri: otherPath } }] }] }] })],
    ]);
    const storage = {
      getItem: vi.fn(async (key: string) => stored.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => { stored.set(key, value); }),
      removeItem: vi.fn(async (key: string) => { stored.delete(key); }),
      getAllKeys: vi.fn(async () => [...stored.keys()]),
    };
    const repository = new ChatRepository(storage);
    await repository.clear('local:A');
    await cleanupOrphanedAttachmentFiles({ fileSystem, storage });
    expect(files.has(selectedPath)).toBe(false);
    expect(files.has(otherPath)).toBe(true);
    expect(stored.has(otherKey)).toBe(true);
    expect(stored.has(selectedKey)).toBe(false);
  });

  it('deletes a namespace and cleans its files without touching other identities', async () => {
    const { fileSystem, files } = createFileSystem();
    const removedPath = 'file:///documents/gassar-attachments/attachment-identity-a.png';
    const retainedPath = 'file:///documents/gassar-attachments/attachment-identity-b.png';
    files.set(removedPath, 10);
    files.set(retainedPath, 10);
    const removedKey = dataKey('verified:user-a');
    const retainedKey = dataKey('verified:user-b');
    const stored = new Map<string, string>([
      [removedKey, JSON.stringify({ version: 2, conversations: [{ messages: [{ attachments: [{ data: { uri: removedPath } }] }] }] })],
      [retainedKey, JSON.stringify({ version: 2, conversations: [{ messages: [{ attachments: [{ data: { uri: retainedPath } }] }] }] })],
    ]);
    const storage = {
      getItem: vi.fn(async (key: string) => stored.get(key) ?? null),
      setItem: vi.fn(async (key: string, value: string) => { stored.set(key, value); }),
      removeItem: vi.fn(async (key: string) => { stored.delete(key); }),
      getAllKeys: vi.fn(async () => [...stored.keys()]),
    };
    const repository = new ChatRepository(storage);
    await repository.deleteNamespace('verified:user-a');
    await cleanupOrphanedAttachmentFiles({ fileSystem, storage });
    expect(files.has(removedPath)).toBe(false);
    expect(files.has(retainedPath)).toBe(true);
    expect(stored.has(retainedKey)).toBe(true);
    expect(stored.has(removedKey)).toBe(false);
  });

});

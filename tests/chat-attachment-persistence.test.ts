import { describe, expect, it, vi } from 'vitest';
import { ChatController, type ChatDependencies } from '../src/chat/chat-controller';
import { ChatRepository, dataKey, emptyEnvelope, type Storage } from '../src/chat/chat-repository';
import type { BuiltRequest } from '../src/chat/request-builder';
import type { LocalModel } from '../lib/local-model-manager';
import type { ChatAttachment } from '../lib/attachment-service';

const cloudModel: LocalModel = {
  id: 'vision-cloud', name: 'Vision cloud', path: '', size: 1, type: 'language', isLoaded: true,
  isActive: true, version: '1', description: '', source: 'cloud', provider: 'gemini', remoteModel: 'gemini-flash',
  capabilities: { vision: true, thinking: false, tools: false, embeddings: false },
};

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: Storage = {
    getItem: vi.fn(async key => values.get(key) ?? null),
    setItem: vi.fn(async (key, value) => { values.set(key, value); }),
    removeItem: vi.fn(async key => { values.delete(key); }),
  };
  return { values, storage };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}

describe('chat attachment persistence', () => {
  it('sends an attachment-only message and persists its durable URI', async () => {
    const { values, storage } = memoryStorage();
    const repository = new ChatRepository(storage);
    let id = 0;
    const generate = vi.fn(async (_request: BuiltRequest) => 'تم تحليل الصورة');
    const dependencies: ChatDependencies = {
      repository,
      uuid: () => `message-${++id}`,
      generate,
      reader: {
        extract: async () => [],
        inline: async items => items.map(item => ({
          type: 'image' as const, name: item.name || 'image', mimeType: item.data.mimeType || 'image/png', base64: 'image-base64',
        })),
      },
      persistAttachments: async items => items.map(item => ({
        ...item, data: { ...item.data, uri: 'file:///documents/gassar-attachments/photo.png' },
      })),
    };
    const controller = new ChatController(dependencies);
    await controller.switchIdentity({ kind: 'guest' });
    await controller.selectModel(cloudModel);
    const conversationId = controller.createNewConversation();

    const result = await controller.sendMessage('', [{
      type: 'image', name: 'photo.png', data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: 120 },
    }]);

    expect(result.status).toBe('complete');
    expect(generate).toHaveBeenCalledTimes(1);
    await repository.flush();
    const saved = JSON.parse(values.get(dataKey('guest')) || JSON.stringify(emptyEnvelope()));
    expect(saved.conversations.find((conversation: { id: string }) => conversation.id === conversationId).messages[0].attachments[0].data.uri)
      .toBe('file:///documents/gassar-attachments/photo.png');
    expect(controller.getSnapshot().store.byId[conversationId].messages[0].content).toBe('حلّل المرفق وأخبرني بمحتواه.');
  });

  it('restores the picker URI and discards an in-flight durable copy if history is disabled', async () => {
    const { storage } = memoryStorage();
    const repository = new ChatRepository(storage);
    let id = 0;
    const copyGate = deferred<ChatAttachment[]>();
    const persistAttachments = vi.fn(async (items: ChatAttachment[], shouldCommit?: () => boolean) => {
      expect(shouldCommit?.()).toBe(true);
      return copyGate.promise;
    });
    const cleanupAttachments = vi.fn(async () => undefined);
    const controller = new ChatController({
      repository,
      uuid: () => `privacy-${++id}`,
      generate: async () => 'تم تحليل الصورة',
      reader: {
        extract: async () => [],
        inline: async items => items.map(item => ({ type: 'image' as const, name: item.name || 'image', mimeType: item.data.mimeType || 'image/png', base64: 'image-base64' })),
      },
      persistAttachments,
      cleanupAttachments,
    });
    await controller.switchIdentity({ kind: 'guest' });
    await controller.selectModel(cloudModel);
    const conversationId = controller.createNewConversation();
    const attachment: ChatAttachment = { type: 'image', name: 'photo.png', data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: 120 } };
    const pending = controller.sendMessage('حلّل الصورة', [attachment]);
    await vi.waitFor(() => expect(persistAttachments).toHaveBeenCalledTimes(1));
    await controller.setSaveHistory(false);
    copyGate.resolve([{ ...attachment, data: { ...attachment.data, uri: 'file:///documents/gassar-attachments/temporary.png' } }]);
    const result = await pending;

    expect(result.status).toBe('complete');
    expect(controller.getSnapshot().store.byId[conversationId].retention).toBe('temporary');
    expect(controller.getSnapshot().store.byId[conversationId].messages[0].attachments?.[0].data.uri).toBe('file:///cache/photo.png');
    expect(cleanupAttachments).toHaveBeenCalledTimes(1);
  });
  it('settles the chat operation when attachment persistence is cancelled and rejects its late commit', async () => {
    const { storage } = memoryStorage();
    const repository = new ChatRepository(storage);
    let id = 0;
    const copyGate = deferred<void>();
    const latePersistenceSettled = deferred<void>();
    let latePersistenceResult: ChatAttachment[] | undefined;
    const generate = vi.fn(async () => 'should not run');
    const attachment: ChatAttachment = {
      type: 'image', name: 'photo.png',
      data: { uri: 'file:///cache/photo.png', mimeType: 'image/png', size: 120 },
    };
    const persistAttachments = vi.fn(async (items: ChatAttachment[], shouldCommit?: () => boolean) => {
      await copyGate.promise;
      // Mirrors persistAttachmentFiles: a copy that finishes after cancellation
      // must be rolled back rather than returned as a durable message URI.
      const result = !shouldCommit?.() ? items : items.map(item => ({
        ...item, data: { ...item.data, uri: 'file:///documents/gassar-attachments/late-copy.png' },
      }));
      latePersistenceResult = result;
      latePersistenceSettled.resolve();
      return result;
    });
    const controller = new ChatController({
      repository,
      uuid: () => `cancel-copy-${++id}`,
      generate,
      reader: {
        extract: async () => [],
        inline: async items => items.map(item => ({
          type: 'image' as const, name: item.name || 'image',
          mimeType: item.data.mimeType || 'image/png', base64: 'image-base64',
        })),
      },
      persistAttachments,
    });
    await controller.switchIdentity({ kind: 'guest' });
    await controller.selectModel(cloudModel);
    const conversationId = controller.createNewConversation();
    const pending = controller.sendMessage('حلّل الصورة', [attachment]);
    await vi.waitFor(() => expect(persistAttachments).toHaveBeenCalledTimes(1));

    await controller.cancelGeneration();
    const result = await pending;
    expect(result.status).toBe('cancelled');
    expect(generate).not.toHaveBeenCalled();
    expect(controller.getSnapshot().phase).toBe('idle');

    copyGate.resolve();
    await latePersistenceSettled.promise;
    expect(controller.getSnapshot().store.byId[conversationId].messages).toHaveLength(0);
    expect(latePersistenceResult?.[0].data.uri).toBe('file:///cache/photo.png');
  });

});

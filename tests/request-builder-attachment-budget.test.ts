import { describe, expect, it, vi } from 'vitest';

const fileSystem = vi.hoisted(() => ({ getInfoAsync: vi.fn(), readAsStringAsync: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({
  EncodingType: { Base64: 'base64' },
  getInfoAsync: fileSystem.getInfoAsync,
  readAsStringAsync: fileSystem.readAsStringAsync,
}));

import { buildRequest, defaultAttachmentReader, snapshotAttachments } from '../src/chat/request-builder';
import type { LocalModel } from '../lib/local-model-manager';
import type { ChatAttachment } from '../lib/attachment-service';
import { DEFAULT_MODEL_SETTINGS } from '../src/chat/chat-data';

const cloudVision: LocalModel = {
  id: 'gemini-test', name: 'Gemini test', path: '', size: 0, type: 'vision', isLoaded: true, isActive: true,
  version: 'test', description: '', source: 'cloud', provider: 'gemini', remoteModel: 'gemini-test',
  capabilities: { vision: true, thinking: false, tools: false, embeddings: false },
};

function mixedAttachments(): ChatAttachment[] {
  return [
    { type: 'file', name: 'first.txt', data: { uri: 'file:///first.txt', name: 'first.txt', mimeType: 'text/plain' } },
    { type: 'file', name: 'second.txt', data: { uri: 'file:///second.txt', name: 'second.txt', mimeType: 'text/plain' } },
    { type: 'image', name: 'first.png', data: { uri: 'file:///first.png', name: 'first.png', mimeType: 'image/png' } },
    { type: 'image', name: 'second.png', data: { uri: 'file:///second.png', name: 'second.png', mimeType: 'image/png' } },
  ] as ChatAttachment[];
}

describe('request-builder shared actual attachment budget', () => {
  it('enforces one 64 MB actual-size budget across extracted documents and inline images before reading the crossing file', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 17 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));

    await expect(snapshotAttachments(mixedAttachments(), 'cloud', cloudVision, defaultAttachmentReader))
      .rejects.toThrow('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB)');

    // Two documents and the first image are read; the second image is rejected before Base64 allocation.
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(3);
  });

  it('checks actual sizes of cached extracted documents before reusing their text snapshot', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 17 * 1024 * 1024 });
    const attachments = Array.from({ length: 4 }, (_, index) => ({
      type: 'file' as const,
      name: `cached-${index}.txt`,
      data: { uri: `file:///cached-${index}.txt`, name: `cached-${index}.txt`, mimeType: 'text/plain' },
    })) as ChatAttachment[];
    const target = { id: 'target', role: 'user' as const, content: 'اقرأ الملفات', timestamp: Date.now(), attachments,
      attachmentSnapshot: { version: 1 as const, context: 'نص مستخرج محفوظ مسبقاً', inline: [] } };

    await expect(buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS, target, before: [] }))
      .rejects.toThrow('إجمالي أحجام المرفقات الفعلية في الطلب');
    expect(fileSystem.getInfoAsync).toHaveBeenCalledTimes(4);
  });

  it('allows cached extracted documents whose verified actual aggregate is exactly 64 MB', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 16 * 1024 * 1024 });
    const attachments = Array.from({ length: 4 }, (_, index) => ({
      type: 'file' as const,
      name: `cached-${index}.txt`,
      data: { uri: `file:///cached-${index}.txt`, name: `cached-${index}.txt`, mimeType: 'text/plain' },
    }));
    const target = { id: 'target', role: 'user' as const, content: 'اقرأ الملفات', timestamp: Date.now(), attachments,
      attachmentSnapshot: { version: 1 as const, context: 'نص مستخرج محفوظ مسبقاً', inline: [] } };

    const request = await buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS, target, before: [] });
    expect(request.prompt).toContain('نص مستخرج محفوظ مسبقاً');
    expect(fileSystem.getInfoAsync).toHaveBeenCalledTimes(4);
  });

  it('accepts mixed documents and inline images whose actual aggregate is exactly 64 MB', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 16 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));

    const result = await snapshotAttachments(mixedAttachments(), 'cloud', cloudVision, defaultAttachmentReader);

    expect(result.inline).toHaveLength(2);
    expect(result.context).toContain('first.txt');
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(4);
  });
});

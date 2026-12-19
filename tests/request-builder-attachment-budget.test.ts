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

  it('passes scanned PDFs to Gemini vision without pretending OCR extracted text', async () => {
    const scannedPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n%%EOF', 'binary').toString('base64');
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: Buffer.from(scannedPdf, 'base64').byteLength });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(scannedPdf);
    const attachment: ChatAttachment = {
      type: 'file',
      name: 'مسح ضوئي.pdf',
      data: { uri: 'file:///scan.pdf', name: 'مسح ضوئي.pdf', mimeType: 'application/pdf' },
    };
    const target = { id: 'scan', role: 'user' as const, content: 'اقرأ هذا المستند', timestamp: 1, attachments: [attachment] };

    const request = await buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS, target, before: [] });

    expect(request.attachments).toHaveLength(1);
    expect(request.attachments[0]).toMatchObject({ type: 'file', mimeType: 'application/pdf', name: 'مسح ضوئي.pdf' });
    expect(request.attachments[0].base64).toBe(scannedPdf);
    expect(request.prompt).toContain('مسح ضوئي.pdf');
    expect(request.prompt).not.toContain('نص مستخرج');
  });

  it('reuses cached extracted text without reopening the original document URI', async () => {
    fileSystem.getInfoAsync.mockReset();
    const attachments = [{
      type: 'file' as const,
      name: 'cached.txt',
      data: { uri: 'file:///cached.txt', name: 'cached.txt', mimeType: 'text/plain', size: 1 },
    }];
    const target = { id: 'target', role: 'user' as const, content: 'اقرأ الملف', timestamp: Date.now(), attachments,
      attachmentSnapshot: { version: 1 as const, context: 'نص مستخرج محفوظ مسبقاً', inline: [] } };

    const request = await buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS, target, before: [] });
    expect(request.prompt).toContain('نص مستخرج محفوظ مسبقاً');
    expect(fileSystem.getInfoAsync).not.toHaveBeenCalled();
  });

  it('accepts mixed documents and inline images whose actual aggregate is exactly 64 MB', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 16 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));

    const result = await snapshotAttachments(mixedAttachments(), 'cloud', cloudVision, defaultAttachmentReader);

    expect(result.inline).toHaveLength(2);
    expect(result.context).toContain('first.txt');
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(4);
  });

  it('shares the actual-size budget between the target and history before reading the crossing attachment', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 16 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));
    const attachment = (name: string): ChatAttachment => ({
      type: 'file', name, data: { uri: `file:///${name}`, name, mimeType: 'text/plain' },
    });
    const target = { id: 'target', role: 'user' as const, content: 'الهدف', timestamp: 1,
      attachments: [attachment('target-a.txt'), attachment('target-b.txt')] };
    const before = [{ id: 'history', role: 'user' as const, content: 'السابق', timestamp: 2,
      attachments: [attachment('history-a.txt'), attachment('history-b.txt'), attachment('history-c.txt')] }];

    await expect(buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS, target, before }))
      .rejects.toThrow('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB)');
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(4);
  });

  it('counts multiple cached snapshots in one request budget without reopening their source URIs', async () => {
    fileSystem.getInfoAsync.mockReset();
    fileSystem.readAsStringAsync.mockReset();
    const cachedContext = (label: string) => `${label}${'x'.repeat(16 * 1024 * 1024 - label.length)}`;
    const cachedMessage = (id: string, label: string) => ({ id, role: 'user' as const, content: id, timestamp: 1,
      attachments: [{ type: 'file' as const, name: `${id}.txt`, data: { uri: `file:///${id}.txt`, mimeType: 'text/plain' } }],
      attachmentSnapshot: { version: 1 as const, context: cachedContext(label), inline: [] } });

    await expect(buildRequest({ mode: 'online', model: cloudVision, settings: DEFAULT_MODEL_SETTINGS,
      target: cachedMessage('target', 'target-'), before: [cachedMessage('history-a', 'history-a-'), cachedMessage('history-b', 'history-b-')] }))
      .rejects.toThrow('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB)');
    expect(fileSystem.getInfoAsync).not.toHaveBeenCalled();
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_SETTINGS, type Message } from '../src/chat/chat-data';
import { buildRequest, type AttachmentReader } from '../src/chat/request-builder';
import type { LocalModel } from '../lib/local-model-manager';
import type { ChatAttachment } from '../lib/attachment-service';

const model: LocalModel = {
  id: 'gemini-arabic', name: 'Gemini Arabic', path: '', size: 1, type: 'language', isLoaded: true,
  isActive: true, source: 'cloud', provider: 'gemini', remoteModel: 'gemini-2.5-flash', version: '1', description: '',
  capabilities: { vision: true, thinking: true, tools: true, embeddings: false },
};

describe('request-builder Arabic attachment integration', () => {
  it('passes extracted Arabic document text through the snapshot and final prompt', async () => {
    const attachment: ChatAttachment = {
      type: 'file',
      name: 'تقرير-عربي.pdf',
      data: { uri: 'file:///report.pdf', name: 'تقرير-عربي.pdf', mimeType: 'application/pdf', size: 128 },
    };
    const arabicText = 'هذا نص عربي مستخرج بدقة من التقرير ويجب أن يصل إلى النموذج النشط.';
    const reader: AttachmentReader = {
      extract: async () => [{ name: attachment.name!, text: arabicText }],
      inline: async () => [{ type: 'file', name: attachment.name!, mimeType: 'application/pdf', base64: 'JVBERi0=' }],
    };
    const target: Message = {
      id: 'user-1', role: 'user', content: 'لخص التقرير العربي', timestamp: 1, attachments: [attachment],
    };

    const request = await buildRequest({
      mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader,
    });

    expect(request.snapshot.context).toContain(arabicText);
    expect(request.prompt).toContain(arabicText);
    expect(request.prompt).toContain('تقرير-عربي.pdf');
    expect(request.attachments[0].mimeType).toBe('application/pdf');
    expect(request.budgetWarnings).toEqual([]);
  });

  it('enables URL context only for explicitly attached links on a supported Gemini model', async () => {
    const linkedModel = { ...model, remoteModel: 'gemini-3.8-flash' };
    const link: ChatAttachment = { type: 'link', name: 'مقال', data: { url: 'https://example.com/article' } };
    const target: Message = { id: 'user-link', role: 'user', content: 'لخص هذا المقال', timestamp: 1, attachments: [link] };

    const request = await buildRequest({ mode: 'online', model: linkedModel, settings: DEFAULT_MODEL_SETTINGS, target, before: [] });

    expect(request.urlContext).toBe(true);
    expect(request.prompt).toContain('https://example.com/article');
  });

  it('does not re-enable URL context from a historical link on an unrelated follow-up', async () => {
    const historicalLink: ChatAttachment = { type: 'link', name: 'مقال قديم', data: { url: 'https://example.com/old' } };
    const target: Message = { id: 'user-follow-up', role: 'user', content: 'سؤال جديد غير مرتبط', timestamp: 2 };
    const request = await buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target,
      before: [{ id: 'old-link', role: 'user', content: 'لخص المقال', timestamp: 1, attachments: [historicalLink] }] });

    expect(request.urlContext).toBe(false);
  });

  it('rejects link attachments when the selected model cannot retrieve URL context', async () => {
    const link: ChatAttachment = { type: 'link', name: 'مقال', data: { url: 'https://example.com/article' } };
    const target: Message = { id: 'user-link-unsupported', role: 'user', content: 'لخص هذا المقال', timestamp: 1, attachments: [link] };

    await expect(buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [] }))
      .rejects.toThrow('قراءة محتوى الروابط تتطلب نموذج Gemini يدعم أداة URL Context');
  });

  it('rejects an oversized current message before generation and preserves its original content', async () => {
    const content = 'س'.repeat(40000);
    const target: Message = { id: 'user-long', role: 'user', content, timestamp: 1 };
    await expect(buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [] }))
      .rejects.toThrow(/رسالتك الحالية طويلة جداً/);
    expect(target.content).toBe(content);
  });

  it('rejects an oversized inline attachment instead of returning it outside the budget', async () => {
    const attachment: ChatAttachment = {
      type: 'image', name: 'كبيرة.png',
      data: { uri: 'file:///large.png', name: 'كبيرة.png', mimeType: 'image/png', size: 128 },
    };
    const target: Message = { id: 'user-inline', role: 'user', content: 'حلل الصورة', timestamp: 1, attachments: [attachment] };
    const reader: AttachmentReader = {
      extract: async () => [],
      inline: async () => [{ type: 'image', name: 'كبيرة.png', mimeType: 'image/png', base64: 'A'.repeat(1000000) }],
    };
    await expect(buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader }))
      .rejects.toThrow(/المرفقات المضمنة تتجاوز/);
    expect(target.attachments?.[0].name).toBe('كبيرة.png');
  });

  it('names skipped inline attachments in the request error', async () => {
    const attachment: ChatAttachment = {
      type: 'image', name: 'صورة-غير-متاحة.png',
      data: { uri: 'content://provider/missing-image', name: 'صورة-غير-متاحة.png', mimeType: 'image/png', size: 12 },
    };
    const target: Message = {
      id: 'user-skipped-image', role: 'user', content: 'حلل الصورة', timestamp: 1, attachments: [attachment],
    };
    const reader: AttachmentReader = {
      extract: async () => [],
      inline: async (_attachments, progress) => {
        progress?.({ current: 1, total: 1, name: 'صورة-غير-متاحة.png', stage: 'skipped' });
        return [];
      },
    };

    await expect(buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader }))
      .rejects.toThrow('تعذر تجهيز جميع مصادر الرسالة (الملفات: صورة-غير-متاحة.png)');
  });

  it('stops attachment preparation before inline materialization when the request is cancelled', async () => {
    const attachment: ChatAttachment = {
      type: 'image', name: 'صورة.png',
      data: { uri: 'file:///image.png', name: 'صورة.png', mimeType: 'image/png', size: 128 },
    };
    const target: Message = { id: 'user-cancelled', role: 'user', content: 'حلل الصورة', timestamp: 1, attachments: [attachment] };
    const abort = new AbortController();
    let inlineCalled = false;
    const reader: AttachmentReader = {
      extract: async () => {
        abort.abort();
        return [];
      },
      inline: async () => {
        inlineCalled = true;
        return [{ type: 'image', name: 'صورة.png', mimeType: 'image/png', base64: 'aGVsbG8=' }];
      },
    };

    await expect(buildRequest({
      mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader, signal: abort.signal,
    })).rejects.toMatchObject({ name: 'AbortError', message: 'cancelled' });
    expect(inlineCalled).toBe(false);
  });

  it('retrieves relevant Arabic chunks from a long document using the user question', async () => {
    const attachment: ChatAttachment = {
      type: 'file',
      name: 'سياسة-الشركة.txt',
      data: { uri: 'file:///policy.txt', name: 'سياسة-الشركة.txt', mimeType: 'text/plain', size: 6000 },
    };
    const unrelated = 'مقدمة عامة عن تاريخ المؤسسة وخدماتها. '.repeat(100);
    const relevant = 'سياسة استرداد المبلغ وإلغاء الطلب خلال سبعة أيام. '.repeat(100);
    const reader: AttachmentReader = {
      extract: async () => [{ name: attachment.name!, text: `${unrelated}

${relevant}` }],
      inline: async () => [],
    };
    const target: Message = {
      id: 'user-rag', role: 'user', content: 'ما هي سياسة استرداد المبلغ؟', timestamp: 1, attachments: [attachment],
    };

    const request = await buildRequest({
      mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader,
    });

    expect(request.prompt).toContain('سياسة استرداد المبلغ');
    expect(request.prompt).not.toContain('مقدمة عامة عن تاريخ المؤسسة');
    expect(request.prompt).toContain('الجزء');
    expect(request.prompt).toContain('الاسترجاع الحالي نصي محلي وليس بحثاً دلالياً متجهياً');
  });

});

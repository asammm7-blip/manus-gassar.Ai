import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_SETTINGS, type Message } from '../src/chat/chat-data';
import { buildRequest, type AttachmentReader } from '../src/chat/request-builder';
import type { LocalModel } from '../lib/local-model-manager';
import type { ChatAttachment } from '../lib/attachment-service';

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
    const model: LocalModel = {
      id: 'gemini-arabic', name: 'Gemini Arabic', path: '', size: 1, type: 'language', isLoaded: true,
      isActive: true, source: 'cloud', provider: 'gemini', remoteModel: 'gemini-2.5-flash', version: '1', description: '',
      capabilities: { vision: true, thinking: true, tools: true, embeddings: false },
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
  });
});

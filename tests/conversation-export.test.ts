import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { conversationToDocxBase64, conversationToHtml, conversationToJson, conversationToMarkdown } from '@/src/chat/conversation-export';
import { assertConversationSharingAvailable } from '@/lib/conversation-export-service';
import type { Conversation } from '@/src/chat/chat-data';

const conversation: Conversation = {
  id: 'conversation-1', title: 'محادثة عربية', messages: [
    { id: 'm1', role: 'user', content: 'ما هي الفاتورة؟', timestamp: 1, generationStatus: 'complete' },
    { id: 'm2', role: 'assistant', content: 'هذه فاتورة عربية.', reasoning: 'حللت النص العربي.', timestamp: 2, modelName: 'نموذج محلي', generationStatus: 'complete' },
  ], model: null, createdAt: 1, updatedAt: 2,
};

describe('conversation export', () => {
  it('rejects sharing when the platform sharing API is unavailable', () => {
    expect(() => assertConversationSharingAvailable(false)).toThrow('مشاركة الملفات غير متاحة');
    expect(() => assertConversationSharingAvailable(true)).not.toThrow();
  });

  it('preserves Arabic text and reasoning in Markdown and JSON', () => {
    expect(conversationToMarkdown(conversation)).toContain('هذه فاتورة عربية');
    expect(conversationToMarkdown(conversation)).toContain('التفكير والاستدلال');
    expect(JSON.parse(conversationToJson(conversation)).conversation.title).toBe('محادثة عربية');
  });

  it('creates printable Arabic HTML and a readable OOXML DOCX archive', () => {
    expect(conversationToHtml(conversation)).toContain('dir="rtl"');
    const binary = Buffer.from(conversationToDocxBase64(conversation), 'base64');
    const files = unzipSync(binary);
    expect(strFromU8(files['word/document.xml'])).toContain('هذه فاتورة عربية');
    expect(strFromU8(files['word/document.xml'])).toContain('التفكير والاستدلال');
  });
});

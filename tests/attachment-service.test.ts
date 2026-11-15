import { describe, expect, it } from 'vitest';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  buildAttachmentContext,
  formatBytes,
  normalizeAttachment,
  validateAttachments,
} from '../lib/attachment-service';

describe('attachment-service', () => {
  it('normalizes MIME type from a document extension', () => {
    const attachment = normalizeAttachment({ type: 'file', data: { uri: 'file:///report.pdf', name: 'report.pdf' } });
    expect(attachment.data.mimeType).toBe('application/pdf');
  });

  it('accepts supported documents and links', () => {
    expect(validateAttachments([
      { type: 'file', data: { uri: 'file:///report.pdf', name: 'report.pdf', size: 1024 } },
      { type: 'link', data: { url: 'https://example.com' } },
    ])).toHaveLength(2);
  });

  it('rejects oversized files and invalid links', () => {
    expect(() => validateAttachments([
      { type: 'file', data: { uri: 'file:///huge.bin', name: 'huge.bin', mimeType: 'application/pdf', size: MAX_ATTACHMENT_BYTES + 1 } },
    ])).toThrow('512 MB');
    expect(() => validateAttachments([{ type: 'link', data: { url: 'javascript:alert(1)' } }])).toThrow('الرابط غير صالح');
    expect(() => validateAttachments([{ type: 'file', data: { uri: 'https://example.com/file.pdf', name: 'file.pdf', mimeType: 'application/pdf' } }])).toThrow('تعذر الوصول');
  });

  it('rejects file types that have no extraction or inline request path', () => {
    expect(() => validateAttachments([
      { type: 'file', data: { uri: 'file:///report.docx', name: 'report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } },
    ])).toThrow('غير مدعوم');
    expect(() => validateAttachments([
      { type: 'file', data: { uri: 'file:///recording.mp3', name: 'recording.mp3', mimeType: 'audio/mpeg' } },
    ])).toThrow('غير مدعوم');
  });

  it('rejects an oversized aggregate and keeps duplicate extracted names ordered', () => {
    const file = (name: string) => ({ type: 'file' as const, data: { uri: `file:///${name}`, name, mimeType: 'text/plain', size: MAX_TOTAL_ATTACHMENT_BYTES / 2 + 1 } });
    expect(() => validateAttachments([file('a.txt'), file('b.txt')])).toThrow('إجمالي أحجام');
    const context = buildAttachmentContext(
      [file('same.txt'), file('same.txt')],
      [{ name: 'same.txt', text: 'first' }, { name: 'same.txt', text: 'second' }],
    );
    expect(context.indexOf('first')).toBeLessThan(context.indexOf('second'));
  });

  it('creates a model-readable attachment context without embedding file bytes', () => {
    const context = buildAttachmentContext([{ type: 'file', data: { uri: 'file:///notes.txt', name: 'notes.txt', mimeType: 'text/plain', size: 2048 } }]);
    expect(context).toContain('notes.txt');
    expect(context).toContain('2.0 KB');
    expect(context).not.toContain('file:///');
  });

  it('formats gigabyte-sized attachments', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.00 GB');
  });
});

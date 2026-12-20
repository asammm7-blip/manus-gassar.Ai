import { describe, expect, it, vi } from 'vitest';
const fileSystem = vi.hoisted(() => ({ getInfoAsync: vi.fn(), readAsStringAsync: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({
  EncodingType: { Base64: 'base64' },
  getInfoAsync: fileSystem.getInfoAsync,
  readAsStringAsync: fileSystem.readAsStringAsync,
}));
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_INLINE_ATTACHMENT_BYTES,
  MAX_TOTAL_ATTACHMENT_BYTES,
  buildAttachmentContext,
  extractTextAttachments,
  formatBytes,
  normalizeAttachment,
  prepareInlineAttachments,
  splitExtractedText,
  validateAttachments,
} from '../lib/attachment-service';

describe('attachment-service', () => {
  it('normalizes MIME type from a document extension', () => {
    const attachment = normalizeAttachment({ type: 'file', data: { uri: 'file:///report.pdf', name: 'report.pdf' } });
    expect(attachment.data.mimeType).toBe('application/pdf');
  });

  it('normalizes Expo ImagePicker fileName and fileSize aliases', () => {
    const attachment = normalizeAttachment({
      type: 'image',
      data: { uri: 'file:///picked-image', fileName: 'portrait.JPG', fileSize: 1234, mimeType: 'application/octet-stream' },
    });

    expect(attachment.name).toBe('portrait.JPG');
    expect(attachment.data.name).toBe('portrait.JPG');
    expect(attachment.data.size).toBe(1234);
    expect(attachment.data.mimeType).toBe('image/jpeg');
  });

  it('prefers canonical attachment name and size over picker aliases', () => {
    const attachment = normalizeAttachment({
      type: 'image',
      name: 'canonical.png',
      data: { uri: 'file:///picked-image', name: 'data-name.png', fileName: 'picker.png', size: 3, fileSize: 9, mimeType: 'image/png' },
    });

    expect(attachment.name).toBe('canonical.png');
    expect(attachment.data.size).toBe(3);
  });

  it('applies attachment size limits to Expo ImagePicker fileSize metadata', () => {
    expect(() => validateAttachments([{
      type: 'image',
      data: { uri: 'file:///oversized-image.png', fileName: 'oversized-image.png', fileSize: MAX_ATTACHMENT_BYTES + 1, mimeType: 'image/png' },
    }])).toThrow('512 MB');
  });

  it('accepts supported documents and links', () => {
    expect(validateAttachments([
      { type: 'file', data: { uri: 'file:///report.pdf', name: 'report.pdf', size: 1024 } },
      { type: 'link', data: { url: 'https://example.com' } },
    ])).toHaveLength(2);
  });

  it('rejects more than the schema-supported attachment count before processing', () => {
    const attachments = Array.from({ length: MAX_ATTACHMENTS_PER_MESSAGE + 1 }, (_, index) => ({
      type: 'file' as const,
      data: { uri: `file:///file-${index}.txt`, name: `file-${index}.txt`, mimeType: 'text/plain', size: 1 },
    }));
    expect(() => validateAttachments(attachments)).toThrow('الحد الأقصى للمرفقات');
  });

  it('rejects oversized files and invalid links', () => {
    expect(() => validateAttachments([
      { type: 'file', data: { uri: 'file:///huge.bin', name: 'huge.bin', mimeType: 'application/pdf', size: MAX_ATTACHMENT_BYTES + 1 } },
    ])).toThrow('512 MB');
    expect(() => validateAttachments([{ type: 'link', data: { url: 'javascript:alert(1)' } }])).toThrow('الرابط غير صالح');
    expect(() => validateAttachments([{ type: 'file', data: { uri: 'https://example.com/file.pdf', name: 'file.pdf', mimeType: 'application/pdf' } }])).toThrow('تعذر الوصول');
  });

  it('accepts Office documents, audio, and video metadata for capability-aware handling', () => {
    expect(validateAttachments([
      { type: 'file', data: { uri: 'file:///report.docx', name: 'report.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } },
    ])).toHaveLength(1);
    expect(validateAttachments([
      { type: 'file', data: { uri: 'file:///recording.mp3', name: 'recording.mp3', mimeType: 'audio/mpeg' } },
    ])).toHaveLength(1);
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

  it('keeps the extraction truncation warning visible even when retrieval omits the final chunk', () => {
    const attachment = {
      type: 'file' as const,
      name: 'long-report.txt',
      data: { uri: 'file:///long-report.txt', name: 'long-report.txt', mimeType: 'text/plain' },
    };
    const extracted = `سياسة الاسترجاع والاسترداد. ${'تفاصيل عامة عن المستند. '.repeat(1200)}\n\n[تم اقتطاع النص المستخرج عند الحد المحلي 240000 حرف.]`;
    const context = buildAttachmentContext([attachment], [{ name: 'long-report.txt', text: extracted }], 'سياسة الاسترجاع');

    expect(context).toContain('النص المستخرج من هذا المستند اقتُطع عند الحد المحلي');
    expect(context).toContain('مقاطع مسترجعة بتطابق لفظي (BM25)');
    expect(context).not.toContain('[تم اقتطاع النص المستخرج عند الحد المحلي 240000 حرف.]');
  });

  it('labels zero-score broad-query chunks as a sample rather than relevant matches', () => {
    const attachment = {
      type: 'file' as const,
      name: 'guide.txt',
      data: { uri: 'file:///guide.txt', name: 'guide.txt', mimeType: 'text/plain' },
    };
    const context = buildAttachmentContext(
      [attachment],
      [{ name: 'guide.txt', text: 'دليل الاستخدام وإعداد الحساب.' }],
      'لخص هذا الملف',
    );

    expect(context).toContain('عينة أولية احتياطية');
    expect(context).not.toContain('مقاطع مسترجعة بتطابق لفظي');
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

  it('splits large Arabic text at paragraph or word boundaries without dropping content', () => {
    const first = 'فقرة عربية أولى '.repeat(80);
    const second = 'فقرة عربية ثانية '.repeat(80);
    const source = `${first}\n\n${second}`;
    const chunks = splitExtractedText(source, 256);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toContain('فقرة عربية أولى');
    expect(chunks.join(' ')).toContain('فقرة عربية ثانية');
    expect(chunks.every(chunk => chunk.length <= 256)).toBe(true);
  });

  it('reports inline read failures with the attachment filename', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 12 });
    fileSystem.readAsStringAsync.mockReset().mockRejectedValue(new Error('permission denied'));
    const progress: Array<{ stage: string; name: string }> = [];
    await expect(prepareInlineAttachments([{
      type: 'image', name: 'private-image.png',
      data: { uri: 'content://provider/private-image', mimeType: 'image/png', size: 12 },
    }], event => progress.push(event))).rejects.toThrow('تعذرت قراءة المرفق «private-image.png»: permission denied');
    expect(progress.at(-1)).toMatchObject({ stage: 'skipped', name: 'private-image.png' });
  });

  it('checks the actual file size before reading an inline attachment', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: MAX_INLINE_ATTACHMENT_BYTES + 1 });
    fileSystem.readAsStringAsync.mockReset();
    const prepared = await prepareInlineAttachments([{
      type: 'image', data: { uri: 'file:///large.png', mimeType: 'image/png', size: 1 },
    }]);
    expect(prepared).toEqual([]);
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('rejects an inline attachment aggregate before reading the file that crosses the budget', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 17 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue('aW1hZ2U=');
    const attachments = Array.from({ length: 4 }, (_, index) => ({
      type: 'image' as const,
      data: { uri: `file:///image-${index}.png`, name: `image-${index}.png`, mimeType: 'image/png' },
    }));

    await expect(prepareInlineAttachments(attachments)).rejects.toThrow('إجمالي أحجام المرفقات الفعلية');
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(3);
  });

  it('skips files with unknown size rather than loading unbounded Base64', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true });
    fileSystem.readAsStringAsync.mockReset();
    const prepared = await prepareInlineAttachments([{
      type: 'image', data: { uri: 'content://provider/image', mimeType: 'image/png' },
    }]);
    expect(prepared).toEqual([]);
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('does not trust declared size when the selected URI no longer exists', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: false, size: 1 });
    fileSystem.readAsStringAsync.mockReset();
    const prepared = await prepareInlineAttachments([{
      type: 'image', data: { uri: 'content://provider/missing', mimeType: 'image/png', size: 1 },
    }]);
    expect(prepared).toEqual([]);
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reports filename-aware metadata lookup failures instead of silently skipping inline media', async () => {
    fileSystem.getInfoAsync.mockReset().mockRejectedValue(new Error('permission denied'));
    const progress: Array<{ stage: string; name: string }> = [];
    await expect(prepareInlineAttachments([{
      type: 'image', name: 'private-photo.png', data: { uri: 'content://provider/photo', mimeType: 'image/png', size: 10 },
    }], event => progress.push(event))).rejects.toThrow('تعذر فحص المرفق «private-photo.png»: permission denied');
    expect(progress.at(-1)).toMatchObject({ stage: 'skipped', name: 'private-photo.png' });
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reports cancelled progress when cancellation occurs during inline metadata lookup', async () => {
    const controller = new AbortController();
    fileSystem.getInfoAsync.mockReset().mockImplementation(async () => {
      controller.abort();
      throw new Error('permission denied');
    });
    const progress: Array<{ stage: string; name: string }> = [];
    await expect(prepareInlineAttachments([{
      type: 'image', name: 'cancelled-photo.png', data: { uri: 'content://provider/photo', mimeType: 'image/png', size: 10 },
    }], event => progress.push(event), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(progress.at(-1)).toMatchObject({ stage: 'cancelled', name: 'cancelled-photo.png' });
  });

  it('reports cancelled progress when document metadata lookup rejects after abort', async () => {
    const controller = new AbortController();
    fileSystem.getInfoAsync.mockReset().mockImplementation(async () => {
      controller.abort();
      throw new Error('permission denied');
    });
    const progress: Array<{ stage: string; name: string }> = [];
    await expect(extractTextAttachments([{
      type: 'file', name: 'cancelled-report.pdf', data: { uri: 'content://provider/report', mimeType: 'application/pdf', size: 10 },
    }], event => progress.push(event), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(progress.at(-1)).toMatchObject({ stage: 'cancelled', name: 'cancelled-report.pdf' });
  });

  it('preserves cancellation when inline metadata lookup rejects after abort', async () => {
    const controller = new AbortController();
    fileSystem.getInfoAsync.mockReset().mockImplementation(async () => {
      controller.abort();
      throw new Error('permission denied');
    });
    await expect(prepareInlineAttachments([{
      type: 'image', name: 'cancelled-photo.png', data: { uri: 'content://provider/photo', mimeType: 'image/png', size: 10 },
    }], undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('stops inline attachment preparation when the request is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    fileSystem.readAsStringAsync.mockReset();
    await expect(prepareInlineAttachments([{
      type: 'image', data: { uri: 'file:///image.png', mimeType: 'image/png', size: 1 },
    }], undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('checks cancellation after an in-flight file read before continuing', async () => {
    const controller = new AbortController();
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 10 });
    fileSystem.readAsStringAsync.mockReset().mockImplementation(async () => {
      controller.abort();
      return 'ZmFrZQ==';
    });
    await expect(prepareInlineAttachments([{
      type: 'image', data: { uri: 'file:///image.png', mimeType: 'image/png', size: 10 },
    }], undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reports a document URI that exceeds the extraction limit by filename before reading', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: MAX_INLINE_ATTACHMENT_BYTES + 1 });
    fileSystem.readAsStringAsync.mockReset();
    await expect(extractTextAttachments([{
      type: 'file', data: { uri: 'content://provider/large.pdf', name: 'large.pdf', mimeType: 'application/pdf', size: 1 },
    }])).rejects.toThrow('المستند «large.pdf» يتجاوز حد الاستخراج المحلي');
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reports a missing document URI instead of silently skipping the attachment', async () => {
    const progress: Array<{ stage: string; name: string }> = [];
    await expect(extractTextAttachments([{
      type: 'file', data: { name: 'missing-report.pdf', mimeType: 'application/pdf', size: 10 },
    }], event => progress.push(event))).rejects.toThrow('تعذر الوصول إلى المستند «missing-report.pdf»');
    expect(progress.at(-1)).toMatchObject({ stage: 'skipped', name: 'missing-report.pdf' });
  });

  it('reports an oversized document by filename before reading its contents', async () => {
    fileSystem.readAsStringAsync.mockReset();
    await expect(extractTextAttachments([{
      type: 'file', data: { uri: 'file:///oversized.pdf', name: 'oversized.pdf', mimeType: 'application/pdf', size: MAX_INLINE_ATTACHMENT_BYTES + 1 },
    }])).rejects.toThrow('المستند «oversized.pdf» يتجاوز حد الاستخراج المحلي');
    expect(fileSystem.readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reports document read failures with the affected filename', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 12 });
    fileSystem.readAsStringAsync.mockReset().mockRejectedValue(new Error('permission denied'));
    await expect(extractTextAttachments([{
      type: 'file', data: { uri: 'content://provider/private.txt', name: 'private.txt', mimeType: 'text/plain', size: 12 },
    }])).rejects.toThrow('تعذرت قراءة المستند «private.txt»: permission denied');
  });


  it('reports one-based consistent progress while extracting multiple documents', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 4 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('text').toString('base64'));
    const progress: Array<{ current: number; total: number; stage: string }> = [];
    const attachments = ['first.txt', 'second.txt'].map((name) => ({
      type: 'file' as const,
      data: { uri: `file:///${name}`, name, mimeType: 'text/plain' },
    }));

    await extractTextAttachments(attachments, (event) => progress.push(event));

    expect(progress.filter((event) => event.stage === 'reading').map(({ current, total }) => [current, total]))
      .toEqual([[1, 2], [2, 2]]);
    expect(progress.filter((event) => event.stage === 'ready').map(({ current, total }) => [current, total]))
      .toEqual([[1, 2], [2, 2]]);
  });

  it('rejects documents whose verified aggregate size exceeds the total budget before reading the crossing file', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 17 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));
    const attachments = Array.from({ length: 4 }, (_, index) => ({
      type: 'file' as const,
      data: { uri: `file:///document-${index}.txt`, name: `document-${index}.txt`, mimeType: 'text/plain' },
    }));

    await expect(extractTextAttachments(attachments)).rejects.toThrow('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB)');
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(3);
  });

  it('allows document extraction when verified aggregate size exactly matches the total budget', async () => {
    fileSystem.getInfoAsync.mockReset().mockResolvedValue({ exists: true, size: 16 * 1024 * 1024 });
    fileSystem.readAsStringAsync.mockReset().mockResolvedValue(Buffer.from('نص').toString('base64'));
    const attachments = Array.from({ length: 4 }, (_, index) => ({
      type: 'file' as const,
      data: { uri: `file:///document-${index}.txt`, name: `document-${index}.txt`, mimeType: 'text/plain' },
    }));

    await expect(extractTextAttachments(attachments)).resolves.toHaveLength(4);
    expect(fileSystem.readAsStringAsync).toHaveBeenCalledTimes(4);
  });
});

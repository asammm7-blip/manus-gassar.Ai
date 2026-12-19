import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { strToU8, zipSync, zlibSync } from 'fflate';
import { extractDocumentText, isDocumentExtractableMime, MAX_DOCUMENT_INPUT_BYTES, MAX_DOCUMENT_EXPANDED_BYTES } from '../lib/document-extractor';

describe('document-extractor', () => {
  it('rejects a non-PDF payload even when the MIME type and extension claim PDF', async () => {
    const base64 = Buffer.from('This is not a PDF document', 'utf8').toString('base64');
    await expect(extractDocumentText({ name: 'fake.pdf', mimeType: 'application/pdf', base64 }))
      .rejects.toThrow('محتوى الملف لا يطابق PDF');
  });

  it('rejects binary bytes mislabeled as UTF-8 text', async () => {
    const base64 = Buffer.from([0x41, 0x00, 0x42, 0x43]).toString('base64');
    await expect(extractDocumentText({ name: 'fake.txt', mimeType: 'text/plain', base64 }))
      .rejects.toThrow('محتوى الملف ثنائي');
  });

  it('rejects malformed UTF-8 rather than silently replacing invalid bytes', async () => {
    const base64 = Buffer.from([0xc3, 0x28]).toString('base64');
    await expect(extractDocumentText({ name: 'broken.txt', mimeType: 'text/plain', base64 }))
      .rejects.toThrow('ترميز المستند النصي غير صالح');
  });

  it('extracts UTF-8 text while removing a BOM', async () => {
    const base64 = Buffer.from('\uFEFFسؤال محلي\nالسطر الثاني', 'utf8').toString('base64');
    await expect(extractDocumentText({ name: 'notes.txt', mimeType: 'text/plain', base64 })).resolves.toContain('سؤال محلي');
  });

  it('marks extracted text that exceeds the local character limit', async () => {
    const text = 'أ'.repeat(240_001);
    const base64 = Buffer.from(text, 'utf8').toString('base64');
    const extracted = await extractDocumentText({ name: 'long.txt', mimeType: 'text/plain', base64 });
    expect(extracted).toContain('أ'.repeat(100));
    expect(extracted).toContain('تم اقتطاع النص المستخرج');
    expect(extracted.length).toBeLessThanOrEqual(240_000);
  });

  it('does not mark text that exactly fits the local character limit', async () => {
    const text = 'ب'.repeat(240_000);
    const base64 = Buffer.from(text, 'utf8').toString('base64');
    const extracted = await extractDocumentText({ name: 'boundary.txt', mimeType: 'text/plain', base64 });
    expect(extracted).toHaveLength(240_000);
    expect(extracted).not.toContain('تم اقتطاع النص المستخرج');
  });

  it('extracts Arabic UTF-16BE hex text from a PDF content stream', async () => {
    const phrase = 'مرحبا بالعالم';
    const hex = `FEFF${Array.from(phrase, character => character.charCodeAt(0).toString(16).padStart(4, '0')).join('')}`;
    const pdf = `%PDF-1.4\n1 0 obj\n<< /Length 80 >>\nstream\nBT\n/F1 12 Tf\n<${hex}> Tj\nET\nendstream\nendobj\n%%EOF`;
    const base64 = Buffer.from(pdf, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'arabic.pdf', mimeType: 'application/pdf', base64 })).resolves.toContain(phrase);
  });

  it('detects Arabic UTF-16BE and UTF-16LE PDF hex strings without a BOM', async () => {
    const phrase = 'نص عربي دقيق';
    const be = Array.from(phrase, character => character.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    const le = Array.from(phrase, character => { const code = character.charCodeAt(0); return `${(code & 0xff).toString(16).padStart(2, '0')}${(code >> 8).toString(16).padStart(2, '0')}`; }).join('');
    const makePdf = (hex: string) => Buffer.from(`%PDF-1.4\nstream\nBT\n<${hex}> Tj\nET\nendstream\n%%EOF`, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'arabic-be.pdf', mimeType: 'application/pdf', base64: makePdf(be) })).resolves.toContain(phrase);
    await expect(extractDocumentText({ name: 'arabic-le.pdf', mimeType: 'application/pdf', base64: makePdf(le) })).resolves.toContain(phrase);
  });

  it('uses PDF ToUnicode bfchar and bfrange maps for Arabic CID glyphs', async () => {
    const pdf = `%PDF-1.4
1 0 obj
<< /Length 180 >>
stream
begincmap
1 begincodespacerange
<0001> <0003>
endcodespacerange
1 beginbfchar
<0001> <0645>
endbfchar
1 beginbfrange
<0002> <0003> <0631>
endbfrange
endcmap
endstream
endobj
2 0 obj
<< /Length 38 >>
stream
BT
<000100020003> Tj
ET
endstream
endobj
%%EOF`;
    const base64 = Buffer.from(pdf, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'arabic-cmap.pdf', mimeType: 'application/pdf', base64 })).resolves.toContain('مرز');
  });

  it('bounds malicious PDF ToUnicode ranges before expanding glyph maps', async () => {
    const pdf = `%PDF-1.4
1 0 obj
<< >>
stream
begincmap
1 beginbfrange
<00000000> <ffffffff> <00000000>
endbfrange
endcmap
endstream
endobj
2 0 obj
<< >>
stream
BT
<00000001> Tj
ET
endstream
endobj
%%EOF`;
    const base64 = Buffer.from(pdf, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'cmap-range.pdf', mimeType: 'application/pdf', base64 })).resolves.toContain('نص PDF المستخرج');
  });

  it('identifies scanned PDFs separately from encrypted PDFs when no text layer exists', async () => {
    const scanned = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\n%%EOF', 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'scan.pdf', mimeType: 'application/pdf', base64: scanned }))
      .rejects.toThrow('قد يكون الملف صورة ممسوحة ضوئياً ويحتاج OCR');

    const encrypted = Buffer.from('%PDF-1.4\n/Encrypt 4 0 R\n%%EOF', 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'locked.pdf', mimeType: 'application/pdf', base64: encrypted }))
      .rejects.toThrow('ملف PDF مشفر');
  });

  it('extracts text from a PDF content stream without a native PDF runtime', async () => {
    const pdf = '%PDF-1.4\n1 0 obj\n<< /Length 47 >>\nstream\nBT\n/F1 12 Tf\n(Local PDF text) Tj\nET\nendstream\nendobj\n%%EOF';
    const base64 = Buffer.from(pdf, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'report.pdf', mimeType: 'application/pdf', base64 })).resolves.toContain('Local PDF text');
  });

  it('rejects PDF streams whose combined decompressed size exceeds the aggregate safety budget', async () => {
    const payload = zlibSync(new Uint8Array(33 * 1024 * 1024).fill(65));
    const prefix = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'binary');
    const middle = Buffer.from('\nendstream\nendobj\n2 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'binary');
    const suffix = Buffer.from('\nendstream\nendobj\n%%EOF', 'binary');
    const base64 = Buffer.concat([prefix, payload, middle, payload, suffix]).toString('base64');
    await expect(extractDocumentText({ name: 'expanded.pdf', mimeType: 'application/pdf', base64 }))
      .rejects.toThrow('مجموع تدفقات PDF بعد فك الضغط يتجاوز الحد الآمن 64 MB');
  });

  it('extracts workbook sheets as deterministic tabular text', async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['المنتج', 'الكمية'],
      ['نموذج Vision', 4],
    ]), 'المخزون');
    const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
    const text = await extractDocumentText({ name: 'inventory.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base64 });
    expect(text).toContain('## ورقة: المخزون');
    expect(text).toContain('نموذج Vision\t4');
  });

  it('extracts Arabic text from DOCX XML parts locally', async () => {
    const base64 = Buffer.from(zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>مرحبا من Word</w:t></w:r></w:p><w:p><w:r><w:t>سطر ثان</w:t></w:r></w:p></w:body></w:document>'),
    })).toString('base64');
    const text = await extractDocumentText({ name: 'note.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', base64 });
    expect(text).toContain('مرحبا من Word');
    expect(text).toContain('سطر ثان');
  });

  it('extracts ordered slide text from PPTX XML locally', async () => {
    const base64 = Buffer.from(zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'ppt/slides/slide2.xml': strToU8('<p:sld><a:p><a:r><a:t>الشريحة الثانية</a:t></a:r></a:p></p:sld>'),
      'ppt/slides/slide1.xml': strToU8('<p:sld><a:p><a:r><a:t>الشريحة الأولى</a:t></a:r></a:p></p:sld>'),
    })).toString('base64');
    const text = await extractDocumentText({ name: 'deck.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', base64 });
    expect(text.indexOf('الشريحة الأولى')).toBeLessThan(text.indexOf('الشريحة الثانية'));
  });

  it('recognizes document types by MIME and extension', () => {
    expect(isDocumentExtractableMime('application/pdf', 'report.pdf')).toBe(true);
    expect(isDocumentExtractableMime('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'note.docx')).toBe(true);
    expect(isDocumentExtractableMime('application/vnd.openxmlformats-officedocument.presentationml.presentation', 'deck.pptx')).toBe(true);
    expect(isDocumentExtractableMime('application/octet-stream', 'table.xlsx')).toBe(true);
    expect(isDocumentExtractableMime('application/octet-stream', 'unknown.bin')).toBe(false);
  });

  it('rejects oversized encoded input before decoding it', async () => {
    const encodedLength = Math.ceil(MAX_DOCUMENT_INPUT_BYTES * 4 / 3) + 1025;
    await expect(extractDocumentText({ name: 'large.txt', mimeType: 'text/plain', base64: 'A'.repeat(encodedLength) }))
      .rejects.toThrow('20 MB');
  });

  it('rejects an Office ZIP whose central directory advertises unsafe expansion', async () => {
    const archive = zipSync({ 'word/document.xml': strToU8('<w:document/>') });
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    let centralDirectory = -1;
    for (let offset = 0; offset <= archive.length - 4; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014b50) { centralDirectory = offset; break; }
    }
    expect(centralDirectory).toBeGreaterThanOrEqual(0);
    view.setUint32(centralDirectory + 24, MAX_DOCUMENT_EXPANDED_BYTES + 1, true);
    const base64 = Buffer.from(archive).toString('base64');
    await expect(extractDocumentText({ name: 'bomb.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', base64 }))
      .rejects.toThrow('64 MB');
  });
  it('rejects an XLSX archive whose central directory advertises unsafe expansion before parsing', async () => {
    const archive = zipSync({ 'xl/workbook.xml': strToU8('<workbook/>') });
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    let centralDirectory = -1;
    for (let offset = 0; offset <= archive.length - 4; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014b50) { centralDirectory = offset; break; }
    }
    expect(centralDirectory).toBeGreaterThanOrEqual(0);
    view.setUint32(centralDirectory + 24, MAX_DOCUMENT_EXPANDED_BYTES + 1, true);
    const base64 = Buffer.from(archive).toString('base64');
    await expect(extractDocumentText({
      name: 'oversized.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      base64,
    })).rejects.toThrow('حد التوسّع الآمن 64 MB');
  });

  it('rejects a non-ZIP payload declared as XLSX', async () => {
    const base64 = Buffer.from('not an xlsx archive').toString('base64');
    await expect(extractDocumentText({
      name: 'broken.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      base64,
    })).rejects.toThrow('ملف XLSX ليس أرشيفاً صالحاً');
  });

});

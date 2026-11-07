import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { extractDocumentText, isDocumentExtractableMime } from '../lib/document-extractor';

describe('document-extractor', () => {
  it('extracts UTF-8 text while removing a BOM', async () => {
    const base64 = Buffer.from('\uFEFFسؤال محلي\nالسطر الثاني', 'utf8').toString('base64');
    await expect(extractDocumentText({ name: 'notes.txt', mimeType: 'text/plain', base64 })).resolves.toContain('سؤال محلي');
  });

  it('extracts text from a PDF content stream without a native PDF runtime', async () => {
    const pdf = '%PDF-1.4\n1 0 obj\n<< /Length 47 >>\nstream\nBT\n/F1 12 Tf\n(Local PDF text) Tj\nET\nendstream\nendobj\n%%EOF';
    const base64 = Buffer.from(pdf, 'binary').toString('base64');
    await expect(extractDocumentText({ name: 'report.pdf', mimeType: 'application/pdf', base64 })).resolves.toContain('Local PDF text');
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

  it('recognizes document types by MIME and extension', () => {
    expect(isDocumentExtractableMime('application/pdf', 'report.pdf')).toBe(true);
    expect(isDocumentExtractableMime('application/octet-stream', 'table.xlsx')).toBe(true);
    expect(isDocumentExtractableMime('application/octet-stream', 'unknown.bin')).toBe(false);
  });
});

export type SupportedDocumentMime =
  | 'application/pdf'
  | 'text/plain'
  | 'text/csv'
  | 'text/markdown'
  | 'application/json'
  | 'application/xml'
  | 'application/vnd.ms-excel'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAX_EXTRACTED_CHARS = 240_000;

function base64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/^data:[^,]+,/, '').replace(/\s/g, '');
  const decode = typeof globalThis.atob === 'function'
    ? globalThis.atob(normalized)
    : Buffer.from(normalized, 'base64').toString('binary');
  const bytes = new Uint8Array(decode.length);
  for (let i = 0; i < decode.length; i += 1) bytes[i] = decode.charCodeAt(i) & 0xff;
  return bytes;
}

function decodeUtf8(base64: string): string {
  const bytes = base64ToBytes(base64);
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return Array.from(bytes, (byte) => String.fromCharCode(byte)).join('').replace(/^\uFEFF/, '');
  }
}

function cleanText(value: string): string {
  return value
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, MAX_EXTRACTED_CHARS);
}

async function extractSpreadsheet(base64: string): Promise<string> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(base64, { type: 'base64', cellDates: true, dense: true });
  const sections = workbook.SheetNames.map((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }) as unknown[][];
    const body = rows
      .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
      .map((row) => row.map((cell) => String(cell ?? '').replace(/\t/g, ' ').replace(/\n/g, ' ')).join('\t'))
      .join('\n');
    return `## ورقة: ${sheetName}\n${body}`;
  });
  return cleanText(sections.join('\n\n'));
}

async function extractPdf(base64: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: base64ToBytes(base64),
    useWorkerFetch: false,
    isEvalSupported: false,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  const document = await loadingTask.promise;
  const pages: string[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .filter(Boolean)
        .join(' ');
      if (text.trim()) pages.push(`## صفحة ${pageNumber}\n${text}`);
      page.cleanup();
    }
  } finally {
    document.cleanup();
    await loadingTask.destroy();
  }
  return cleanText(pages.join('\n\n'));
}

export async function extractDocumentText(input: { name: string; mimeType: string; base64: string }): Promise<string> {
  const mime = input.mimeType.toLowerCase();
  if (mime === 'application/pdf' || /\.pdf$/i.test(input.name)) return extractPdf(input.base64);
  if (mime === 'application/vnd.ms-excel' || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || /\.(xls|xlsx)$/i.test(input.name)) {
    return extractSpreadsheet(input.base64);
  }
  if (mime.startsWith('text/') || ['application/json', 'application/xml', 'application/rtf'].includes(mime)) {
    return cleanText(decodeUtf8(input.base64));
  }
  throw new Error(`لا يوجد مستخرج محلي لنوع الملف ${input.mimeType}.`);
}

export function isDocumentExtractableMime(mimeType: string, name = ''): boolean {
  const mime = mimeType.toLowerCase();
  return mime === 'application/pdf'
    || mime === 'application/vnd.ms-excel'
    || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    || mime.startsWith('text/')
    || ['application/json', 'application/xml', 'application/rtf'].includes(mime)
    || /\.(pdf|xls|xlsx|txt|csv|md|json|xml|rtf)$/i.test(name);
}

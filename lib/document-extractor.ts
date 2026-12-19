import { Inflate } from 'pako';
import { strFromU8, unzipSync } from 'fflate';

export type SupportedDocumentMime =
  | 'application/pdf'
  | 'text/plain'
  | 'text/csv'
  | 'text/markdown'
  | 'application/json'
  | 'application/xml'
  | 'application/vnd.ms-excel'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const MAX_EXTRACTED_CHARS = 240_000;
const EXTRACTION_TRUNCATION_NOTICE = '\n\n[تم اقتطاع النص المستخرج عند الحد المحلي 240000 حرف.]';
export const MAX_DOCUMENT_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_DOCUMENT_EXPANDED_BYTES = 64 * 1024 * 1024;
const MAX_PDF_CMAP_ENTRIES = 100_000;

function inflateBounded(bytes: Uint8Array, maxOutputBytes = MAX_DOCUMENT_EXPANDED_BYTES): Uint8Array {
  const inflater = new Inflate({ chunkSize: 64 * 1024 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  let exceeded = false;
  inflater.onData = (chunk) => {
    total += chunk.byteLength;
    if (total > maxOutputBytes) {
      exceeded = true;
      throw new Error('المحتوى بعد فك الضغط يتجاوز الحد الآمن 64 MB.');
    }
    chunks.push(chunk);
  };
  try {
    inflater.push(bytes, true);
  } catch (error) {
    if (exceeded) throw new Error('المحتوى بعد فك الضغط يتجاوز الحد الآمن 64 MB.');
    throw error;
  }
  if (exceeded) throw new Error('المحتوى بعد فك الضغط يتجاوز الحد الآمن 64 MB.');
  if (inflater.err) throw new Error(inflater.msg || 'تعذر فك ضغط المستند.');
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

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
  if (bytes.some((byte) => byte === 0 || (byte < 0x20 && ![0x09, 0x0a, 0x0c, 0x0d].includes(byte)))) {
    throw new Error('محتوى الملف ثنائي أو يحتوي محارف تحكم غير مسموحة؛ لا يمكن التعامل معه كمستند نصي.');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    throw new Error('ترميز المستند النصي غير صالح أو غير مدعوم؛ احفظه بترميز UTF-8 ثم أعد إرفاقه.');
  }
}

function decodeLatin1(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
}

function decodePdfTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const codepoints: string[] = [];
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      codepoints.push(String.fromCharCode((bytes[index] << 8) | bytes[index + 1]));
    }
    return codepoints.join('');
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const codepoints: string[] = [];
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      codepoints.push(String.fromCharCode(bytes[index] | (bytes[index + 1] << 8)));
    }
    return codepoints.join('');
  }
  if (bytes.length >= 4 && bytes.length % 2 === 0) {
    const arabicBe = Array.from({ length: bytes.length / 2 }, (_, index) => (bytes[index * 2] << 8) | bytes[index * 2 + 1]);
    const arabicLe = Array.from({ length: bytes.length / 2 }, (_, index) => bytes[index * 2] | (bytes[index * 2 + 1] << 8));
    const isArabicCodePoint = (code: number) => (code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f) || (code >= 0x08a0 && code <= 0x08ff);
    const beArabicCount = arabicBe.filter(isArabicCodePoint).length;
    const leArabicCount = arabicLe.filter(isArabicCodePoint).length;
    if (beArabicCount >= 2 && beArabicCount * 2 >= arabicBe.length) return String.fromCharCode(...arabicBe);
    if (leArabicCount >= 2 && leArabicCount * 2 >= arabicLe.length) return String.fromCharCode(...arabicLe);
  }
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/[\u0600-\u06ff]/.test(utf8) || /[\u0080-\uffff]/.test(utf8)) return utf8;
  } catch { /* PDF strings are frequently not valid UTF-8. */ }
  return decodeLatin1(bytes);
}

type PdfUnicodeMap = { values: Map<number, string>; widths: Set<number> };

function emptyPdfUnicodeMap(): PdfUnicodeMap {
  return { values: new Map(), widths: new Set() };
}

function hexToBytes(hex: string): Uint8Array {
  const normalized = hex.replace(/\s/g, '');
  return Uint8Array.from(normalized.match(/.{1,2}/g) ?? [], value => Number.parseInt(value, 16));
}

function decodeMappedDestination(hex: string): string {
  const bytes = hexToBytes(hex);
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    const codepoints = Array.from({ length: bytes.length / 2 }, (_, index) => (bytes[index * 2] << 8) | bytes[index * 2 + 1]);
    if (codepoints.some(code => (code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f) || (code >= 0x08a0 && code <= 0x08ff))) {
      return String.fromCharCode(...codepoints);
    }
  }
  return decodePdfTextBytes(bytes);
}

function parsePdfToUnicodeMap(source: string): PdfUnicodeMap {
  const map: PdfUnicodeMap = { values: new Map(), widths: new Set() };
  const cmapBlocks = [...source.matchAll(/begincmap([\s\S]*?)endcmap/gi)].map(match => match[1]);
  const blocks = cmapBlocks.length ? cmapBlocks : [source];
  for (const block of blocks) {
    for (const section of block.matchAll(/beginbfchar([\s\S]*?)endbfchar/gi)) {
      for (const pair of section[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
        if (map.values.size >= MAX_PDF_CMAP_ENTRIES) return map;
        map.widths.add(Math.max(1, Math.ceil(pair[1].length / 2)));
        map.values.set(Number.parseInt(pair[1], 16), decodeMappedDestination(pair[2]));
      }
    }
    for (const section of block.matchAll(/beginbfrange([\s\S]*?)endbfrange/gi)) {
      const body = section[1];
      for (const range of body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
        const start = Number.parseInt(range[1], 16);
        const end = Number.parseInt(range[2], 16);
        const destination = Number.parseInt(range[3], 16);
        const remaining = MAX_PDF_CMAP_ENTRIES - map.values.size;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || end - start + 1 > remaining) return map;
        map.widths.add(Math.max(1, Math.ceil(range[1].length / 2)));
        for (let code = start; code <= end; code += 1) {
          map.values.set(code, decodeMappedDestination((destination + code - start).toString(16).padStart(range[3].length, '0')));
        }
      }
      for (const range of body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*\[([\s\S]*?)\]/gi)) {
        const start = Number.parseInt(range[1], 16);
        const end = Number.parseInt(range[2], 16);
        const destinations = [...range[3].matchAll(/<([0-9a-f]+)>/gi)].map(match => match[1]);
        const count = Math.min(end - start + 1, destinations.length, MAX_PDF_CMAP_ENTRIES - map.values.size);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start || count <= 0) return map;
        map.widths.add(Math.max(1, Math.ceil(range[1].length / 2)));
        for (let index = 0; index < count; index += 1) {
          map.values.set(start + index, decodeMappedDestination(destinations[index]));
        }
        if (count < Math.min(end - start + 1, destinations.length)) return map;
      }
    }
  }
  return map;
}

function decodePdfMappedHex(hex: string, map: PdfUnicodeMap): string {
  const normalized = hex.replace(/\s/g, '');
  if (!map.values.size) return decodePdfTextBytes(hexToBytes(normalized));
  const codeLengths = [...map.widths].sort((a, b) => b - a);
  const output: string[] = [];
  for (let offset = 0; offset < normalized.length;) {
    let matched = false;
    for (const byteLength of codeLengths) {
      const token = normalized.slice(offset, offset + byteLength * 2);
      if (token.length !== byteLength * 2) continue;
      const code = Number.parseInt(token, 16);
      const mapped = map.values.get(code);
      if (mapped === undefined) continue;
      output.push(mapped);
      offset += byteLength * 2;
      matched = true;
      break;
    }
    if (!matched) {
      output.push(decodePdfTextBytes(hexToBytes(normalized.slice(offset, offset + 2))));
      offset += 2;
    }
  }
  return output.join('');
}

function normalizeExtractedText(value: string): string {
  // NFC preserves Arabic letters while making composed diacritics consistent across providers.
  return value.normalize('NFC');
}

function cleanText(value: string): string {
  const normalized = normalizeExtractedText(value)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
  if (normalized.length <= MAX_EXTRACTED_CHARS) return normalized;
  const contentLimit = MAX_EXTRACTED_CHARS - EXTRACTION_TRUNCATION_NOTICE.length;
  return `${normalized.slice(0, contentLimit).trimEnd()}${EXTRACTION_TRUNCATION_NOTICE}`;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&amp;/g, '&');
}

function xmlText(xml: string, textTag: 'w:t' | 'a:t'): string {
  const tag = textTag.replace(':', '\\:');
  const textPattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const paragraphs = xml
    .split(/<(?:(?:w|a):p)(?:\s[^>]*)?>/i)
    .slice(1)
    .map((paragraph) => [...paragraph.matchAll(textPattern)]
      .map((match) => decodeXmlEntities(match[1]))
      .join(''))
    .filter(Boolean);
  return paragraphs.length ? paragraphs.join('\n') : [...xml.matchAll(textPattern)]
    .map((match) => decodeXmlEntities(match[1]))
    .join(' ');
}

function validateOfficeArchiveExpansion(base64: string): Uint8Array {
  try {
    const bytes = base64ToBytes(base64);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let endOffset = -1;
    for (let offset = bytes.length - 22; offset >= Math.max(0, bytes.length - 65_557); offset -= 1) {
      if (view.getUint32(offset, true) === 0x06054b50) { endOffset = offset; break; }
    }
    if (endOffset < 0) throw new Error('ZIP directory is missing');
    const entryCount = view.getUint16(endOffset + 10, true);
    const directorySize = view.getUint32(endOffset + 12, true);
    let cursor = view.getUint32(endOffset + 16, true);
    const directoryEnd = cursor + directorySize;
    if (entryCount > 1000 || directoryEnd > endOffset || directoryEnd > bytes.length) throw new Error('Invalid ZIP directory');
    let expandedBytes = 0;
    for (let index = 0; index < entryCount; index += 1) {
      if (cursor + 46 > directoryEnd || view.getUint32(cursor, true) !== 0x02014b50) throw new Error('Invalid ZIP entry');
      const uncompressed = view.getUint32(cursor + 24, true);
      const nameLength = view.getUint16(cursor + 28, true);
      const extraLength = view.getUint16(cursor + 30, true);
      const commentLength = view.getUint16(cursor + 32, true);
      if (uncompressed === 0xffffffff) throw new Error('ZIP64 is outside the local document limits');
      expandedBytes += uncompressed;
      if (expandedBytes > MAX_DOCUMENT_EXPANDED_BYTES) throw new Error('Office archive expands beyond the safe limit');
      cursor += 46 + nameLength + extraLength + commentLength;
    }
    if (cursor > directoryEnd) throw new Error('Invalid ZIP entry lengths');
    return bytes;
  } catch {
    throw new Error('تعذر فحص أرشيف Office؛ قد يكون تالفاً أو محمياً، أو يتجاوز حد التوسّع الآمن 64 MB.');
  }
}

function unzipOfficeDocument(base64: string): Record<string, Uint8Array> {
  try {
    return unzipSync(validateOfficeArchiveExpansion(base64));
  } catch {
    throw new Error('تعذر فك ضغط ملف Office؛ قد يكون تالفاً أو محمياً، أو يتجاوز حد التوسّع الآمن 64 MB.');
  }
}

function extractDocx(base64: string): string {
  const files = unzipOfficeDocument(base64);
  const names = Object.keys(files).filter((name) => /^(word\/(?:document|header\d+|footer\d+|footnotes|endnotes|comments)\.xml)$/i.test(name));
  if (!names.length) throw new Error('لم يعثر مستخرج DOCX على ملف document.xml صالح.');
  const sections = names.sort().map((name) => {
    const text = xmlText(strFromU8(files[name]), 'w:t');
    return text ? `## ${name}\n${text}` : '';
  }).filter(Boolean);
  if (!sections.length) throw new Error('لم يعثر مستخرج DOCX على نص قابل للقراءة.');
  return cleanText(sections.join('\n\n'));
}

function extractPptx(base64: string): string {
  const files = unzipOfficeDocument(base64);
  const names = Object.keys(files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name));
  if (!names.length) throw new Error('لم يعثر مستخرج PPTX على شرائح صالحة.');
  const sections = names.sort((a, b) => {
    const first = Number(a.match(/slide(\d+)/i)?.[1] || 0);
    const second = Number(b.match(/slide(\d+)/i)?.[1] || 0);
    return first - second;
  }).map((name, index) => {
    const text = xmlText(strFromU8(files[name]), 'a:t');
    return text ? `## الشريحة ${index + 1}\n${text}` : '';
  }).filter(Boolean);
  if (!sections.length) throw new Error('لم يعثر مستخرج PPTX على نص قابل للقراءة.');
  return cleanText(sections.join('\n\n'));
}

async function extractSpreadsheet(base64: string, input: { name: string; mimeType: string }): Promise<string> {
  const bytes = base64ToBytes(base64);
  const isZipArchive = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const expectsXlsx = input.mimeType.toLowerCase() === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || /\\.xlsx$/i.test(input.name);
  if (expectsXlsx && !isZipArchive) throw new Error('ملف XLSX ليس أرشيفاً صالحاً؛ تعذر التحقق من حد فك الضغط.');
  if (isZipArchive) validateOfficeArchiveExpansion(base64);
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

function readPdfLiteralStrings(source: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] !== '(') continue;
    let depth = 1;
    let value = '';
    for (i += 1; i < source.length && depth > 0; i += 1) {
      const character = source[i];
      if (character === '\\') {
        const next = source[++i];
        const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
        value += escapes[next] ?? next ?? '';
      } else if (character === '(') {
        depth += 1;
        value += character;
      } else if (character === ')') {
        depth -= 1;
        if (depth > 0) value += character;
      } else value += character;
    }
    if (value.trim()) values.push(decodePdfTextBytes(Uint8Array.from(value, character => character.charCodeAt(0) & 0xff)));
  }
  return values;
}

function readPdfHexStrings(source: string, unicodeMap: PdfUnicodeMap = emptyPdfUnicodeMap()): string[] {
  return [...source.matchAll(/<([0-9a-f\s]{4,})>\s*(?:Tj|TJ)/gi)].map((match) => {
    const hex = match[1].replace(/\s/g, '');
    return decodePdfMappedHex(hex, unicodeMap);
  }).filter(Boolean);
}

function ascii85Decode(value: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBufferLike> {
  const source = decodeLatin1(value).replace(/\s/g, '').replace(/^<~/, '').replace(/~>$/, '');
  const output: number[] = [];
  for (let i = 0; i < source.length;) {
    if (source[i] === 'z') { output.push(0, 0, 0, 0); i += 1; continue; }
    const group = source.slice(i, i + 5);
    i += group.length;
    if (group.length < 2) break;
    const padded = group.padEnd(5, 'u');
    let number = 0;
    for (const character of padded) number = number * 85 + character.charCodeAt(0) - 33;
    const bytes = [(number >>> 24) & 0xff, (number >>> 16) & 0xff, (number >>> 8) & 0xff, number & 0xff];
    output.push(...bytes.slice(0, group.length - 1));
  }
  return Uint8Array.from(output);
}

function extractPdfStreamText(stream: Uint8Array<ArrayBufferLike>, compressed: boolean, unicodeMap: PdfUnicodeMap = emptyPdfUnicodeMap()): string {
  try {
      const bytes = compressed ? inflateBounded(stream) : stream;
    const source = decodeLatin1(bytes);
    return [...readPdfLiteralStrings(source), ...readPdfHexStrings(source, unicodeMap)].join(' ');
  } catch {
    return '';
  }
}

function extractPdf(base64: string): string {
  const bytes = base64ToBytes(base64);
  const pdfHeader = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  const headerOffset = bytes.findIndex((_, index) => index <= 1023 && pdfHeader.every((value, offset) => bytes[index + offset] === value));
  if (headerOffset < 0) throw new Error('محتوى الملف لا يطابق PDF؛ تم رفض المستند قبل تحليله.');
  const source = decodeLatin1(bytes);
  const texts: string[] = [];
  const streams: { bytes: Uint8Array<ArrayBufferLike>; compressed: boolean; decoded?: Uint8Array<ArrayBufferLike> }[] = [];
  const unicodeMap = parsePdfToUnicodeMap(source);
  const streamPattern = /stream\r?\n([\s\S]*?)(?:\r?\n)?endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamPattern.exec(source))) {
    const start = match.index;
    const dictionary = source.slice(Math.max(0, start - 1024), start);
    let streamBytes: Uint8Array<ArrayBufferLike> = Uint8Array.from(Array.from(match[1], (character) => character.charCodeAt(0) & 0xff));
    if (/\/ASCII85Decode/.test(dictionary)) streamBytes = ascii85Decode(streamBytes);
    streams.push({ bytes: streamBytes, compressed: /\/FlateDecode/.test(dictionary) });
  }
  let totalExpandedBytes = 0;
  for (const stream of streams) {
    let decoded = stream.bytes;
    try {
      if (stream.compressed) decoded = inflateBounded(stream.bytes, MAX_DOCUMENT_EXPANDED_BYTES - totalExpandedBytes);
    } catch (error) {
      if (error instanceof Error && error.message.includes('64 MB')) {
        if (totalExpandedBytes > 0) throw new Error('مجموع تدفقات PDF بعد فك الضغط يتجاوز الحد الآمن 64 MB.');
        throw error;
      }
      continue; // Ignore non-text or malformed streams, but never suppress a resource-limit failure.
    }
    totalExpandedBytes += decoded.byteLength;
    if (totalExpandedBytes > MAX_DOCUMENT_EXPANDED_BYTES) {
      throw new Error('مجموع تدفقات PDF بعد فك الضغط يتجاوز الحد الآمن 64 MB.');
    }
    stream.decoded = decoded;
    const cmap = parsePdfToUnicodeMap(decodeLatin1(decoded));
    for (const [code, value] of cmap.values) unicodeMap.values.set(code, value);
    for (const width of cmap.widths) unicodeMap.widths.add(width);
  }
  for (const stream of streams) {
    if (!stream.decoded) continue;
    const text = extractPdfStreamText(stream.decoded, false, unicodeMap);
    if (text.trim()) texts.push(text);
  }
  if (!texts.length) texts.push(...readPdfLiteralStrings(source), ...readPdfHexStrings(source, unicodeMap));
  if (!texts.length) {
    if (/\/Encrypt\b/.test(source)) throw new Error('ملف PDF مشفر؛ أزل الحماية أو أرفق نسخة مسموحاً بقراءتها.');
    throw new Error('لم يعثر مستخرج PDF على طبقة نصية قابلة للاستخراج؛ قد يكون الملف صورة ممسوحة ضوئياً ويحتاج OCR.');
  }
  return cleanText(`## نص PDF المستخرج\n${texts.join('\n')}`);
}

export async function extractDocumentText(input: { name: string; mimeType: string; base64: string }): Promise<string> {
  if (input.base64.length > Math.ceil(MAX_DOCUMENT_INPUT_BYTES * 4 / 3) + 1024) {
    throw new Error('حجم المستند يتجاوز الحد المحلي 20 MB.');
  }
  const mime = input.mimeType.toLowerCase();
  if (mime === 'application/pdf' || /\.pdf$/i.test(input.name)) return extractPdf(input.base64);
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || /\.docx$/i.test(input.name)) return extractDocx(input.base64);
  if (mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' || /\.pptx$/i.test(input.name)) return extractPptx(input.base64);
  if (mime === 'application/vnd.ms-excel' || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || /\.(xls|xlsx)$/i.test(input.name)) {
    return extractSpreadsheet(input.base64, input);
  }
  if (mime.startsWith('text/') || ['application/json', 'application/xml', 'application/rtf'].includes(mime)) {
    return cleanText(decodeUtf8(input.base64));
  }
  throw new Error(`لا يوجد مستخرج محلي لنوع الملف ${input.mimeType}.`);
}

export function isDocumentExtractableMime(mimeType: string, name = ''): boolean {
  const mime = mimeType.toLowerCase();
  return mime === 'application/pdf'
    || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    || mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    || mime === 'application/vnd.ms-excel'
    || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    || mime.startsWith('text/')
    || ['application/json', 'application/xml', 'application/rtf'].includes(mime)
    || /\.(pdf|docx|pptx|xls|xlsx|txt|csv|md|json|xml|rtf)$/i.test(name);
}

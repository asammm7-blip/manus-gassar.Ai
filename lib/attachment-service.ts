export type ChatAttachmentType = 'camera' | 'image' | 'file' | 'audio' | 'video' | 'link';

export interface ChatAttachmentData {
  uri?: string;
  url?: string;
  name?: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  fileSize?: number;
  width?: number;
  height?: number;
  duration?: number;
}

export interface ChatAttachment {
  id?: string;
  type: ChatAttachmentType;
  data: ChatAttachmentData;
  name?: string;
}

export type PreparedInlineAttachment = {
  type: 'image' | 'file' | 'audio' | 'video';
  name: string;
  mimeType: string;
  base64: string;
  text?: string;
};

export type ExtractedAttachmentText = { name: string; text: string };
import { extractDocumentText, isDocumentExtractableMime } from './document-extractor';
import { retrieveRelevantTextChunks } from '../src/chat/attachment-retrieval';

export type AttachmentProgressCallback = (progress: { current: number; total: number; name: string; stage: 'reading' | 'ready' | 'skipped' | 'cancelled' }) => void;

export const MAX_ATTACHMENTS_PER_MESSAGE = 16;
export const MAX_ATTACHMENT_BYTES = 512 * 1024 * 1024;
export const MAX_INLINE_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 64 * 1024 * 1024;
export const MAX_ATTACHMENT_TEXT_CHUNK_CHARS = 12_000;

export interface AttachmentPreparationBudget {
  totalBytes: number;
  readonly byAttachment: WeakMap<ChatAttachment, number>;
}

export function createAttachmentPreparationBudget(): AttachmentPreparationBudget {
  return { totalBytes: 0, byAttachment: new WeakMap<ChatAttachment, number>() };
}

function reserveAttachmentBytes(budget: AttachmentPreparationBudget, attachment: ChatAttachment, actualBytes: number): void {
  const previous = budget.byAttachment.get(attachment);
  if (previous !== undefined) {
    if (previous !== actualBytes) throw new Error('تغير حجم المرفق أثناء التجهيز؛ أعد اختياره وحاول مجدداً.');
    return;
  }
  if (budget.totalBytes + actualBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    throw new Error('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB). أرسل المرفقات على دفعات.');
  }
  budget.totalBytes += actualBytes;
  budget.byAttachment.set(attachment, actualBytes);
}

// Keep this allowlist aligned with document-extractor and request-builder.
// Keep Office word-processing and presentation files here because they are
// extracted locally before the request is sent to the active model.
const ALLOWED_MIME_PREFIXES = ['image/', 'text/', 'audio/', 'video/'];
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/json',
  'application/xml',
  'application/rtf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

export function normalizeAttachment(attachment: ChatAttachment): ChatAttachment {
  const data = attachment.data || {};
  const safeNumber = (value: unknown): number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return undefined;
  };
  const safeString = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value : undefined;
  const name = safeString(attachment.name) || safeString(data.name) || safeString(data.fileName) || 'مرفق';
  const size = safeNumber(data.size) ?? safeNumber(data.fileSize);
  const mimeType = safeString(data.mimeType);
  const identity = attachment.id?.trim() || createAttachmentId(attachment.type, name, data.uri || data.url || '', size);
  return {
    id: identity,
    type: attachment.type,
    name,
    data: {
      ...data,
      uri: safeString(data.uri),
      url: safeString(data.url),
      name,
      mimeType: !mimeType || mimeType === 'application/octet-stream' ? inferMimeType(name) : mimeType,
      size,
      width: safeNumber(data.width),
      height: safeNumber(data.height),
      duration: safeNumber(data.duration),
    },
  };
}

/** Stable ownership key; it never moves or deletes the user's source file. */
export function createAttachmentId(type: ChatAttachmentType, name: string, uri: string, size?: number): string {
  let hash = 2166136261;
  for (const char of `${type}\0${name}\0${uri}\0${size ?? ''}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `att_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function validateAttachments(attachments: ChatAttachment[]): ChatAttachment[] {
  if (attachments.length > MAX_ATTACHMENTS_PER_MESSAGE) {
    throw new Error(`الحد الأقصى للمرفقات في الرسالة الواحدة هو ${MAX_ATTACHMENTS_PER_MESSAGE} ملفاً. أزل بعض الملفات أو أرسلها على دفعات.`);
  }
  const normalized = attachments.map(normalizeAttachment);
  let totalBytes = 0;
  for (const attachment of normalized) {
    if (attachment.type === 'link') {
      if (!attachment.data.url || !/^https?:\/\//i.test(attachment.data.url)) {
        throw new Error(`الرابط غير صالح: ${attachment.data.url || 'فارغ'}`);
      }
      continue;
    }
    const size = attachment.data.size;
    if (typeof size === 'number' && size > MAX_ATTACHMENT_BYTES) {
      throw new Error(`الملف «${attachment.name}» أكبر من الحد المدعوم (512 MB).`);
    }
    if (typeof size === 'number' && Number.isFinite(size) && size >= 0) totalBytes += size;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      throw new Error('إجمالي أحجام المرفقات يتجاوز الحد المدعوم (64 MB). أرسل الملفات على دفعات.');
    }
    const mimeType = attachment.data.mimeType || 'application/octet-stream';
    if (!isSupportedMimeType(mimeType)) {
      throw new Error(`نوع الملف «${attachment.name}» غير مدعوم (${mimeType}).`);
    }
    if (!attachment.data.uri || !isReadableAttachmentUri(attachment.data.uri)) {
      throw new Error(`تعذر الوصول إلى الملف «${attachment.name}». أعد اختياره من الجهاز.`);
    }
  }
  return normalized;
}

export function isSupportedMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType) || ALLOWED_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix));
}

export function buildAttachmentContext(attachments: ChatAttachment[], extractedText: ExtractedAttachmentText[] = [], query = ''): string {
  if (!attachments.length) return '';
  const extractedByName = new Map<string, string[]>();
  for (const item of extractedText) extractedByName.set(item.name, [...(extractedByName.get(item.name) || []), item.text]);

  const documents: { id: string; name: string; text: string }[] = [];
  const sourceByAttachment = new Map<number, string>();
  const truncatedSources = new Set<string>();
  attachments.forEach((attachment, index) => {
    const name = attachment.name || attachment.data.name || 'مرفق';
    const matching = extractedByName.get(name) || [];
    const extracted = matching.shift();
    if (extracted?.trim()) {
      const id = String(index);
      documents.push({ id, name, text: extracted });
      sourceByAttachment.set(index, id);
      if (extracted.includes('[تم اقتطاع النص المستخرج عند الحد المحلي')) truncatedSources.add(id);
    }
  });

  const retrieved = retrieveRelevantTextChunks(documents, query, { maxChunks: 8, maxChars: 12_000 });
  const retrievedBySource = new Map<string, typeof retrieved>();
  for (const chunk of retrieved) {
    retrievedBySource.set(chunk.sourceId, [...(retrievedBySource.get(chunk.sourceId) || []), chunk]);
  }

  const lines = attachments.map((attachment, index) => {
    const data = attachment.data;
    if (attachment.type === 'link') return `- رابط: ${data.url}`;
    const size = typeof data.size === 'number' ? `، الحجم ${formatBytes(data.size)}` : '';
    const name = attachment.name || data.name || 'مرفق';
    const sourceId = sourceByAttachment.get(index);
    const chunks = sourceId ? retrievedBySource.get(sourceId) || [] : [];
    const hasLexicalMatch = chunks.some(chunk => chunk.score > 0);
    const extractionWarning = sourceId && truncatedSources.has(sourceId)
      ? '\n  [تنبيه: النص المستخرج من هذا المستند اقتُطع عند الحد المحلي؛ قد توجد معلومات إضافية لم تدخل في التحليل.]'
      : '';
    const extracted = chunks.length
      ? `\n  ${hasLexicalMatch ? 'مقاطع مسترجعة بتطابق لفظي (BM25)' : 'عينة أولية احتياطية؛ لم يعثر البحث النصي على تطابق لفظي كافٍ'}:\n${chunks.map(chunk => `  [المصدر: ${name} — الجزء ${chunk.chunkIndex}]\n${chunk.text}`).join('\n')}`
      : '';
    return `- ${name} (${data.mimeType || 'نوع غير معروف'}${size})${extractionWarning}${extracted}`;
  });
  return `\n\n[مرفقات الرسالة — استخدم المقاطع المسترجعة ذات الصلة مع التحقق من مصدرها. الاسترجاع الحالي نصي محلي وليس بحثاً دلالياً متجهياً.]\n${lines.join('\n')}`;
}

/**
 * تقسيم النص لا يقتطع المحتوى: يبدأ بحدود الفقرات، ثم يقسم الفقرة الطويلة
 * عند أقرب مسافة ممكنة، ويضع رقم الجزء كي يحافظ النموذج على ترتيب القراءة.
 */
export function splitExtractedText(text: string, maxChars = MAX_ATTACHMENT_TEXT_CHUNK_CHARS): string[] {
  if (!Number.isInteger(maxChars) || maxChars < 256) throw new Error('حد تقسيم النص غير صالح.');
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(/\n{2,}/).map(value => value.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  const push = (value: string) => { if (value) chunks.push(value); };
  for (const paragraph of paragraphs) {
    if (paragraph.length <= maxChars) {
      if (!current) current = paragraph;
      else if (current.length + 2 + paragraph.length <= maxChars) current += `\n\n${paragraph}`;
      else { push(current); current = paragraph; }
      continue;
    }
    if (current) { push(current); current = ''; }
    let remaining = paragraph;
    while (remaining.length > maxChars) {
      let cut = remaining.lastIndexOf(' ', maxChars);
      if (cut < Math.floor(maxChars * 0.6)) cut = maxChars;
      push(remaining.slice(0, cut).trim());
      remaining = remaining.slice(cut).trimStart();
    }
    current = remaining;
  }
  push(current);
  return chunks;
}

function formatExtractedText(text: string): string {
  const chunks = splitExtractedText(text);
  if (chunks.length <= 1) return chunks[0] || '';
  return chunks.map((chunk, index) => `  [جزء ${index + 1}/${chunks.length}]\n${chunk}`).join('\n');
}

export function isTextExtractableMime(mimeType: string): boolean {
  return mimeType.startsWith('text/') || [
    'application/json',
    'application/rtf',
    'application/xml',
    'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ].includes(mimeType);
}

async function resolveReadableAttachmentSize(uri: string, declaredSize?: number): Promise<number | undefined> {
  const FileSystem = await import('expo-file-system/legacy');
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) return undefined;
  if (typeof info.size === 'number' && Number.isFinite(info.size) && info.size >= 0) return info.size;
  if (typeof declaredSize === 'number' && Number.isFinite(declaredSize) && declaredSize >= 0) return declaredSize;
  return undefined;
}

function throwIfAttachmentAborted(
  signal?: AbortSignal,
  onProgress?: AttachmentProgressCallback,
  progress?: { current: number; total: number; name: string },
): void {
  if (signal?.aborted) {
    if (progress) onProgress?.({ ...progress, stage: 'cancelled' });
    const error = new Error('تم إلغاء تجهيز المرفقات.');
    error.name = 'AbortError';
    throw error;
  }
}

export async function prepareInlineAttachments(attachments: ChatAttachment[], onProgress?: AttachmentProgressCallback, signal?: AbortSignal, budget: AttachmentPreparationBudget = createAttachmentPreparationBudget()): Promise<PreparedInlineAttachment[]> {
  const prepared: PreparedInlineAttachment[] = [];
  for (const [index, attachment] of attachments.entries()) {
    const name = attachment.name || attachment.data.name || 'مرفق';
    const progressState = { current: index + 1, total: attachments.length, name };
    throwIfAttachmentAborted(signal, onProgress, progressState);
    onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'reading' });
    if (attachment.type === 'link') continue;
    if (!attachment.data.uri) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      throw new Error(`تعذر الوصول إلى المرفق «${name}»؛ أعد اختياره من الجهاز.`);
    }
    const mimeType = attachment.data.mimeType || 'application/octet-stream';
    const size = attachment.data.size;
    if (typeof size === 'number' && size > MAX_INLINE_ATTACHMENT_BYTES) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      continue;
    }
    if (!mimeType.startsWith('image/') && !mimeType.startsWith('audio/') && !mimeType.startsWith('video/') && mimeType !== 'application/pdf' && !mimeType.startsWith('text/')) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      continue;
    }
    const FileSystem = await import('expo-file-system/legacy');
    throwIfAttachmentAborted(signal, onProgress, progressState);
    let readableSize: number | undefined;
    try {
      readableSize = await resolveReadableAttachmentSize(attachment.data.uri, size);
    } catch (error) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      if (signal?.aborted) throwIfAttachmentAborted(signal, onProgress, progressState);
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new Error(`تعذر فحص المرفق «${name}»: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    if (readableSize === undefined || readableSize > MAX_INLINE_ATTACHMENT_BYTES) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      continue;
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    try { reserveAttachmentBytes(budget, attachment, readableSize); }
    catch (error) { onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' }); throw error; }
    let base64: string;
    try {
      base64 = await FileSystem.readAsStringAsync(attachment.data.uri, { encoding: FileSystem.EncodingType.Base64 });
    } catch (error) {
      onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'skipped' });
      if (signal?.aborted) throwIfAttachmentAborted(signal, onProgress, progressState);
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new Error(`تعذرت قراءة المرفق «${name}»: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    const type = attachment.type === 'image' || attachment.type === 'camera'
      ? 'image'
      : attachment.type === 'audio'
        ? 'audio'
        : attachment.type === 'video'
          ? 'video'
          : 'file';
    prepared.push({ type, name, mimeType, base64 });
    onProgress?.({ current: index + 1, total: attachments.length, name, stage: 'ready' });
  }
  return prepared;
}

export async function extractTextAttachments(
  attachments: ChatAttachment[],
  onProgress?: AttachmentProgressCallback,
  signal?: AbortSignal,
  budget: AttachmentPreparationBudget = createAttachmentPreparationBudget(),
  options: { allowScannedPdfFallback?: boolean } = {},
): Promise<ExtractedAttachmentText[]> {
  const extracted: ExtractedAttachmentText[] = [];
  const textAttachments = attachments.filter((attachment) => isDocumentExtractableMime(attachment.data.mimeType || '', attachment.name || attachment.data.name || ''));
  for (const [index, attachment] of textAttachments.entries()) {
    const name = attachment.name || attachment.data.name || 'مرفق';
    const progressState = { current: index + 1, total: textAttachments.length, name };
    throwIfAttachmentAborted(signal, onProgress, progressState);
    onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'reading' });
    const size = attachment.data.size;
    if (!attachment.data.uri) {
      onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
      throw new Error(`تعذر الوصول إلى المستند «${name}»؛ أعد اختياره من الجهاز.`);
    }
    if (typeof size === 'number' && size > MAX_INLINE_ATTACHMENT_BYTES) {
      onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
      throw new Error(`المستند «${name}» يتجاوز حد الاستخراج المحلي (20 MB).`);
    }
    const FileSystem = await import('expo-file-system/legacy');
    throwIfAttachmentAborted(signal, onProgress, progressState);
    let readableSize: number | undefined;
    try { readableSize = await resolveReadableAttachmentSize(attachment.data.uri, size); }
    catch (error) {
      onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
      if (signal?.aborted) throwIfAttachmentAborted(signal, onProgress, progressState);
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new Error(`تعذر فحص حجم المستند «${name}»: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    if (readableSize === undefined || readableSize > MAX_INLINE_ATTACHMENT_BYTES) {
      onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
      throw new Error(readableSize === undefined
        ? `تعذر تحديد حجم المستند «${name}» أو أن الملف لم يعد متاحاً؛ أعد اختياره.`
        : `المستند «${name}» يتجاوز حد الاستخراج المحلي (20 MB).`);
    }
    try { reserveAttachmentBytes(budget, attachment, readableSize); }
    catch (error) { onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' }); throw error; }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    let base64: string;
    try {
      base64 = await FileSystem.readAsStringAsync(attachment.data.uri, { encoding: FileSystem.EncodingType.Base64 });
    } catch (error) {
      onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
      if (signal?.aborted) throwIfAttachmentAborted(signal, onProgress, progressState);
      if (error instanceof Error && error.name === 'AbortError') throw error;
      throw new Error(`تعذرت قراءة المستند «${name}»: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    let text: string;
    try {
      text = await extractDocumentText({ name, mimeType: attachment.data.mimeType || 'text/plain', base64 });
    } catch (error) {
      const isScannedPdf = (attachment.data.mimeType || '').toLowerCase() === 'application/pdf'
        && error instanceof Error
        && error.message.includes('طبقة نصية قابلة للاستخراج');
      if (!options.allowScannedPdfFallback || !isScannedPdf) {
        onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'skipped' });
        if (error instanceof Error && error.name === 'AbortError') throw error;
        throw new Error(`فشل استخراج النص من المستند «${name}»: ${error instanceof Error ? error.message : 'خطأ غير معروف'}`);
      }
      // Gemini receives the original PDF inline; an empty text snapshot keeps
      // the source counted without pretending OCR or text extraction succeeded.
      text = '';
    }
    throwIfAttachmentAborted(signal, onProgress, progressState);
    extracted.push({ name, text });
    onProgress?.({ current: index + 1, total: textAttachments.length, name, stage: 'ready' });
  }
  return extracted;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function inferMimeType(name: string): string {
  const extension = name.toLowerCase().split('.').pop();
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json',
    doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime',
  };
  return (extension && map[extension]) || 'application/octet-stream';
}

function isReadableAttachmentUri(uri: string): boolean {
  return /^(?:file|content|ph|assets-library|data|blob):/i.test(uri);
}

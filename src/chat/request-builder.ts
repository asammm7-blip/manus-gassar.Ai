import { buildAttachmentContext, createAttachmentPreparationBudget, extractTextAttachments, prepareInlineAttachments, validateAttachments, type AttachmentPreparationBudget, type AttachmentProgressCallback, MAX_TOTAL_ATTACHMENT_BYTES, type ChatAttachment, type PreparedInlineAttachment } from '../../lib/attachment-service';
import { isDocumentExtractableMime } from '../../lib/document-extractor';
import type { LocalModel } from '../../lib/local-model-manager';
import type { ConnectionMode } from './connection-mode';
import { displayedContent, type AttachmentSnapshot, type Message, type ModelSettings } from './chat-data';
import { applyContextBudget } from './context-budget';
export interface RequestHistory { role: 'user' | 'assistant'; content: string; attachments?: PreparedInlineAttachment[]; }
export interface RequestFeatures { thinking: boolean; web: boolean; }
export interface BuiltRequest { route: 'local' | 'cloud'; model: LocalModel; settings: ModelSettings; features: RequestFeatures; prompt: string; history: RequestHistory[]; attachments: PreparedInlineAttachment[]; snapshot: AttachmentSnapshot; budgetWarnings: string[]; urlContext: boolean; }

const GEMINI_URL_CONTEXT_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-pro-preview',
]);
export interface AttachmentReader {
  extract: typeof extractTextAttachments; inline: typeof prepareInlineAttachments;
}
export const defaultAttachmentReader: AttachmentReader = { extract: extractTextAttachments, inline: prepareInlineAttachments };

function throwIfRequestAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const error = new Error('cancelled');
  error.name = 'AbortError';
  throw error;
}

function reserveCachedSnapshotPayload(snapshot: AttachmentSnapshot, budget: AttachmentPreparationBudget): void {
  // Cached snapshots no longer need their source files to be reopened. Budget the
  // materialized payload actually retained for this request: UTF-16 text plus decoded inline bytes.
  let cachedBytes = snapshot.context.length * 2;
  for (const attachment of snapshot.inline) {
    const padding = attachment.base64.endsWith('==') ? 2 : attachment.base64.endsWith('=') ? 1 : 0;
    const actualBytes = Math.max(0, Math.floor(attachment.base64.length * 3 / 4) - padding);
    cachedBytes += actualBytes;
  }
  if (budget.totalBytes + cachedBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
    throw new Error('إجمالي أحجام المرفقات الفعلية في الطلب يتجاوز الحد المدعوم (64 MB). أرسل المرفقات على دفعات.');
  }
  budget.totalBytes += cachedBytes;
}
export function resolveRoute(mode: ConnectionMode, model: LocalModel | null): 'local' | 'cloud' {
  if (!model) throw new Error('يرجى اختيار نموذج أولاً؛ المسودة محفوظة.');
  const cloud = model.source === 'cloud';
  if (mode === 'offline' && cloud) throw new Error('النموذج السحابي لا يعمل في الوضع المحلي.');
  if (mode === 'online' && !cloud) throw new Error('اختر نموذجاً سحابياً أو الوضع المحلي/التلقائي؛ لا تحويل تلقائي إلى السحابة.');
  if (cloud && (!model.provider || !model.remoteModel)) throw new Error('إعداد النموذج السحابي غير مكتمل.');
  return cloud ? 'cloud' : 'local';
}
export async function snapshotAttachments(attachments: ChatAttachment[], route: 'local' | 'cloud', model: LocalModel, reader: AttachmentReader, progress?: AttachmentProgressCallback, signal?: AbortSignal, budget: AttachmentPreparationBudget = createAttachmentPreparationBudget(), query = ''): Promise<AttachmentSnapshot> {
  throwIfRequestAborted(signal);
  const validated = validateAttachments(attachments);
  if (!validated.length) return { version: 1, context: '', inline: [] };
  // Until the document stage supplies extraction/capabilities, never silently send metadata as file content.
  for (const a of validated) {
    const mime = a.data.mimeType ?? '';
    if (a.type === 'link') {
      if (route === 'local') throw new Error('روابط الويب ممنوعة في الوضع الأوفلاين؛ بدّل إلى الوضع الأونلاين أو أرفق المحتوى محلياً.');
      continue;
    }
    if (isDocumentExtractableMime(mime, a.name || a.data.name || '')) {
      if ((a.data.size ?? 0) > 20 * 1024 * 1024) throw new Error(`المستند «${a.name || a.data.name || 'مرفق'}» يتجاوز حد الاستخراج المحلي (20 MB)؛ لم يُرسل.`);
      if (mime === 'application/pdf' && route === 'cloud' && model.provider === 'gemini' && !model.capabilities?.vision) {
        throw new Error('نموذج Gemini المحدد لا يعلن دعم تحليل المستندات المرئية؛ اختر نموذجاً يدعم الرؤية أو أرفق نسخة نصية.');
      }
    } else if (mime.startsWith('image/')) {
      if (!model.capabilities?.vision) throw new Error('النموذج النشط لا يدعم إدخال الصور.');
      if (route === 'local' && !(model.multimodalProjector || model.capabilities.multimodalProjector)) throw new Error('اربط ملف mmproj بنموذج Vision قبل إرسال الصور محلياً.');
    } else if (mime.startsWith('audio/') && route === 'local' && !model.capabilities?.audioInput) throw new Error('النموذج المحلي النشط لا يدعم إدخال الصوت المباشر؛ اختر نموذجاً سحابياً متعدد الوسائط أو حوّل الصوت إلى نص.');
    else if (mime.startsWith('video/') && route === 'local') throw new Error('إرسال الفيديو المباشر غير مدعوم في llama.rn حالياً؛ اختر نموذجاً سحابياً يدعم الفيديو أو أرسل صورة/إطاراً من المقطع.');
    else if ((mime.startsWith('audio/') || mime.startsWith('video/')) && route === 'cloud' && model.provider !== 'gemini') throw new Error('المزود السحابي المختار لا يرسل هذا النوع من الوسائط؛ استخدم Gemini أو حوّل المرفق إلى نص.');
    else if (route === 'local') throw new Error('هذا النوع من المستندات يحتاج استخراجاً محلياً قبل إرساله؛ لم يُرسل الملف.');
    else if (mime !== 'application/pdf' && !mime.startsWith('audio/') && !mime.startsWith('video/')) throw new Error('محتوى هذا المرفق غير مدعوم في المزود المختار؛ لم يُرسل.');
    if ((a.data.size ?? 0) > 20 * 1024 * 1024) throw new Error('المرفق أكبر من ميزانية الطلب المضمن؛ لم يُرسل.');
  }
  const skippedNames = new Set<string>();
  const onProgress: AttachmentProgressCallback = p => {
    if (p.stage === 'skipped') skippedNames.add(p.name);
    progress?.(p);
  };
  const extracted = await reader.extract(validated, onProgress, signal, budget, {
    allowScannedPdfFallback: route === 'cloud' && model.provider === 'gemini' && Boolean(model.capabilities?.vision),
  });
  throwIfRequestAborted(signal);
  const documentSources = validated.filter(a => a.type !== 'link' && isDocumentExtractableMime(a.data.mimeType ?? '', a.name || a.data.name || ''));
  const binary = validated.filter(a => a.type !== 'link' && !documentSources.includes(a));
  const inlineCandidates = route === 'local'
    ? binary.filter(a => (a.data.mimeType ?? '').startsWith('image/') || ((a.data.mimeType ?? '').startsWith('audio/') && model.capabilities?.audioInput))
    : [...binary, ...(model.provider === 'gemini' && model.capabilities?.vision
      ? documentSources.filter(a => a.data.mimeType === 'application/pdf')
      : [])];
  const inline = await reader.inline(inlineCandidates, onProgress, signal, budget);
  throwIfRequestAborted(signal);
  if (skippedNames.size || extracted.length !== documentSources.length || inline.length !== inlineCandidates.length) {
    const skippedLabel = skippedNames.size ? ` (الملفات: ${[...skippedNames].join('، ')})` : '';
    throw new Error(`تعذر تجهيز جميع مصادر الرسالة${skippedLabel}؛ أعد اختيار المرفقات وحاول مجدداً.`);
  }
  return { version: 1, context: buildAttachmentContext(validated, extracted, query), inline };
}
export async function buildRequest(options: { mode: ConnectionMode; model: LocalModel | null; settings: ModelSettings; target: Message; before: Message[]; reader?: AttachmentReader; progress?: AttachmentProgressCallback; features?: Partial<RequestFeatures>; signal?: AbortSignal }): Promise<BuiltRequest> {
  throwIfRequestAborted(options.signal);
  const route = resolveRoute(options.mode, options.model); const model = options.model!;
  // URL Context is explicit consent for the current message's link only.
  // Historical links remain visible in conversation history but must not
  // silently re-enable external retrieval for an unrelated follow-up.
  const linkedUrls = [...new Set((options.target.attachments ?? [])
    .filter(attachment => attachment.type === 'link')
    .map(attachment => attachment.data.url)
    .filter((url): url is string => Boolean(url)))];
  if (linkedUrls.length > 20) throw new Error('الحد الأقصى لتحليل الروابط في الطلب الواحد هو 20 رابطاً.');
  const urlContext = linkedUrls.length > 0;
  if (urlContext && (route !== 'cloud' || model.provider !== 'gemini' || !GEMINI_URL_CONTEXT_MODELS.has(model.remoteModel || ''))) {
    throw new Error('قراءة محتوى الروابط تتطلب نموذج Gemini يدعم أداة URL Context؛ الرابط وحده لا يعني أن محتوى الصفحة قد تم جلبه.');
  }
  const attachmentBudget = createAttachmentPreparationBudget();
  const materialize = async (m: Message): Promise<AttachmentSnapshot> => {
    const snapshotNeedsRebuild = Boolean(m.attachmentSnapshot && (
      m.attachmentSnapshot.inline.some(a => !a.base64)
      // Text-only extracted documents have no inline binary. Persistence strips
      // their extracted context too, so an empty snapshot must be rebuilt from
      // the durable attachment URI rather than silently reusing empty context.
      || (Boolean(m.attachments?.length) && !m.attachmentSnapshot.context && !m.attachmentSnapshot.inline.length)
    ));
    if (m.attachmentSnapshot && !snapshotNeedsRebuild) {
      const inline = m.attachmentSnapshot.inline;
      if (route === 'local' && inline.some(a => a.type === 'file')) throw new Error('المستند الأصلي يحتاج مزوداً سحابياً داعماً أو استخراج نص محلياً.');
      if (route === 'cloud' && inline.some(a => a.type === 'file' && model.provider !== 'gemini')) throw new Error('المزود لا يدعم مصدر الملف الأصلي؛ اختر مزوداً داعماً.');
      if (inline.some(a => a.type === 'image') && (!model.capabilities?.vision || (route === 'local' && !(model.multimodalProjector || model.capabilities.multimodalProjector)))) throw new Error('النموذج لا يدعم مصدر الصورة الأصلي؛ سيتم إسقاطه؛ اربط mmproj أولاً.');
      if (route === 'local' && inline.some(a => a.type === 'audio') && !model.capabilities?.audioInput)
        throw new Error('النموذج المحلي الحالي لا يدعم إدخال الصوت؛ أعد اختيار المرفق أو استخدم نموذجاً يدعم الصوت.');
      if (route === 'local' && inline.some(a => a.type === 'video'))
        throw new Error('إرسال الفيديو المباشر غير مدعوم في المسار المحلي حالياً؛ أعد اختيار المرفق أو استخدم مزوداً يدعم الفيديو.');
      if (route === 'cloud' && inline.some(a => (a.type === 'audio' || a.type === 'video') && model.provider !== 'gemini'))
        throw new Error('المزود السحابي الحالي لا يدعم مصدر الصوت/الفيديو المحفوظ؛ استخدم Gemini أو أعد اختيار المرفق.');
      reserveCachedSnapshotPayload(m.attachmentSnapshot, attachmentBudget);
      return m.attachmentSnapshot;
    }
    return snapshotAttachments(m.attachments ?? [], route, model, options.reader ?? defaultAttachmentReader, options.progress, options.signal, attachmentBudget, m.content);
  };
  const snapshot = await materialize(options.target);
  throwIfRequestAborted(options.signal);
  const history: RequestHistory[] = [];
  for (const m of options.before) { throwIfRequestAborted(options.signal); const s = m.role === 'user' ? await materialize(m) : undefined;
    history.push({ role: m.role, content: displayedContent(m) + (s?.context ?? ''), ...(s?.inline.length ? { attachments: s.inline } : {}) }); }
  const features: RequestFeatures = { thinking: Boolean(options.features?.thinking), web: Boolean(options.features?.web) };
  const featurePrompt = [features.thinking ? '\n[وضع التفكير مفعّل: استخدم reasoning الداخلي للنموذج إن كان مدعوماً.]' : '', features.web ? '\n[وضع الويب مفعّل: استخدم أداة البحث المهيأة إن كانت متاحة، ولا تخترع نتائج أو روابط.]' : ''].join('');
  throwIfRequestAborted(options.signal);
  const budgeted = applyContextBudget({ model, settings: options.settings, system: options.settings.systemInstructions, history,
    attachmentsContext: snapshot.context, target: options.target.content, featurePrompt, inline: snapshot.inline });
  throwIfRequestAborted(options.signal);
  const settings = { ...options.settings, systemInstructions: budgeted.system };
  const boundedSnapshot = { ...snapshot, context: budgeted.attachmentsContext };
  return { route, model, settings, features, prompt: budgeted.target + boundedSnapshot.context + budgeted.featurePrompt, history: budgeted.history,
    attachments: budgeted.inline, snapshot: { ...boundedSnapshot, inline: budgeted.inline }, budgetWarnings: budgeted.warnings, urlContext };
}

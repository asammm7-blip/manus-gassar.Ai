import type { LocalModel } from '../../lib/local-model-manager';
import type { PreparedInlineAttachment } from '../../lib/attachment-service';
import type { ModelSettings } from './chat-data';
import type { RequestHistory } from './request-builder';

export type ContextBudget = {
  totalChars: number;
  inputChars: number;
  systemChars: number;
  historyChars: number;
  attachmentChars: number;
  targetChars: number;
  featureChars: number;
  inlineChars: number;
  outputChars: number;
};

export type BudgetedContext = {
  budget: ContextBudget;
  system: string;
  history: RequestHistory[];
  attachmentsContext: string;
  target: string;
  featurePrompt: string;
  inline: PreparedInlineAttachment[];
  warnings: string[];
};

const charsPerToken = 4;
const truncationMarker = '\n[… تم اختصار السياق …]';
const clamp = (value: string, max: number) => {
  if (value.length <= max) return value;
  if (max <= truncationMarker.length) return value.slice(0, max);
  return `${value.slice(0, max - truncationMarker.length)}${truncationMarker}`;
};
const inlineCost = (attachment: PreparedInlineAttachment) => Math.ceil((attachment.base64?.length ?? 0) / 64) + (attachment.text?.length ?? 0) + attachment.name.length + attachment.mimeType.length;
const historyAttachmentCost = (item: RequestHistory) => item.attachments?.reduce((total, attachment) => total + inlineCost(attachment), 0) ?? 0;
const historyCost = (item: RequestHistory) => item.content.length + historyAttachmentCost(item);

export function getContextBudget(model: LocalModel, settings: ModelSettings): ContextBudget {
  const isLocalModel = model.source !== 'cloud' && model.source !== 'mock';
  // When runtime context is automatic, budget prompt construction against a
  // conservative 1536-token window; the native loader may safely choose more.
  const effectiveContextTokens = settings.nCtx > 0 ? settings.nCtx : 1536;
  const totalChars = isLocalModel ? effectiveContextTokens * charsPerToken : 128_000;
  const outputChars = Math.max(1024, settings.nPredict * charsPerToken);
  const inputChars = Math.max(0, totalChars - outputChars);
  // The request budget is partitioned explicitly so the current question and
  // inline media cannot be hidden outside the history/attachment accounting.
  return {
    totalChars, inputChars,
    systemChars: Math.floor(inputChars * 0.10),
    historyChars: Math.floor(inputChars * 0.35),
    attachmentChars: Math.floor(inputChars * 0.15),
    targetChars: Math.floor(inputChars * 0.25),
    featureChars: Math.floor(inputChars * 0.05),
    inlineChars: Math.floor(inputChars * 0.10),
    outputChars,
  };
}

export function applyContextBudget(input: {
  model: LocalModel;
  settings: ModelSettings;
  system: string;
  history: RequestHistory[];
  attachmentsContext: string;
  target: string;
  featurePrompt: string;
  inline: PreparedInlineAttachment[];
}): BudgetedContext {
  const budget = getContextBudget(input.model, input.settings);
  if (budget.inputChars < 1024) throw new Error('ميزانية خرج النموذج تستهلك نافذة السياق؛ خفّض nPredict أو زد n_ctx ثم أعد المحاولة.');
  if (input.target.length > budget.targetChars) throw new Error(`رسالتك الحالية طويلة جداً لهذا النموذج (${input.target.length} محرفاً؛ الحد ${budget.targetChars}). اختصر الرسالة أو اختر نموذجاً آخر.`);
  const inlineTotal = input.inline.reduce((total, attachment) => total + inlineCost(attachment), 0);
  if (inlineTotal > budget.inlineChars) throw new Error(`المرفقات المضمنة تتجاوز ميزانية الطلب (${inlineTotal}؛ الحد ${budget.inlineChars}). أرسل ملفاً أصغر أو اختصر المرفقات.`);
  if (input.featurePrompt.length > budget.featureChars) throw new Error('إعدادات الطلب الإضافية تتجاوز ميزانية النموذج؛ عطّل بعض الميزات ثم أعد المحاولة.');

  const warnings: string[] = [];
  const system = clamp(input.system, budget.systemChars);
  if (system.length < input.system.length) warnings.push('تم اختصار تعليمات النظام لتلائم نافذة النموذج.');
  const attachmentsContext = clamp(input.attachmentsContext, budget.attachmentChars);
  if (attachmentsContext.length < input.attachmentsContext.length) warnings.push('تم اختصار نص المرفقات المستخرج؛ لم تُختصر رسالتك الحالية.');

  let remaining = budget.historyChars;
  const history: RequestHistory[] = [];
  let omitted = 0;
  // Keep the newest messages first, then restore chronological order.
  for (let index = input.history.length - 1; index >= 0; index -= 1) {
    const item = input.history[index];
    if (remaining <= 0) { omitted += index + 1; break; }
    const attachmentCost = historyAttachmentCost(item);
    // Preserve inline payloads as an atomic unit, then give message text only
    // the budget that remains. Never force a 512-character minimum that can
    // push the assembled history beyond its explicit allowance.
    if (attachmentCost > remaining) { omitted += 1; continue; }
    const contentBudget = remaining - attachmentCost;
    const content = clamp(item.content, contentBudget);
    if (content.length < item.content.length) omitted += 1;
    history.unshift({ ...item, content });
    remaining -= content.length + attachmentCost;
  }
  if (omitted > 0 || history.length < input.history.length) warnings.push(`تم اختصار سجل المحادثة وإسقاط ${Math.max(omitted, input.history.length - history.length)} رسالة أقدم لتجنب تجاوز نافذة النموذج.`);

  return { budget, system, history, attachmentsContext, target: input.target, featurePrompt: input.featurePrompt, inline: input.inline, warnings };
}

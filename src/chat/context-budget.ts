import type { LocalModel } from '../../lib/local-model-manager';
import type { ModelSettings } from './chat-data';
import type { RequestHistory } from './request-builder';

export type ContextBudget = {
  totalChars: number;
  systemChars: number;
  historyChars: number;
  attachmentChars: number;
  outputChars: number;
};

export type BudgetedContext = {
  budget: ContextBudget;
  system: string;
  history: RequestHistory[];
  attachmentsContext: string;
};

const charsPerToken = 4;
const clamp = (value: string, max: number) => value.length <= max ? value : `${value.slice(0, Math.max(0, max - 32))}\n[… تم اختصار السياق …]`;

export function getContextBudget(model: LocalModel, settings: ModelSettings): ContextBudget {
  const outputChars = Math.max(1024, settings.nPredict * charsPerToken);
  // Conservative client-side budget; server/provider remains the final authority.
  const totalChars = model.source === 'local' ? 96_000 : 128_000;
  const available = Math.max(16_000, totalChars - outputChars);
  return {
    totalChars,
    systemChars: Math.min(16_000, Math.floor(available * 0.16)),
    historyChars: Math.floor(available * 0.54),
    attachmentChars: Math.floor(available * 0.30),
    outputChars,
  };
}

export function applyContextBudget(input: {
  model: LocalModel;
  settings: ModelSettings;
  system: string;
  history: RequestHistory[];
  attachmentsContext: string;
}): BudgetedContext {
  const budget = getContextBudget(input.model, input.settings);
  const system = clamp(input.system, budget.systemChars);
  const attachmentsContext = clamp(input.attachmentsContext, budget.attachmentChars);
  let remaining = budget.historyChars;
  const history: RequestHistory[] = [];
  // Keep the newest messages first, then restore chronological order.
  for (let index = input.history.length - 1; index >= 0; index -= 1) {
    const item = input.history[index];
    const cost = item.content.length + (item.attachments?.reduce((n, a) => n + (a.text?.length ?? 0), 0) ?? 0);
    if (history.length > 0 && cost > remaining) continue;
    const content = clamp(item.content, Math.max(512, remaining));
    history.unshift({ ...item, content });
    remaining -= content.length;
    if (remaining <= 0) break;
  }
  return { budget, system, history, attachmentsContext };
}

import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_SETTINGS } from '../src/chat/chat-data';
import { applyContextBudget, getContextBudget } from '../src/chat/context-budget';
import type { LocalModel } from '../lib/local-model-manager';

const model: LocalModel = {
  id: 'budget-model', name: 'Budget model', path: '', size: 1, type: 'language', isLoaded: true,
  isActive: true, source: 'local', version: '1', description: '',
  capabilities: { vision: false, thinking: true, tools: false, embeddings: false },
};

const inline = (base64: string) => ({ type: 'image' as const, name: 'صورة.png', mimeType: 'image/png', base64 });

describe('full request context budget', () => {
  it('uses the selected local context size and a conservative budget for automatic context', () => {
    expect(getContextBudget(model, DEFAULT_MODEL_SETTINGS).totalChars).toBe(1536 * 4);
    expect(getContextBudget(model, { ...DEFAULT_MODEL_SETTINGS, nCtx: 4096 }).totalChars).toBe(4096 * 4);
  });

  it('rejects a current user message outside its explicit budget', () => {
    const budget = getContextBudget(model, DEFAULT_MODEL_SETTINGS);
    expect(() => applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '', history: [], attachmentsContext: '',
      target: 'س'.repeat(budget.targetChars + 1), featurePrompt: '', inline: [],
    })).toThrow(/رسالتك الحالية طويلة جداً/);
  });

  it('rejects inline media outside its explicit budget instead of sending it silently', () => {
    const budget = getContextBudget(model, DEFAULT_MODEL_SETTINGS);
    expect(() => applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '', history: [], attachmentsContext: '', target: 'سؤال',
      featurePrompt: '', inline: [inline('A'.repeat(budget.inlineChars * 64 + 1))],
    })).toThrow(/المرفقات المضمنة تتجاوز/);
  });

  it('warns when history or extracted attachment context is bounded', () => {
    const result = applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '',
      history: [{ role: 'user', content: 'قديم '.repeat(100000) }],
      attachmentsContext: 'نص مرفق '.repeat(100000), target: 'سؤال', featurePrompt: '', inline: [],
    });
    expect(result.warnings.join(' ')).toMatch(/اختصار/);
    expect(result.attachmentsContext.length).toBeLessThan('نص مرفق '.repeat(100000).length);
    expect(result.history.length).toBe(1);
  });

  it('omits a history item whose inline payload alone exceeds the remaining allowance', () => {
    const budget = getContextBudget(model, DEFAULT_MODEL_SETTINGS);
    const result = applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '',
      history: [{ role: 'user', content: 'سجل', attachments: [inline('A'.repeat(budget.historyChars * 64 + 1))] }],
      attachmentsContext: '', target: 'سؤال', featurePrompt: '', inline: [],
    });
    expect(result.history).toEqual([]);
    expect(result.warnings.join(' ')).toMatch(/إسقاط/);
  });

  it('keeps the combined history text and inline payload within the history allowance', () => {
    const budget = getContextBudget(model, DEFAULT_MODEL_SETTINGS);
    const base64 = 'A'.repeat(Math.floor(budget.historyChars * 32));
    const attachment = inline(base64);
    const result = applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '',
      history: [{ role: 'user', content: 'سجل قديم '.repeat(500), attachments: [attachment] }],
      attachmentsContext: '', target: 'سؤال', featurePrompt: '', inline: [],
    });
    const attachmentCost = Math.ceil(base64.length / 64) + attachment.name.length + attachment.mimeType.length;
    const retainedCost = result.history.reduce((sum, item) => sum + item.content.length
      + (item.attachments?.reduce((total, media) => total + Math.ceil(media.base64.length / 64) + media.name.length + media.mimeType.length, 0) ?? 0), 0);
    expect(retainedCost).toBeLessThanOrEqual(budget.historyChars);
    expect(result.history[0].content.length).toBeLessThanOrEqual(budget.historyChars - attachmentCost);
  });

  it('accounts for feature instructions and rejects them when they exceed the feature budget', () => {
    const budget = getContextBudget(model, DEFAULT_MODEL_SETTINGS);
    expect(() => applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '', history: [], attachmentsContext: '', target: 'سؤال',
      featurePrompt: 'ميزة '.repeat(budget.featureChars), inline: [],
    })).toThrow(/إعدادات الطلب الإضافية/);
  });

  it('does not mutate original request content while producing bounded values', () => {
    const original = { target: 'سؤال أصلي', context: 'مرفق أصلي', history: [{ role: 'user' as const, content: 'سجل أصلي' }] };
    const result = applyContextBudget({
      model, settings: DEFAULT_MODEL_SETTINGS, system: '', history: original.history,
      attachmentsContext: original.context, target: original.target, featurePrompt: '', inline: [],
    });
    expect(original).toEqual({ target: 'سؤال أصلي', context: 'مرفق أصلي', history: [{ role: 'user', content: 'سجل أصلي' }] });
    expect(result.target).toBe(original.target);
  });
});

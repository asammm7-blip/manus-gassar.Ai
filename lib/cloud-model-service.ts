import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { PreparedInlineAttachment } from './attachment-service';

export type CloudProvider = 'gemini' | 'openai' | 'anthropic' | 'openrouter';

export interface CloudModelDefinition {
  id: string;
  provider: CloudProvider;
  model: string;
  name: string;
  description: string;
  capabilities: { vision: boolean; tools: boolean; reasoning: boolean; thinking: boolean; embeddings: boolean; audioInput?: boolean; videoInput?: boolean };
}

export interface CloudGenerationOptions {
  provider: CloudProvider;
  model: string;
  userMessage: string;
  systemPrompt?: string;
  history?: { role: 'user' | 'assistant'; content: string; attachments?: PreparedInlineAttachment[] }[];
  signal?: AbortSignal;
  temperature?: number;
  topP?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  attachments?: PreparedInlineAttachment[];
  thinking?: boolean;
  urlContext?: boolean;
  onDelta?: (delta: { text?: string; reasoning?: string }) => void;
}

export type CloudGenerationResult = { text: string; reasoning?: string };

export type CloudAccessCode = 'missing_key' | 'billing_required' | 'forbidden' | 'not_found' | 'network' | 'invalid_key' | 'unknown';

export type CloudAccessResult =
  | { ok: true; provider: CloudProvider; model: string }
  | { ok: false; provider: CloudProvider; model: string; code: CloudAccessCode; status?: number; message: string };

export class CloudProviderError extends Error {
  readonly provider: CloudProvider;
  readonly status?: number;
  readonly code: CloudAccessCode;

  constructor(provider: CloudProvider, code: CloudAccessCode, message: string, status?: number) {
    super(message);
    this.name = 'CloudProviderError';
    this.provider = provider;
    this.status = status;
    this.code = code;
  }
}

const CLOUD_KEY_PREFIX = 'gassar_cloud_api_key_';

const CLOUD_MODELS: CloudModelDefinition[] = [
  {
    id: 'cloud-gemini-3-8-flash', provider: 'gemini', model: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash', description: 'نموذج Google السريع متعدد الوسائط مع أدوات وتفكير متقدم',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-gemini-3-6-flash', provider: 'gemini', model: 'gemini-3.6-flash',
    name: 'Gemini 3.6 Flash', description: 'سرعة عالية وتوازن ممتاز للمهام اليومية',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-gemini-3-5-flash-lite', provider: 'gemini', model: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite', description: 'خيار اقتصادي سريع للطلبات الكثيفة',
    capabilities: { vision: true, tools: true, reasoning: false, thinking: false, embeddings: false },
  },
  {
    id: 'cloud-gemma-4-31b', provider: 'gemini', model: 'gemma-4-31b-it',
    name: 'Gemma 4 31B IT', description: 'نموذج Google المفتوح للتفكير والبرمجة والمهام متعددة الوسائط',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-gemma-4-26b-a4b', provider: 'gemini', model: 'gemma-4-26b-a4b-it',
    name: 'Gemma 4 26B A4B IT', description: 'Gemma مفتوح أخف مع دعم التفكير والصور والأدوات',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-gemini-3-1-pro-preview', provider: 'gemini', model: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro Preview', description: 'للمهام المعقدة والبرمجة والاستدلال المتقدم',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openai-gpt-6-2-astra', provider: 'openai', model: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra', description: 'أقوى نماذج OpenAI للاستدلال والبرمجة والوكلاء',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openai-gpt-6-2-sol', provider: 'openai', model: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol', description: 'نموذج OpenAI متوازن للاستخدام اليومي والوكلاء',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openai-gpt-6-1-terra', provider: 'openai', model: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra', description: 'سريع وفعال للاستدلال البصري والكتابة الدقيقة',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openai-gpt-6-luna', provider: 'openai', model: 'gpt-6-luna',
    name: 'GPT-6 Luna', description: 'خيار اقتصادي للمهام الكثيفة والاستجابات السريعة',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-anthropic-fable-5-2', provider: 'anthropic', model: 'claude-fable-5-2',
    name: 'Claude Fable 5.2', description: 'استدلال عميق ووكلاء للمهام طويلة الأفق',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-anthropic-opus-5-5', provider: 'anthropic', model: 'claude-opus-5-5',
    name: 'Claude Opus 5.5', description: 'أعمال البرمجة والمعرفة والوكلاء طويلة التشغيل',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-anthropic-sonnet-5-5', provider: 'anthropic', model: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5', description: 'توازن قوي بين السرعة والذكاء',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-anthropic-haiku-5-5', provider: 'anthropic', model: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5', description: 'الأسرع للمهام عالية الحجم والاستخراج والتصنيف',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openrouter-auto', provider: 'openrouter', model: 'openrouter/auto',
    name: 'OpenRouter Auto', description: 'اختيار تلقائي لنموذج مناسب عبر OpenRouter',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
  {
    id: 'cloud-openrouter-free', provider: 'openrouter', model: 'openrouter/free',
    name: 'OpenRouter Free Router', description: 'موجّه النماذج المجانية المتاحة لحسابك',
    capabilities: { vision: true, tools: true, reasoning: true, thinking: true, embeddings: false },
  },
];

const providerLabels: Record<CloudProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  openrouter: 'OpenRouter',
};

const GEMINI_URL_CONTEXT_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-pro-preview',
]);

const DEFAULT_REQUEST_TIMEOUT_MS = 45_000;
const MAX_GENERATION_RETRIES = 2;
// sessionStorage is intentionally scoped to the current browser tab/session.
// It is not equivalent to SecureStore, but avoids long-lived localStorage secrets.
const webApiKeys = new Map<string, string>();

function keyName(provider: CloudProvider) {
  return `${CLOUD_KEY_PREFIX}${provider}`;
}

async function getStoredApiKey(key: string): Promise<string | null> {
  if (Platform.OS !== 'web') {
    return SecureStore.getItemAsync(key);
  }
  try {
    return globalThis.sessionStorage?.getItem(key) ?? webApiKeys.get(key) ?? null;
  } catch {
    return webApiKeys.get(key) ?? null;
  }
}

async function setStoredApiKey(key: string, value: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.setItemAsync(key, value);
    return;
  }
  try {
    globalThis.sessionStorage?.setItem(key, value);
  } catch {
    // Some privacy modes disable Web Storage; keep the key for this JS lifetime only.
    webApiKeys.set(key, value);
  }
}

async function deleteStoredApiKey(key: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(key);
    return;
  }
  try {
    globalThis.sessionStorage?.removeItem(key);
  } catch {
    // Ignore unavailable storage and clear the in-memory fallback below.
  }
  webApiKeys.delete(key);
}

async function readErrorDetail(response: Response): Promise<string> {
  let detail = '';
  try {
    const data = await response.json() as { error?: { message?: string } | string; message?: string };
    const error = data.error;
    detail = typeof error === 'string' ? error : error?.message || data.message || '';
  } catch {
    detail = '';
  }
  return detail;
}

function classifyAccessError(provider: CloudProvider, status: number, detail: string): CloudAccessCode {
  if (status === 401) return 'invalid_key';
  if (status === 403 && (provider === 'gemini' || /billing|free tier|paid tier|project|quota/i.test(detail))) return 'billing_required';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  return 'unknown';
}

function accessMessage(provider: CloudProvider, code: CloudAccessCode, status?: number, detail = ''): string {
  if (provider === 'gemini' && code === 'billing_required') {
    return 'Google لا يملك فوترة أو صلاحية Gemini API لهذا المشروع. فعّل Billing في Google AI Studio أو اختر مزوداً سحابياً آخر.';
  }
  const prefix = `${providerLabels[provider]} رفض اختبار الاتصال${status ? ` (${status})` : ''}`;
  return `${prefix}${detail ? `: ${detail}` : ''}`;
}

function isTransientGenerationError(error: unknown): boolean {
  if (error instanceof CloudProviderError) return error.status === 429 || (error.status !== undefined && error.status >= 500 && error.status <= 599);
  if (!(error instanceof Error)) return false;
  return /network|fetch|connection|temporarily|failed to fetch/i.test(error.message);
}

async function waitBeforeRetry(attempt: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new Error('تم إلغاء طلب النموذج السحابي.');
  const delay = Math.min(4_000, 500 * (2 ** attempt));
  await new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => signal?.removeEventListener('abort', abort);
    timer = setTimeout(() => {
      cleanup();
      resolve();
    }, delay);
    const abort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new Error('تم إلغاء طلب النموذج السحابي.'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    // Close the race where cancellation occurs after the first check but
    // before this retry-delay listener is registered.
    if (signal?.aborted) abort();
  });
}

function makeGenerationResult(text: string, reasoning?: string): string | CloudGenerationResult {
  const cleanText = text.trim();
  const cleanReasoning = reasoning?.trim();
  return cleanReasoning ? { text: cleanText, reasoning: cleanReasoning } : cleanText;
}

async function parseError(response: Response, provider: CloudProvider): Promise<CloudProviderError> {
  const detail = await readErrorDetail(response);
  const code = classifyAccessError(provider, response.status, detail);
  return new CloudProviderError(provider, code, accessMessage(provider, code, response.status, detail), response.status);
}

interface TimedFetchResponse {
  response: Response;
  signal: AbortSignal;
  run<T>(operation: Promise<T>): Promise<T>;
  dispose(): void;
}

async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<TimedFetchResponse> {
  const boundedTimeout = Math.max(1_000, Math.min(timeoutMs, 120_000));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  const sourceSignal = init.signal;
  const timeoutError = new Error('انتهت مهلة الاتصال بمزود الذكاء الاصطناعي.');
  const abortError = new Error('تم إلغاء طلب النموذج السحابي.');
  let rejectTimeout!: (error: Error) => void;
  let rejectAbort!: (error: Error) => void;
  const timeoutPromise = new Promise<never>((_, reject) => { rejectTimeout = reject; });
  const abortPromise = new Promise<never>((_, reject) => { rejectAbort = reject; });
  let disposed = false;
  const abortFromSource = () => {
    controller.abort();
    rejectAbort(abortError);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (timer) clearTimeout(timer);
    sourceSignal?.removeEventListener('abort', abortFromSource);
  };
  if (sourceSignal?.aborted) abortFromSource();
  else sourceSignal?.addEventListener('abort', abortFromSource, { once: true });
  timer = setTimeout(() => {
    controller.abort();
    rejectTimeout(timeoutError);
  }, boundedTimeout);
  let returnedResponse = false;
  try {
    const response = await Promise.race([
      fetch(input, { ...init, signal: controller.signal }),
      timeoutPromise,
      abortPromise,
    ]);
    returnedResponse = true;
    return {
      response,
      signal: controller.signal,
      run: <T,>(operation: Promise<T>) => Promise.race([operation, timeoutPromise, abortPromise]),
      dispose,
    };
  } finally {
    if (!returnedResponse) dispose();
  }
}

async function readSse(response: Response, onEvent: (data: any) => void, signal?: AbortSignal, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const deadline = Date.now() + Math.max(1_000, Math.min(timeoutMs, 180_000));
  try {
    while (true) {
      if (signal?.aborted) throw new Error('تم إلغاء بث الرد.');
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('انتهت مهلة بث الرد من مزود الذكاء الاصطناعي.');
      let readTimer: ReturnType<typeof setTimeout> | undefined;
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) => { readTimer = setTimeout(() => reject(new Error('انتهت مهلة بث الرد من مزود الذكاء الاصطناعي.')), remaining); }),
      ]).finally(() => { if (readTimer) clearTimeout(readTimer); });
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const value = line.replace(/^data:\s?/, '').trim();
        if (!value || value === '[DONE]') continue;
        try { onEvent(JSON.parse(value)); } catch { /* Ignore keep-alives and split JSON. */ }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export class CloudModelService {
  getAvailableModels(): CloudModelDefinition[] {
    return CLOUD_MODELS.map((model) => ({
      ...model,
      capabilities: {
        ...model.capabilities,
        audioInput: model.provider === 'gemini' ? true : model.capabilities.audioInput,
        videoInput: model.provider === 'gemini' ? true : model.capabilities.videoInput,
      },
    }));
  }

  getProviderLabel(provider: CloudProvider): string {
    return providerLabels[provider];
  }

  async hasApiKey(provider: CloudProvider): Promise<boolean> {
    const value = await getStoredApiKey(keyName(provider));
    return Boolean(value?.trim());
  }

  async saveApiKey(provider: CloudProvider, apiKey: string): Promise<void> {
    const normalized = apiKey.trim();
    if (!normalized) throw new Error('مفتاح API لا يمكن أن يكون فارغاً');
    await setStoredApiKey(keyName(provider), normalized);
  }

  async removeApiKey(provider: CloudProvider): Promise<void> {
    await deleteStoredApiKey(keyName(provider));
  }

  async testConnection(provider: CloudProvider, model?: string): Promise<CloudAccessResult> {
    const selectedModel = model || this.getAvailableModels().find((item) => item.provider === provider)?.model || '';
    const apiKey = await getStoredApiKey(keyName(provider));
    if (!apiKey) return { ok: false, provider, model: selectedModel, code: 'missing_key', message: `لم يتم حفظ مفتاح ${providerLabels[provider]}.` };

    let url: string;
    let headers: Record<string, string>;
    if (provider === 'gemini') {
      url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(selectedModel)}`;
      headers = { 'x-goog-api-key': apiKey };
    } else if (provider === 'openai') {
      url = `https://api.openai.com/v1/models/${encodeURIComponent(selectedModel)}`;
      headers = { Authorization: `Bearer ${apiKey}` };
    } else if (provider === 'anthropic') {
      url = `https://api.anthropic.com/v1/models/${encodeURIComponent(selectedModel)}`;
      headers = { 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' };
    } else {
      url = `https://openrouter.ai/api/v1/models/${encodeURIComponent(selectedModel)}`;
      headers = { Authorization: `Bearer ${apiKey}`, 'HTTP-Referer': 'https://gassar.ai', 'X-Title': 'Gassar.AI' };
    }

    try {
      const request = await fetchWithTimeout(url, { method: 'GET', headers }, 15_000);
      try {
        const response = request.response;
        if (response.ok) return { ok: true, provider, model: selectedModel };
        const error = await request.run(parseError(response, provider));
        return { ok: false, provider, model: selectedModel, code: error.code, status: error.status, message: error.message };
      } finally {
        request.dispose();
      }
    } catch (error) {
      if (error instanceof CloudProviderError) return { ok: false, provider, model: selectedModel, code: error.code, status: error.status, message: error.message };
      return { ok: false, provider, model: selectedModel, code: 'network', message: error instanceof Error ? error.message : 'تعذر الوصول إلى مزود الخدمة.' };
    }
  }

  async generateResponse(options: CloudGenerationOptions): Promise<string | CloudGenerationResult> {
    const apiKey = await getStoredApiKey(keyName(options.provider));
    if (!apiKey) throw new Error(`لم يتم حفظ مفتاح ${providerLabels[options.provider]}`);

    let emittedDelta = false;
    const attemptOptions: CloudGenerationOptions = options.onDelta
      ? { ...options, onDelta: (delta) => { emittedDelta = true; options.onDelta?.(delta); } }
      : options;
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.generateOnce(apiKey, attemptOptions);
      } catch (error) {
        if (options.signal?.aborted) throw new Error('تم إلغاء طلب النموذج السحابي.');
        // Retrying after visible output would append a duplicate second attempt.
        if (emittedDelta) throw error;
        if (attempt >= MAX_GENERATION_RETRIES || !isTransientGenerationError(error)) throw error;
        await waitBeforeRetry(attempt, options.signal);
      }
    }
  }

  private async generateOnce(apiKey: string, options: CloudGenerationOptions): Promise<string | CloudGenerationResult> {
    switch (options.provider) {
      case 'gemini': return this.generateGemini(apiKey, options);
      case 'openai': return /^gpt-6(?:\.|-|$)/.test(options.model) ? this.generateOpenAIResponses(apiKey, options) : this.generateOpenAI(apiKey, options);
      case 'anthropic': return this.generateAnthropic(apiKey, options);
      case 'openrouter': return this.generateOpenAI(apiKey, options, 'https://openrouter.ai/api/v1/chat/completions');
    }
  }

  private async generateGemini(apiKey: string, options: CloudGenerationOptions): Promise<string | CloudGenerationResult> {
    const history = (options.history || []).map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }, ...(message.attachments || []).map(a => ({ inlineData: { mimeType: a.mimeType, data: a.base64 } }))],
    }));
    const operation = options.onDelta ? 'streamGenerateContent?alt=sse' : 'generateContent?';
    const request = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(options.model)}:${operation}`, {
      method: 'POST',
      signal: options.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        systemInstruction: options.systemPrompt ? { parts: [{ text: options.systemPrompt }] } : undefined,
        contents: [...history, {
          role: 'user',
          parts: [
            { text: options.userMessage },
            ...(options.attachments || []).map((attachment) => ({
              inlineData: { mimeType: attachment.mimeType, data: attachment.base64 },
            })),
          ],
        }],
        ...(options.urlContext && GEMINI_URL_CONTEXT_MODELS.has(options.model) ? { tools: [{ url_context: {} }] } : {}),
        generationConfig: {
          temperature: options.temperature ?? 0.7,
          topP: options.topP ?? 0.95,
          maxOutputTokens: options.maxOutputTokens ?? 2048,
          ...(options.thinking && /^gemma-4/.test(options.model) ? { thinkingConfig: { thinkingLevel: 'high' } } : {}),
        },
      }),
    }, options.timeoutMs);
    try {
      const response = request.response;
      if (!response.ok) throw await request.run(parseError(response, 'gemini'));
      if (options.onDelta && response.body) {
        let text = ''; let reasoning = '';
        await request.run(readSse(response, (event) => {
          const parts = event.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            const value = part.text || '';
            if (part.thought) { reasoning += value; options.onDelta?.({ reasoning: value }); }
            else { text += value; options.onDelta?.({ text: value }); }
          }
        }, request.signal, options.timeoutMs));
        if (!text.trim()) throw new Error('لم يرجع Gemini نصاً صالحاً');
        return makeGenerationResult(text, reasoning);
      }
      const data = await request.run(response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const parts = data.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((part) => !part.thought).map((part) => part.text || '').join('').trim();
      const reasoning = parts.filter((part) => part.thought).map((part) => part.text || '').join('').trim();
      if (!text) throw new Error('لم يرجع Gemini نصاً صالحاً');
      return makeGenerationResult(text, reasoning);
    } finally {
      request.dispose();
    }
  }


  private async generateOpenAIResponses(apiKey: string, options: CloudGenerationOptions): Promise<string | CloudGenerationResult> {
    const input = [
      ...(options.systemPrompt ? [{ role: 'system', content: [{ type: 'input_text', text: options.systemPrompt }] }] : []),
      ...(options.history || []).map((message) => ({
        role: message.role,
        content: [
          { type: message.role === 'user' ? 'input_text' : 'output_text', text: message.content },
          ...(message.role === 'user' ? (message.attachments || []).filter((attachment) => attachment.type === 'image').map((attachment) => ({
            type: 'input_image', image_url: `data:${attachment.mimeType};base64,${attachment.base64}`,
          })) : []),
        ],
      })),
      { role: 'user', content: [{ type: 'input_text', text: options.userMessage }, ...(options.attachments || []).filter((a) => a.type === 'image').map((a) => ({ type: 'input_image', image_url: `data:${a.mimeType};base64,${a.base64}` }))] },
    ];
    const request = await fetchWithTimeout('https://api.openai.com/v1/responses', {
      method: 'POST', signal: options.signal,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: options.model, input, max_output_tokens: options.maxOutputTokens ?? 2048, ...(options.thinking ? { reasoning: { effort: 'high' } } : {}), ...(options.onDelta ? { stream: true } : {}) }),
    }, options.timeoutMs);
    try {
      const response = request.response;
      if (!response.ok) throw await request.run(parseError(response, 'openai'));
      if (options.onDelta && response.body) {
        let text = ''; let reasoning = '';
        await request.run(readSse(response, (event) => {
          const value = event.delta || event.output_text?.delta || event.text || '';
          if (event.type?.includes('reasoning')) { reasoning += value; options.onDelta?.({ reasoning: value }); }
          else if (value) { text += value; options.onDelta?.({ text: value }); }
        }, request.signal, options.timeoutMs));
        if (!text.trim()) throw new Error('لم يرجع OpenAI Responses نصاً صالحاً');
        return makeGenerationResult(text, reasoning);
      }
      const data = await request.run(response.json()) as { output_text?: string; output?: { type?: string; summary?: { text?: string }[]; content?: { type?: string; text?: string }[] }[] };
      const output = data.output || [];
      const text = data.output_text?.trim() || output.flatMap((item) => item.content || []).filter((part) => part.type === 'output_text').map((part) => part.text || '').join('').trim();
      const reasoning = output.filter((item) => item.type === 'reasoning').flatMap((item) => item.summary || []).map((item) => item.text || '').join('\n').trim();
      if (!text) throw new Error('لم يرجع OpenAI Responses نصاً صالحاً');
      return makeGenerationResult(text, reasoning);
    } finally {
      request.dispose();
    }
  }

  private async generateOpenAI(apiKey: string, options: CloudGenerationOptions, endpoint = 'https://api.openai.com/v1/chat/completions'): Promise<string | CloudGenerationResult> {
    const userContent = [
      { type: 'text', text: options.userMessage },
      ...(options.attachments || []).filter((attachment) => attachment.type === 'image').map((attachment) => ({
        type: 'image_url',
        image_url: { url: `data:${attachment.mimeType};base64,${attachment.base64}` },
      })),
    ];
    const messages = [
      ...(options.systemPrompt ? [{ role: 'system', content: options.systemPrompt }] : []),
      ...(options.history || []).map((message) => ({ role: message.role, content: message.attachments?.length
        ? [{ type: 'text', text: message.content }, ...message.attachments.filter(a => a.type === 'image').map(a => ({ type: 'image_url', image_url: { url: `data:${a.mimeType};base64,${a.base64}` } }))]
        : message.content })),
      { role: 'user', content: options.attachments?.some((attachment) => attachment.type === 'image') ? userContent : options.userMessage },
    ];
    const request = await fetchWithTimeout(endpoint, {
      method: 'POST',
      signal: options.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(options.provider === 'openrouter' ? { 'HTTP-Referer': 'https://gassar.ai', 'X-Title': 'Gassar.AI' } : {}),
      },
      body: JSON.stringify({
        model: options.model,
        messages,
        temperature: options.temperature ?? 0.7,
        top_p: options.topP ?? 0.95,
        max_tokens: options.maxOutputTokens ?? 2048,
        ...(options.onDelta ? { stream: true } : {}),
      }),
    }, options.timeoutMs);
    try {
      const response = request.response;
      if (!response.ok) throw await request.run(parseError(response, options.provider));
      if (options.onDelta && response.body) {
        let text = ''; let reasoning = '';
        await request.run(readSse(response, (event) => {
          const delta = event.choices?.[0]?.delta || {};
          const value = delta.content || '';
          const thought = delta.reasoning_content || delta.reasoning || '';
          if (value) { text += value; options.onDelta?.({ text: value }); }
          if (thought) { reasoning += thought; options.onDelta?.({ reasoning: thought }); }
        }, request.signal, options.timeoutMs));
        if (!text.trim()) throw new Error(`لم يرجع ${providerLabels[options.provider]} نصاً صالحاً`);
        return makeGenerationResult(text, reasoning);
      }
      const data = await request.run(response.json()) as { choices?: { message?: { content?: string; reasoning_content?: string } }[] };
      const message = data.choices?.[0]?.message;
      const text = message?.content?.trim();
      if (!text) throw new Error(`لم يرجع ${providerLabels[options.provider]} نصاً صالحاً`);
      return makeGenerationResult(text, message?.reasoning_content);
    } finally {
      request.dispose();
    }
  }

  private async generateAnthropic(apiKey: string, options: CloudGenerationOptions): Promise<string | CloudGenerationResult> {
    const userContent = [
      { type: 'text', text: options.userMessage },
      ...(options.attachments || []).filter((attachment) => attachment.type === 'image').map((attachment) => ({
        type: 'image',
        source: { type: 'base64', media_type: attachment.mimeType, data: attachment.base64 },
      })),
    ];
    const request = await fetchWithTimeout('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: options.signal,
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: options.model,
        system: options.systemPrompt || undefined,
        messages: [
          ...(options.history || []).map((message) => ({ role: message.role, content: message.attachments?.length
            ? [{ type: 'text', text: message.content }, ...message.attachments.filter(a => a.type === 'image').map(a => ({ type: 'image', source: { type: 'base64', media_type: a.mimeType, data: a.base64 } }))]
            : message.content })),
          { role: 'user', content: options.attachments?.some((attachment) => attachment.type === 'image') ? userContent : options.userMessage },
        ],
        temperature: options.temperature ?? 0.7,
        top_p: options.topP ?? 0.95,
        max_tokens: options.maxOutputTokens ?? 2048,
        ...(options.thinking ? { thinking: { type: 'adaptive' } } : {}),
        ...(options.onDelta ? { stream: true } : {}),
      }),
    }, options.timeoutMs);
    try {
      const response = request.response;
      if (!response.ok) throw await request.run(parseError(response, 'anthropic'));
      if (options.onDelta && response.body) {
        let text = ''; let reasoning = '';
        await request.run(readSse(response, (event) => {
          const value = event.delta?.text || event.content_block?.text || '';
          const thought = event.delta?.thinking || event.content_block?.thinking || '';
          if (value) { text += value; options.onDelta?.({ text: value }); }
          if (thought) { reasoning += thought; options.onDelta?.({ reasoning: thought }); }
        }, request.signal, options.timeoutMs));
        if (!text.trim()) throw new Error('لم يرجع Claude نصاً صالحاً');
        return makeGenerationResult(text, reasoning);
      }
      const data = await request.run(response.json()) as { content?: { type?: string; text?: string; thinking?: string }[] };
      const text = data.content?.filter((part) => part.type === 'text').map((part) => part.text || '').join('').trim();
      const reasoning = data.content?.filter((part) => part.type === 'thinking').map((part) => part.thinking || part.text || '').join('\n').trim();
      if (!text) throw new Error('لم يرجع Claude نصاً صالحاً');
      return makeGenerationResult(text, reasoning);
    } finally {
      request.dispose();
    }
  }
}

export const cloudModelService = new CloudModelService();

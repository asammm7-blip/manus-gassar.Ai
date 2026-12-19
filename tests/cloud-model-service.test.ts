import { afterEach, describe, expect, it, vi } from 'vitest';

import { CloudModelService } from '../lib/cloud-model-service';
import * as SecureStore from 'expo-secure-store';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('CloudModelService', () => {
  it('exposes multiple supported cloud providers and models', () => {
    const service = new CloudModelService();
    const models = service.getAvailableModels();

    expect(models.length).toBeGreaterThanOrEqual(6);
    expect(new Set(models.map((model) => model.provider))).toEqual(
      new Set(['gemini', 'openai', 'anthropic', 'openrouter']),
    );
    expect(models.every((model) => model.id && model.model && model.name)).toBe(true);
  });

  it('returns provider labels for settings and error messages', () => {
    const service = new CloudModelService();
    expect(service.getProviderLabel('gemini')).toBe('Google Gemini');
    expect(service.getProviderLabel('openai')).toBe('OpenAI');
    expect(service.getProviderLabel('anthropic')).toBe('Anthropic Claude');
    expect(service.getProviderLabel('openrouter')).toBe('OpenRouter');
  });

  it('stores, checks, and removes provider keys through the platform storage adapter', async () => {
    const service = new CloudModelService();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('test-key');

    await service.saveApiKey('gemini', '  test-key  ');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('gassar_cloud_api_key_gemini', 'test-key');
    await expect(service.hasApiKey('gemini')).resolves.toBe(true);

    await service.removeApiKey('gemini');
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('gassar_cloud_api_key_gemini');
  });

  it('returns a structured billing result instead of allowing Gemini activation after 403', async () => {
    const service = new CloudModelService();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: 'The Gemini API free tier is not available for this project. Please set up billing.' } }),
    })));

    const result = await service.testConnection('gemini', 'gemini-3.8-flash');
    expect(result).toMatchObject({ ok: false, code: 'billing_required', status: 403 });
    if (!result.ok) expect(result.message).toContain('Billing');
  });

  it('sends Gemini keys only as headers, never in URL or request body', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-secret');
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) }));
    vi.stubGlobal('fetch', fetchMock);
    await new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'hello' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain('gemini-secret');
    expect(init.headers).toMatchObject({ 'x-goog-api-key': 'gemini-secret' });
    expect(init.body as string).not.toContain('gemini-secret');
  });

  it('requests URL context for a supported Gemini model only when explicitly enabled', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'تم تحليل الصفحة' }] } }] }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await new CloudModelService().generateResponse({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      userMessage: 'لخص https://example.com/article',
      urlContext: true,
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.tools).toEqual([{ url_context: {} }]);
  });

  it('reports a missing key without making a network request', async () => {
    const service = new CloudModelService();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(service.testConnection('openai')).resolves.toMatchObject({ ok: false, code: 'missing_key' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps Gemini thought parts separate from the assistant answer', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [
        { text: 'تحليل داخلي', thought: true },
        { text: 'الإجابة النهائية' },
      ] } }] }),
    })));

    const result = await new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'سؤال', thinking: true });
    expect(result).toEqual({ text: 'الإجابة النهائية', reasoning: 'تحليل داخلي' });
  });

  it('retries a transient 503 with exponential backoff and then succeeds', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    const signal = new AbortController().signal;
    const removeListener = vi.spyOn(signal, 'removeEventListener');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ error: { message: 'temporarily unavailable' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'نجح بعد المحاولة' }] } }] }) });
    vi.stubGlobal('fetch', fetchMock);

    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'retry', signal });
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe('نجح بعد المحاولة');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('retries a network failure but never retries a 403 access error', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    const networkFetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'network recovered' }] } }] }) });
    vi.stubGlobal('fetch', networkFetch);
    const networkPending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'network' });
    await vi.advanceTimersByTimeAsync(500);
    await expect(networkPending).resolves.toBe('network recovered');
    expect(networkFetch).toHaveBeenCalledTimes(2);

    const forbiddenFetch = vi.fn().mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: { message: 'forbidden' } }) });
    vi.stubGlobal('fetch', forbiddenFetch);
    await expect(new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'forbidden' })).rejects.toMatchObject({ status: 403 });
    expect(forbiddenFetch).toHaveBeenCalledTimes(1);
  });

  it('includes historical user images in OpenAI Responses input', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('openai-key');
    const fetchMock = vi.fn(async (_url: string, _options: RequestInit) => ({ ok: true, json: async () => ({ output_text: 'reply' }) }));
    vi.stubGlobal('fetch', fetchMock);

    await new CloudModelService().generateResponse({
      provider: 'openai', model: 'gpt-6.2-astra', userMessage: 'current',
      history: [{ role: 'user', content: 'old question', attachments: [{ type: 'image', name: 'old.png', mimeType: 'image/png', base64: 'historic-image-data' }] }],
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.input[0]).toMatchObject({ role: 'user', content: [
      { type: 'input_text', text: 'old question' },
      { type: 'input_image', image_url: 'data:image/png;base64,historic-image-data' },
    ] });
  });

  it('does not retry a transient stream failure after exposing a delta', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"candidates":[{"content":{"parts":[{"text":"partial"}]}}]}\n'));
        setTimeout(() => controller.error(new TypeError('network connection lost')), 0);
      },
    });
    const fetchMock = vi.fn(async () => ({ ok: true, body: stream }));
    vi.stubGlobal('fetch', fetchMock);
    const onDelta = vi.fn();

    await expect(new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'stream', onDelta }))
      .rejects.toThrow('network connection lost');
    expect(onDelta).toHaveBeenCalledWith({ text: 'partial' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops waiting for a retry when the request is aborted', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('gemini-key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({ error: { message: 'temporary' } }) }));
    const controller = new AbortController();
    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'abort', signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toThrow('تم إلغاء طلب النموذج السحابي');
  });
});

describe('stage02 historic attachment payload integration', () => {
  it.each(['gemini', 'openai', 'anthropic', 'openrouter'] as const)('keeps original snapshot and updated settings in %s payload once', async provider => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    const fetchMock = vi.fn(async (_url: string, _options: RequestInit) => ({ ok: true, json: async () => provider === 'gemini'
      ? { candidates: [{ content: { parts: [{ text: 'reply' }] } }] }
      : provider === 'anthropic' ? { content: [{ type: 'text', text: 'reply' }] }
      : { choices: [{ message: { content: 'reply' } }] } }));
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    const result = await new CloudModelService().generateResponse({ provider, model: 'fixture-model', userMessage: 'target-once', systemPrompt: 'updated-system',
      temperature: 0.12, topP: 0.4, maxOutputTokens: 33, signal,
      history: [{ role: 'user', content: 'historic-source', attachments: [{ type: 'image', name: 'original', mimeType: 'image/png', base64: 'snapshot-sentinel' }] }] });
    expect(result).toBe('reply'); expect(fetchMock).toHaveBeenCalledTimes(1);
    const options = fetchMock.mock.calls[0][1] as RequestInit;
    expect(options.signal).toBeInstanceOf(AbortSignal); expect(options.signal).not.toBe(signal); const body = JSON.parse(options.body as string); const text = options.body as string;
    expect(text).toContain('snapshot-sentinel'); expect(text).toContain('historic-source'); expect(text.split('target-once')).toHaveLength(2); expect(text).toContain('updated-system');
    if (provider === 'gemini') expect(body.generationConfig).toMatchObject({ temperature: 0.12, topP: 0.4, maxOutputTokens: 33 });
    else expect(body).toMatchObject({ temperature: 0.12, top_p: 0.4, max_tokens: 33 });
  });

  it('rejects a stalled provider request after the configured timeout', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'timeout', timeoutMs: 1_000 });
    const rejected = expect(pending).rejects.toThrow('انتهت مهلة الاتصال');
    await vi.advanceTimersByTimeAsync(1_000);
    await rejected;
  });

  it('keeps the timeout active while reading a successful response body', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    const sourceSignal = new AbortController().signal;
    const removeListener = vi.spyOn(sourceSignal, 'removeEventListener');
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal | undefined;
      return { ok: true, json: () => new Promise<never>(() => undefined) } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'stalled body', signal: sourceSignal, timeoutMs: 1_000 });
    const rejected = expect(pending).rejects.toThrow('انتهت مهلة الاتصال بمزود الذكاء الاصطناعي');
    await vi.advanceTimersByTimeAsync(1_000);
    await rejected;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  it('keeps the timeout active while reading an error response body', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal | undefined;
      return { ok: false, status: 503, json: () => new Promise<never>(() => undefined) } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'stalled error body', timeoutMs: 1_000 });
    const rejected = expect(pending).rejects.toThrow('انتهت مهلة الاتصال بمزود الذكاء الاصطناعي');
    await vi.advanceTimersByTimeAsync(1_000);
    await rejected;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestSignal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts body consumption when the caller cancels after response headers', async () => {
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    const controller = new AbortController();
    let requestSignal: AbortSignal | undefined;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal as AbortSignal | undefined;
      return { ok: true, json: () => new Promise<never>(() => undefined) } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'abort body', signal: controller.signal, timeoutMs: 60_000 });
    const rejected = expect(pending).rejects.toThrow('تم إلغاء طلب النموذج السحابي');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();
    await rejected;

    expect(requestSignal?.aborted).toBe(true);
  });

  it('clears the timeout and source abort listener after consuming a response body', async () => {
    vi.useFakeTimers();
    vi.mocked(SecureStore.getItemAsync).mockResolvedValue('fixture-key-not-real');
    const sourceSignal = new AbortController().signal;
    const removeListener = vi.spyOn(sourceSignal, 'removeEventListener');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: 'body consumed' }] } }] }),
    })));

    await expect(new CloudModelService().generateResponse({ provider: 'gemini', model: 'fixture-model', userMessage: 'cleanup', signal: sourceSignal, timeoutMs: 5_000 }))
      .resolves.toBe('body consumed');

    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});

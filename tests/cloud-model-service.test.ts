import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

import { CloudModelService } from '../lib/cloud-model-service';
import * as SecureStore from 'expo-secure-store';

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
    expect(options.signal).toBe(signal); const body = JSON.parse(options.body as string); const text = options.body as string;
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
});

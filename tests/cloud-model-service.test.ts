import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

import { CloudModelService } from '../lib/cloud-model-service';
import * as SecureStore from 'expo-secure-store';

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

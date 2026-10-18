import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import { CloudModelService } from '../lib/cloud-model-service';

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
});

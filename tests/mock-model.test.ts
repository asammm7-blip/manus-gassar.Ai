import { describe, expect, it, vi } from 'vitest';
import { generateMockResponse, MOCK_MODEL } from '@/lib/mock-model-service';

describe('gassar.ai development mock model', () => {
  it('is explicitly selectable but never active by default', () => {
    expect(MOCK_MODEL.id).toBe('gassar-ai-mock');
    expect(MOCK_MODEL.name).toBe('gassar.ai');
    expect(MOCK_MODEL.source).toBe('mock');
    expect(MOCK_MODEL.isActive).toBe(false);
    expect(MOCK_MODEL.path).toBe('');
  });

  it('streams a local development response without network access', async () => {
    const chunks: string[] = [];
    const result = await generateMockResponse('مرحبا', new AbortController().signal, (delta) => {
      if (delta.text) chunks.push(delta.text);
    });
    expect(result.text).toContain('gassar.ai');
    expect(chunks.join('')).toBe(result.text);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('stops when the request is aborted', async () => {
    const controller = new AbortController();
    const onDelta = vi.fn((delta: { text?: string }) => {
      if (delta.text) controller.abort();
    });
    await expect(generateMockResponse('اختبار', controller.signal, onDelta)).rejects.toThrow('cancelled');
  });
});

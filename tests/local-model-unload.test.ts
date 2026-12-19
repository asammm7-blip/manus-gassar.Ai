import { describe, expect, it, vi } from 'vitest';
import { unloadActiveLocalModel } from '../lib/local-model-unload';

describe('active GGUF unload lifecycle', () => {
  it('cancels chat generation, releases the native context, then clears selection', async () => {
    const events: string[] = [];
    await unloadActiveLocalModel({
      cancelGeneration: async () => { events.push('cancel'); },
      deactivateModel: async () => { events.push('deactivate'); },
      clearActiveModel: async () => { events.push('clear-selection'); },
    });

    expect(events).toEqual(['cancel', 'deactivate', 'clear-selection']);
  });

  it('keeps the selected model when native release fails', async () => {
    const clearActiveModel = vi.fn(async () => undefined);
    await expect(unloadActiveLocalModel({
      cancelGeneration: async () => undefined,
      deactivateModel: async () => { throw new Error('native release failed'); },
      clearActiveModel,
    })).rejects.toThrow('native release failed');

    expect(clearActiveModel).not.toHaveBeenCalled();
  });

  it('does not attempt native release when chat cancellation fails', async () => {
    const deactivateModel = vi.fn(async () => undefined);
    const clearActiveModel = vi.fn(async () => undefined);
    await expect(unloadActiveLocalModel({
      cancelGeneration: async () => { throw new Error('cancel failed'); },
      deactivateModel,
      clearActiveModel,
    })).rejects.toThrow('cancel failed');

    expect(deactivateModel).not.toHaveBeenCalled();
    expect(clearActiveModel).not.toHaveBeenCalled();
  });
});

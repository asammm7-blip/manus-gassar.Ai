import { describe, expect, it, vi } from 'vitest';
import { releaseLocalModelContext, unloadActiveLocalModel } from '../lib/local-model-unload';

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

  it('releases the base context even when multimodal teardown fails', async () => {
    const release = vi.fn(async () => undefined);
    await expect(releaseLocalModelContext({
      releaseMultimodal: async () => { throw new Error('projector release failed'); },
      release,
    })).rejects.toThrow('projector release failed');

    expect(release).toHaveBeenCalledOnce();
  });

  it('preserves a base-context release failure when both teardown steps fail', async () => {
    const release = vi.fn(async () => { throw new Error('context release failed'); });
    await expect(releaseLocalModelContext({
      releaseMultimodal: async () => { throw new Error('projector release failed'); },
      release,
    })).rejects.toThrow('context release failed');

    expect(release).toHaveBeenCalledOnce();
  });
});

import { describe, expect, it, vi } from 'vitest';

import { buildLocalRuntimeProfiles, hasRuntimeMemoryHeadroom } from '../lib/local-runtime-config';
import { LocalModelOperationGate } from '../lib/local-model-operation-gate';
import { supportsMultimodalInput } from '../lib/local-model-multimodal';
import { removeModelRecordTransaction } from '../lib/model-delete-transaction';

describe('adaptive GGUF runtime profiles', () => {
  it('accepts audio-only projectors but rejects projectors without media support', () => {
    expect(supportsMultimodalInput({ vision: false, audio: true })).toBe(true);
    expect(supportsMultimodalInput({ vision: true, audio: false })).toBe(true);
    expect(supportsMultimodalInput({ vision: false, audio: false })).toBe(false);
    expect(supportsMultimodalInput(undefined)).toBe(false);
  });

  it('uses bounded GPU layers and a CPU fallback on a capable device', () => {
    const profiles = buildLocalRuntimeProfiles({
      modelBytes: 3 * 1024 * 1024 * 1024,
      totalMemoryBytes: 12 * 1024 * 1024 * 1024,
      usedMemoryBytes: 2 * 1024 * 1024 * 1024,
    });

    expect(profiles[0]).toMatchObject({ n_ctx: 4096, n_gpu_layers: 48 });
    expect(profiles.at(-1)).toMatchObject({ n_ctx: 4096, n_gpu_layers: 0 });
    expect(profiles.every((profile) => profile.n_gpu_layers >= 0 && profile.n_gpu_layers <= 48)).toBe(true);
    expect(profiles.every((profile) => profile.n_ctx === 4096)).toBe(true);
  });

  it('starts conservatively for a constrained device and always provides CPU fallback', () => {
    const profiles = buildLocalRuntimeProfiles({
      modelBytes: 5 * 1024 * 1024 * 1024,
      totalMemoryBytes: 4 * 1024 * 1024 * 1024,
      usedMemoryBytes: 3 * 1024 * 1024 * 1024,
    });

    expect(profiles[0]).toMatchObject({ n_ctx: 2048, n_gpu_layers: 0 });
    expect(profiles).toHaveLength(1);
  });

  it('honors explicit context and GPU offload selections without silently changing them', () => {
    const resources = { modelBytes: 2 * 1024 * 1024 * 1024, totalMemoryBytes: 12 * 1024 * 1024 * 1024, usedMemoryBytes: 2 * 1024 * 1024 * 1024 };
    expect(buildLocalRuntimeProfiles(resources, { n_ctx: 8192, n_gpu_layers: 16 })).toEqual([
      { n_ctx: 8192, n_batch: 384, n_ubatch: 128, n_parallel: 1, n_gpu_layers: 16 },
    ]);
    expect(buildLocalRuntimeProfiles(resources, { n_ctx: 4096, n_gpu_layers: 0 })).toEqual([
      { n_ctx: 4096, n_batch: 128, n_ubatch: 64, n_parallel: 1, n_gpu_layers: 0 },
    ]);
  });

  it('keeps the selected automatic context size when reducing GPU offload', () => {
    const profiles = buildLocalRuntimeProfiles({ modelBytes: 2 * 1024 * 1024 * 1024, totalMemoryBytes: 12 * 1024 * 1024 * 1024, usedMemoryBytes: 2 * 1024 * 1024 * 1024 });
    expect(profiles.map((profile) => profile.n_ctx)).toEqual([4096, 4096, 4096]);
  });

  it('uses a conservative fallback when native memory telemetry is unavailable', () => {
    const profiles = buildLocalRuntimeProfiles({ modelBytes: 2 * 1024 * 1024 * 1024 });

    expect(profiles.at(-1)?.n_gpu_layers).toBe(0);
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ n_ctx: 1536, n_batch: 64, n_gpu_layers: 0 });
    expect(profiles.every((profile) => profile.n_batch >= profile.n_ubatch)).toBe(true);
  });

  it('falls back to a smaller CPU context for a large model when memory telemetry is unavailable', () => {
    const profiles = buildLocalRuntimeProfiles({ modelBytes: 6 * 1024 * 1024 * 1024 });
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({ n_ctx: 1536, n_batch: 64, n_gpu_layers: 0 });
  });

  it('accounts for memory reclaimed from the previous model during a switch', () => {
    const total = 4 * 1024 * 1024 * 1024;
    const used = 3.5 * 1024 * 1024 * 1024;
    const model = 1.5 * 1024 * 1024 * 1024;
    expect(hasRuntimeMemoryHeadroom(total, used, model)).toBe(false);
    expect(hasRuntimeMemoryHeadroom(total, used, model, 2 * 1024 * 1024 * 1024)).toBe(true);
  });

  it('treats zero used memory as valid telemetry and unknown telemetry as optional', () => {
    expect(hasRuntimeMemoryHeadroom(4 * 1024 * 1024 * 1024, 0, 1 * 1024 * 1024 * 1024)).toBe(true);
    expect(hasRuntimeMemoryHeadroom(undefined, undefined, 1 * 1024 * 1024 * 1024)).toBeNull();
  });

  it('does not admit context release while generation owns the GGUF context', () => {
    const gate = new LocalModelOperationGate();
    const releaseGeneration = gate.tryBeginGeneration();
    expect(releaseGeneration).toBeTypeOf('function');
    expect(gate.tryBeginModelChange()).toBeNull();
    expect(gate.activeKind).toBe('generation');
    releaseGeneration?.();
    expect(gate.activeKind).toBeNull();
    expect(gate.tryBeginModelChange()).toBeTypeOf('function');
  });

  it('does not admit generation while a GGUF context is being activated or released', () => {
    const gate = new LocalModelOperationGate();
    const releaseModelChange = gate.tryBeginModelChange();
    expect(gate.tryBeginGeneration()).toBeNull();
    releaseModelChange?.();
    const releaseGeneration = gate.tryBeginGeneration();
    expect(gate.tryBeginGeneration()).toBeNull();
    releaseGeneration?.();
    expect(gate.tryBeginGeneration()).toBeTypeOf('function');
  });
});

describe('GGUF model deletion transaction', () => {
  it('restores the model registry and keeps owned files when persistence fails', async () => {
    const first = { name: 'first' };
    const target = { name: 'target' };
    const last = { name: 'last' };
    const models = new Map([['first', first], ['target', target], ['last', last]]);
    const deleteOwnedFiles = vi.fn(async () => undefined);

    await expect(removeModelRecordTransaction(
      models,
      'target',
      async () => { throw new Error('storage unavailable'); },
      deleteOwnedFiles,
    )).rejects.toThrow('storage unavailable');

    expect(Array.from(models.entries())).toEqual([['first', first], ['target', target], ['last', last]]);
    expect(deleteOwnedFiles).not.toHaveBeenCalled();
  });

  it('persists registry removal before deleting only the removed model files', async () => {
    const target = { path: 'app-owned/model.gguf' };
    const models = new Map([['target', target], ['other', { path: 'other.gguf' }]]);
    const events: string[] = [];

    await expect(removeModelRecordTransaction(
      models,
      'target',
      async () => { events.push('persist'); },
      async (model) => { events.push(`delete:${model.path}`); },
    )).resolves.toBe(true);

    expect(events).toEqual(['persist', 'delete:app-owned/model.gguf']);
    expect(models.has('target')).toBe(false);
    expect(models.has('other')).toBe(true);
  });

  it('does not attempt file cleanup when the model record is absent', async () => {
    const models = new Map<string, { path: string }>();
    const persist = vi.fn(async () => undefined);
    const deleteOwnedFiles = vi.fn(async () => undefined);

    await expect(removeModelRecordTransaction(models, 'missing', persist, deleteOwnedFiles)).resolves.toBe(false);
    expect(persist).not.toHaveBeenCalled();
    expect(deleteOwnedFiles).not.toHaveBeenCalled();
  });
});

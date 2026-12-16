import { describe, expect, it } from 'vitest';

import { buildLocalRuntimeProfiles, hasRuntimeMemoryHeadroom } from '../lib/local-runtime-config';
import { LocalModelOperationGate } from '../lib/local-model-operation-gate';

describe('adaptive GGUF runtime profiles', () => {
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

  it('keeps the selected automatic context size when reducing GPU offload', () => {\n    const profiles = buildLocalRuntimeProfiles({ modelBytes: 2 * 1024 * 1024 * 1024, totalMemoryBytes: 12 * 1024 * 1024 * 1024, usedMemoryBytes: 2 * 1024 * 1024 * 1024 });\n    expect(profiles.map((profile) => profile.n_ctx)).toEqual([4096, 4096, 4096]);\n  });\n\n  it('uses a conservative fallback when native memory telemetry is unavailable', () => {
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

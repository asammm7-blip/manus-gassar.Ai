import { describe, expect, it } from 'vitest';

import { buildLocalRuntimeProfiles } from '../lib/local-runtime-config';

describe('adaptive GGUF runtime profiles', () => {
  it('uses bounded GPU layers and a CPU fallback on a capable device', () => {
    const profiles = buildLocalRuntimeProfiles({
      modelBytes: 3 * 1024 * 1024 * 1024,
      totalMemoryBytes: 12 * 1024 * 1024 * 1024,
      usedMemoryBytes: 2 * 1024 * 1024 * 1024,
    });

    expect(profiles[0]).toMatchObject({ n_ctx: 4096, n_gpu_layers: 48 });
    expect(profiles.at(-1)).toMatchObject({ n_ctx: 2048, n_gpu_layers: 0 });
    expect(profiles.every((profile) => profile.n_gpu_layers >= 0 && profile.n_gpu_layers <= 48)).toBe(true);
    expect(profiles.every((profile) => profile.n_ctx >= 1536 && profile.n_ctx <= 4096)).toBe(true);
  });

  it('starts conservatively for a constrained device and always provides CPU fallback', () => {
    const profiles = buildLocalRuntimeProfiles({
      modelBytes: 5 * 1024 * 1024 * 1024,
      totalMemoryBytes: 4 * 1024 * 1024 * 1024,
      usedMemoryBytes: 3 * 1024 * 1024 * 1024,
    });

    expect(profiles[0]).toMatchObject({ n_ctx: 1536, n_gpu_layers: 0 });
    expect(profiles).toHaveLength(1);
  });

  it('uses a conservative fallback when native memory telemetry is unavailable', () => {
    const profiles = buildLocalRuntimeProfiles({ modelBytes: 2 * 1024 * 1024 * 1024 });

    expect(profiles.at(-1)?.n_gpu_layers).toBe(0);
    expect(profiles.every((profile) => profile.n_ctx <= 4096)).toBe(true);
    expect(profiles.every((profile) => profile.n_batch >= profile.n_ubatch)).toBe(true);
  });
});

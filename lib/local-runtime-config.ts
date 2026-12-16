const GB = 1024 * 1024 * 1024;
export const MIN_RUNTIME_MEMORY_BUFFER_BYTES = 512 * 1024 * 1024;

export function hasRuntimeMemoryHeadroom(
  totalMemoryBytes: number | null | undefined,
  usedMemoryBytes: number | null | undefined,
  modelBytes: number,
  reclaimableBytes = 0,
): boolean | null {
  const total = Number(totalMemoryBytes);
  const used = Number(usedMemoryBytes);
  if (!Number.isFinite(total) || !Number.isFinite(used) || total <= used || used < 0) return null;
  const availableAfterRelease = total - used + Math.max(0, Number(reclaimableBytes) || 0);
  return availableAfterRelease >= Math.max(MIN_RUNTIME_MEMORY_BUFFER_BYTES, modelBytes * 0.5);
}

export interface LocalRuntimeResources {
  totalMemoryBytes?: number | null;
  usedMemoryBytes?: number | null;
  modelBytes: number;
}

export interface LocalRuntimeProfile {
  n_ctx: number;
  n_batch: number;
  n_ubatch: number;
  n_parallel: 1;
  n_gpu_layers: number;
}

/**
 * Builds bounded attempts from the memory available to the app. The first
 * attempt uses a conservative GPU layer count rather than the old 99-layer
 * hard request; later attempts reduce GPU pressure and finally use CPU.
 */
export function buildLocalRuntimeProfiles(resources: LocalRuntimeResources, requested?: { n_ctx?: number; n_gpu_layers?: number }): LocalRuntimeProfile[] {
  const total = Number(resources.totalMemoryBytes);
  const used = Number(resources.usedMemoryBytes);
  const hasTelemetry = Number.isFinite(total) && total > 0 && Number.isFinite(used) && used >= 0 && total > used;
  // Without trustworthy device telemetry, assume a low-memory (<=8 GB) phone.
  // Keep the fallback CPU-only and cap the estimated working budget.
  const available = hasTelemetry
    ? total - used
    : Math.min(3 * GB, Math.max(1.5 * GB, resources.modelBytes * 0.5));
  const modelBytes = Math.max(1, Number(resources.modelBytes) || 1);
  const ratio = available / modelBytes;
  const automaticContext = hasTelemetry && available >= 8 * GB && ratio >= 1.5 ? 4096 : hasTelemetry && available >= 4 * GB && ratio >= 1.1 ? 3072 : 2048;\n  const context = Math.max(512, Math.min(32768, Math.trunc(requested?.n_ctx ?? automaticContext)));
  const automaticGpuLayers = !hasTelemetry ? 0 : available >= 8 * GB && ratio >= 1.5 ? 48 : available >= 4 * GB && ratio >= 1.1 ? 24 : available >= 2 * GB && ratio >= 0.8 ? 12 : 0;\n  const gpuLayers = requested?.n_gpu_layers == null || requested.n_gpu_layers < 0 ? automaticGpuLayers : Math.max(0, Math.min(99, Math.trunc(requested.n_gpu_layers)));
  const gpuBatch = context >= 4096 ? 384 : context >= 3072 ? 256 : 128;
  const cpuContext = Math.min(context, ratio < 1 ? 1536 : 2048);
  const cpuBatch = cpuContext >= 2048 ? 128 : 64;
  const profiles: LocalRuntimeProfile[] = [];
  if (gpuLayers > 0) {
    profiles.push({ n_ctx: context, n_batch: gpuBatch, n_ubatch: Math.min(128, gpuBatch), n_parallel: 1, n_gpu_layers: gpuLayers });
    if (requested?.n_gpu_layers == null || requested.n_gpu_layers < 0) profiles.push({ n_ctx: Math.min(context, 2048), n_batch: 128, n_ubatch: 64, n_parallel: 1, n_gpu_layers: Math.max(4, Math.floor(gpuLayers / 2)) });
  }
  if (requested?.n_gpu_layers == null || requested.n_gpu_layers < 0) profiles.push({ n_ctx: cpuContext, n_batch: cpuBatch, n_ubatch: Math.min(64, cpuBatch), n_parallel: 1, n_gpu_layers: 0 });\n  else if (gpuLayers === 0) profiles.push({ n_ctx: context, n_batch: cpuBatch, n_ubatch: Math.min(64, cpuBatch), n_parallel: 1, n_gpu_layers: 0 });
  return profiles.filter((profile, index, all) => all.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(profile)) === index);
}

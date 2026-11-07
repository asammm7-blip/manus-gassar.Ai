import { initLlama, loadLlamaModelInfo } from 'llama.rn';
import type { ContextParams } from 'llama.rn';
import type { GgufContext, GgufModelInfo } from './gguf-runtime';

export async function loadGgufModelInfo(modelPath: string): Promise<GgufModelInfo> {
  return (await loadLlamaModelInfo(modelPath)) as GgufModelInfo;
}

export async function initGgufModel(options: Record<string, unknown>, onProgress?: (progress: number) => void): Promise<GgufContext> {
  const context = await initLlama(options as ContextParams, onProgress);
  return context as unknown as GgufContext;
}

import type { RuntimeModule } from './session';

export function isWebRuntime(): boolean {
  return false;
}

export async function getRuntimeModule(): Promise<RuntimeModule> {
  throw new Error('لم يتم تحديد منصة ONNX Runtime');
}

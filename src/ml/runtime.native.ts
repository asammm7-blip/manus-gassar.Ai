import * as ort from 'onnxruntime-react-native';
import type { RuntimeModule } from './session';

export function isWebRuntime(): boolean {
  return false;
}

export async function getRuntimeModule(): Promise<RuntimeModule> {
  return ort as unknown as RuntimeModule;
}

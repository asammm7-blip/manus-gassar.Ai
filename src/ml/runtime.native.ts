import type { RuntimeModule } from './session';

export function isWebRuntime(): boolean {
  return false;
}

/**
 * Expo Go does not ship the custom ONNX native module. Keep this import lazy so
 * the online experience can boot in Expo Go; local ONNX activation requires a
 * Development Build containing onnxruntime-react-native.
 */
export async function getRuntimeModule(): Promise<RuntimeModule> {
  try {
    const ort = await import('onnxruntime-react-native');
    return ort as unknown as RuntimeModule;
  } catch (error) {
    throw new Error(
      `تشغيل النموذج المحلي يحتاج Development Build يحتوي ONNX Runtime، وليس Expo Go: ${String(error)}`,
    );
  }
}

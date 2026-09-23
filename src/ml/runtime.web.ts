import type { RuntimeModule } from './session';

/**
 * Expo's Metro web preview cannot bundle the WASM worker used by onnxruntime-web.
 * Native builds use runtime.native.ts and the real onnxruntime-react-native module.
 */
export function isWebRuntime(): boolean {
  return true;
}

export async function getRuntimeModule(): Promise<RuntimeModule> {
  throw new Error(
    'تشغيل نماذج ONNX المحلي متاح في نسخة Android/iOS الأصلية. استخدم وضع أونلاين في معاينة الويب.',
  );
}

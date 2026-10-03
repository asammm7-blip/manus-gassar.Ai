export const MAX_SAFE_MODEL_BYTES = 512 * 1024 * 1024;
export const SUPPORTED_MODEL_EXTENSIONS = ['onnx', 'ort'] as const;

export function getModelExtension(nameOrUri: string): string {
  const withoutQuery = nameOrUri.split(/[?#]/, 1)[0] ?? nameOrUri;
  const fileName = withoutQuery.split('/').pop() ?? withoutQuery;
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex >= 0 ? fileName.slice(dotIndex + 1).toLowerCase() : '';
}

export function sanitizeModelFileName(name: string): string {
  const baseName = name.split(/[?#]/, 1)[0]?.split('/').pop() || 'model.onnx';
  return baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'model.onnx';
}

export function validateModelMetadata(nameOrUri: string, size: number | undefined): string | null {
  const extension = getModelExtension(nameOrUri);
  if (!SUPPORTED_MODEL_EXTENSIONS.includes(extension as (typeof SUPPORTED_MODEL_EXTENSIONS)[number])) {
    return 'نوع الملف غير مدعوم. اختر نموذجاً بامتداد .onnx أو .ort فقط.';
  }
  if (!size || size <= 0) {
    return 'ملف النموذج فارغ أو تعذر قراءة حجمه.';
  }
  if (size > MAX_SAFE_MODEL_BYTES) {
    return 'حجم النموذج أكبر من الحد الآمن للهاتف (512 ميغابايت). استخدم نموذج ONNX مضغوطاً أو مكمماً.';
  }
  return null;
}

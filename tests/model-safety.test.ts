import { describe, expect, it } from 'vitest';
import {
  MAX_SAFE_MODEL_BYTES,
  getModelExtension,
  sanitizeModelFileName,
  validateModelMetadata,
} from '../src/ml/model-safety';

describe('Local model safety checks', () => {
  it('يستخرج امتداد ONNX من URI يحتوي على query string', () => {
    expect(getModelExtension('content://picker/model.onnx?token=1')).toBe('onnx');
    expect(getModelExtension('/cache/model.ORT')).toBe('ort');
  });

  it('يرفض الملفات غير المدعومة والفارغة والكبيرة', () => {
    expect(validateModelMetadata('model.gguf', 100)).toContain('غير مدعوم');
    expect(validateModelMetadata('model.onnx', 0)).toContain('فارغ');
    expect(validateModelMetadata('model.onnx', MAX_SAFE_MODEL_BYTES + 1)).toContain('512');
  });

  it('يقبل ملف ONNX بالحجم الصحيح وينظف الاسم', () => {
    expect(validateModelMetadata('model.onnx', 1024)).toBeNull();
    expect(sanitizeModelFileName('نموذج تجريبي.onnx')).toMatch(/^_+\.onnx$/);
  });
});

import { describe, expect, it } from 'vitest';
import {
  MAX_SAFE_MODEL_BYTES,
  getModelExtension,
  sanitizeModelFileName,
  validateModelMetadata,
} from '../src/ml/model-safety';

describe('GGUF local model safety checks', () => {
  it('يستخرج امتداد GGUF من URI يحتوي على query string', () => {
    expect(getModelExtension('content://picker/model.gguf?token=1')).toBe('gguf');
    expect(getModelExtension('/models/Qwen3-8B-GGUF.GGUF')).toBe('gguf');
  });

  it('يرفض الملفات غير المدعومة والفارغة فقط', () => {
    expect(validateModelMetadata('model.onnx', 100)).toContain('GGUF');
    expect(validateModelMetadata('model.gguf', 0)).toContain('فارغ');
    expect(validateModelMetadata('model.gguf', 10 * 1024 * 1024 * 1024)).toBeNull();
  });

  it('يقبل نموذجاً كبيراً بحجم 10GB وينظف الاسم', () => {
    expect(validateModelMetadata('model.gguf', 10 * 1024 * 1024 * 1024)).toBeNull();
    expect(MAX_SAFE_MODEL_BYTES).toBeGreaterThan(10 * 1024 * 1024 * 1024);
    expect(sanitizeModelFileName('نموذج تجريبي.gguf')).toMatch(/^_+\.gguf$/);
  });
});

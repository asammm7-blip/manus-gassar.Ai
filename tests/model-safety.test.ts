import { describe, expect, it } from 'vitest';
import {
  MAX_SAFE_MODEL_BYTES,
  getDisplayModelName,
  getModelExtension,
  isMultimodalProjectorFile,
  sanitizeModelFileName,
  validateGgufRuntimeInfo,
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

  it('ينظف UUID من اسم النموذج المعروض للمستخدم', () => {
    expect(getDisplayModelName('b8889b51-2a61-4a8e-a0a4-c6a482a70f4b 4b.gguf')).toBe('4b.gguf');
  });

  it('يميز ملف Projector المرافق عن نموذج GGUF الرئيسي', () => {
    expect(isMultimodalProjectorFile('mmproj-model-f16.gguf')).toBe(true);
    expect(isMultimodalProjectorFile('Qwen2-VL-7B-Instruct.gguf')).toBe(false);
  });

  it('يرفض metadata التي لا تملك Chat Template للمحادثة', () => {
    expect(validateGgufRuntimeInfo({ isChatTemplateSupported: false })).toContain('Chat Template');
    expect(validateGgufRuntimeInfo({ isChatTemplateSupported: false }, false)).toBeNull();
    expect(validateGgufRuntimeInfo({ isChatTemplateSupported: true, metadata: {} })).toBeNull();
  });

  it('يتحقق من مؤشرات Chat Template الفعلية التي يعيدها llama.rn', () => {
    expect(validateGgufRuntimeInfo({ chatTemplates: { llamaChat: false, jinja: { default: false } } })).toContain('llama-chat');
    expect(validateGgufRuntimeInfo({ chatTemplates: { llamaChat: true } })).toBeNull();
    expect(validateGgufRuntimeInfo({ chatTemplates: { jinja: { default: true } } })).toBeNull();
  });

  it('يرفض نموذج المحادثة الذي يعلن tokenizer.ggml.model=none', () => {
    expect(validateGgufRuntimeInfo({ metadata: { 'tokenizer.ggml.model': 'none' } })).toContain('Tokenizer');
    expect(validateGgufRuntimeInfo({ metadata: { 'tokenizer.ggml.model': 'llama' } })).toBeNull();
  });
});

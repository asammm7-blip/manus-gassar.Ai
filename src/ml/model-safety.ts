export const MAX_SAFE_MODEL_BYTES = 16 * 1024 * 1024 * 1024;
export const SUPPORTED_MODEL_EXTENSIONS = ['gguf'] as const;

export interface GgufRuntimeInfo {
  isChatTemplateSupported?: boolean;
  chatTemplates?: {
    llamaChat?: boolean;
    jinja?: { default?: boolean };
  };
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export function isMultimodalProjectorFile(name: string): boolean {
  return /(?:^|[._-])mmproj(?:[._-]|$)/i.test(name);
}

export function getModelExtension(nameOrUri: string): string {
  const withoutQuery = nameOrUri.split(/[?#]/, 1)[0] ?? nameOrUri;
  const fileName = withoutQuery.split('/').pop() ?? withoutQuery;
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex >= 0 ? fileName.slice(dotIndex + 1).toLowerCase() : '';
}

export function sanitizeModelFileName(name: string): string {
  const baseName = name.split(/[?#]/, 1)[0]?.split('/').pop() || 'model.gguf';
  return baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'model.gguf';
}

/** اسم قصير وواضح للعرض في واجهة التطبيق، مع إبقاء امتداد GGUF. */
export function getDisplayModelName(name: string): string {
  const baseName = name.split(/[?#]/, 1)[0]?.split('/').pop() || 'model.gguf';
  const withoutUuid = baseName.replace(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[\s_-]*/i,
    '',
  );
  return (withoutUuid || baseName).replace(/\s+/g, ' ').trim().slice(0, 96) || 'model.gguf';
}

export function validateModelMetadata(nameOrUri: string, size: number | undefined): string | null {
  const extension = getModelExtension(nameOrUri);
  if (!SUPPORTED_MODEL_EXTENSIONS.includes(extension as (typeof SUPPORTED_MODEL_EXTENSIONS)[number])) {
    return 'نوع الملف غير مدعوم. اختر نموذجاً بصيغة GGUF وامتداد .gguf فقط.';
  }
  if (!size || size <= 0) return 'ملف نموذج GGUF فارغ أو تعذر قراءة حجمه.';
  if (size > MAX_SAFE_MODEL_BYTES) {
    return 'حجم نموذج GGUF أكبر من 16GB، وهو خارج نطاق التخزين الآمن على الهاتف.';
  }
  return null;
}

/**
 * Metadata loading is an actual GGUF/runtime check; file extension and size
 * alone do not prove that llama.rn can run a conversational model.
 */
export function validateGgufRuntimeInfo(info: GgufRuntimeInfo, requireChatTemplate = true): string | null {
  if (!info || typeof info !== 'object') return 'تعذر قراءة metadata لنموذج GGUF.';
  if (requireChatTemplate && info.isChatTemplateSupported === false) {
    return 'نموذج GGUF لا يملك Chat Template مدعوماً للمحادثة في llama.rn.';
  }
  if (info.metadata != null && (typeof info.metadata !== 'object' || Array.isArray(info.metadata))) {
    return 'metadata نموذج GGUF غير صالحة.';
  }
  if (requireChatTemplate && info.chatTemplates && typeof info.chatTemplates === 'object') {
    const hasLlamaChat = info.chatTemplates.llamaChat === true;
    const hasJinjaTemplate = info.chatTemplates.jinja?.default === true;
    if (!hasLlamaChat && !hasJinjaTemplate) {
      return 'نموذج GGUF لا يملك قالب محادثة صالحاً في llama.rn (llama-chat أو Jinja).';
    }
  }
  if (requireChatTemplate && typeof info.metadata?.['tokenizer.ggml.model'] === 'string') {
    const tokenizer = String(info.metadata['tokenizer.ggml.model']).toLowerCase();
    if (tokenizer === 'none') return 'نموذج GGUF لا يملك Tokenizer نصياً صالحاً للمحادثة.';
  }
  return null;
}

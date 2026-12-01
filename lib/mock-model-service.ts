import type { LocalModel, LocalGenerationResult } from './local-model-manager';

export const MOCK_MODEL_ID = 'gassar-ai-mock';

/** نموذج تطويري لا يُحمّل أي ملف ولا يُختار تلقائياً. */
export const MOCK_MODEL: LocalModel = {
  id: MOCK_MODEL_ID,
  name: 'gassar.ai',
  path: '',
  size: 0,
  type: 'language',
  isLoaded: false,
  isActive: false,
  version: 'development-mock',
  description: 'محاكي ردود مؤقت للتطوير والاختبار فقط',
  source: 'mock',
  capabilities: {
    vision: false,
    thinking: false,
    tools: false,
    embeddings: false,
  },
};

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function generateMockResponse(
  prompt: string,
  signal: AbortSignal,
  onDelta?: (delta: { text?: string; reasoning?: string }) => void,
): Promise<LocalGenerationResult> {
  const cleanPrompt = prompt.replace(/\s+/g, ' ').trim().slice(0, 240);
  const response = [
    'هذا رد تجريبي مؤقت من gassar.ai.',
    '',
    `تم استلام رسالتك: «${cleanPrompt}»`,
    '',
    'هذا المحاكي مخصص لاختبار واجهة الدردشة وتدفق الردود أثناء التطوير، ولا يمثل نموذجاً ذكياً حقيقياً ولا يرسل البيانات إلى الإنترنت.',
  ].join('\n');

  for (let index = 0; index < response.length; index += 3) {
    if (signal.aborted) throw new Error('cancelled');
    onDelta?.({ text: response.slice(index, index + 3) });
    await delay(10);
  }

  return { text: response };
}

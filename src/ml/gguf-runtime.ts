export interface GgufModelInfo {
  desc?: string;
  size?: number;
  nEmbd?: number;
  nParams?: number;
  isChatTemplateSupported?: boolean;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface GgufCompletionResult {
  text: string;
  timings?: Record<string, unknown>;
}

export interface GgufContext {
  model?: GgufModelInfo;
  completion: (
    params: {
      messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
      prompt?: string;
      n_predict?: number;
      temperature?: number;
      top_p?: number;
      top_k?: number;
      stop?: string[];
      jinja?: boolean;
    },
    onToken?: (data: { token?: string; content?: string }) => void,
  ) => Promise<GgufCompletionResult>;
  stopCompletion?: () => Promise<void>;
  release: () => Promise<void>;
}

export async function loadGgufModelInfo(_modelPath: string): Promise<GgufModelInfo> {
  throw new Error('GGUF runtime غير متاح على هذه المنصة');
}

export async function initGgufModel(_options: Record<string, unknown>): Promise<GgufContext> {
  throw new Error('تشغيل GGUF متاح داخل Development Build native فقط، وليس Expo Go أو Web');
}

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
  content?: string;
  reasoning_content?: string;
  tool_calls?: { type: 'function'; function: { name: string; arguments: string }; id?: string }[];
  audio_tokens?: number[];
  timings?: Record<string, unknown>;
}

export type GgufContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'input_audio'; input_audio: { format: 'wav' | 'mp3'; url?: string; data?: string } };

export type GgufMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string | GgufContentPart[];
};

export type GgufChatTemplateKwargs = Record<string, unknown>;

export interface GgufContext {
  model?: GgufModelInfo;
  completion: (
    params: {
      messages?: GgufMessage[];
      prompt?: string;
      n_predict?: number;
      temperature?: number;
      top_p?: number;
      top_k?: number;
      min_p?: number;
      typical_p?: number;
      penalty_repeat?: number;
      penalty_last_n?: number;
      xtc_threshold?: number;
      xtc_probability?: number;
      stop?: string[];
      jinja?: boolean;
      /** llama.rn serializes this JSON-compatible object before native completion. */
      tools?: object;
      parallel_tool_calls?: boolean;
      chat_template?: string;
      chat_template_kwargs?: GgufChatTemplateKwargs;
      force_pure_content?: boolean;
      enable_thinking?: boolean;
    },
    onToken?: (data: { token?: string; content?: string; reasoning_content?: string; reasoning?: string }) => void,
  ) => Promise<GgufCompletionResult>;
  initMultimodal?: (options: {
    path: string;
    use_gpu?: boolean;
    image_min_tokens?: number;
    image_max_tokens?: number;
  }) => Promise<boolean>;
  isMultimodalEnabled?: () => Promise<boolean>;
  getMultimodalSupport?: () => Promise<{ vision: boolean; audio: boolean }>;
  releaseMultimodal?: () => Promise<void>;
  stopCompletion?: () => Promise<void>;
  release: () => Promise<void>;
}

export async function loadGgufModelInfo(_modelPath: string): Promise<GgufModelInfo> {
  throw new Error('GGUF runtime غير متاح على هذه المنصة');
}

export async function initGgufModel(_options: Record<string, unknown>, _onProgress?: (progress: number) => void): Promise<GgufContext> {
  throw new Error('تشغيل GGUF متاح داخل Development Build native فقط، وليس Expo Go أو Web');
}

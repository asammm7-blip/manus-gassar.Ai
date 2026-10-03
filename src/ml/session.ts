import * as FileSystem from 'expo-file-system/legacy';
import { base64ToBytes, summarizeInference, type TextInferenceResult } from './helpers';
import { getRuntimeModule, isWebRuntime } from './runtime';

export { base64ToBytes, summarizeInference } from './helpers';

export type OnnxTensorType =
  | 'float32'
  | 'uint8'
  | 'int8'
  | 'uint16'
  | 'int16'
  | 'int32'
  | 'int64'
  | 'string'
  | 'bool'
  | 'float16'
  | 'float64'
  | 'uint32'
  | 'uint64'
  | 'uint4'
  | 'int4';

export interface OnnxTensorLike {
  readonly type: OnnxTensorType | string;
  readonly dims: readonly number[];
  readonly data: unknown;
  getData?: (releaseData?: boolean) => Promise<unknown>;
  dispose?: () => void;
}

export interface OnnxValueMetadata {
  readonly name: string;
  readonly isTensor: boolean;
  readonly type?: OnnxTensorType | string;
  readonly shape?: readonly (number | string)[];
}

export interface OnnxSessionLike {
  run: (feeds: Record<string, OnnxTensorLike>) => Promise<Record<string, OnnxTensorLike>>;
  release?: () => Promise<void>;
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  readonly inputMetadata: readonly OnnxValueMetadata[];
  readonly outputMetadata: readonly OnnxValueMetadata[];
}

export interface RuntimeModule {
  InferenceSession: {
    create: (
      source: string | Uint8Array,
      options?: Record<string, unknown>,
    ) => Promise<OnnxSessionLike>;
  };
  Tensor: new (
    type: OnnxTensorType | string,
    data: unknown,
    dims?: readonly number[],
  ) => OnnxTensorLike;
}

export interface OnnxSessionInfo {
  inputNames: readonly string[];
  outputNames: readonly string[];
  inputMetadata: readonly OnnxValueMetadata[];
  outputMetadata: readonly OnnxValueMetadata[];
}

async function readWebModel(uri: string): Promise<Uint8Array> {
  try {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error(`تعذر قراءة النموذج من URI: ${response.status}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  } catch (fetchError) {
    // A document picker URI can be backed by Expo FileSystem even when fetch is unavailable.
    try {
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      return base64ToBytes(base64);
    } catch (fileError) {
      throw new Error(
        `تعذر قراءة ملف النموذج: ${String(fetchError)}; ${String(fileError)}`,
      );
    }
  }
}

function normalizeShape(shape: readonly (number | string)[] | undefined, fallbackLength: number): number[] {
  if (!shape || shape.length === 0) return [1, fallbackLength];
  return shape.map((dimension, index) => {
    if (typeof dimension === 'number' && Number.isFinite(dimension) && dimension > 0) {
      return Math.floor(dimension);
    }
    return index === 0 ? 1 : fallbackLength;
  });
}

function elementCount(shape: readonly number[]): number {
  return shape.reduce((count, dimension) => count * Math.max(1, dimension), 1);
}

function tokenizeText(text: string, count: number): number[] {
  const codePoints = Array.from(text).map((character) => character.codePointAt(0) ?? 0);
  const tokens = codePoints.length > 0 ? codePoints : [0];
  return Array.from({ length: count }, (_, index) => tokens[index % tokens.length] % 32000);
}

function createTensorData(
  type: string,
  count: number,
  text: string,
  inputName: string,
): unknown {
  const tokens = tokenizeText(text, count);
  const lowerName = inputName.toLowerCase();

  if (type === 'string') {
    return Array.from({ length: count }, (_, index) => String.fromCodePoint(tokens[index]));
  }
  if (type === 'float32' || type === 'float64' || type === 'float16') {
    return new Float32Array(tokens.map((token) => token / 32000));
  }
  if (type === 'int64' || type === 'uint64') {
    return new BigInt64Array(tokens.map((token) => BigInt(token)));
  }
  if (type === 'int8' || type === 'int4') {
    return new Int8Array(tokens.map((token) => (lowerName.includes('mask') ? 1 : token % 127)));
  }
  if (type === 'uint8' || type === 'uint4' || type === 'bool') {
    return new Uint8Array(tokens.map((token) => (lowerName.includes('mask') ? 1 : token % 255)));
  }
  if (type === 'uint16') {
    return new Uint16Array(tokens);
  }
  if (type === 'int16') {
    return new Int16Array(tokens);
  }
  if (type === 'uint32') {
    return new Uint32Array(tokens);
  }
  return new Int32Array(tokens);
}

function getTensorValue(tensor: OnnxTensorLike): unknown {
  return tensor.data;
}

/**
 * Small, dependency-light wrapper around ONNX Runtime.
 *
 * It deliberately keeps the feeds type as Record<string, OnnxTensorLike> instead of
 * importing the version-specific OnnxValueMapType alias. This works with both the
 * native 1.24 runtime and the web runtime while retaining strict local types.
 */
export class OnnxSession {
  private constructor(
    private readonly runtime: RuntimeModule,
    private readonly session: OnnxSessionLike,
    private readonly source: string,
  ) {}

  static async create(modelUri: string): Promise<OnnxSession> {
    if (!modelUri) throw new Error('مسار نموذج ONNX مطلوب');

    try {
      const runtime = await getRuntimeModule();
      const source = isWebRuntime() ? await readWebModel(modelUri) : modelUri;
      // React Native's native bridge is most stable with the documented
      // single-argument path overload. Avoid passing web/session options here.
      const session = await runtime.InferenceSession.create(source);
      return new OnnxSession(runtime, session, modelUri);
    } catch (error) {
      throw new Error(`تعذر فتح نموذج ONNX. تأكد من أن الملف صالح وأن التطبيق Development Build: ${String(error)}`);
    }
  }

  get info(): OnnxSessionInfo {
    return {
      inputNames: this.session.inputNames,
      outputNames: this.session.outputNames,
      inputMetadata: this.session.inputMetadata,
      outputMetadata: this.session.outputMetadata,
    };
  }

  get modelSource(): string {
    return this.source;
  }

  async run(feeds: Record<string, OnnxTensorLike>): Promise<Record<string, OnnxTensorLike>> {
    return this.session.run(feeds);
  }

  /**
   * Runs a generic text-shaped ONNX model. Tokenization here is intentionally minimal:
   * the wrapper supplies deterministic code-point IDs/features so arbitrary uploaded
   * models can be smoke-tested. Production LLMs should provide a matching tokenizer.
   */
  async runText(text: string, sequenceLength = 64): Promise<TextInferenceResult> {
    if (this.session.inputMetadata.length === 0) {
      throw new Error('نموذج ONNX لا يحتوي على مدخلات قابلة للتشغيل');
    }

    const feeds: Record<string, OnnxTensorLike> = {};
    for (const metadata of this.session.inputMetadata) {
      if (!metadata.isTensor || !metadata.type) {
        throw new Error(`المدخل ${metadata.name} ليس Tensor مدعوماً`);
      }
      const shape = normalizeShape(metadata.shape, sequenceLength);
      const data = createTensorData(metadata.type, elementCount(shape), text, metadata.name);
      feeds[metadata.name] = new this.runtime.Tensor(metadata.type, data, shape);
    }

    const outputs = await this.run(feeds);
    const outputName = this.session.outputNames[0] ?? Object.keys(outputs)[0];
    const output = outputName ? outputs[outputName] : undefined;
    if (!output) throw new Error('لم يُرجع نموذج ONNX أي مخرجات');

    return {
      outputName,
      outputType: output.type,
      outputShape: output.dims,
      values: getTensorValue(output),
    };
  }

  async release(): Promise<void> {
    if (this.session.release) await this.session.release();
  }
}

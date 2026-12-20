import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  initGgufModel,
  loadGgufModelInfo,
  type GgufContext,
  type GgufModelInfo,
} from '@/src/ml/gguf-runtime';
import {
  getModelExtension,
  getDisplayModelName,
  isMultimodalProjectorFile,
  sanitizeModelFileName,
  validateModelMetadata,
  validateGgufRuntimeInfo,
} from '@/src/ml/model-safety';
import type { GgufContentPart } from '@/src/ml/gguf-runtime';
import type { CloudProvider } from './cloud-model-service';
import { buildLocalRuntimeProfiles, hasRuntimeMemoryHeadroom, type LocalRuntimeProfile } from './local-runtime-config';
import { LocalModelOperationGate } from './local-model-operation-gate';
import { removeModelRecordTransaction } from './model-delete-transaction';
import { supportsMultimodalInput } from './local-model-multimodal';
import { releaseLocalModelContext } from './local-model-unload';

export interface LocalModel {
  id: string;
  name: string;
  path: string;
  size: number;
  type: 'language' | 'vision' | 'embedding' | 'image-generation';
  isLoaded: boolean;
  isActive: boolean;
  version: string;
  description: string;
  source?: 'local' | 'cloud' | 'mock';
  provider?: CloudProvider;
  remoteModel?: string;
  capabilities?: {
    vision: boolean;
    thinking: boolean;
    tools: boolean;
    embeddings: boolean;
    audioInput?: boolean;
    videoInput?: boolean;
    multimodalProjector?: string;
  };
  multimodalProjector?: string;
}

export interface ModelLoadingState {
  status: 'idle' | 'selecting' | 'loading' | 'initializing' | 'active' | 'error';
  message: string;
  progress: number;
  selectedModel: LocalModel | null;
  error?: string;
}

export interface LocalGenerationResult { text: string; reasoning?: string; }

export interface LocalGenerationOptions {
  systemInstructions?: string;
  temperature?: number;
  topK?: number;
  topP?: number;
  minP?: number;
  typicalP?: number;
  xtcThreshold?: number;
  xtcProbability?: number;
  penaltyRepeat?: number;
  penaltyLastN?: number;
  nPredict?: number;
  signal?: AbortSignal;
  history?: { role: 'user' | 'assistant'; content: string | GgufContentPart[] }[];
  userContent?: string | GgufContentPart[];
  tools?: object;
  parallelToolCalls?: boolean;
  chatTemplate?: string;
  chatTemplateKwargs?: Record<string, unknown>;
  forcePureContent?: boolean;
  enableThinking?: boolean;
  onToolCalls?: (calls: Array<{ type: 'function'; function: { name: string; arguments: string }; id?: string }>) => void;
  onToken?: (token: string) => void;
  onReasoning?: (token: string) => void;
  onStats?: (stats: { tokens: number; tokensPerSecond: number }) => void;
}

interface CachedModel {
  context: GgufContext;
  info: GgufModelInfo;
  loadedAt: number;
  runtimeProfile: LocalRuntimeProfile;
}

const MODEL_STORAGE_KEY = 'localModels';
const MODEL_ROOT = 'gassar-models/';
const STOP_WORDS = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|eot|>'];
const MIN_FREE_STORAGE_BUFFER = 512 * 1024 * 1024;
const clampFinite = (value: number | undefined, fallback: number, min: number, max: number): number => {
  const candidate = Number(value);
  return Number.isFinite(candidate) ? Math.max(min, Math.min(candidate, max)) : fallback;
};
export class LocalModelManager {
  readonly ready: Promise<void>;
  private models: Map<string, LocalModel> = new Map();
  private loadingState: ModelLoadingState = {
    status: 'idle',
    message: '',
    progress: 0,
    selectedModel: null,
  };
  private listeners: Set<(state: ModelLoadingState) => void> = new Set();
  private activeModel: LocalModel | null = null;
  private modelCache: Map<string, CachedModel> = new Map();
  private generating = false;
  private generationId = 0;
  private generationOwner: number | null = null;
  private generationContext: GgufContext | null = null;
  private generationSettled: Promise<void> | null = null;
  private resolveGenerationSettled: (() => void) | null = null;
  private readonly operationGate = new LocalModelOperationGate();
  private activationQueue: Promise<void> = Promise.resolve();

  constructor() {
    // Expo Router renders routes on the server during web export; AsyncStorage
    // needs a browser/native runtime and must not be touched during SSR.
    this.ready = typeof window === 'undefined' ? Promise.resolve() : this.loadModelsFromStorage();
  }

  private async loadModelsFromStorage(): Promise<void> {
    try {
      const saved = await AsyncStorage.getItem(MODEL_STORAGE_KEY);
      if (!saved) return;
      const modelsArray = JSON.parse(saved) as LocalModel[];
      const candidates = modelsArray.filter((model) => getModelExtension(model.name) === 'gguf');
      let pruned = candidates.length !== modelsArray.length;
      const available = await Promise.all(candidates.map(async (model) => {
        const info = await FileSystem.getInfoAsync(model.path);
        if (!info.exists || info.isDirectory) { pruned = true; return null; }
        if (model.multimodalProjector) {
          const projector = await FileSystem.getInfoAsync(model.multimodalProjector);
          if (!projector.exists || projector.isDirectory) { pruned = true; return { ...model, multimodalProjector: undefined }; }
        }
        return model;
      }));
      available.filter((model): model is LocalModel => Boolean(model)).forEach((model) => {
        this.models.set(model.id, { ...model, isActive: false, isLoaded: false });
      });
      if (pruned) await this.saveModelsToStorage();
    } catch (error) {
      console.error('خطأ في تحميل نماذج GGUF المحفوظة:', error);
    }
  }

  private updateState(state: Partial<ModelLoadingState>): void {
    this.loadingState = { ...this.loadingState, ...state };
    this.listeners.forEach((listener) => listener(this.loadingState));
  }

  subscribe(listener: (state: ModelLoadingState) => void): () => void {
    this.listeners.add(listener);
    listener(this.loadingState);
    return () => this.listeners.delete(listener);
  }

  getState(): ModelLoadingState {
    return this.loadingState;
  }

  async selectModel(modelPath: string, originalName?: string): Promise<void> {
    const operation = this.activationQueue.then(() => this.selectModelInternal(modelPath, originalName));
    this.activationQueue = operation.catch(() => undefined);
    return operation;
  }

  private async selectModelInternal(modelPath: string, originalName?: string): Promise<void> {
    let stablePath: string | null = null;
    let importedModelId: string | null = null;
    let persisted = false;
    try {
      await this.ready;
      this.updateState({
        status: 'loading',
        message: 'جاري فحص ملف GGUF وتجهيز الاستيراد…',
        progress: 5,
        error: undefined,
      });

      const fileInfo = await FileSystem.getInfoAsync(modelPath);
      if (!fileInfo.exists || fileInfo.isDirectory) {
        throw new Error('ملف GGUF غير موجود أو المسار مجلد');
      }
      const sourceName = originalName || modelPath.split(/[?#]/, 1)[0]?.split('/').pop() || 'model.gguf';
      if (isMultimodalProjectorFile(sourceName)) {
        throw new Error('هذا ملف Projector للرؤية (mmproj)، وليس نموذج اللغة الرئيسي. اختر ملف النموذج معه أو اربطه من بطاقة النموذج.');
      }
      const validationError = validateModelMetadata(sourceName, fileInfo.size);
      if (validationError) throw new Error(validationError);
      await this.assertResourceBudget(fileInfo.size, !this.isOwnedPersistentPath(modelPath));

      stablePath = await this.copyToPersistentStorage(modelPath, sourceName, (progress) => {
        this.updateState({
          status: 'loading',
          message: 'جاري نسخ نموذج GGUF إلى التخزين الدائم…',
          progress: 10 + Math.round(progress * 75),
        });
      });
      const stableInfo = await FileSystem.getInfoAsync(stablePath);
      if (!stableInfo.exists || stableInfo.isDirectory) {
        throw new Error('تعذر التحقق من نسخة نموذج GGUF');
      }
      const stableValidationError = validateModelMetadata(sourceName, stableInfo.size);
      if (stableValidationError) throw new Error(stableValidationError);

      const modelName = getDisplayModelName(sourceName);
      const modelId = `gguf_${Date.now()}`;
      importedModelId = modelId;
      const newModel: LocalModel = {
        id: modelId,
        name: modelName,
        path: stablePath,
        size: stableInfo.size,
        type: this.detectModelType(modelName),
        isLoaded: false,
        isActive: false,
        version: '1.0.0',
        description: `نموذج GGUF محلي عبر llama.cpp · ${modelName}`,
        capabilities: this.detectCapabilities(modelName),
      };

      this.models.set(modelId, newModel);
      this.updateState({
        status: 'selecting',
        message: 'تم استيراد نموذج GGUF بنجاح',
        progress: 100,
        selectedModel: newModel,
      });
      await this.saveModelsToStorage();
      persisted = true;
    } catch (error) {
      if (importedModelId && !persisted) this.models.delete(importedModelId);
      if (stablePath && !persisted) await FileSystem.deleteAsync(stablePath, { idempotent: true }).catch(() => undefined);
      const message = String(error);
      this.updateState({ status: 'error', message: `خطأ في تحميل نموذج GGUF: ${message}`, progress: 0, error: message });
      throw error;
    }
  }

  async selectProjector(modelId: string, projectorPath: string, originalName?: string): Promise<void> {
    const operation = this.activationQueue.then(() => this.selectProjectorInternal(modelId, projectorPath, originalName));
    this.activationQueue = operation.catch(() => undefined);
    return operation;
  }

  private async selectProjectorInternal(modelId: string, projectorPath: string, originalName?: string): Promise<void> {
    await this.ready;
    const model = this.models.get(modelId);
    if (!model) throw new Error('نموذج GGUF غير موجود');
    const info = await FileSystem.getInfoAsync(projectorPath);
    if (!info.exists || info.isDirectory) throw new Error('ملف mmproj غير موجود أو المسار مجلد');
    const sourceName = originalName || projectorPath.split(/[?#]/, 1)[0]?.split('/').pop() || 'mmproj.gguf';
    if (getModelExtension(sourceName) !== 'gguf') throw new Error('يجب اختيار ملف Projector بصيغة GGUF');
    const validationError = validateModelMetadata(sourceName, info.size);
    if (validationError) throw new Error(validationError);
    await this.assertResourceBudget(model.size + info.size, !this.isOwnedPersistentPath(projectorPath));
    const stablePath = await this.copyToPersistentStorage(
      projectorPath,
      `mmproj-${model.id}-${sanitizeModelFileName(sourceName)}`,
    );
    const stableInfo = await FileSystem.getInfoAsync(stablePath);
    const stableValidationError = validateModelMetadata(sourceName, 'size' in stableInfo ? stableInfo.size : undefined);
    if (!stableInfo.exists || stableInfo.isDirectory || stableValidationError) {
      await FileSystem.deleteAsync(stablePath, { idempotent: true }).catch(() => undefined);
      throw new Error(stableValidationError || 'تعذر التحقق من نسخة Projector المنسوخة.');
    }
    const previousProjector = model.multimodalProjector;
    model.multimodalProjector = stablePath;
    model.capabilities = {
      vision: true,
      thinking: model.capabilities?.thinking ?? false,
      tools: model.capabilities?.tools ?? false,
      embeddings: model.capabilities?.embeddings ?? false,
      audioInput: model.capabilities?.audioInput ?? false,
      multimodalProjector: stablePath,
    };
    try {
      await this.saveModelsToStorage();
    } catch (error) {
      model.multimodalProjector = previousProjector;
      await FileSystem.deleteAsync(stablePath, { idempotent: true }).catch(() => undefined);
      throw error;
    }
    if (previousProjector && previousProjector !== stablePath && this.isOwnedPersistentPath(previousProjector)) {
      await FileSystem.deleteAsync(previousProjector, { idempotent: true });
    }
  }

  async activateModel(modelId: string, runtime?: { n_ctx?: number; n_gpu_layers?: number }): Promise<void> {
    const activation = this.activationQueue.then(() => this.activateModelInternal(modelId, runtime));
    this.activationQueue = activation.catch(() => undefined);
    return activation;
  }

  private async activateModelInternal(modelId: string, runtime?: { n_ctx?: number; n_gpu_layers?: number }): Promise<void> {
    const releaseOperation = this.operationGate.tryBeginModelChange();
    if (!releaseOperation) throw new Error('النموذج مشغول بالتوليد أو تهيئة سياق آخر؛ أعد المحاولة بعد انتهائه.');
    try {
      if (this.generating) throw new Error('النموذج مشغول بالتوليد؛ أوقف الطلب قبل تبديل النموذج.');
      await this.ready;
      if (this.generating) throw new Error('بدأ توليد جديد أثناء انتظار تفعيل النموذج؛ أوقف الطلب قبل تبديل النموذج.');
      const model = this.models.get(modelId);
      if (!model) throw new Error('نموذج GGUF غير موجود');
      await this.ensureStableModelPath(model);
      const projectorInfo = model.multimodalProjector
        ? await FileSystem.getInfoAsync(model.multimodalProjector)
        : null;
      const projectorBytes = projectorInfo?.exists && !projectorInfo.isDirectory ? Number(projectorInfo.size) || 0 : 0;
      const previousModel = this.activeModel && this.activeModel.id !== model.id ? this.activeModel : null;
      const previousProjectorInfo = previousModel?.multimodalProjector
        ? await FileSystem.getInfoAsync(previousModel.multimodalProjector)
        : null;
      const reclaimableBytes = previousModel
        ? previousModel.size + (previousProjectorInfo?.exists && !previousProjectorInfo.isDirectory ? Number(previousProjectorInfo.size) || 0 : 0)
        : 0;
      await this.assertResourceBudget(model.size + projectorBytes, false, reclaimableBytes);

      this.updateState({ status: 'initializing', message: 'جاري تفعيل النموذج المحدد…', progress: 0, selectedModel: model, error: undefined });
      await new Promise((resolve) => setTimeout(resolve, 250));
      this.updateState({ status: 'initializing', message: 'جاري تهيئة llama.cpp للنموذج', progress: 0 });

      // Do not initialize a second multi-GB context while the previous one is
      // still resident. This is the main crash/ANR path on phones with 3–8 GB
      // RAM. Activation is serialized, so releasing here cannot race another
      // model switch or generation request.
      if (this.activeModel && this.activeModel.id !== model.id) {
        const previous = this.modelCache.get(this.activeModel.id);
        if (previous) await this.releaseContext(previous.context);
        this.modelCache.delete(this.activeModel.id);
        this.activeModel.isActive = false;
        this.activeModel.isLoaded = false;
        this.activeModel = null;
        this.updateState({ status: 'initializing', message: 'تم تفريغ النموذج السابق لتوفير الذاكرة…', progress: 0 });
      }

      if (this.modelCache.has(model.id) && runtime && (runtime.n_ctx != null || runtime.n_gpu_layers != null)) {
        const cached = this.modelCache.get(model.id);
        if (cached) {
          await this.releaseContext(cached.context);
          this.modelCache.delete(model.id);
          model.isActive = false;
          model.isLoaded = false;
          this.activeModel = null;
          this.updateState({ status: 'initializing', message: 'تم تحرير جلسة النموذج لإعادة تطبيق إعدادات السياق وGPU…', progress: 0, selectedModel: model });
        }
      }
      if (!this.modelCache.has(model.id)) await this.initializeModel(model, runtime);
      this.activeModel = model;
      model.isActive = true;
      model.isLoaded = true;
      this.updateState({ status: 'active', message: 'تم تفعيل نموذج GGUF بنجاح', progress: 100, selectedModel: model });
      await this.saveModelsToStorage();
    } catch (error) {
      const message = String(error);
      this.updateState({ status: 'error', message: `خطأ في تفعيل نموذج GGUF: ${message}`, progress: 0, error: message });
      throw error;
    } finally { releaseOperation(); }
  }

  private async initializeModel(model: LocalModel, runtime?: { n_ctx?: number; n_gpu_layers?: number }): Promise<void> {
      this.updateState({ status: 'initializing', message: 'جاري قراءة metadata وقدرات نموذج GGUF', progress: 5 });
      const info = await loadGgufModelInfo(model.path);
      const runtimeValidationError = validateGgufRuntimeInfo(info, model.type !== 'embedding');
      if (runtimeValidationError) throw new Error(runtimeValidationError);
      model.capabilities = this.capabilitiesFromInfo(model, info);
      this.updateState({ status: 'initializing', message: 'جاري فتح النموذج باستخدام mmap دون تحميل الملف كاملاً إلى الذاكرة', progress: 10 });

    let telemetry: { memory?: { totalBytes?: number | null; usedBytes?: number | null } } | null = null;
    try {
      telemetry = await (await import('gassar-device-telemetry')).getDeviceTelemetry();
    } catch {
      // Native telemetry is optional; the profile builder has a conservative fallback.
    }
    const profiles = buildLocalRuntimeProfiles({
      modelBytes: model.size,
      totalMemoryBytes: telemetry?.memory?.totalBytes,
      usedMemoryBytes: telemetry?.memory?.usedBytes,
    }, runtime);
    let context: GgufContext | undefined;
    let selectedProfile: LocalRuntimeProfile | undefined;
    let lastError: unknown;
    for (const [index, profile] of profiles.entries()) {
      const mode = profile.n_gpu_layers > 0 ? `GPU (${profile.n_gpu_layers} طبقة)` : 'CPU';
      this.updateState({ status: 'initializing', message: `جاري تهيئة ${mode} بسياق ${profile.n_ctx} رمزاً…`, progress: 10 });
      try {
        context = await initGgufModel({
          model: model.path,
          use_mmap: true,
          use_mlock: false,
          use_progress_callback: true,
          n_ctx: profile.n_ctx,
          n_batch: profile.n_batch,
          n_ubatch: profile.n_ubatch,
          n_parallel: profile.n_parallel,
          n_gpu_layers: profile.n_gpu_layers,
          // llama.rn requires context shifting to be disabled for multimodal media tokens.
          ...(model.multimodalProjector ? { ctx_shift: false } : {}),
          no_extra_bufts: true,
        }, (progress) => this.updateState({ status: 'initializing', message: `جاري تحميل أوزان النموذج فعلياً عبر ${mode}…`, progress: 10 + Math.round(Math.max(0, Math.min(1, progress)) * 80) }));
        selectedProfile = profile;
        break;
      } catch (error) {
        lastError = error;
        if (index < profiles.length - 1) {
          this.updateState({ status: 'initializing', message: `لم ينجح إعداد ${mode}؛ تجربة إعداد أخف…`, progress: 10 });
        }
      }
    }
    if (!context || !selectedProfile) throw new Error(`تعذر تهيئة نموذج GGUF بكل خطط الذاكرة المتاحة: ${String(lastError)}`);

    try {
      if (model.multimodalProjector) {
      const projectorInfo = await FileSystem.getInfoAsync(model.multimodalProjector);
      if (!projectorInfo.exists || projectorInfo.isDirectory) {
        throw new Error('ملف mmproj المرتبط غير موجود؛ أعد ربط Projector بالنموذج.');
      }
      if (!context.initMultimodal) {
        throw new Error('إصدار llama.rn الحالي لا يوفّر واجهة Multimodal المطلوبة.');
      }
      this.updateState({ status: 'initializing', message: 'جاري تهيئة Projector للصور والصوت', progress: 90 });
      const enabled = await context.initMultimodal({
        path: model.multimodalProjector,
        use_gpu: selectedProfile.n_gpu_layers > 0,
        image_min_tokens: 256,
        image_max_tokens: 1024,
      });
      if (!enabled) throw new Error('تعذر تفعيل Projector متعدد الوسائط لهذا النموذج.');
      const multimodalEnabled = await context.isMultimodalEnabled?.();
      if (multimodalEnabled === false) {
        throw new Error('لم يؤكد llama.rn تفعيل سياق الوسائط المتعددة بعد تحميل mmproj.');
      }
      const support = await context.getMultimodalSupport?.();
      if (support && !supportsMultimodalInput(support)) {
        throw new Error('ملف mmproj المحمّل لا يوفّر دعم الصور أو الصوت لهذا النموذج.');
      }
      model.capabilities = {
        thinking: model.capabilities?.thinking ?? false,
        tools: model.capabilities?.tools ?? false,
        embeddings: model.capabilities?.embeddings ?? false,
        audioInput: Boolean(support?.audio ?? model.capabilities?.audioInput ?? false),
        vision: Boolean(support?.vision ?? true),
        multimodalProjector: model.multimodalProjector,
      };
      }

      this.modelCache.set(model.id, {
        context,
        info,
        loadedAt: Date.now(),
        // This is the profile successfully passed to llama.rn. The current
        // native API does not report the actual number of GPU-offloaded layers.
        runtimeProfile: selectedProfile,
      });
      this.updateState({ status: 'initializing', message: 'تمت تهيئة نموذج GGUF واستعد للتوليد', progress: 100 });
    } catch (error) {
      this.modelCache.delete(model.id);
      await this.releaseContext(context);
      throw error;
    }
  }

  private async ensureStableModelPath(model: LocalModel): Promise<void> {
    const info = await FileSystem.getInfoAsync(model.path);
    if (!info.exists || info.isDirectory) throw new Error('ملف GGUF غير موجود. أعد اختياره من الجهاز.');
    const validationError = validateModelMetadata(model.name, info.size);
    if (validationError) throw new Error(validationError);
    const documentDirectory = FileSystem.documentDirectory;
    if (!documentDirectory) throw new Error('تعذر الوصول إلى تخزين التطبيق الدائم');
    if (model.path.startsWith(documentDirectory)) return;
    const sourceName = model.path.split(/[?#]/, 1)[0]?.split('/').pop() || `${sanitizeModelFileName(model.name)}.gguf`;
    model.path = await this.copyToPersistentStorage(model.path, sourceName);
    const copiedInfo = await FileSystem.getInfoAsync(model.path);
    if (!copiedInfo.exists || copiedInfo.isDirectory) throw new Error('تعذر تثبيت ملف GGUF في التخزين الدائم');
    model.size = copiedInfo.size;
    await this.saveModelsToStorage();
  }

  private async assertResourceBudget(modelBytes: number, requiresCopy: boolean, reclaimableBytes = 0): Promise<void> {
    if (!Number.isFinite(modelBytes) || modelBytes <= 0) throw new Error('حجم نموذج GGUF غير صالح.');

    if (requiresCopy) {
      try {
        const freeBytes = await FileSystem.getFreeDiskStorageAsync();
        if (Number.isFinite(freeBytes) && freeBytes < modelBytes + MIN_FREE_STORAGE_BUFFER) {
          throw new Error('لا توجد مساحة تخزين كافية لنسخ نموذج GGUF مع مساحة أمان 512MB. حرر مساحة ثم أعد المحاولة.');
        }
      } catch (error) {
        if (String(error).includes('لا توجد مساحة تخزين')) throw error;
        // Some web/test runtimes do not expose disk telemetry; file metadata
        // validation still protects the import in those environments.
      }
    }

    try {
      const telemetry = await (await import('gassar-device-telemetry')).getDeviceTelemetry();
      const total = telemetry?.memory.totalBytes;
      const used = telemetry?.memory.usedBytes;
      const hasHeadroom = hasRuntimeMemoryHeadroom(total, used, modelBytes, reclaimableBytes);
      if (hasHeadroom === false) {
        throw new Error('الذاكرة المتاحة حالياً لا تكفي لتهيئة نموذج GGUF بهذا الحجم. أغلق التطبيقات الأخرى أو اختر نموذجاً أصغر.');
      }
    } catch (error) {
      if (String(error).includes('الذاكرة المتاحة')) throw error;
      // Native telemetry is optional until an Android Development Build is
      // installed; absence of a sample must not make source tests fail.
    }
  }

  private async copyToPersistentStorage(source: string, sourceName: string, onProgress?: (progress: number) => void): Promise<string> {
    const root = FileSystem.documentDirectory;
    if (!root) throw new Error('تخزين التطبيق الدائم غير متاح');
    const destination = `${root}${MODEL_ROOT}${Date.now()}-${sanitizeModelFileName(sourceName)}`;
    await FileSystem.makeDirectoryAsync(`${root}${MODEL_ROOT}`, { intermediates: true });
    const sourceInfo = await FileSystem.getInfoAsync(source);
    const expectedBytes = Number('size' in sourceInfo ? sourceInfo.size : 0);
    let settled = false;
    const poll = async () => {
      if (settled || !Number.isFinite(expectedBytes) || expectedBytes <= 0) return;
      try {
        const destinationInfo = await FileSystem.getInfoAsync(destination);
        const copiedBytes = Number('size' in destinationInfo ? destinationInfo.size : 0);
        if (Number.isFinite(copiedBytes)) onProgress?.(Math.max(0, Math.min(1, copiedBytes / expectedBytes)));
      } catch {
        // The destination may not be visible until the native copy starts.
      }
    };
    const timer = setInterval(() => { void poll(); }, 200);
    try {
      await FileSystem.copyAsync({ from: source, to: destination });
      onProgress?.(1);
    } finally {
      settled = true;
      clearInterval(timer);
    }
    return destination;
  }

  private isOwnedPersistentPath(path: string | undefined): path is string {
    const root = FileSystem.documentDirectory;
    return Boolean(root && path?.startsWith(`${root}${MODEL_ROOT}`));
  }

  async generateResponseWithModelDetailed(userMessage: string, options: LocalGenerationOptions = {}): Promise<LocalGenerationResult> {
    if (options.signal?.aborted) throw new Error('تم إلغاء الطلب قبل بدء تشغيل النموذج المحلي.');
    await this.ready;
    if (options.signal?.aborted) throw new Error('تم إلغاء الطلب أثناء انتظار جاهزية النموذج المحلي.');
    const releaseOperation = this.operationGate.tryBeginGeneration();
    if (!releaseOperation) throw new Error('يجري تفعيل النموذج أو توليد طلب آخر؛ أعد المحاولة بعد انتهائه.');
    this.generating = true;
    const owner = ++this.generationId;
    this.generationOwner = owner;
    this.generationSettled = new Promise<void>((resolve) => { this.resolveGenerationSettled = resolve; });
    try {
      if (options.signal?.aborted) throw new Error('تم إلغاء الطلب قبل بدء الاستدلال المحلي.');
      if (!this.activeModel) throw new Error('لا يوجد نموذج GGUF نشط');
      const cached = this.modelCache.get(this.activeModel.id);
      if (!cached) throw new Error('جلسة GGUF غير محمّلة في الذاكرة');
      this.generationContext = cached.context;
      if (options.signal?.aborted) throw new Error('تم إلغاء الطلب قبل إرسال الوسائط إلى محرك النموذج.');
      const messages = [
        ...(options.systemInstructions ? [{ role: 'system' as const, content: options.systemInstructions }] : []),
        ...(options.history ?? []),
        { role: 'user' as const, content: options.userContent ?? userMessage },
      ];
      const hasImageInput = messages.some((message) =>
        Array.isArray(message.content) && message.content.some((part) => part.type === 'image_url'),
      );
      const hasAudioInput = messages.some((message) =>
        Array.isArray(message.content) && message.content.some((part) => part.type === 'input_audio'),
      );
      if (hasImageInput || hasAudioInput) {
        // Fail early with a useful diagnostic instead of entering native
        // completion when the projector did not actually initialize media.
        const multimodalEnabled = await cached.context.isMultimodalEnabled?.();
        if (options.signal?.aborted) throw new Error('تم إلغاء الطلب أثناء التحقق من جاهزية الوسائط.');
        if (multimodalEnabled !== true) {
          throw new Error('لم تتم تهيئة معالجة الوسائط في جلسة النموذج. تحقق من ربط ملف mmproj المطابق ثم أعد تفعيل النموذج.');
        }
        const multimodalSupport = await cached.context.getMultimodalSupport?.();
        if (options.signal?.aborted) throw new Error('تم إلغاء الطلب أثناء التحقق من دعم الوسائط.');
        if (hasImageInput && multimodalSupport && !multimodalSupport.vision) {
          throw new Error('جلسة النموذج النشطة لا تعلن دعم الصور رغم تفعيل الوسائط المتعددة. تحقق من توافق ملف mmproj مع GGUF.');
        }
        if (hasAudioInput && multimodalSupport && !multimodalSupport.audio) {
          throw new Error('جلسة النموذج النشطة لا تعلن دعم الصوت رغم تفعيل الوسائط المتعددة. تحقق من توافق ملف mmproj مع GGUF.');
        }
      }
      const result = await cached.context.completion({
        messages,
        n_predict: Math.trunc(clampFinite(options.nPredict, 1024, 1, 32768)),
        temperature: clampFinite(options.temperature, 0.7, 0, 2),
        top_k: Math.trunc(clampFinite(options.topK, 40, 1, 1000)),
        top_p: clampFinite(options.topP, 0.95, 0, 1),
        min_p: clampFinite(options.minP, 0.05, 0, 1),
        typical_p: clampFinite(options.typicalP, 0.97, 0, 1),
        penalty_repeat: clampFinite(options.penaltyRepeat, 1, 0, 2),
        penalty_last_n: Math.trunc(clampFinite(options.penaltyLastN, 64, 0, 4096)),
        xtc_threshold: clampFinite(options.xtcThreshold, 0.1, 0, 1),
        xtc_probability: clampFinite(options.xtcProbability, 0, 0, 1),
        // llama.rn may normalize or extend the array in-place for a chat
        // template. Never share the module-level defaults between requests.
        stop: [...STOP_WORDS],
        jinja: true,
        tools: options.tools,
        parallel_tool_calls: options.parallelToolCalls,
        chat_template: options.chatTemplate,
        chat_template_kwargs: options.chatTemplateKwargs,
        force_pure_content: options.forcePureContent,
        enable_thinking: options.enableThinking,
      }, (data) => {
        const reasoning = data.reasoning_content ?? data.reasoning;
        if (reasoning) options.onReasoning?.(reasoning);
        else options.onToken?.(data.token ?? data.content ?? '');
      });
      const count = Number(result.timings?.predicted_n);
      const speed = Number(result.timings?.predicted_per_second);
      if (result.tool_calls?.length) options.onToolCalls?.(result.tool_calls);
      if (Number.isFinite(count) && count >= 0) options.onStats?.({ tokens: count, tokensPerSecond: Number.isFinite(speed) ? speed : 0 });
      const output = result.content ?? result.text;
      if (typeof output !== 'string') throw new Error('أعاد llama.rn مخرجاً غير نصي من جلسة inference.');
      return { text: output.trim(), reasoning: result.reasoning_content?.trim() || undefined };
    } catch (error) {
      throw new Error(`فشل توليد GGUF عبر llama.cpp: ${String(error)}`);
    } finally {
      if (this.generationOwner === owner) {
        this.generationOwner = null;
        this.generationContext = null;
        this.generating = false;
        this.resolveGenerationSettled?.();
        this.resolveGenerationSettled = null;
        this.generationSettled = null;
      }
      releaseOperation();
    }
  }

  async generateResponseWithModel(userMessage: string, options: LocalGenerationOptions = {}): Promise<string> {
    return (await this.generateResponseWithModelDetailed(userMessage, options)).text;
  }

  isGenerating(): boolean { return this.generating; }
  async stopGeneration(): Promise<void> {
    if (!this.generating) return;
    const context = this.generationContext;
    const settled = this.generationSettled;
    // Generation can be cancelled while attachment preparation/model
    // dispatch is still in progress, before a native context is assigned.
    if (context) {
      try {
        await context.stopCompletion?.();
      } catch (error) {
        // A stop request can race a completion that has already settled.
        // Wait for ownership release below; do not release a live context.
        console.warn('Native GGUF stop request did not complete cleanly:', error);
      }
    }
    if (settled) await settled;
  }

  private async releaseContext(context: GgufContext): Promise<void> {
    // Do not report the model as unloaded when native resource release fails.
    // Preserve the active/cache references so the user can retry safely.
    await releaseLocalModelContext(context);
  }

  private detectModelType(modelName: string): LocalModel['type'] {
    const lowerName = modelName.toLowerCase();
    if (lowerName.includes('vision') || lowerName.includes('vl') || lowerName.includes('mmproj')) return 'vision';
    if (lowerName.includes('embed')) return 'embedding';
    return 'language';
  }

  private detectCapabilities(modelName: string): LocalModel['capabilities'] {
    const lower = modelName.toLowerCase();
    return { vision: /vision|vl|llava|qwen2-vl|qwen3-vl|gemma-3/.test(lower), thinking: /think|reason|qwq|deepseek-r1|qwen3/.test(lower), tools: /instruct|chat|function|tool/.test(lower), embeddings: /embed|bge|nomic/.test(lower) };
  }

  private capabilitiesFromInfo(model: LocalModel, info: GgufModelInfo): LocalModel['capabilities'] {
    const text = JSON.stringify(info).toLowerCase();
    return {
      ...model.capabilities,
      thinking: Boolean(model.capabilities?.thinking || /reasoning|thinking|deepseek|qwq/.test(text)),
      tools: Boolean(model.capabilities?.tools || /tool|function|jinja/.test(text)),
      vision: Boolean(model.capabilities?.vision || /vision|clip|mmproj|multimodal/.test(text)),
      embeddings: Boolean(model.capabilities?.embeddings),
    };
  }

  private async saveModelsToStorage(): Promise<void> {
    await AsyncStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(Array.from(this.models.values())));
  }

  getAvailableModels(): LocalModel[] { return Array.from(this.models.values()); }
  getActiveModel(): LocalModel | null { return this.activeModel; }
  getActiveSessionInfo(): GgufModelInfo | null { return this.activeModel ? this.modelCache.get(this.activeModel.id)?.info ?? null : null; }

  /**
   * Returns the profile from the successful llama.rn initialization attempt.
   * This confirms the values passed to the native initializer, not the
   * physical GPU offload count (which llama.rn does not expose here).
   */
  getActiveRuntimeProfile(): LocalRuntimeProfile | null {
    return this.activeModel ? this.modelCache.get(this.activeModel.id)?.runtimeProfile ?? null : null;
  }

  async deactivateModel(): Promise<void> {
    // The active-model cancel/unload action also stops an in-flight generation.
    // Wait for llama.rn completion to release its native context before trying
    // to acquire the model-change gate and free CPU/GPU resources.
    if (this.generating) await this.stopGeneration();
    const operation = this.activationQueue.then(() => this.deactivateModelInternal());
    this.activationQueue = operation.catch(() => undefined);
    return operation;
  }

  private async deactivateModelInternal(lockAlreadyHeld = false): Promise<void> {
    const releaseOperation = lockAlreadyHeld ? null : this.operationGate.tryBeginModelChange();
    if (!lockAlreadyHeld && !releaseOperation) throw new Error('النموذج مشغول بالتوليد أو تهيئة سياق آخر؛ أعد المحاولة بعد انتهائه.');
    try {
      if (this.generating) throw new Error('أوقف التوليد الجاري قبل تفريغ النموذج من الذاكرة.');
      if (!this.activeModel) return;
      const modelId = this.activeModel.id;
      const cached = this.modelCache.get(modelId);
      if (cached) await this.releaseContext(cached.context);
      this.modelCache.delete(modelId);
      this.activeModel.isActive = false;
      this.activeModel.isLoaded = false;
      this.activeModel = null;
      this.updateState({ status: 'idle', message: 'تم إيقاف نموذج GGUF', progress: 0, selectedModel: null });
      await this.saveModelsToStorage();
    } finally { releaseOperation?.(); }
  }

  async deleteModel(modelId: string): Promise<void> {
    const operation = this.activationQueue.then(() => this.deleteModelInternal(modelId));
    this.activationQueue = operation.catch(() => undefined);
    return operation;
  }

  private async deleteModelInternal(modelId: string): Promise<void> {
    const releaseOperation = this.operationGate.tryBeginModelChange();
    if (!releaseOperation) throw new Error('أوقف التوليد الجاري قبل حذف نموذج GGUF.');
    try {
      const model = this.models.get(modelId);
      if (!model) return;
      if (this.activeModel?.id === modelId) await this.deactivateModelInternal(true);
      const cached = this.modelCache.get(modelId);
      if (cached) await this.releaseContext(cached.context);
      this.modelCache.delete(modelId);

      // Commit the registry removal before deleting app-owned bytes. If
      // persistence fails, restore the in-memory registry and keep every file
      // intact so the model remains recoverable after the next app launch.
      await removeModelRecordTransaction(
        this.models,
        modelId,
        () => this.saveModelsToStorage(),
        async (removedModel) => {
          const cleanup = await Promise.allSettled([
            ...(this.isOwnedPersistentPath(removedModel.multimodalProjector)
              ? [FileSystem.deleteAsync(removedModel.multimodalProjector, { idempotent: true })]
              : []),
            ...(this.isOwnedPersistentPath(removedModel.path)
              ? [FileSystem.deleteAsync(removedModel.path, { idempotent: true })]
              : []),
          ]);
          const failures = cleanup.filter((result) => result.status === 'rejected');
          if (failures.length) {
            throw new Error('حُذف سجل النموذج، لكن تعذر تنظيف بعض الملفات المملوكة للتطبيق. يمكن إعادة محاولة التنظيف لاحقاً.');
          }
        },
      );
    } finally { releaseOperation(); }
  }
}

export const localModelManager = new LocalModelManager();

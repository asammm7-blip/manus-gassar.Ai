import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { OnnxSession, type OnnxSessionInfo, summarizeInference } from '@/src/ml/session';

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
}

export interface ModelLoadingState {
  status: 'idle' | 'selecting' | 'loading' | 'initializing' | 'active' | 'error';
  message: string;
  progress: number;
  selectedModel: LocalModel | null;
  error?: string;
}

interface CachedModel {
  session: OnnxSession;
  info: OnnxSessionInfo;
  loadedAt: number;
  memoryUsage: number;
}

const MODEL_STORAGE_KEY = 'localModels';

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

  constructor() {
    this.ready = this.loadModelsFromStorage();
  }

  private async loadModelsFromStorage(): Promise<void> {
    try {
      const saved = await AsyncStorage.getItem(MODEL_STORAGE_KEY);
      if (saved) {
        const modelsArray = JSON.parse(saved) as LocalModel[];
        modelsArray.forEach((model) => this.models.set(model.id, model));
      }
    } catch (error) {
      console.error('خطأ في تحميل النماذج المحفوظة:', error);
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

  async selectModel(modelPath: string): Promise<void> {
    try {
      this.updateState({
        status: 'selecting',
        message: 'هل تريد اختيار نموذج؟',
        progress: 10,
        error: undefined,
      });

      const fileInfo = await FileSystem.getInfoAsync(modelPath);
      if (!fileInfo.exists) throw new Error('ملف النموذج غير موجود');

      const modelName = modelPath.split('/').pop() || 'نموذج ONNX بدون اسم';
      const modelId = `model_${Date.now()}`;
      const newModel: LocalModel = {
        id: modelId,
        name: modelName,
        path: modelPath,
        size: fileInfo.size || 0,
        type: this.detectModelType(modelName),
        isLoaded: false,
        isActive: false,
        version: '1.0.0',
        description: `نموذج ONNX محلي: ${modelName}`,
      };

      this.models.set(modelId, newModel);
      this.updateState({
        status: 'selecting',
        message: 'تم تحميل النموذج بنجاح',
        progress: 30,
        selectedModel: newModel,
      });
      await this.saveModelsToStorage();
    } catch (error) {
      const message = String(error);
      this.updateState({ status: 'error', message: `خطأ في تحميل النموذج: ${message}`, progress: 0, error: message });
      throw error;
    }
  }

  async activateModel(modelId: string): Promise<void> {
    try {
      const model = this.models.get(modelId);
      if (!model) throw new Error('النموذج غير موجود');

      this.updateState({
        status: 'initializing',
        message: 'هل تريد تفعيل النموذج المحدد؟',
        progress: 40,
        selectedModel: model,
        error: undefined,
      });
      await new Promise((resolve) => setTimeout(resolve, 250));

      this.updateState({
        status: 'initializing',
        message: 'جاري تهيئة الشبكة العصبية للنموذج',
        progress: 55,
      });
      await this.initializeNeuralNetwork(model);

      if (this.activeModel && this.activeModel.id !== model.id) {
        this.activeModel.isActive = false;
      }
      this.activeModel = model;
      model.isActive = true;
      model.isLoaded = true;

      this.updateState({
        status: 'active',
        message: 'تم تفعيل النموذج بنجاح',
        progress: 100,
        selectedModel: model,
      });
      await this.saveModelsToStorage();
    } catch (error) {
      const message = String(error);
      this.updateState({ status: 'error', message: `خطأ في تفعيل النموذج: ${message}`, progress: 0, error: message });
      throw error;
    }
  }

  private async initializeNeuralNetwork(model: LocalModel): Promise<void> {
    const steps = [
      'تحميل الأوزان من ملف ONNX',
      'تهيئة الطبقات عبر ONNX Runtime',
      'ضبط جلسة التنفيذ',
      'اختبار مدخلات النموذج',
    ];

    for (let index = 0; index < steps.length; index += 1) {
      this.updateState({
        status: 'initializing',
        message: `جاري تهيئة الشبكة العصبية للنموذج: ${steps[index]}`,
        progress: 60 + index * 7,
      });
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const session = await OnnxSession.create(model.path);
    const info = session.info;
    if (info.inputNames.length === 0 || info.outputNames.length === 0) {
      await session.release();
      throw new Error('ملف ONNX لا يحتوي على مدخلات ومخرجات صالحة');
    }

    this.modelCache.set(model.id, {
      session,
      info,
      loadedAt: Date.now(),
      memoryUsage: model.size * 1.2,
    });
  }

  async generateResponseWithModel(userMessage: string): Promise<string> {
    await this.ready;
    if (!this.activeModel) {
      this.activeModel = Array.from(this.models.values()).find((model) => model.isActive) || null;
    }
    if (!this.activeModel) throw new Error('لا يوجد نموذج نشط');
    if (!this.modelCache.has(this.activeModel.id)) await this.activateModel(this.activeModel.id);
    const cached = this.modelCache.get(this.activeModel.id);
    if (!cached) throw new Error('جلسة النموذج غير محمّلة في الذاكرة');

    try {
      const result = await cached.session.runText(userMessage);
      return summarizeInference(result);
    } catch (error) {
      console.error('خطأ في تشغيل النموذج المحلي:', error);
      throw new Error(`فشل استدلال ONNX: ${String(error)}`);
    }
  }

  private detectModelType(modelName: string): LocalModel['type'] {
    const lowerName = modelName.toLowerCase();
    if (lowerName.includes('vision') || lowerName.includes('image')) return 'vision';
    if (lowerName.includes('embed')) return 'embedding';
    if (lowerName.includes('image-gen') || lowerName.includes('diffusion')) return 'image-generation';
    return 'language';
  }

  private async saveModelsToStorage(): Promise<void> {
    try {
      await AsyncStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(Array.from(this.models.values())));
    } catch (error) {
      console.error('خطأ في حفظ النماذج:', error);
    }
  }

  getAvailableModels(): LocalModel[] {
    return Array.from(this.models.values());
  }

  getActiveModel(): LocalModel | null {
    return this.activeModel;
  }

  getActiveSessionInfo(): OnnxSessionInfo | null {
    if (!this.activeModel) return null;
    return this.modelCache.get(this.activeModel.id)?.info ?? null;
  }

  async deactivateModel(): Promise<void> {
    if (!this.activeModel) return;
    const modelId = this.activeModel.id;
    const cached = this.modelCache.get(modelId);
    if (cached) await cached.session.release();
    this.modelCache.delete(modelId);
    this.activeModel.isActive = false;
    this.activeModel.isLoaded = false;
    this.activeModel = null;
    this.updateState({ status: 'idle', message: 'تم إيقاف النموذج', progress: 0, selectedModel: null });
    await this.saveModelsToStorage();
  }

  async deleteModel(modelId: string): Promise<void> {
    const model = this.models.get(modelId);
    if (!model) return;
    if (this.activeModel?.id === modelId) await this.deactivateModel();
    const cached = this.modelCache.get(modelId);
    if (cached) await cached.session.release();
    this.modelCache.delete(modelId);
    this.models.delete(modelId);
    await this.saveModelsToStorage();
  }
}

export const localModelManager = new LocalModelManager();

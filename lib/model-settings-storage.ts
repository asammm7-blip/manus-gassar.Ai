import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_MODEL_SETTINGS, modelSettingsSchema, type ModelSettings } from '@/src/chat/chat-data';
const keyFor = (id: string, namespace: string) => `gassar_model_settings_v2:${namespace}:${encodeURIComponent(id)}`;
const queues = new Map<string, Promise<unknown>>();
const deleted = new Set<string>();
const deletionGeneration = new Map<string, number>();
const completedDeletionGeneration = new Map<string, number>();
function parseStoredSettings(raw: string): ModelSettings {
  const parsed = JSON.parse(raw) as Partial<ModelSettings>;
  // Older builds had no context-size setting. Preserve their requested output
  // length by reserving roughly twice that many tokens for input + output.
  const legacyPredict = Number.isInteger(parsed.nPredict) ? Number(parsed.nPredict) : DEFAULT_MODEL_SETTINGS.nPredict;
  const nCtx = Number.isInteger(parsed.nCtx) ? Number(parsed.nCtx) : Math.max(1536, Math.min(32768, legacyPredict * 2));
  return modelSettingsSchema.parse({ ...DEFAULT_MODEL_SETTINGS, ...parsed, nCtx });
}
function serial<T>(namespace: string, operation: () => Promise<T>): Promise<T> {
  const task = (queues.get(namespace) ?? Promise.resolve()).catch(() => undefined).then(operation);
  queues.set(namespace, task); return task;
}
export function saveModelSettings(modelId: string, settings: ModelSettings, namespace = 'guest'): Promise<void> {
  const value = JSON.stringify(modelSettingsSchema.parse(settings));
  return serial(namespace, async () => {
    if (deleted.has(namespace)) throw new Error('نطاق الإعدادات محذوف');
    await AsyncStorage.setItem(keyFor(modelId, namespace), value);
  });
}
export function getModelSettings(modelId: string, namespace = 'guest'): Promise<ModelSettings> {
  return serial(namespace, async () => {
    if (deleted.has(namespace)) throw new Error('نطاق الإعدادات محذوف');
    const current = await AsyncStorage.getItem(keyFor(modelId, namespace));
    if (current) return parseStoredSettings(current);
    // Legacy unowned settings are available to guest only; retain the originals for rollback.
    if (namespace === 'guest') {
      const legacy = await AsyncStorage.getItem(`gassar_model_settings_${modelId}`) ?? await AsyncStorage.getItem('modelSettings');
      if (legacy) return parseStoredSettings(legacy);
    }
    return getDefaultSettings();
  });
}
export function deleteModelSettings(modelId: string, namespace = 'guest'): Promise<void> {
  return serial(namespace, () => AsyncStorage.removeItem(keyFor(modelId, namespace)));
}
export function resetModelSettings(modelId: string, namespace = 'guest'): Promise<void> { return saveModelSettings(modelId, getDefaultSettings(), namespace); }
export function deleteModelSettingsNamespace(namespace: string): Promise<void> {
  deleted.add(namespace); // Fence queued/new saves before waiting for an in-flight storage write.
  const generation = (deletionGeneration.get(namespace) ?? 0) + 1;
  deletionGeneration.set(namespace, generation);
  return serial(namespace, async () => {
    const keys = await AsyncStorage.getAllKeys();
    for (const key of keys.filter(k => k.startsWith(`gassar_model_settings_v2:${namespace}:`))) await AsyncStorage.removeItem(key);
    if (deletionGeneration.get(namespace) === generation) completedDeletionGeneration.set(namespace, generation);
  });
}
export function allowModelSettingsNamespaceRecreation(namespace: string): Promise<void> {
  return serial(namespace, async () => {
    if (!deleted.has(namespace)) return;
    const generation = deletionGeneration.get(namespace);
    if (generation === undefined || completedDeletionGeneration.get(namespace) !== generation)
      throw new Error('لا يمكن إعادة تفعيل نطاق الإعدادات قبل اكتمال حذفه');
    deleted.delete(namespace);
    deletionGeneration.delete(namespace);
    completedDeletionGeneration.delete(namespace);
  });
}
export function getDefaultSettings(): ModelSettings { return { ...DEFAULT_MODEL_SETTINGS }; }

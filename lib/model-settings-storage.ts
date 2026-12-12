import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_MODEL_SETTINGS, modelSettingsSchema, type ModelSettings } from '@/src/chat/chat-data';
const keyFor = (id: string, namespace: string) => `gassar_model_settings_v2:${namespace}:${encodeURIComponent(id)}`;
const queues = new Map<string, Promise<unknown>>();
const deleted = new Set<string>();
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
    if (current) return modelSettingsSchema.parse({ ...DEFAULT_MODEL_SETTINGS, ...JSON.parse(current) });
    // Legacy unowned settings are available to guest only; retain the originals for rollback.
    if (namespace === 'guest') {
      const legacy = await AsyncStorage.getItem(`gassar_model_settings_${modelId}`) ?? await AsyncStorage.getItem('modelSettings');
      if (legacy) return modelSettingsSchema.parse({ ...DEFAULT_MODEL_SETTINGS, ...JSON.parse(legacy) });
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
  return serial(namespace, async () => {
    const keys = await AsyncStorage.getAllKeys();
    for (const key of keys.filter(k => k.startsWith(`gassar_model_settings_v2:${namespace}:`))) await AsyncStorage.removeItem(key);
  });
}
export function getDefaultSettings(): ModelSettings { return { ...DEFAULT_MODEL_SETTINGS }; }

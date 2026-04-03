import AsyncStorage from '@react-native-async-storage/async-storage';
import { ModelSettings } from './chat-context';

const STORAGE_KEY_PREFIX = 'gassar_model_settings_';

const DEFAULT_SETTINGS: ModelSettings = {
  systemInstructions: 'أنت مساعد ذكاء اصطناعي متقدم يساعد المستخدمين بإجابات دقيقة وشاملة.',
  temperature: 0.7,
  topK: 40,
  topP: 0.9,
  minP: 0.0,
  xtcThreshold: 0.1,
  typicalP: 1.0,
  penaltyRepeat: 1.0,
  penaltyLastN: 64,
  nPredict: 256,
};

/**
 * حفظ إعدادات النموذج في AsyncStorage
 */
export async function saveModelSettings(modelId: string, settings: ModelSettings): Promise<void> {
  try {
    const key = `${STORAGE_KEY_PREFIX}${modelId}`;
    await AsyncStorage.setItem(key, JSON.stringify(settings));
  } catch (error) {
    console.error('خطأ في حفظ إعدادات النموذج:', error);
  }
}

/**
 * استرجاع إعدادات النموذج من AsyncStorage
 */
export async function getModelSettings(modelId: string): Promise<ModelSettings> {
  try {
    const key = `${STORAGE_KEY_PREFIX}${modelId}`;
    const stored = await AsyncStorage.getItem(key);
    if (stored) {
      return JSON.parse(stored);
    }
  } catch (error) {
    console.error('خطأ في استرجاع إعدادات النموذج:', error);
  }
  return DEFAULT_SETTINGS;
}

/**
 * حذف إعدادات النموذج
 */
export async function deleteModelSettings(modelId: string): Promise<void> {
  try {
    const key = `${STORAGE_KEY_PREFIX}${modelId}`;
    await AsyncStorage.removeItem(key);
  } catch (error) {
    console.error('خطأ في حذف إعدادات النموذج:', error);
  }
}

/**
 * إعادة تعيين إعدادات النموذج إلى القيم الافتراضية
 */
export async function resetModelSettings(modelId: string): Promise<void> {
  await saveModelSettings(modelId, DEFAULT_SETTINGS);
}

/**
 * الحصول على الإعدادات الافتراضية
 */
export function getDefaultSettings(): ModelSettings {
  return { ...DEFAULT_SETTINGS };
}

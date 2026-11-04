import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';

export const TTS_SETTINGS_KEYS = {
  enabled: 'gassar_tts_enabled',
  autoRead: 'gassar_tts_auto_read',
  rate: 'gassar_tts_rate',
  voice: 'gassar_tts_voice',
  volume: 'gassar_tts_volume',
} as const;

export type TtsSettings = {
  enabled: boolean;
  autoRead: boolean;
  rate: number;
  voice: 'default' | 'ar-SA' | 'en-US';
  volume: number;
};

const DEFAULT_TTS_SETTINGS: TtsSettings = {
  enabled: false,
  autoRead: false,
  rate: 0.95,
  voice: 'default',
  volume: 1,
};

export async function getTtsSettings(): Promise<TtsSettings> {
  const values = await AsyncStorage.multiGet(Object.values(TTS_SETTINGS_KEYS));
  const stored = Object.fromEntries(values);
  const rate = Number(stored[TTS_SETTINGS_KEYS.rate]);
  const volume = Number(stored[TTS_SETTINGS_KEYS.volume]);
  const voice = stored[TTS_SETTINGS_KEYS.voice];

  return {
    enabled: stored[TTS_SETTINGS_KEYS.enabled] === 'true',
    autoRead: stored[TTS_SETTINGS_KEYS.autoRead] === 'true',
    rate: Number.isFinite(rate) ? Math.min(1.5, Math.max(0.5, rate)) : DEFAULT_TTS_SETTINGS.rate,
    voice: voice === 'ar-SA' || voice === 'en-US' ? voice : DEFAULT_TTS_SETTINGS.voice,
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_TTS_SETTINGS.volume,
  };
}

export async function speakResponse(text: string, settings?: TtsSettings): Promise<void> {
  const resolved = settings ?? await getTtsSettings();
  if (!text.trim() || resolved.volume <= 0) return;

  await Speech.stop();
  await new Promise<void>((resolve, reject) => {
    const speechOptions: Speech.SpeechOptions = {
      // ترك اللغة غير محددة يترك اختيار اللغة والصوت لمحرك Android الافتراضي.
      ...(resolved.voice === 'default' ? {} : { language: resolved.voice }),
      rate: resolved.rate,
      volume: resolved.volume,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: (error) => reject(error),
    };
    Speech.speak(text.trim(), {
      ...speechOptions,
    });
  });
}

export async function stopSpeaking(): Promise<void> {
  await Speech.stop();
}

export async function pauseSpeaking(): Promise<void> {
  await Speech.pause();
}

export async function resumeSpeaking(): Promise<void> {
  await Speech.resume();
}

export { DEFAULT_TTS_SETTINGS };

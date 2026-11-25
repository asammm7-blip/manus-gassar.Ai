import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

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
  /** `default` delegates language/voice selection to the Android system engine. */
  voice: string;
  volume: number;
};

export type TtsVoice = {
  identifier: string;
  language?: string;
  name?: string;
  quality?: string;
};

export type TtsPlaybackState = {
  activeId: string | null;
  status: 'idle' | 'speaking';
};

const DEFAULT_TTS_SETTINGS: TtsSettings = {
  enabled: false,
  autoRead: false,
  rate: 0.95,
  voice: 'default',
  volume: 1,
};

let speechGeneration = 0;
let playbackState: TtsPlaybackState = { activeId: null, status: 'idle' };
const playbackListeners = new Set<(state: TtsPlaybackState) => void>();

function publishPlayback(state: TtsPlaybackState) {
  playbackState = state;
  playbackListeners.forEach((listener) => listener(playbackState));
}

export function getTtsPlaybackState(): TtsPlaybackState {
  return playbackState;
}

export function subscribeTtsPlayback(listener: (state: TtsPlaybackState) => void): () => void {
  playbackListeners.add(listener);
  listener(playbackState);
  return () => playbackListeners.delete(listener);
}

export async function getAvailableTtsVoices(): Promise<TtsVoice[]> {
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    return voices.map((voice) => ({
      identifier: voice.identifier,
      language: voice.language,
      name: voice.name,
      quality: String(voice.quality ?? ''),
    }));
  } catch {
    return [];
  }
}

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
    voice: voice && voice.trim().length > 0 ? voice : DEFAULT_TTS_SETTINGS.voice,
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULT_TTS_SETTINGS.volume,
  };
}

export async function speakResponse(text: string, settings?: TtsSettings): Promise<void> {
  return speakResponseFor(null, text, settings);
}

export async function speakResponseFor(id: string | null, text: string, settings?: TtsSettings): Promise<void> {
  const resolved = settings ?? await getTtsSettings();
  if (!text.trim() || resolved.volume <= 0) return;

  const generation = ++speechGeneration;
  await Speech.stop();
  if (generation !== speechGeneration) return;
  publishPlayback({ activeId: id, status: 'speaking' });

  try {
    // Some Expo/native builds do not expose maxSpeechInputLength. Passing NaN to
    // the chunker would make its loop never advance and no utterance would reach
    // Android's default Google/Samsung engine.
    const nativeLimit = Number(Speech.maxSpeechInputLength);
    const maxLength = Number.isFinite(nativeLimit) && nativeLimit > 0
      ? Math.max(500, Math.min(nativeLimit, 3500))
      : 3500;
    const chunks = splitForSpeech(text.trim(), maxLength);

    for (const chunk of chunks) {
      if (generation !== speechGeneration) return;
      await new Promise<void>((resolve, reject) => {
        const speechOptions: Speech.SpeechOptions = {
          // Do not force a vendor. Leaving language and voice unset delegates to
          // the Android default Google/Samsung TTS engine selected by the user.
          ...(resolved.voice === 'default' ? {} : { language: resolved.voice }),
          rate: resolved.rate,
          volume: resolved.volume,
          onDone: resolve,
          onStopped: resolve,
          onError: (error) => reject(error instanceof Error ? error : new Error('فشل محرك تحويل النص إلى كلام.')),
        };
        try {
          Speech.speak(chunk, speechOptions);
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
      if (generation !== speechGeneration) return;
    }
  } finally {
    if (generation === speechGeneration) publishPlayback({ activeId: null, status: 'idle' });
  }
}

export async function stopSpeaking(): Promise<void> {
  ++speechGeneration;
  publishPlayback({ activeId: null, status: 'idle' });
  await Speech.stop();
}

export async function pauseSpeaking(): Promise<void> {
  if (Platform.OS === 'android') return;
  await Speech.pause();
}

export async function resumeSpeaking(): Promise<void> {
  if (Platform.OS === 'android') return;
  await Speech.resume();
}

function splitForSpeech(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) return [text];
  const sentences = text.split(/(?<=[.!؟。！\n])\s+/u);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (!sentence) continue;
    if (current && `${current} ${sentence}`.length > maxLength) {
      chunks.push(current);
      current = '';
    }
    if (sentence.length > maxLength) {
      for (let index = 0; index < sentence.length; index += maxLength) {
        chunks.push(sentence.slice(index, index + maxLength));
      }
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.length > 0 ? chunks : [text.slice(0, maxLength)];
}

export { DEFAULT_TTS_SETTINGS };

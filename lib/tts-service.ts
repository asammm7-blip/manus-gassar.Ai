import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { DEFAULT_TTS_VOICE, normalizeTtsVoice } from './tts-settings-values';

export const TTS_SETTINGS_KEYS = {
  enabled: 'gassar_tts_enabled',
  autoRead: 'gassar_tts_auto_read',
  rate: 'gassar_tts_rate',
  voice: 'gassar_tts_voice',
  volume: 'gassar_tts_volume',
  engine: 'gassar_tts_engine',
  language: 'gassar_tts_language',
  gender: 'gassar_tts_gender',
} as const;

export type TtsSettings = {
  enabled: boolean;
  autoRead: boolean;
  rate: number;
  /** `default` delegates language/voice selection to the Android system engine. */
  voice: string;
  volume: number;
  /** Selected engine catalog entry; native Expo Speech still delegates to Android's selected engine. */
  engine?: string;
  language?: string;
  gender?: 'male' | 'female' | 'system';
};

export type TtsVoice = {
  identifier: string;
  language?: string;
  name?: string;
  quality?: string;
};

function speechOptionsForVoice(voice: string, text: string, preferredLanguage?: string): Pick<Speech.SpeechOptions, 'voice' | 'language'> {
  if (voice === DEFAULT_TTS_VOICE) {
    // Android still uses the selected system engine, while the language hint
    // makes Arabic responses use the installed Arabic voice instead of being
    // silently skipped by an English-only default locale.
    return { language: preferredLanguage || (/[\u0600-\u06FF]/u.test(text) ? 'ar-SA' : 'en-US') };
  }
  // Keep compatibility with the old language-only choices. Device voice
  // identifiers must be passed through `voice`, not `language`.
  if (voice === 'ar-SA' || voice === 'en-US') return { language: voice };
  return { voice };
}

function describeSpeechError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === 'string') return new Error(error);
  if (error && typeof error === 'object') {
    const value = error as { message?: unknown; error?: unknown };
    const message = value.message ?? value.error;
    if (typeof message === 'string' && message.trim()) return new Error(message);
  }
  return new Error('فشل محرك تحويل النص إلى كلام في Android. تحقق من تثبيت محرك Google أو Samsung وتنزيل اللغة المطلوبة.');
}

export type TtsPlaybackState = {
  activeId: string | null;
  status: 'idle' | 'speaking';
};

const DEFAULT_TTS_SETTINGS: TtsSettings = {
  enabled: false,
  autoRead: false,
  rate: 0.95,
  voice: DEFAULT_TTS_VOICE,
  volume: 1,
  engine: 'system-default',
  language: 'ar-SA',
  gender: 'system',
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

function readStoredNumber(value: string | null | undefined, fallback: number, minimum: number, maximum: number): number {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

export async function getTtsSettings(): Promise<TtsSettings> {
  const values = await AsyncStorage.multiGet(Object.values(TTS_SETTINGS_KEYS));
  const stored = Object.fromEntries(values);
  const voice = stored[TTS_SETTINGS_KEYS.voice];
  const language = stored[TTS_SETTINGS_KEYS.language];
  const gender = stored[TTS_SETTINGS_KEYS.gender];

  return {
    enabled: stored[TTS_SETTINGS_KEYS.enabled] === 'true',
    autoRead: stored[TTS_SETTINGS_KEYS.autoRead] === 'true',
    rate: readStoredNumber(stored[TTS_SETTINGS_KEYS.rate], DEFAULT_TTS_SETTINGS.rate, 0.5, 1.5),
    voice: normalizeTtsVoice(voice),
    volume: readStoredNumber(stored[TTS_SETTINGS_KEYS.volume], DEFAULT_TTS_SETTINGS.volume, 0, 1),
    engine: stored[TTS_SETTINGS_KEYS.engine] || DEFAULT_TTS_SETTINGS.engine,
    language: language === 'ar-SA' || language === 'en-US' || language === 'fr-FR' ? language : DEFAULT_TTS_SETTINGS.language,
    gender: gender === 'male' || gender === 'female' || gender === 'system' ? gender : DEFAULT_TTS_SETTINGS.gender,
  };
}

export async function speakResponse(text: string, settings?: TtsSettings): Promise<void> {
  return speakResponseFor(null, text, settings);
}

export function shouldReadResponseAutomatically(settings: Pick<TtsSettings, 'enabled' | 'autoRead'>): boolean {
  return settings.enabled && settings.autoRead;
}

export async function speakResponseFor(id: string | null, text: string, settings?: TtsSettings): Promise<void> {
  const resolved = settings ?? await getTtsSettings();
  const spokenText = cleanTextForSpeech(text);
  if (!resolved.enabled || !spokenText || resolved.volume <= 0) return;

  const generation = ++speechGeneration;
  await Speech.stop();
  // Android's TextToSpeech queue can still be clearing the previous utterance
  // after stop() resolves. A short yield prevents the next utterance from
  // being dropped on Google/Samsung engines.
  await delay(60);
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
    const chunks = splitForSpeech(spokenText, maxLength);

    for (const chunk of chunks) {
      if (generation !== speechGeneration) return;
      await speakChunk(chunk, resolved, generation, (error) => {
        if (generation === speechGeneration) throw error;
      });
      if (generation !== speechGeneration) return;
    }
  } finally {
    if (generation === speechGeneration) publishPlayback({ activeId: null, status: 'idle' });
  }
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const MIN_SPEECH_TIMEOUT_MS = 30_000;
const MAX_SPEECH_TIMEOUT_MS = 15 * 60_000;
const SPEECH_TIMEOUT_GRACE_MS = 30_000;
const SPEECH_CHARACTERS_PER_SECOND_AT_RATE_ONE = 10;

function getSpeechTimeoutMs(textLength: number, rate: number): number {
  const safeRate = Number.isFinite(rate) && rate > 0
    ? Math.min(1.5, Math.max(0.5, rate))
    : DEFAULT_TTS_SETTINGS.rate;
  const estimatedDuration = (textLength / (SPEECH_CHARACTERS_PER_SECOND_AT_RATE_ONE * safeRate)) * 1000;
  return Math.min(MAX_SPEECH_TIMEOUT_MS, Math.max(MIN_SPEECH_TIMEOUT_MS, Math.ceil(estimatedDuration + SPEECH_TIMEOUT_GRACE_MS)));
}

async function speakChunk(
  chunk: string,
  settings: TtsSettings,
  generation: number,
  onFailure: (error: Error) => void,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error); else resolve();
    };
    // Estimate duration at 10 characters/second for rate 1, add grace, and cap
    // the wait so an engine that never calls back cannot hold playback forever.
    const timeout = setTimeout(() => {
      finish(new Error('لم يستجب محرك تحويل النص إلى كلام. افتح إعدادات تحويل النص إلى كلام في Android وتحقق من تثبيت صوت العربية.'));
      if (generation === speechGeneration) void Speech.stop().catch(() => undefined);
    }, getSpeechTimeoutMs(chunk.length, settings.rate));
    const speechOptions: Speech.SpeechOptions = {
      ...speechOptionsForVoice(settings.voice, chunk, settings.language),
      rate: settings.rate,
      volume: settings.volume,
      onDone: () => finish(),
      onStopped: () => finish(),
      onError: (error) => finish(describeSpeechError(error)),
    };
    try {
      if (generation !== speechGeneration) return finish();
      Speech.speak(chunk, speechOptions);
    } catch (error) {
      finish(describeSpeechError(error));
    }
  }).catch((error) => {
    const normalized = describeSpeechError(error);
    onFailure(normalized);
    throw normalized;
  });
}

function cleanTextForSpeech(text: string): string {
  return text
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, ' ')
    .replace(/<\|channel\s*\|?\s*thought\s*>[\s\S]*?<\|?channel\s*\|?>/gi, ' ')
    .replace(/<\|?(?:channel|end|message|analysis|final)\|?>/gi, ' ')
    .replace(/```[\w-]*\s*([\s\S]*?)```/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

  const units = splitIntoSpeechUnits(text);
  const chunks: string[] = [];
  let start = 0;

  while (start < units.length) {
    let cursor = start;
    let length = 0;
    let sentenceBoundary = -1;
    let wordBoundary = -1;

    while (cursor < units.length && length + units[cursor].length <= maxLength) {
      const unit = units[cursor];
      length += unit.length;
      cursor += 1;
      if (/[.!؟。！\n]/u.test(unit)) sentenceBoundary = cursor;
      else if (/\s/u.test(unit)) wordBoundary = cursor;
    }

    if (cursor === units.length) {
      chunks.push(units.slice(start).join(''));
      break;
    }

    // Prefer a sentence or word boundary, but never split a Unicode unit.
    // A single indivisible unit larger than the engine limit is kept intact.
    const end = sentenceBoundary > start
      ? sentenceBoundary
      : wordBoundary > start
        ? wordBoundary
        : cursor > start
          ? cursor
          : start + 1;
    chunks.push(units.slice(start, end).join(''));
    start = end;
  }

  return chunks;
}

const COMBINING_MARK = /^\p{M}$/u;

function splitIntoSpeechUnits(text: string): string[] {
  const units: string[] = [];
  let current = '';
  let joinNext = false;
  let regionalIndicatorCount = 0;

  for (const character of text) {
    const codePoint = character.codePointAt(0) ?? 0;
    const isRegionalIndicator = codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff;
    const isEmojiModifier = codePoint >= 0x1f3fb && codePoint <= 0x1f3ff;
    const extendsPrevious = COMBINING_MARK.test(character)
      || isEmojiModifier
      || character === '\u200d'
      || joinNext
      || (isRegionalIndicator && regionalIndicatorCount % 2 === 1);

    if (current && extendsPrevious) current += character;
    else {
      if (current) units.push(current);
      current = character;
      regionalIndicatorCount = 0;
    }

    if (isRegionalIndicator) regionalIndicatorCount += 1;
    else if (!COMBINING_MARK.test(character) && !isEmojiModifier && character !== '\u200d') regionalIndicatorCount = 0;
    joinNext = character === '\u200d';
  }

  if (current) units.push(current);
  return units;
}

export { DEFAULT_TTS_SETTINGS };

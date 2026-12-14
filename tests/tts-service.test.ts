import { afterEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';

const speechState = vi.hoisted(() => ({
  active: null as { onDone?: () => void; onStopped?: () => void; onError?: (error: unknown) => void } | null,
  autoComplete: false,
  speak: vi.fn(),
  stop: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
}));

vi.mock('expo-speech', () => ({
  maxSpeechInputLength: 500,
  speak: speechState.speak.mockImplementation((text: string, options: typeof speechState.active) => {
    speechState.active = options;
    if (text === 'new response' || speechState.autoComplete) queueMicrotask(() => options?.onDone?.());
  }),
  stop: speechState.stop.mockImplementation(async () => {
    const active = speechState.active;
    speechState.active = null;
    active?.onStopped?.();
  }),
  pause: speechState.pause,
  resume: speechState.resume,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { multiGet: vi.fn(async () => []) },
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));

import { DEFAULT_TTS_SETTINGS, getTtsSettings, shouldReadResponseAutomatically, speakResponse, stopSpeaking, TTS_SETTINGS_KEYS, type TtsSettings } from '../lib/tts-service';

const settings: TtsSettings = { enabled: true, autoRead: false, rate: 1, voice: 'default', volume: 1 };

afterEach(() => {
  speechState.active = null;
  speechState.autoComplete = false;
  speechState.speak.mockClear();
  speechState.stop.mockClear();
});

describe('tts settings defaults', () => {
  it.each([null, ''])('uses defaults for missing or blank numeric values (%s)', async (storedNumber) => {
    vi.mocked(AsyncStorage.multiGet).mockResolvedValue(
      Object.values(TTS_SETTINGS_KEYS).map((key) => [key, key === TTS_SETTINGS_KEYS.enabled ? 'true' : key === TTS_SETTINGS_KEYS.rate || key === TTS_SETTINGS_KEYS.volume ? storedNumber : null]),
    );

    await expect(getTtsSettings()).resolves.toEqual({ ...DEFAULT_TTS_SETTINGS, enabled: true });
  });
});

describe('tts-service cancellation', () => {
  it('requires both TTS enabled and automatic reading enabled', () => {
    expect(shouldReadResponseAutomatically({ enabled: false, autoRead: true })).toBe(false);
    expect(shouldReadResponseAutomatically({ enabled: true, autoRead: false })).toBe(false);
    expect(shouldReadResponseAutomatically({ enabled: true, autoRead: true })).toBe(true);
  });

  it('does not speak when the user has disabled TTS', async () => {
    await speakResponse('new response', { ...settings, enabled: false });
    expect(speechState.speak).not.toHaveBeenCalled();
  });

  it('stops a long response without starting its remaining chunks', async () => {
    const pending = speakResponse('x'.repeat(501), settings);
    await vi.waitFor(() => expect(speechState.speak).toHaveBeenCalledTimes(1));
    expect(speechState.speak).toHaveBeenCalledTimes(1);

    await stopSpeaking();
    await pending;

    expect(speechState.speak).toHaveBeenCalledTimes(1);
  });

  it('does not let an older response resume after a newer response starts', async () => {
    const oldResponse = speakResponse('x'.repeat(501), settings);
    await Promise.resolve();
    const newResponse = speakResponse('new response', settings);
    await Promise.all([oldResponse, newResponse]);

    expect(speechState.speak).toHaveBeenCalledTimes(1);
  });

  it('passes an installed Android voice identifier as voice, not language', async () => {
    const pending = speakResponse('new response', { ...settings, voice: 'com.google.android.tts:eng-USA' });
    await pending;
    const options = speechState.speak.mock.calls[0][1] as { voice?: string; language?: string };
    expect(options.voice).toBe('com.google.android.tts:eng-USA');
    expect(options.language).toBeUndefined();
  });

  it('preserves Arabic combining marks and emoji graphemes across long-response chunks', async () => {
    const text = `${'هذا نَصٌّ عربيٌّ طويلٌ. '.repeat(24)}الرمز 👩🏽‍💻 and family 👨‍👩‍👧‍👦`;
    speechState.autoComplete = true;

    await speakResponse(text, settings);

    const chunks = speechState.speak.mock.calls.map(([chunk]) => chunk as string);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(text);
    expect(chunks.every((chunk) => chunk.length <= 500)).toBe(true);
    expect(chunks.slice(0, -1).every((chunk) => /[.!؟。！\n\s]$/u.test(chunk))).toBe(true);
    expect(chunks.some((chunk) => /^\p{M}/u.test(chunk))).toBe(false);
    for (const chunk of chunks) {
      for (let index = 0; index < chunk.length; index += 1) {
        const code = chunk.charCodeAt(index);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = chunk.charCodeAt(index + 1);
          expect(next >= 0xdc00 && next <= 0xdfff).toBe(true);
          index += 1;
        } else {
          expect(code < 0xdc00 || code > 0xdfff).toBe(true);
        }
      }
    }
  });
});

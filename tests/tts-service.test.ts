import { afterEach, describe, expect, it, vi } from 'vitest';

const speechState = vi.hoisted(() => ({
  active: null as { onDone?: () => void; onStopped?: () => void; onError?: (error: unknown) => void } | null,
  speak: vi.fn(),
  stop: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
}));

vi.mock('expo-speech', () => ({
  maxSpeechInputLength: 500,
  speak: speechState.speak.mockImplementation((text: string, options: typeof speechState.active) => {
    speechState.active = options;
    if (text === 'new response') queueMicrotask(() => options?.onDone?.());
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

import { shouldReadResponseAutomatically, speakResponse, stopSpeaking, type TtsSettings } from '../lib/tts-service';

const settings: TtsSettings = { enabled: true, autoRead: false, rate: 1, voice: 'default', volume: 1 };

afterEach(() => {
  speechState.active = null;
  speechState.speak.mockClear();
  speechState.stop.mockClear();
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
});

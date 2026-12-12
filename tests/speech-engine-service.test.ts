import { afterEach, describe, expect, it, vi } from 'vitest';

const speechState = vi.hoisted(() => ({
  recognitionAvailable: true,
  onDeviceAvailable: true,
  installedLocales: [] as string[],
  locales: ['ar-SA'] as string[],
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Linking: { openSettings: vi.fn() } }));
vi.mock('expo-intent-launcher', () => ({ startActivityAsync: vi.fn() }));
vi.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => speechState.recognitionAvailable,
    supportsOnDeviceRecognition: () => speechState.onDeviceAvailable,
    getDefaultRecognitionService: () => ({ packageName: 'test.speech' }),
    getSupportedLocales: async () => ({ installedLocales: speechState.installedLocales, locales: speechState.locales }),
  },
}));

import { checkLocalSpeechRecognition, getPreferredArabicRecognitionLocale } from '../lib/speech-engine-service';

afterEach(() => {
  speechState.recognitionAvailable = true;
  speechState.onDeviceAvailable = true;
  speechState.installedLocales = [];
  speechState.locales = ['ar-SA'];
});

describe('Arabic offline speech readiness', () => {
  it('does not claim offline readiness when Arabic is supported but not installed', async () => {
    const result = await checkLocalSpeechRecognition();
    expect(result).toMatchObject({ status: 'needs_setup', arabicLocaleAvailable: false, isOnlineRequired: true });
    expect(result.arabicLocale).toBe('ar-SA');
  });

  it('claims readiness only for an installed Arabic locale and prefers it', async () => {
    speechState.installedLocales = ['ar-EG'];
    const result = await checkLocalSpeechRecognition();
    expect(result).toMatchObject({ status: 'ready', arabicLocaleAvailable: true, arabicLocale: 'ar-EG', isOnlineRequired: false });
    await expect(getPreferredArabicRecognitionLocale()).resolves.toBe('ar-EG');
  });
});

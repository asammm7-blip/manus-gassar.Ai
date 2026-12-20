export const DEFAULT_TTS_VOICE = 'default';

export type AvailableTtsVoice = {
  identifier: string;
  language?: string;
};

/** Keep a saved provider identifier intact; only missing or blank storage falls back. */
export function normalizeTtsVoice(value: string | null | undefined): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : DEFAULT_TTS_VOICE;
}

/**
 * Treat the OS default and legacy language-only values as available according
 * to their own semantics. Provider voices must be listed for the active locale;
 * an empty voice locale remains eligible because Expo may not expose one.
 */
export function isTtsVoiceAvailableForLanguage(
  voice: string,
  language: string,
  availableVoices: readonly AvailableTtsVoice[],
): boolean {
  if (voice === DEFAULT_TTS_VOICE) return true;
  if (voice === 'ar-SA' || voice === 'en-US') return voice === language;

  const languagePrefix = language.slice(0, 2).toLowerCase();
  return availableVoices.some((candidate) =>
    candidate.identifier === voice
    && (!candidate.language || candidate.language.toLowerCase().startsWith(languagePrefix))
  );
}

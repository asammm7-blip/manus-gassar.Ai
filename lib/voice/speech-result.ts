import type { ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';

/**
 * Android may return more than one candidate. The first candidate is the
 * recognizer's ordered best result; choosing the last candidate is incorrect.
 */
export function selectBestTranscript(event: Pick<ExpoSpeechRecognitionResultEvent, 'results'>): string {
  return event.results[0]?.transcript?.trim() ?? '';
}

export function appendTranscript(base: string, recognized: string): string {
  const left = base.trim();
  const right = recognized.trim();
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`.replace(/\s+/g, ' ').trim();
}

export function normalizeArabicTranscript(text: string): string {
  return text
    .normalize('NFC')
    // Remove Arabic vowel/recitation marks only; keep punctuation, letters,
    // Latin code, and digits unchanged in mixed-language transcripts.
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

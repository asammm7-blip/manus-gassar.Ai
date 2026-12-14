import { describe, expect, it } from 'vitest';
import { appendTranscript, normalizeArabicTranscript, selectBestTranscript } from '../lib/voice/speech-result';

describe('speech result handling', () => {
  it('selects the recognizer first candidate instead of the last candidate', () => {
    expect(selectBestTranscript({
      results: [
        { transcript: 'المرشح الأفضل', confidence: 0.8, segments: [] },
        { transcript: 'مرشح آخر', confidence: 0.9, segments: [] },
      ],
    })).toBe('المرشح الأفضل');
  });

  it('keeps the existing draft and appends a final transcript', () => {
    expect(appendTranscript('أريد شرح', 'طريقة تشغيل GGUF')).toBe('أريد شرح طريقة تشغيل GGUF');
    expect(appendTranscript('', '  مرحباً  ')).toBe('مرحباً');
  });

  it('normalizes Arabic spacing and diacritics without changing words', () => {
    expect(normalizeArabicTranscript('  مَرْحَبًا   يا   Gassar  ')).toBe('مرحبا يا Gassar');
  });

  it('removes extended Arabic combining marks while preserving mixed text and numbers', () => {
    expect(normalizeArabicTranscript('مُحَمَّدٌۖ قال: Hello ١٢٣، API_v2')).toBe('محمد قال: Hello ١٢٣، API_v2');
  });

  it('preserves Arabic punctuation and code-like text in RTL input', () => {
    expect(normalizeArabicTranscript('  باللهجة: شُو الأخبار؟ `const x = 1;`  ')).toBe('باللهجة: شو الأخبار؟ `const x = 1;`');
  });
});

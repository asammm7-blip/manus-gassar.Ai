import { describe, expect, it } from 'vitest';
import { DEFAULT_TTS_VOICE, isTtsVoiceAvailableForLanguage, normalizeTtsVoice } from '../lib/tts-settings-values';

describe('قيمة صوت TTS المحفوظة', () => {
  it.each([null, undefined, '', '   '])('تستخدم الافتراضي عند غياب القيمة أو فراغها (%s)', (value) => {
    expect(normalizeTtsVoice(value)).toBe(DEFAULT_TTS_VOICE);
  });

  it.each([
    'default',
    'ar-SA',
    'en-US',
    'com.google.android.tts:eng-USA',
    'vendor.engine:voice with punctuation_01',
  ])('تحافظ على القيمة غير الفارغة كما هي: %s', (value) => {
    expect(normalizeTtsVoice(value)).toBe(value);
  });
});

describe('توافق الصوت المحفوظ مع لغة TTS', () => {
  const voices = [
    { identifier: 'vendor.arabic', language: 'ar-SA' },
    { identifier: 'vendor.english', language: 'en-US' },
    { identifier: 'vendor.unknown-language' },
  ];

  it('يعد صوت النظام الافتراضي متاحاً دائماً', () => {
    expect(isTtsVoiceAvailableForLanguage('default', 'fr-FR', [])).toBe(true);
  });

  it('يبقي القيمة القديمة المخصصة للغة متاحة فقط مع لغة مطابقة', () => {
    expect(isTtsVoiceAvailableForLanguage('ar-SA', 'ar-SA', [])).toBe(true);
    expect(isTtsVoiceAvailableForLanguage('ar-SA', 'en-US', [])).toBe(false);
  });

  it('يتطلب ظهور معرف المزود ضمن أصوات اللغة الحالية', () => {
    expect(isTtsVoiceAvailableForLanguage('vendor.arabic', 'ar-SA', voices)).toBe(true);
    expect(isTtsVoiceAvailableForLanguage('vendor.arabic', 'en-US', voices)).toBe(false);
    expect(isTtsVoiceAvailableForLanguage('vendor.missing', 'ar-SA', voices)).toBe(false);
  });

  it('يبقي الصوت ذا لغة غير مكشوفة ضمن الخيارات المتاحة', () => {
    expect(isTtsVoiceAvailableForLanguage('vendor.unknown-language', 'fr-FR', voices)).toBe(true);
  });
});

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsSource = () => readFile(resolve(process.cwd(), 'app/settings/index.tsx'), 'utf8');
const ttsServiceSource = () => readFile(resolve(process.cwd(), 'lib/tts-service.ts'), 'utf8');

describe('استعادة صوت TTS في شاشة الإعدادات', () => {
  it('يستخدم تطبيعاً مشتركاً يحافظ على معرفات المزود غير الفارغة عند التحميل', async () => {
    const source = await settingsSource();
    const service = await ttsServiceSource();

    expect(source).toContain('setTtsVoice(normalizeTtsVoice(savedTtsVoice))');
    expect(source).toContain('DEFAULT_TTS_VOICE, isTtsVoiceAvailableForLanguage, normalizeTtsVoice');
    expect(service).toContain('voice: normalizeTtsVoice(voice)');
  });

  it('يسمي جميع أفعال نافذة TTS ويعلن القيم المحددة وحالة القوائم', async () => {
    const source = await settingsSource();
    const ttsModal = source.slice(
      source.indexOf('<Modal visible={showVoiceSettings}'),
      source.indexOf('<Modal visible={showFontSettings}'),
    );
    const countMatches = (pattern: RegExp) => ttsModal.match(pattern)?.length ?? 0;
    const touchableCount = countMatches(/<TouchableOpacity\b/g);

    expect(touchableCount).toBeGreaterThan(0);
    expect(countMatches(/\baccessibilityLabel=/g)).toBe(touchableCount);
    expect(countMatches(/\baccessibilityRole="button"/g)).toBe(touchableCount);
    expect(ttsModal).toContain('accessibilityLabel={`محرك الصوت الحالي:');
    expect(ttsModal).toContain('accessibilityLabel={`اختيار محرك الصوت');
    expect(ttsModal).toContain('accessibilityLabel="فتح إعدادات محركات تحويل النص إلى كلام في Android"');
    expect(ttsModal).toContain('accessibilityLabel={`اختيار لغة النطق');
    expect(ttsModal).toContain('accessibilityLabel={`صوت النطق الحالي:');
    expect(ttsModal).toContain('accessibilityLabel={`اختيار صوت النطق');
    expect(ttsModal).toContain('accessibilityLabel={`خفض سرعة النطق');
    expect(ttsModal).toContain('accessibilityLabel={`زيادة سرعة النطق');
    expect(ttsModal).toContain('accessibilityLabel={`خفض مستوى صوت النطق');
    expect(ttsModal).toContain('accessibilityLabel={`زيادة مستوى صوت النطق');
    expect(ttsModal).toContain('accessibilityLabel="تم وحفظ إعدادات الصوت"');
    expect(ttsModal).toContain('accessibilityState={{ selected: ttsEngine === engine.id }}');
    expect(ttsModal).toContain('accessibilityState={{ selected: ttsLanguage === language.id }}');
    expect(ttsModal).toContain('accessibilityState={{ selected: ttsVoice === voice.id }}');
    expect(ttsModal).toContain('accessibilityState={{ expanded: showTtsEngineOptions }}');
    expect(ttsModal).toContain('accessibilityState={{ expanded: showTtsVoiceOptions }}');
  });

  it('يحفظ السرعة والصوت والمستوى معاً، وتستخدم أزرار السرعة والمستوى معرف الصوت الحالي', async () => {
    const source = await settingsSource();
    const saveVoiceSettings = source.slice(
      source.indexOf('const saveVoiceSettings'),
      source.indexOf('const saveSpeechPreferences'),
    );

    expect(saveVoiceSettings).toContain("['gassar_tts_voice', voice]");
    expect(source).toContain('saveVoiceSettings(Math.max(0.5, Number((ttsRate - 0.1).toFixed(2))), ttsVoice, ttsVolume)');
    expect(source).toContain('saveVoiceSettings(Math.min(1.5, Number((ttsRate + 0.1).toFixed(2))), ttsVoice, ttsVolume)');
    expect(source).toContain('saveVoiceSettings(ttsRate, ttsVoice, Math.max(0, Number((ttsVolume - 0.1).toFixed(2))))');
    expect(source).toContain('saveVoiceSettings(ttsRate, ttsVoice, Math.min(1, Number((ttsVolume + 0.1).toFixed(2))))');
  });

  it('لا يبدل معرف الصوت عند تغيير اللغة أو المحرك ويعلن عند غياب الصوت أو عدم تطابق اللغة', async () => {
    const source = await settingsSource();
    const saveSpeechPreferences = source.slice(
      source.indexOf('const saveSpeechPreferences'),
      source.indexOf('const handleSpeechEngineSelect'),
    );

    expect(saveSpeechPreferences).toContain('TTS_SETTINGS_KEYS.language');
    expect(saveSpeechPreferences).toContain('TTS_SETTINGS_KEYS.engine');
    expect(saveSpeechPreferences).not.toContain('TTS_SETTINGS_KEYS.voice');
    expect(source).toContain('isTtsVoiceAvailableForLanguage(ttsVoice, ttsLanguage, availableTtsVoices)');
    expect(source).toContain('الصوت المحفوظ غير ظاهر ضمن أصوات هذه اللغة');
    expect(source).toContain('سيبقى محفوظاً ويمرره التطبيق للمحرك كما هو');
    expect(source).toContain('setAvailableTtsVoices(await getAvailableTtsVoices())');
    expect(source).toContain('onPress={() => void handleOpenTextToSpeechSettings()}');
  });
});

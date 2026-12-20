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

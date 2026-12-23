import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Switch,
  Alert,
  TextInput,
  Appearance,
  Linking,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { useThemeContext } from '@/lib/theme-provider';
import { authService } from '@/lib/auth-service';
import { createSttSettingsWriter } from '@/lib/stt-settings-storage';
import { useAppSettings, type FontFamily } from '@/lib/app-settings-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as DocumentPicker from 'expo-document-picker';
import { BackupTemporaryFileCleanupError, shareTemporaryBackupArchive, shareTemporaryBackupText } from '@/lib/temporary-backup-share';
import { getAvailableTtsVoices, TTS_SETTINGS_KEYS, type TtsVoice } from '@/lib/tts-service';
import { DEFAULT_TTS_VOICE, isTtsVoiceAvailableForLanguage, normalizeTtsVoice } from '@/lib/tts-settings-values';
import { checkLocalSpeechRecognition, getSpeechEngineOption, openSpeechRecognitionSettings, openTextToSpeechSettings, SPEECH_ENGINE_OPTIONS, type LocalSpeechCheck } from '@/lib/speech-engine-service';
import { deletePersona, getSelectedPersonaId, loadPersonas, savePersona, setSelectedPersonaId, type Persona } from '@/lib/person-prompts';
import { decodeBase64String, encodeBase64Bytes } from '@/lib/portable-backup-files';

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, setConnectionMode, clearConversations, setSaveHistory: persistHistoryPolicy, updateModelSettings, exportBackup, importBackup, importEncryptedBackup: restoreEncryptedBackup, exportPortableBackup, exportEncryptedPortableBackup, importPortableBackup, importEncryptedPortableBackup } = useChatContext();
  const { fontScale, fontScaleFactor, fontFamily, setFontFamily, setFontScale } = useAppSettings();
  const { setColorScheme } = useThemeContext();
  const [isEditingName, setIsEditingName] = useState(false);
  const [profileName, setProfileName] = useState('المستخدم');
  const [profileAvatarUri, setProfileAvatarUri] = useState<string | null>(null);
  const [tempName, setTempName] = useState('المستخدم');
  const [appLanguage, setAppLanguage] = useState<'ar' | 'en'>('ar');
  const [showLanguageMenu, setShowLanguageMenu] = useState(false);
  const [themeSelection, setThemeSelection] = useState<'light' | 'dark' | 'system'>('system');
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [ttsAutoRead, setTtsAutoRead] = useState(false);
  const [ttsRate, setTtsRate] = useState(0.95);
  const [ttsVolume, setTtsVolume] = useState(1);
  const [ttsVoice, setTtsVoice] = useState(DEFAULT_TTS_VOICE);
  const [ttsEngine, setTtsEngine] = useState('system-default');
  const [ttsLanguage, setTtsLanguage] = useState('ar-SA');
  const [ttsGender, setTtsGender] = useState<'male' | 'female' | 'system'>('system');
  const [availableTtsVoices, setAvailableTtsVoices] = useState<TtsVoice[]>([]);
  const [localSpeechCheck, setLocalSpeechCheck] = useState<LocalSpeechCheck | null>(null);
  const [isCheckingLocalSpeech, setIsCheckingLocalSpeech] = useState(false);
  const [sttAllowFallback, setSttAllowFallback] = useState(true);
  const [sttDirectSend, setSttDirectSend] = useState(false);
  const [saveHistory, setSaveHistory] = useState(true);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [showTtsEngineOptions, setShowTtsEngineOptions] = useState(false);
  const [showTtsVoiceOptions, setShowTtsVoiceOptions] = useState(false);
  const [showFontSettings, setShowFontSettings] = useState(false);
  const [showFontFamilySettings, setShowFontFamilySettings] = useState(false);
  const [showPersonas, setShowPersonas] = useState(false);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [selectedPersonaId, setSelectedPersonaIdState] = useState('friendly-assistant');
  const [personaName, setPersonaName] = useState('');
  const [personaPrompt, setPersonaPrompt] = useState('');
  const [editingPersonaId, setEditingPersonaId] = useState<string | null>(null);
  const [showBackupSettings, setShowBackupSettings] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const savedSttFallbackWritesRef = useRef(0);
  const savedSttDirectSendWritesRef = useRef(0);

  const sttSettingsWriter = useMemo(() => createSttSettingsWriter(AsyncStorage, {
    allowFallback: (value) => {
      savedSttFallbackWritesRef.current += 1;
      setSttAllowFallback(value);
    },
    directSend: (value) => {
      savedSttDirectSendWritesRef.current += 1;
      setSttDirectSend(value);
    },
  }), []);

  const isDark = colors.background === '#0D0D1A';
  const savedTtsVoiceAvailableForLanguage = isTtsVoiceAvailableForLanguage(ttsVoice, ttsLanguage, availableTtsVoices);

  useEffect(() => { setSaveHistory(state.saveHistory); }, [state.saveHistory]);
  useEffect(() => {
    let cancelled = false;
    void getAvailableTtsVoices().then((voices) => {
      if (!cancelled) setAvailableTtsVoices(voices);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void checkLocalSpeechRecognition().then((result) => {
      if (!cancelled) setLocalSpeechCheck(result);
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    let cancelled = false;
    void Promise.all([loadPersonas(), getSelectedPersonaId()]).then(([available, selected]) => {
      if (!cancelled) { setPersonas(available); setSelectedPersonaIdState(selected); }
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const loadLanguage = async () => {
      const [savedLanguage, savedName, savedAvatar, savedTheme, savedTts, savedAutoRead, savedTtsRate, savedTtsVoice, savedTtsVolume, savedTtsEngine, savedTtsLanguage, savedTtsGender, savedHistory, savedFallback, savedDirectSend] = await Promise.all([
        AsyncStorage.getItem('gassar_language'),
        AsyncStorage.getItem('gassar_profile_name'),
        AsyncStorage.getItem('gassar_profile_avatar'),
        AsyncStorage.getItem('gassar_theme'),
        AsyncStorage.getItem('gassar_tts_enabled'),
        AsyncStorage.getItem('gassar_tts_auto_read'),
        AsyncStorage.getItem('gassar_tts_rate'),
        AsyncStorage.getItem('gassar_tts_voice'),
        AsyncStorage.getItem(TTS_SETTINGS_KEYS.volume),
        AsyncStorage.getItem(TTS_SETTINGS_KEYS.engine),
        AsyncStorage.getItem(TTS_SETTINGS_KEYS.language),
        AsyncStorage.getItem(TTS_SETTINGS_KEYS.gender),
        AsyncStorage.getItem('gassar_save_history'),
        AsyncStorage.getItem('gassar_stt_allow_fallback'),
        AsyncStorage.getItem('gassar_stt_direct_send'),
      ]);
      if (savedLanguage === 'ar' || savedLanguage === 'en') setAppLanguage(savedLanguage);
      if (savedAvatar) setProfileAvatarUri(savedAvatar);
      if (savedName) {
        setProfileName(savedName);
        setTempName(savedName);
      } else {
        await authService.initialize();
        const user = authService.getCurrentUser();
        if (user?.name) {
          setProfileName(user.name);
          setTempName(user.name);
        }
      }
      if (savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system') setThemeSelection(savedTheme);
      setTtsEnabled(savedTts === 'true');
      setTtsAutoRead(savedAutoRead === 'true');
      const parsedRate = Number(savedTtsRate);
      if (Number.isFinite(parsedRate) && parsedRate >= 0.5 && parsedRate <= 1.5) setTtsRate(parsedRate);
      setTtsVoice(normalizeTtsVoice(savedTtsVoice));
      if (savedTtsEngine && getSpeechEngineOption(savedTtsEngine).id === savedTtsEngine) setTtsEngine(savedTtsEngine);
      if (savedTtsLanguage === 'ar-SA' || savedTtsLanguage === 'en-US' || savedTtsLanguage === 'fr-FR') setTtsLanguage(savedTtsLanguage);
      if (savedTtsGender === 'male' || savedTtsGender === 'female' || savedTtsGender === 'system') setTtsGender(savedTtsGender);
      const parsedVolume = Number(savedTtsVolume);
      if (Number.isFinite(parsedVolume) && parsedVolume >= 0 && parsedVolume <= 1) setTtsVolume(parsedVolume);
      setSaveHistory(savedHistory !== 'false');
      if (savedSttFallbackWritesRef.current === 0) setSttAllowFallback(savedFallback !== 'false');
      if (savedSttDirectSendWritesRef.current === 0) setSttDirectSend(savedDirectSend === 'true');
    };
    loadLanguage();
  }, []);

  const handleChangeLanguage = async (lang: 'ar' | 'en') => {
    setAppLanguage(lang);
    await AsyncStorage.setItem('gassar_language', lang);
    setShowLanguageMenu(false);
  };

  const handlePickProfileAvatar = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true, multiple: false });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const source = result.assets[0].uri;
      const extension = (result.assets[0].name?.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'jpg';
      const destination = FileSystem.documentDirectory ? `${FileSystem.documentDirectory}profile-avatar-${Date.now()}.${extension}` : source;
      if (destination !== source) await FileSystem.copyAsync({ from: source, to: destination });
      await AsyncStorage.setItem('gassar_profile_avatar', destination);
      setProfileAvatarUri(destination);
    } catch {
      Alert.alert('تعذر تحديث الصورة', 'لم يتم حفظ صورة المستخدم. تحقق من صلاحية الوصول إلى الملفات ثم أعد المحاولة.');
    }
  };

  const handleSaveName = async () => {
    if (tempName.trim()) {
      const name = tempName.trim();
      setProfileName(name);
      await AsyncStorage.setItem('gassar_profile_name', name);
      if (authService.getCurrentUser()) await authService.updateProfile({ name });
    }
    setIsEditingName(false);
  };

  const handleClearHistory = () => {
    Alert.alert(
      'مسح السجل',
      'هل تريد مسح جميع المحادثات؟ لا يمكن التراجع عن هذا الإجراء.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'مسح',
          style: 'destructive',
          onPress: async () => {
            try { await clearConversations(); Alert.alert('تم', 'تم مسح سجل هذا النطاق ونسخ سجل الضيف القديمة؛ ملفات المصدر المؤقتة ليست ضمن هذا الوعد.'); }
            catch { Alert.alert('تعذر المسح', 'لم يكتمل حذف السجل. لم يُعلن نجاح؛ أعد المحاولة.'); }
          },
        },
      ]
    );
  };

  const shareBackupText = async (text: string, encrypted: boolean) => {
    await shareTemporaryBackupText(text, encrypted);
  };

  const showBackupExportError = (error: unknown, fallback: string) => {
    if (error instanceof BackupTemporaryFileCleanupError) {
      Alert.alert('تنبيه بشأن الملف المؤقت', error.message);
      return;
    }
    Alert.alert('تعذر التصدير', error instanceof Error ? error.message : fallback);
  };

  const sharePortableArchive = async (archive: Uint8Array) => {
    await shareTemporaryBackupArchive(encodeBase64Bytes(archive));
  };

  const handleExportEncryptedBackup = async () => {
    try { if (backupPassword.length < 8) throw new Error('كلمة المرور يجب أن تحتوي 8 أحرف على الأقل'); await shareBackupText(await exportEncryptedPortableBackup(backupPassword), true); Alert.alert('تم التصدير', 'تم إنشاء نسخة محمولة مشفرة تشمل ملفات المرفقات. احتفظ بكلمة المرور؛ لا يمكن استعادتها من التطبيق.'); }
    catch (error) { showBackupExportError(error, 'تعذر إنشاء النسخة المشفرة.'); }
  };

  const handleExportPortableBackup = async () => {
    try { await sharePortableArchive(await exportPortableBackup()); Alert.alert('تم التصدير', 'تم إنشاء نسخة محمولة تشمل ملفات المرفقات. هذه النسخة غير مشفرة؛ احفظها في مكان آمن.'); }
    catch (error) { showBackupExportError(error, 'تعذر إنشاء النسخة المحمولة.'); }
  };

  const handleExportLegacyBackup = async () => {
    try { await shareBackupText(exportBackup(), false); Alert.alert('تم التصدير', 'تم إنشاء نسخة JSON غير مشفرة للتوافق فقط.'); }
    catch (error) { showBackupExportError(error, 'تعذر إنشاء النسخة الاحتياطية.'); }
  };

  const handleImportBackup = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'application/zip', 'application/octet-stream'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      const asset = picked.assets[0];
      const isZip = asset.mimeType === 'application/zip' || asset.name?.toLowerCase().endsWith('.zip');
      if (isZip) {
        const encoded = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
        const archive = decodeBase64String(encoded);
        await importPortableBackup(archive, 'merge');
      } else {
      const text = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      const format = (() => { try { return (JSON.parse(text) as { format?: string }).format; } catch { return undefined; } })();
      if (format === 'gassar-chat-portable-backup-encrypted') {
        if (backupPassword.length < 8) throw new Error('اكتب كلمة مرور النسخة المشفرة أولاً');
        await importEncryptedPortableBackup(text, backupPassword, 'merge');
      } else if (format === 'gassar-chat-backup-encrypted') {
        if (backupPassword.length < 8) throw new Error('اكتب كلمة مرور النسخة المشفرة أولاً');
        await restoreEncryptedBackup(text, backupPassword, 'merge');
      } else {
        await importBackup(text, 'merge');
      }
      }
      Alert.alert('تم الاستيراد', 'تم دمج المحادثات دون حذف السجل الحالي.');
    } catch (error) { Alert.alert('تعذر الاستيراد', error instanceof Error ? error.message : 'الملف غير صالح أو كلمة المرور خاطئة.'); }
  };

  const handleThemeChange = async (theme: 'light' | 'dark' | 'system') => {
    const resolved = theme === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : theme;
    setThemeSelection(theme);
    setColorScheme(resolved);
    await AsyncStorage.setItem('gassar_theme', theme);
  };

  const handleTtsChange = async (enabled: boolean) => {
    setTtsEnabled(enabled);
    await AsyncStorage.setItem('gassar_tts_enabled', String(enabled));
    if (!enabled) {
      setTtsAutoRead(false);
      await AsyncStorage.setItem('gassar_tts_auto_read', 'false');
    }
  };

  const handleAutoReadChange = async (enabled: boolean) => {
    if (enabled && !ttsEnabled) {
      setTtsEnabled(true);
      await AsyncStorage.setItem('gassar_tts_enabled', 'true');
    }
    setTtsAutoRead(enabled);
    await AsyncStorage.setItem('gassar_tts_auto_read', String(enabled));
  };

  const saveVoiceSettings = async (rate: number, voice: string, volume = ttsVolume) => {
    setTtsRate(rate);
    setTtsVoice(voice);
    setTtsVolume(volume);
    await AsyncStorage.multiSet([
      ['gassar_tts_rate', String(rate)],
      ['gassar_tts_voice', voice],
      ['gassar_tts_volume', String(volume)],
    ]);
  };

  const saveSpeechPreferences = async (changes: { engine?: string; language?: string; gender?: 'male' | 'female' | 'system' }) => {
    const nextEngine = changes.engine ?? ttsEngine;
    const nextLanguage = changes.language ?? ttsLanguage;
    const nextGender = changes.gender ?? ttsGender;
    setTtsEngine(nextEngine);
    setTtsLanguage(nextLanguage);
    setTtsGender(nextGender);
    await AsyncStorage.multiSet([
      [TTS_SETTINGS_KEYS.engine, nextEngine],
      [TTS_SETTINGS_KEYS.language, nextLanguage],
      [TTS_SETTINGS_KEYS.gender, nextGender],
    ]);
  };

  const handleOpenTextToSpeechSettings = async () => {
    await openTextToSpeechSettings();
    setAvailableTtsVoices(await getAvailableTtsVoices());
  };

  const handleSpeechEngineSelect = async (engineId: string) => {
    const engine = getSpeechEngineOption(engineId);
    await saveSpeechPreferences({ engine: engine.id });
    if (engine.supportedByExpoSpeech && (engine.kind === 'system' || engine.kind === 'local-download')) {
      await handleOpenTextToSpeechSettings();
      return;
    }
    Alert.alert('المحرك غير مفعّل داخل التطبيق', engine.availabilityAr);
  };

  const handleCheckLocalSpeech = async () => {
    setIsCheckingLocalSpeech(true);
    try {
      setLocalSpeechCheck(await checkLocalSpeechRecognition());
    } finally {
      setIsCheckingLocalSpeech(false);
    }
  };

  const handleLocalSpeechPress = async () => {
    // Always refresh first: the user may have installed the Arabic pack since
    // the previous check. Never send them back to settings based on stale state.
    setIsCheckingLocalSpeech(true);
    try {
      const result = await checkLocalSpeechRecognition();
      setLocalSpeechCheck(result);
      if (result.status !== 'ready') {
        Alert.alert(
          result.titleAr || 'التعرف المحلي يحتاج إعداداً',
          result.detailAr || 'تحقق من محرك التعرف وحزمة اللغة العربية المثبتة.',
          [
            { text: 'لاحقاً', style: 'cancel' },
            { text: 'فتح إعدادات التعرف', onPress: () => void openSpeechRecognitionSettings() },
          ],
        );
      } else {
        Alert.alert('التعرف المحلي جاهز', result.detailAr || 'تم التحقق من توفر محرك التعرف المحلي واللغة المطلوبة.');
      }
    } catch {
      Alert.alert('تعذر الفحص', 'تعذر التحقق من محرك التعرف. تحقق من إعدادات Android ثم أعد المحاولة.');
    } finally {
      setIsCheckingLocalSpeech(false);
    }
  };

  const handleSaveHistoryChange = async (enabled: boolean) => {
    try { await persistHistoryPolicy(enabled); setSaveHistory(enabled); }
    catch { Alert.alert('خطأ', 'تعذر حفظ سياسة الخصوصية؛ الحفظ معطل بأمان في الجلسة الحالية.'); }
  };

  const handlePersonaSelect = async (persona: Persona) => {
    await setSelectedPersonaId(persona.id);
    setSelectedPersonaIdState(persona.id);
    if (state.activeModel) await updateModelSettings({ systemInstructions: persona.prompt });
  };

  const handlePersonaSave = async () => {
    if (!personaName.trim() || !personaPrompt.trim()) { Alert.alert('بيانات ناقصة', 'اكتب اسم الشخصية وتعليمات النظام أولاً.'); return; }
    const saved = await savePersona({ id: editingPersonaId || undefined, name: personaName.trim(), description: 'شخصية مخصصة من المستخدم', prompt: personaPrompt.trim() });
    const available = await loadPersonas(); setPersonas(available); await handlePersonaSelect(saved);
    setPersonaName(''); setPersonaPrompt(''); setEditingPersonaId(null);
  };

  const handlePersonaDelete = async (persona: Persona) => {
    if (persona.builtIn) { Alert.alert('شخصية مدمجة', 'لا يمكن حذف الشخصيات المدمجة.'); return; }
    await deletePersona(persona.id); const available = await loadPersonas(); setPersonas(available);
    if (selectedPersonaId === persona.id) await handlePersonaSelect(available[0]);
  };

  const handleSttFallbackChange = async (enabled: boolean) => {
    try {
      await sttSettingsWriter('allowFallback', enabled);
    } catch {
      Alert.alert('تعذر حفظ الإعداد', 'لم يتم حفظ خيار السقوط الاحتياطي للإدخال الصوتي. أعد المحاولة.');
    }
  };

  const handleSttDirectSendChange = async (enabled: boolean) => {
    try {
      await sttSettingsWriter('directSend', enabled);
    } catch {
      Alert.alert('تعذر حفظ الإعداد', 'لم يتم حفظ خيار الإرسال المباشر للنص المفرغ. أعد المحاولة.');
    }
  };

  const saveFontScale = async (scale: 'small' | 'medium' | 'large') => {
    try {
      await setFontScale(scale);
    } catch {
      Alert.alert('تعذر حفظ الإعداد', 'لم يتم حفظ حجم الخط. أعد المحاولة.');
    }
  };

  const saveFontFamily = async (family: FontFamily) => {
    try {
      await setFontFamily(family);
      setShowFontFamilySettings(false);
    } catch {
      Alert.alert('تعذر حفظ الإعداد', 'لم يتم حفظ نوع الخط. أعد المحاولة.');
    }
  };

  const handleRateApp = async () => {
    try {
      await Linking.openURL('https://play.google.com/store/apps/details?id=com.gassar.ai');
    } catch {
      Alert.alert('تقييم التطبيق', 'شكراً لدعمك وتقييمك لتطبيق Gassar.AI');
    }
  };

  const settingHelp: Record<string, string> = {
    'إدارة النماذج': 'إضافة النماذج المحلية والسحابية وتفعيلها أو تفريغها. حجم النموذج وقدراته يحددان متطلبات الذاكرة والوظائف المتاحة.',
    'ضبط النموذج': 'يضبط أسلوب التوليد وعدد الرموز وموارد تشغيل النموذج المحلي. القيم المرتفعة قد تزيد استهلاك الذاكرة والوقت.',
    'وضع الاتصال': 'أوفلاين يستخدم النموذج المحلي فقط، أونلاين يستخدم المسار الشبكي، وتلقائي يختار المسار وفق النموذج والقدرات. الأونلاين قد يرسل محتوى الطلب إلى مزود الخدمة.',
    'شخصية المساعد وتعليماته': 'تضيف تعليمات نظام تؤثر في نبرة الإجابة وسلوكها. التعليمات الطويلة تستهلك جزءاً من سياق النموذج.',
    'المظهر': 'يحدد الثيم الفاتح أو الداكن أو اتباع إعداد الجهاز؛ لا يغير أداء النموذج أو بياناتك.',
    'اللغة': 'يغير لغة واجهة التطبيق فقط؛ لغة رد النموذج تعتمد أيضاً على تعليماتك وقدرات النموذج.',
    'سجل المحادثات': 'يفتح المحادثات المحفوظة على هذا الجهاز. راجع إعداد الحفظ إذا كنت لا تريد الاحتفاظ بالمحادثات الجديدة.',
    'حفظ المحادثات على الجهاز': 'عند التفعيل تحفظ المحادثات محلياً لتعود إليها لاحقاً. عند التعطيل تعامل المحادثات الجديدة كجلسات مؤقتة؛ لا تعتبره بديلاً عن حذف النسخ الاحتياطية السابقة.',
    'مسح سجل المحادثات': 'يحذف المحادثات المحفوظة من مساحة التطبيق. لا تحذف ملفات النماذج أو النسخ الاحتياطية التي صدّرتها خارج التطبيق.',
    'نسخ احتياطي مشفر واستيراد': 'النسخة المشفرة تتطلب كلمة مرور قوية تحفظها خارج التطبيق؛ فقدانها يمنع فك النسخة. JSON غير المشفر أسهل توافقاً لكنه يكشف محتوى المحادثات لمن يحصل على الملف.',
    'المحادثة الصوتية': 'يفتح تجربة التحدث والاستماع. جودة التعرف والنطق تعتمد على محركات Android واللغة المثبتة والأذونات.',
    'فحص التعرف المحلي دون اتصال': 'يتحقق من توفر محرك التعرف والحزمة اللغوية على الجهاز. نتيجة الجاهزية لا تضمن جودة التعرف في كل بيئة.',
    'تحويل النص إلى صوت': 'يفعل قراءة الردود عبر محرك TTS المثبت. قد يستهلك بطارية ويصدر صوتاً مسموعاً؛ راجع مستوى الصوت.',
    'سرعة ونوع الصوت': 'يختار محرك النطق واللغة والصوت والسرعة والمستوى. بعض الخيارات لا تظهر إلا إذا كان محرك Android يدعمها.',
    'قراءة الردود تلقائياً': 'ينطق الردود الجديدة دون ضغط زر الصوت. قد يصدر صوتاً فجأة ويستهلك البطارية والموارد.',
    'السقوط الاحتياطي للإدخال الصوتي': 'يسمح بتغيير مسار التعرف عند تعذر المسار الأساسي. قد يؤدي fallback الشبكي إلى إرسال الصوت أو النص إلى خدمة خارجية.',
    'إرسال النص المفرغ مباشرة': 'يرسل النص بعد التعرف عليه دون مراجعتك. عطّله إذا أردت تصحيح النص قبل الإرسال.',
    'حجم الخط': 'يكبر أو يصغر النص لتحسين القراءة؛ قد يؤدي الحجم الكبير إلى زيادة التمرير أو التفاف النص.',
    'نوع الخط': 'يغير شكل الحروف فقط. بعض الخطوط قد لا تعرض كل المحارف أو الرموز بنفس الجودة.',
    'Gassar.AI': 'معلومات إصدار التطبيق.',
    'تقييم التطبيق': 'يفتح صفحة المتجر إذا كانت متاحة.'
  };

  const SettingRow = ({
    icon,
    title,
    subtitle,
    onPress,
    rightElement,
    iconColor = '#4285F4',
    iconBg,
    danger = false,
  }: {
    icon: string;
    title: string;
    subtitle?: string;
    onPress?: () => void;
    rightElement?: React.ReactNode;
    iconColor?: string;
    iconBg?: string;
    danger?: boolean;
  }) => (
    <TouchableOpacity
      style={[styles.settingRow, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress && !rightElement}
    >
      <View style={[styles.settingIcon, { backgroundColor: iconBg || (isDark ? '#1A1A2E' : '#EEF2FF') }]}>
        <MaterialIcons name={icon as any} size={22} color={danger ? '#EA4335' : iconColor} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingTitle, { color: danger ? '#EA4335' : (isDark ? '#E8EAED' : '#202124'), fontSize: styles.settingTitle.fontSize * fontScaleFactor }]}>
          {title}
        </Text>
        {subtitle && (
          <Text style={[styles.settingSubtitle, { color: isDark ? '#9AA0A6' : '#5F6368', fontSize: styles.settingSubtitle.fontSize * fontScaleFactor }]}>
            {subtitle}
          </Text>
        )}
        {settingHelp[title] && (
          <Text style={[styles.settingSubtitle, { color: isDark ? '#858D9D' : '#737B86', fontSize: 10 * fontScaleFactor, lineHeight: 15, marginTop: 3 }]}>
            {settingHelp[title]}
          </Text>
        )}
      </View>
      {rightElement || (onPress && (
        <MaterialIcons name="chevron-right" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
      ))}
    </TouchableOpacity>
  );

  const SectionHeader = ({ title }: { title: string }) => (
    <Text style={[styles.sectionHeader, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
      {title}
    </Text>
  );

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <LinearGradient
        colors={['#4285F4', '#7C4DFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <MaterialIcons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>الإعدادات</Text>
        <View style={{ width: 40 }} />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Profile Section */}
        <View style={[styles.profileCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <TouchableOpacity onPress={() => void handlePickProfileAvatar()} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="اختيار صورة المستخدم">
            <LinearGradient colors={['#4285F4', '#7C4DFF']} style={styles.profileAvatar}>
              {profileAvatarUri ? <Image source={{ uri: profileAvatarUri }} style={styles.profileAvatarImage} /> : <Text style={styles.profileAvatarText}>{profileName.charAt(0).toUpperCase()}</Text>}
              <View style={styles.avatarEditBadge}><MaterialIcons name="photo-camera" size={14} color="#FFFFFF" /></View>
            </LinearGradient>
          </TouchableOpacity>
          {isEditingName ? (
            <View style={styles.nameEditRow}>
              <TextInput
                style={[styles.nameInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: '#4285F4' }]}
                value={tempName}
                onChangeText={setTempName}
                autoFocus
                textAlign="right"
                accessibilityLabel="اسم المستخدم"
              />
              <TouchableOpacity style={[styles.saveNameBtn, { backgroundColor: '#4285F4' }]} onPress={handleSaveName} accessibilityRole="button" accessibilityLabel="حفظ اسم المستخدم">
                <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>حفظ</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={() => { setTempName(profileName); setIsEditingName(true); }} accessibilityRole="button" accessibilityLabel={`تعديل اسم المستخدم: ${profileName}`}>
              <Text style={[styles.profileName, { color: isDark ? '#E8EAED' : '#202124' }] }>
                {profileName}
              </Text>
            </TouchableOpacity>
          )}
          <Text style={[styles.profileSubtitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            اضغط على الاسم لتعديله
          </Text>
        </View>

        {/* AI Model Section */}
        <SectionHeader title="النموذج والاتصال" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="memory"
            title="إدارة النماذج"
            subtitle={state.activeModel?.name || 'لا يوجد نموذج نشط'}
            onPress={() => router.push('/models' as any)}
            iconColor="#7C4DFF"
            iconBg={isDark ? '#16213E' : '#EDE7F6'}
          />
          <SettingRow
            icon="tune"
            title="ضبط النموذج"
            subtitle="معاملات متقدمة للنموذج المختار"
            onPress={() => router.push('/model-settings' as any)}
            iconColor="#34A853"
            iconBg={isDark ? '#1A2E1A' : '#E8F5E9'}
          />
          <SettingRow
            icon="wifi"
            title="وضع الاتصال"
            subtitle={state.connectionMode === 'offline' ? 'أوفلاين - نموذج محلي' : state.connectionMode === 'auto' ? 'تلقائي - يختار المسار المناسب' : 'أونلاين - يتصل بالإنترنت'}
            iconColor="#4285F4"
            iconBg="#4285F420"
            rightElement={
              <View style={styles.modeSelector}>
                {(['offline', 'auto', 'online'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.modeOption, {
                      backgroundColor: state.connectionMode === mode ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4'),
                    }]}
                    onPress={() => void setConnectionMode(mode)}
                  >
                    <Text style={[styles.modeOptionText, { color: state.connectionMode === mode ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124') }]}>
                      {mode === 'offline' ? 'أوف' : mode === 'online' ? 'أون' : 'تلقائي'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            }
          />
          <SettingRow
            icon="person-outline"
            title="شخصية المساعد وتعليماته"
            subtitle={`${personas.find(persona => persona.id === selectedPersonaId)?.name || 'المساعد الودود'} · تُمرر للنموذج النشط`}
            onPress={() => setShowPersonas(true)}
            iconColor="#7C4DFF"
            iconBg={isDark ? '#211A2E' : '#F3E8FF'}
          />
        </View>

        {/* Appearance Section */}
        <SectionHeader title="المظهر" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="brightness-6"
            title="المظهر"
            subtitle={themeSelection === 'dark' ? 'المظهر الداكن' : themeSelection === 'light' ? 'المظهر الفاتح' : 'حسب إعداد الجهاز'}
            iconColor="#FBBC04"
            iconBg={isDark ? '#2D2D1A' : '#FFF8E1'}
            rightElement={
              <View style={styles.themeSelector}>
                {(['light', 'dark', 'system'] as const).map((theme) => (
                  <TouchableOpacity
                    key={theme}
                    style={[styles.themeOption, {
                      backgroundColor: theme === themeSelection ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4'),
                    }]}
                    onPress={() => void handleThemeChange(theme)}
                  >
                    <MaterialIcons
                      name={theme === 'light' ? 'light-mode' : theme === 'dark' ? 'dark-mode' : 'brightness-auto'}
                      size={16}
                      color={theme === themeSelection ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124')}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            }
          />
          <SettingRow
            icon="language"
            title="اللغة"
            subtitle={appLanguage === 'ar' ? 'العربية' : 'English'}
            iconColor="#34A853"
            iconBg={isDark ? '#1A2E1A' : '#E8F5E9'}
            onPress={() => setShowLanguageMenu(!showLanguageMenu)}
            rightElement={<MaterialIcons name="chevron-right" size={24} color={isDark ? '#9AA0A6' : '#5F6368'} />}
          />
        </View>

        {/* Privacy Section */}
        <SectionHeader title="الخصوصية والبيانات" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="history"
            title="سجل المحادثات"
            subtitle={`${state.conversations.length} محادثة محفوظة · اضغط لعرض السجل`}
            onPress={() => router.replace('/(tabs)?openHistory=1' as any)}
            iconColor="#5C6BC0"
            iconBg={isDark ? '#1A1A2E' : '#EDE7F6'}
          />
          <SettingRow
            icon="save"
            title="حفظ المحادثات على الجهاز"
            subtitle={saveHistory ? 'يتم حفظ المحادثات محلياً' : 'لن يتم حفظ المحادثات الجديدة'}
            iconColor="#5C6BC0"
            iconBg={isDark ? '#1A1A2E' : '#EDE7F6'}
            rightElement={
              <Switch
                value={saveHistory}
                onValueChange={handleSaveHistoryChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#4285F4' }}
                thumbColor="#FFFFFF"
              />
            }
          />
          <SettingRow
            icon="delete-sweep"
            title="مسح سجل المحادثات"
            subtitle="حذف جميع المحادثات المحفوظة"
            onPress={handleClearHistory}
            danger
            iconBg={isDark ? '#2E1A1A' : '#FFEBEE'}
          />
          <SettingRow
            icon="enhanced-encryption"
            title="نسخ احتياطي مشفر واستيراد"
            subtitle="تصدير أو استيراد محادثاتك بكلمة مرور محلية"
            onPress={() => setShowBackupSettings(true)}
            iconColor="#34A853"
            iconBg={isDark ? '#1A2E1A' : '#E8F5E9'}
          />
        </View>

        {/* Voice Section */}
        <SectionHeader title="الصوت والمحادثة" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="mic"
            title="المحادثة الصوتية"
            subtitle="تحدث مع Gassar.AI"
            onPress={() => router.push('/voice' as any)}
            iconColor="#E91E63"
            iconBg={isDark ? '#2E1A1E' : '#FCE4EC'}
          />
          <SettingRow
            icon="offline-bolt"
            title="فحص التعرف المحلي دون اتصال"
            subtitle={isCheckingLocalSpeech ? 'جارٍ فحص محرك Android والحزمة العربية...' : (localSpeechCheck?.detailAr ?? 'لم يتم الفحص بعد')}
            onPress={() => void handleLocalSpeechPress()}
            iconColor={localSpeechCheck?.status === 'ready' ? '#34A853' : localSpeechCheck?.status === 'unavailable' ? '#EA4335' : '#FBBC04'}
            iconBg={isDark ? '#1A2E24' : '#E8F5E9'}
            rightElement={<MaterialIcons name={isCheckingLocalSpeech ? 'sync' : localSpeechCheck?.status === 'ready' ? 'check-circle' : 'refresh'} size={22} color={isCheckingLocalSpeech ? '#4285F4' : localSpeechCheck?.status === 'ready' ? '#34A853' : '#FBBC04'} />}
          />
          <SettingRow
            icon="record-voice-over"
            title="تحويل النص إلى صوت"
            subtitle="تفعيل الردود الصوتية"
            iconColor="#00BCD4"
            iconBg={isDark ? '#1A2A2E' : '#E0F7FA'}
            rightElement={
              <Switch
                value={ttsEnabled}
                onValueChange={handleTtsChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#4285F4' }}
                thumbColor="#FFFFFF"
              />
            }
          />
          <SettingRow
            icon="speed"
            title="سرعة ونوع الصوت"
            subtitle={`${getSpeechEngineOption(ttsEngine).labelAr} · ${ttsLanguage === 'ar-SA' ? 'العربية' : ttsLanguage === 'en-US' ? 'English' : 'Français'} · ${ttsGender === 'male' ? 'ذكر' : ttsGender === 'female' ? 'أنثى' : 'النظام'} · ${ttsRate.toFixed(2)}x`}
            onPress={() => setShowVoiceSettings(true)}
            iconColor="#7C4DFF"
            iconBg={isDark ? '#211A2E' : '#F3E8FF'}
          />
          <SettingRow
            icon="record-voice-over"
            title="قراءة الردود تلقائياً"
            subtitle={ttsAutoRead ? 'سيقرأ آخر رد جديد بصوت عالٍ تلقائياً' : 'القراءة اليدوية من زر الصوت فقط'}
            iconColor="#FF9800"
            iconBg={isDark ? '#2E251A' : '#FFF3E0'}
            rightElement={
              <Switch
                value={ttsAutoRead}
                onValueChange={handleAutoReadChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#FF9800' }}
                thumbColor="#FFFFFF"
              />
            }
          />
          <SettingRow
            icon="settings-voice"
            title="السقوط الاحتياطي للإدخال الصوتي"
            subtitle={sttAllowFallback ? 'يسمح بالتحول بين المحلي والشبكة في الوضع التلقائي' : 'يلتزم التطبيق بالمسار المحدد دون fallback'}
            rightElement={
              <Switch
                value={sttAllowFallback}
                onValueChange={handleSttFallbackChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#4285F4' }}
                thumbColor="#FFFFFF"
              />
            }
          />
          <SettingRow
            icon="send"
            title="إرسال النص المفرغ مباشرة"
            subtitle={sttDirectSend ? 'يرسل الإدخال الصوتي بعد انتهاء التفريغ' : 'يضع النص في مربع الإدخال للمراجعة أولاً'}
            rightElement={
              <Switch
                value={sttDirectSend}
                onValueChange={handleSttDirectSendChange}
                trackColor={{ false: isDark ? '#2D2D44' : '#E8EAED', true: '#34A853' }}
                thumbColor="#FFFFFF"
              />
            }
          />
        </View>

        <SectionHeader title="إمكانية الوصول" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="format-size"
            title="حجم الخط"
            subtitle={fontScale === 'small' ? 'صغير' : fontScale === 'large' ? 'كبير' : 'متوسط'}
            onPress={() => setShowFontSettings(true)}
            iconColor="#00ACC1"
            iconBg={isDark ? '#1A2A2E' : '#E0F7FA'}
          />
          <SettingRow
            icon="font-download"
            title="نوع الخط"
            subtitle={fontFamily === 'system' ? 'النظام' : fontFamily === 'sans' ? 'Sans' : fontFamily === 'serif' ? 'Serif' : 'Monospace'}
            onPress={() => setShowFontFamilySettings(true)}
            iconColor="#00ACC1"
            iconBg={isDark ? '#1A2A2E' : '#E0F7FA'}
          />
        </View>

        {/* About Section */}
        <SectionHeader title="حول التطبيق" />
        <View style={[styles.section, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
          <SettingRow
            icon="info-outline"
            title="Gassar.AI"
            subtitle="الإصدار 1.0.0"
            iconColor="#4285F4"
            iconBg={isDark ? '#16213E' : '#EEF2FF'}
          />
          <SettingRow
            icon="code"
            title="مطور بواسطة"
            subtitle="فريق Gassar.AI"
            iconColor="#7C4DFF"
            iconBg={isDark ? '#16213E' : '#EDE7F6'}
          />
          <SettingRow
            icon="star-outline"
            title="تقييم التطبيق"
            subtitle="ساعدنا بتقييمك"
            onPress={handleRateApp}
            iconColor="#FBBC04"
            iconBg={isDark ? '#2D2D1A' : '#FFF8E1'}
          />
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      <Modal visible={showLanguageMenu} transparent animationType="fade" onRequestClose={() => setShowLanguageMenu(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>لغة التطبيق</Text>
            {(['ar', 'en'] as const).map((lang) => (
              <TouchableOpacity key={lang} style={[styles.languageModalOption, { backgroundColor: appLanguage === lang ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4') }]} onPress={() => void handleChangeLanguage(lang)} accessibilityRole="button" accessibilityLabel={`اختيار لغة التطبيق: ${lang === 'ar' ? 'العربية' : 'الإنجليزية'}`} accessibilityState={{ selected: appLanguage === lang }}>
                <Text style={{ color: appLanguage === lang ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124'), fontSize: 15, fontWeight: '600' }}>{lang === 'ar' ? 'العربية' : 'English'}</Text>
                {appLanguage === lang && <MaterialIcons name="check" size={20} color="#FFFFFF" />}
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowLanguageMenu(false)} accessibilityRole="button" accessibilityLabel="إغلاق نافذة لغة التطبيق"><Text style={styles.modalCloseText}>إغلاق</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showPersonas} transparent animationType="fade" onRequestClose={() => setShowPersonas(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <ScrollView style={styles.personaScroll} contentContainerStyle={styles.modalScrollContent} keyboardShouldPersistTaps="handled">
              <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>شخصية المساعد</Text>
              <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>الاختيار يحدّث تعليمات النظام التي تُرسل فعلياً إلى النموذج النشط. العربية مدعومة افتراضياً في كل شخصية.</Text>
              {personas.map((persona) => (
                <TouchableOpacity key={persona.id} style={[styles.personaOption, { borderColor: selectedPersonaId === persona.id ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: selectedPersonaId === persona.id ? '#4285F422' : 'transparent' }]} onPress={() => void handlePersonaSelect(persona)} accessibilityRole="button" accessibilityLabel={`اختيار شخصية المساعد: ${persona.name}`} accessibilityState={{ selected: selectedPersonaId === persona.id }}>
                  <View style={styles.personaOptionBody}>
                    <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: 14, fontWeight: '700', textAlign: 'right' }}>{persona.name}</Text>
                    <Text style={{ color: isDark ? '#9AA0A6' : '#687076', fontSize: 12, lineHeight: 17, textAlign: 'right' }}>{persona.description}</Text>
                  </View>
                  {selectedPersonaId === persona.id && <MaterialIcons name="check-circle" size={20} color="#4285F4" />}
                  {!persona.builtIn && <TouchableOpacity onPress={() => void handlePersonaDelete(persona)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`حذف شخصية المساعد: ${persona.name}`}><MaterialIcons name="delete-outline" size={20} color="#EA4335" /></TouchableOpacity>}
                </TouchableOpacity>
              ))}
              <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>إنشاء شخصية مخصصة</Text>
              <TextInput style={[styles.personaInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#3D3D54' : '#DADCE0' }]} value={personaName} onChangeText={setPersonaName} placeholder="اسم الشخصية" placeholderTextColor={isDark ? '#7B8190' : '#9AA0A6'} textAlign="right" accessibilityLabel="اسم الشخصية المخصصة" />
              <TextInput style={[styles.personaInput, styles.personaPromptInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#3D3D54' : '#DADCE0' }]} value={personaPrompt} onChangeText={setPersonaPrompt} placeholder="تعليمات النظام: كيف يجب أن يتصرف النموذج؟" placeholderTextColor={isDark ? '#7B8190' : '#9AA0A6'} multiline textAlign="right" accessibilityLabel="تعليمات الشخصية المخصصة" />
              <TouchableOpacity style={styles.primaryModalButton} onPress={() => void handlePersonaSave()} accessibilityRole="button" accessibilityLabel={editingPersonaId ? 'تحديث الشخصية المخصصة وحفظها' : 'حفظ الشخصية المخصصة واستخدامها'}><Text style={styles.primaryModalButtonText}>{editingPersonaId ? 'تحديث الشخصية' : 'حفظ واستخدام الشخصية'}</Text></TouchableOpacity>
              <TouchableOpacity style={styles.modalClose} onPress={() => setShowPersonas(false)} accessibilityRole="button" accessibilityLabel="إغلاق نافذة شخصية المساعد"><Text style={styles.modalCloseText}>تم</Text></TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={showBackupSettings} transparent animationType="fade" onRequestClose={() => setShowBackupSettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>النسخ الاحتياطي والخصوصية</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>النسخة المحمولة تشمل ملفات الصور والمستندات والمرفقات الفعلية. التشفير يتم محلياً؛ كلمة المرور لا تُحفظ داخل التطبيق وستحتاجها عند الاستعادة. لا تُرسل البيانات إلى خادم.</Text>
            <TextInput style={[styles.personaInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#3D3D54' : '#DADCE0' }]} value={backupPassword} onChangeText={setBackupPassword} placeholder="كلمة المرور (8 أحرف على الأقل)" placeholderTextColor={isDark ? '#7B8190' : '#9AA0A6'} secureTextEntry textAlign="right" accessibilityLabel="كلمة مرور النسخة الاحتياطية المشفرة" />
            <TouchableOpacity style={styles.primaryModalButton} onPress={() => void handleExportEncryptedBackup()} accessibilityRole="button" accessibilityLabel="تصدير نسخة احتياطية محمولة مشفرة ومشاركتها">
              <Text style={styles.primaryModalButtonText}>تصدير نسخة مشفرة ومشاركتها</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryModalButton} onPress={() => void handleExportPortableBackup()} accessibilityRole="button" accessibilityLabel="تصدير نسخة احتياطية محمولة غير مشفرة مع المرفقات">
              <MaterialIcons name="archive" size={18} color="#4285F4" /><Text style={styles.secondaryModalButtonText}>تصدير نسخة محمولة غير مشفرة مع المرفقات</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryModalButton} onPress={() => void handleImportBackup()} accessibilityRole="button" accessibilityLabel="استيراد نسخة احتياطية بصيغة JSON أو ZIP ودمجها">
              <MaterialIcons name="file-upload" size={18} color="#4285F4" /><Text style={styles.secondaryModalButtonText}>استيراد نسخة JSON أو ZIP ودمجها</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryModalButton} onPress={() => void handleExportLegacyBackup()} accessibilityRole="button" accessibilityLabel="تصدير نسخة JSON غير مشفرة للتوافق">
              <MaterialIcons name="description" size={18} color="#687076" /><Text style={[styles.secondaryModalButtonText, { color: '#687076' }]}>تصدير JSON غير مشفر للتوافق</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowBackupSettings(false)} accessibilityRole="button" accessibilityLabel="إغلاق إعدادات النسخ الاحتياطي">
              <Text style={styles.modalCloseText}>تم</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showVoiceSettings} transparent animationType="fade" onRequestClose={() => setShowVoiceSettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <ScrollView
              style={styles.voiceSettingsScroll}
              contentContainerStyle={styles.modalScrollContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
            >
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>إعدادات الصوت</Text>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>محرك الصوت</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>يحدد خدمة Android المستخدمة للنطق. قد تختلف اللغات والأصوات والميزات حسب المحرك المثبت؛ اختيار محرك غير جاهز قد يمنع النطق.</Text>
            <TouchableOpacity
              style={[styles.engineOption, { borderColor: showTtsEngineOptions ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: isDark ? '#222238' : '#F7F8FA' }]}
              onPress={() => setShowTtsEngineOptions((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={`محرك الصوت الحالي: ${getSpeechEngineOption(ttsEngine).labelAr}`}
              accessibilityState={{ expanded: showTtsEngineOptions }}
            >
              <View style={styles.engineOptionText}>
                <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: 13, fontWeight: '700', textAlign: 'right' }}>{getSpeechEngineOption(ttsEngine).labelAr}</Text>
                <Text style={{ color: isDark ? '#9AA0A6' : '#687076', fontSize: 11, textAlign: 'right' }}>اضغط لعرض محركات الصوت المتاحة</Text>
              </View>
              <MaterialIcons name={showTtsEngineOptions ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={24} color={isDark ? '#E8EAED' : '#5F6368'} />
            </TouchableOpacity>
            {showTtsEngineOptions && (
              <View style={styles.engineList}>
                {SPEECH_ENGINE_OPTIONS.map((engine) => (
                  <TouchableOpacity
                    key={engine.id}
                    style={[styles.engineOption, { borderColor: ttsEngine === engine.id ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: ttsEngine === engine.id ? '#4285F422' : 'transparent' }]}
                    onPress={() => { setShowTtsEngineOptions(false); void handleSpeechEngineSelect(engine.id); }}
                    accessibilityRole="button"
                    accessibilityLabel={`اختيار محرك الصوت ${engine.labelAr}${ttsEngine === engine.id ? '، المحدد حالياً' : ''}`}
                    accessibilityState={{ selected: ttsEngine === engine.id }}
                  >
                    <View style={styles.engineOptionText}>
                      <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: 13, lineHeight: 18, fontWeight: '600', textAlign: 'right', flexShrink: 1 }}>{engine.labelAr}</Text>
                      <Text style={{ color: isDark ? '#9AA0A6' : '#687076', fontSize: 11, lineHeight: 16, textAlign: 'right', flexShrink: 1 }}>{engine.availabilityAr}</Text>
                    </View>
                    {ttsEngine === engine.id && <MaterialIcons name="check-circle" size={20} color="#4285F4" />}
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <TouchableOpacity
              style={styles.secondaryModalButton}
              onPress={() => void handleOpenTextToSpeechSettings()}
              accessibilityRole="button"
              accessibilityLabel="فتح إعدادات محركات تحويل النص إلى كلام في Android"
            >
              <MaterialIcons name="open-in-new" size={18} color="#4285F4" />
              <Text style={styles.secondaryModalButtonText}>فتح إعدادات محركات Android</Text>
            </TouchableOpacity>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>لغة الصوت</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>تختار اللغة/اللهجة المطلوبة للنطق. إذا لم تكن بيانات اللغة مثبتة في محرك Android فقد يستخدم صوتاً بديلاً أو يفشل.</Text>
            <View style={styles.choiceRow}>
              {[
                { id: 'ar-SA', label: 'العربية' },
                { id: 'en-US', label: 'English' },
                { id: 'fr-FR', label: 'Français' },
              ].map((language) => (
                <TouchableOpacity
                  key={language.id}
                  style={[styles.choice, { backgroundColor: ttsLanguage === language.id ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4') }]}
                  onPress={() => void saveSpeechPreferences({ language: language.id })}
                  accessibilityRole="button"
                  accessibilityLabel={`اختيار لغة النطق ${language.label}${ttsLanguage === language.id ? '، المحددة حالياً' : ''}`}
                  accessibilityState={{ selected: ttsLanguage === language.id }}
                >
                  <Text style={{ color: ttsLanguage === language.id ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124'), fontSize: 12 }}>{language.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>اختيار الصوت الفعلي يتم من قائمة الأصوات المثبتة أدناه؛ لا يعرض التطبيق تفضيل ذكر/أنثى غير مضمون من محرك Android.</Text>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>نوع الصوت</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>تظهر هنا الأصوات المثبتة فعلياً في محرك Android المختار.</Text>
            <TouchableOpacity
              style={[styles.engineOption, { borderColor: showTtsVoiceOptions ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: isDark ? '#222238' : '#F7F8FA' }]}
              onPress={() => setShowTtsVoiceOptions((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={`صوت النطق الحالي: ${ttsVoice === DEFAULT_TTS_VOICE ? 'افتراضي (محرك Android)' : (availableTtsVoices.find((voice) => voice.identifier === ttsVoice)?.name || ttsVoice)}`}
              accessibilityState={{ expanded: showTtsVoiceOptions }}
            >
              <View style={styles.engineOptionText}>
                <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: 13, fontWeight: '700', textAlign: 'right' }}>
                  {ttsVoice === DEFAULT_TTS_VOICE ? 'افتراضي (محرك Android)' : (availableTtsVoices.find((voice) => voice.identifier === ttsVoice)?.name || ttsVoice)}
                </Text>
                <Text style={{ color: isDark ? '#9AA0A6' : '#687076', fontSize: 11, textAlign: 'right' }}>اضغط لاختيار صوت مثبت</Text>
              </View>
              <MaterialIcons name={showTtsVoiceOptions ? 'keyboard-arrow-up' : 'keyboard-arrow-down'} size={24} color={isDark ? '#E8EAED' : '#5F6368'} />
            </TouchableOpacity>
            {!savedTtsVoiceAvailableForLanguage && (
              <Text style={[styles.modalHint, { color: isDark ? '#F1B26B' : '#8A4B08' }]}>
                الصوت المحفوظ غير ظاهر ضمن أصوات هذه اللغة. سيبقى محفوظاً ويمرره التطبيق للمحرك كما هو؛ إذا لم يعمل، اختر الافتراضي أو صوتاً متاحاً.
              </Text>
            )}
            {showTtsVoiceOptions && (
              <View style={styles.choiceRow}>
                {[
                  { id: 'default', label: 'افتراضي (محرك Android)' },
                  ...availableTtsVoices.filter((voice) => !voice.language || voice.language.toLowerCase().startsWith(ttsLanguage.slice(0, 2).toLowerCase())).map((voice) => ({
                    id: voice.identifier,
                    label: `${voice.name || voice.identifier}${voice.language ? ` · ${voice.language}` : ''}`,
                  })),
                ].map((voice) => (
                  <TouchableOpacity
                    key={voice.id}
                    style={[styles.choice, { backgroundColor: ttsVoice === voice.id ? '#4285F4' : (isDark ? '#2D2D44' : '#F1F3F4') }]}
                    onPress={() => { setShowTtsVoiceOptions(false); void saveVoiceSettings(ttsRate, voice.id, ttsVolume); }}
                    accessibilityRole="button"
                    accessibilityLabel={`اختيار صوت النطق ${voice.label}${ttsVoice === voice.id ? '، المحدد حالياً' : ''}`}
                    accessibilityState={{ selected: ttsVoice === voice.id }}
                  >
                    <Text style={{ color: ttsVoice === voice.id ? '#FFFFFF' : (isDark ? '#E8EAED' : '#202124'), fontSize: 12 }}>{voice.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>السرعة: {ttsRate.toFixed(2)}x</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>تزيد أو تخفض سرعة النطق فقط؛ السرعة العالية قد تقلل وضوح الكلمات، والمنخفضة تطيل مدة الاستماع.</Text>
            <View style={styles.rateRow}>
              <TouchableOpacity
                style={styles.rateButton}
                onPress={() => void saveVoiceSettings(Math.max(0.5, Number((ttsRate - 0.1).toFixed(2))), ttsVoice, ttsVolume)}
                accessibilityRole="button"
                accessibilityLabel={`خفض سرعة النطق، السرعة الحالية ${ttsRate.toFixed(2)}x`}
              ><Text style={styles.rateButtonText}>−</Text></TouchableOpacity>
              <View style={styles.rateTrack}><View style={[styles.rateFill, { width: `${((ttsRate - 0.5) / 1) * 100}%` }]} /></View>
              <TouchableOpacity
                style={styles.rateButton}
                onPress={() => void saveVoiceSettings(Math.min(1.5, Number((ttsRate + 0.1).toFixed(2))), ttsVoice, ttsVolume)}
                accessibilityRole="button"
                accessibilityLabel={`زيادة سرعة النطق، السرعة الحالية ${ttsRate.toFixed(2)}x`}
              ><Text style={styles.rateButtonText}>+</Text></TouchableOpacity>
            </View>
            <Text style={[styles.modalLabel, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>مستوى الصوت: {Math.round(ttsVolume * 100)}%</Text>
            <Text style={[styles.modalHint, { color: isDark ? '#AAB4C8' : '#687076' }]}>يضبط مستوى صوت TTS ضمن ما يسمح به المحرك. لا يتجاوز إعداد مستوى صوت الجهاز وقد يكون الصوت مسموعاً لمن حولك.</Text>
            <View style={styles.rateRow}>
              <TouchableOpacity
                style={styles.rateButton}
                onPress={() => void saveVoiceSettings(ttsRate, ttsVoice, Math.max(0, Number((ttsVolume - 0.1).toFixed(2))))}
                accessibilityRole="button"
                accessibilityLabel={`خفض مستوى صوت النطق، المستوى الحالي ${Math.round(ttsVolume * 100)} بالمئة`}
              ><Text style={styles.rateButtonText}>−</Text></TouchableOpacity>
              <View style={styles.rateTrack}><View style={[styles.rateFill, { width: `${ttsVolume * 100}%` }]} /></View>
              <TouchableOpacity
                style={styles.rateButton}
                onPress={() => void saveVoiceSettings(ttsRate, ttsVoice, Math.min(1, Number((ttsVolume + 0.1).toFixed(2))))}
                accessibilityRole="button"
                accessibilityLabel={`زيادة مستوى صوت النطق، المستوى الحالي ${Math.round(ttsVolume * 100)} بالمئة`}
              ><Text style={styles.rateButtonText}>+</Text></TouchableOpacity>
            </View>
            </ScrollView>
            <TouchableOpacity
              style={[styles.modalClose, { marginTop: 8, marginBottom: 4, minHeight: 48, alignSelf: 'stretch' }]}
              onPress={() => setShowVoiceSettings(false)}
              accessibilityRole="button"
              accessibilityLabel="تم وحفظ إعدادات الصوت"
            >
              <Text style={styles.modalCloseText}>تم</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showFontSettings} transparent animationType="fade" onRequestClose={() => setShowFontSettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>حجم الخط</Text>
            <View style={styles.fontChoices}>
              {(['small', 'medium', 'large'] as const).map((scale) => (
                <TouchableOpacity key={scale} style={[styles.fontChoice, { borderColor: fontScale === scale ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: fontScale === scale ? '#4285F422' : 'transparent' }]} onPress={() => void saveFontScale(scale)} accessibilityRole="button" accessibilityLabel={`اختيار حجم الخط: ${scale === 'small' ? 'صغير' : scale === 'large' ? 'كبير' : 'متوسط'}`} accessibilityState={{ selected: fontScale === scale }}>
                  <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontSize: scale === 'small' ? 13 : scale === 'large' ? 19 : 16 }}>أ أ</Text>
                  <Text style={{ color: isDark ? '#9AA0A6' : '#5F6368', fontSize: 12 }}>{scale === 'small' ? 'صغير' : scale === 'large' ? 'كبير' : 'متوسط'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowFontSettings(false)} accessibilityRole="button" accessibilityLabel="إغلاق نافذة حجم الخط"><Text style={styles.modalCloseText}>تم</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={showFontFamilySettings} transparent animationType="fade" onRequestClose={() => setShowFontFamilySettings(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF' }]}>
            <Text style={[styles.modalTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>نوع الخط</Text>
            <View style={styles.fontChoices}>
              {(['system', 'sans', 'serif', 'mono'] as const).map((family: FontFamily) => (
                <TouchableOpacity key={family} style={[styles.fontChoice, { borderColor: fontFamily === family ? '#4285F4' : (isDark ? '#3D3D54' : '#E8EAED'), backgroundColor: fontFamily === family ? '#4285F422' : 'transparent' }]} onPress={() => void saveFontFamily(family)} accessibilityRole="button" accessibilityLabel={`اختيار نوع الخط: ${family === 'system' ? 'النظام' : family === 'sans' ? 'Sans' : family === 'serif' ? 'Serif' : 'Mono'}`} accessibilityState={{ selected: fontFamily === family }}>
                  <Text style={{ color: isDark ? '#E8EAED' : '#202124', fontFamily: family === 'system' ? undefined : family === 'sans' ? 'sans-serif' : family === 'serif' ? 'serif' : 'monospace', fontSize: 16 }}>أ أ</Text>
                  <Text style={{ color: isDark ? '#9AA0A6' : '#5F6368', fontSize: 11 }}>{family === 'system' ? 'النظام' : family === 'sans' ? 'Sans' : family === 'serif' ? 'Serif' : 'Mono'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity style={styles.modalClose} onPress={() => setShowFontFamilySettings(false)} accessibilityRole="button" accessibilityLabel="إغلاق نافذة نوع الخط"><Text style={styles.modalCloseText}>تم</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  profileCard: {
    margin: 16,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  profileAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileAvatarImage: { width: '100%', height: '100%', borderRadius: 36 },
  avatarEditBadge: { position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: '#4285F4', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF' },
  profileAvatarText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  profileName: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  profileSubtitle: {
    fontSize: 13,
  },
  nameEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 16,
    minWidth: 160,
  },
  saveNameBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 6,
  },
  section: {
    marginHorizontal: 16,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 2,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderBottomWidth: 1,
    gap: 12,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingContent: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: '500',
  },
  settingSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  modeSelector: {
    flexDirection: 'row',
    gap: 4,
  },
  modeOption: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 10,
  },
  modeOptionText: {
    fontSize: 11,
    fontWeight: '500',
  },
  themeSelector: {
    flexDirection: 'row',
    gap: 4,
  },
  themeOption: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  languageMenu: {
    position: 'absolute',
    top: 50,
    right: 0,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    zIndex: 1000,
  },
  languageOption: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  languageOptionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  languageModalOption: {
    minHeight: 48,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 520,
    borderRadius: 20,
    padding: 20,
    gap: 14,
    maxHeight: '92%',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'right',
  },
  modalLabel: {
    fontSize: 13,
    textAlign: 'right',
    marginTop: 4,
  },
  modalHint: {
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'right',
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
  },
  modalScrollContent: {
    gap: 14,
    paddingBottom: 4,
    width: '100%',
  },
  voiceSettingsScroll: {
    flexShrink: 1,
    width: '100%',
  },
  personaScroll: {
    flexShrink: 1,
    width: '100%',
  },
  personaOption: {
    width: '100%',
    minHeight: 64,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  personaOptionBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  personaInput: {
    width: '100%',
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  personaPromptInput: {
    minHeight: 100,
    textAlignVertical: 'top',
  },
  primaryModalButton: {
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#4285F4',
    paddingHorizontal: 16,
  },
  primaryModalButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  choice: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  engineList: {
    width: '100%',
    flexDirection: 'column',
    gap: 8,
  },
  engineOption: {
    width: '100%',
    minHeight: 70,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 8,
  },
  engineOptionText: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  secondaryModalButton: {
    alignSelf: 'stretch',
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#4285F4',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  secondaryModalButtonText: {
    color: '#4285F4',
    fontSize: 13,
    fontWeight: '700',
  },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rateButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#4285F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rateButtonText: {
    color: '#FFFFFF',
    fontSize: 22,
    lineHeight: 24,
  },
  rateTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#DADCE0',
    overflow: 'hidden',
  },
  rateFill: {
    height: '100%',
    backgroundColor: '#4285F4',
  },
  modalClose: {
    alignSelf: 'flex-start',
    backgroundColor: '#4285F4',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 4,
  },
  modalCloseText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  fontChoices: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'center',
  },
  fontChoice: {
    width: 82,
    minHeight: 72,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
});

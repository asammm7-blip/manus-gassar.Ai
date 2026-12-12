import { Linking, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

export type LocalSpeechStatus = 'ready' | 'needs_setup' | 'unavailable' | 'permission_required' | 'unsupported';

export type LocalSpeechCheck = {
  status: LocalSpeechStatus;
  titleAr: string;
  detailAr: string;
  isOnlineRequired: boolean;
  recognitionAvailable: boolean;
  onDeviceAvailable: boolean;
  arabicLocaleAvailable: boolean;
  arabicLocale?: string;
  defaultService?: string;
};

export type SpeechEngineKind = 'system' | 'local-download' | 'cloud-free' | 'cloud-paid';

export type SpeechEngineOption = {
  id: string;
  labelAr: string;
  kind: SpeechEngineKind;
  availabilityAr: string;
  requiresApiKey: boolean;
  local: boolean;
  supportedByExpoSpeech: boolean;
};

export const SPEECH_ENGINE_OPTIONS: SpeechEngineOption[] = [
  {
    id: 'system-default',
    labelAr: 'افتراضي النظام (Google أو Samsung)',
    kind: 'system',
    availabilityAr: 'يستخدم محرك Android المحدد من إعدادات الجهاز',
    requiresApiKey: false,
    local: true,
    supportedByExpoSpeech: true,
  },
  {
    id: 'google-android-tts',
    labelAr: 'Google Text-to-Speech (محلي)',
    kind: 'local-download',
    availabilityAr: 'يحتاج تثبيت التطبيق وتنزيل حزمة اللغة من Android',
    requiresApiKey: false,
    local: true,
    supportedByExpoSpeech: true,
  },
  {
    id: 'samsung-tts',
    labelAr: 'Samsung TTS (محلي)',
    kind: 'local-download',
    availabilityAr: 'متاح على الأجهزة المدعومة بعد تثبيت حزمة Samsung واللغة',
    requiresApiKey: false,
    local: true,
    supportedByExpoSpeech: true,
  },
  {
    id: 'piper-local',
    labelAr: 'Piper / محرك محلي قابل للتنزيل',
    kind: 'local-download',
    availabilityAr: 'كتالوج اختياري؛ يحتاج دمجاً أصلياً وحزمة صوت داخل التطبيق',
    requiresApiKey: false,
    local: true,
    supportedByExpoSpeech: false,
  },
  {
    id: 'google-cloud-tts',
    labelAr: 'Google Cloud Text-to-Speech (سحابي مدفوع)',
    kind: 'cloud-paid',
    availabilityAr: 'يحتاج مفتاح API وفوترة؛ غير متصل تلقائياً بهذا المسار المحلي',
    requiresApiKey: true,
    local: false,
    supportedByExpoSpeech: false,
  },
  {
    id: 'azure-speech',
    labelAr: 'Azure Speech (سحابي مدفوع)',
    kind: 'cloud-paid',
    availabilityAr: 'يحتاج مفتاحاً ومنطقة خدمة؛ غير متصل تلقائياً بهذا المسار المحلي',
    requiresApiKey: true,
    local: false,
    supportedByExpoSpeech: false,
  },
  {
    id: 'cloud-free-catalog',
    labelAr: 'محركات سحابية مجانية / تجريبية',
    kind: 'cloud-free',
    availabilityAr: 'تختلف الحصة والسياسة؛ تحتاج تكامل مزود قبل الاستخدام',
    requiresApiKey: true,
    local: false,
    supportedByExpoSpeech: false,
  },
];

function safeCall<T>(callback: () => T, fallback: T): T {
  try {
    return callback();
  } catch {
    return fallback;
  }
}

export async function checkLocalSpeechRecognition(): Promise<LocalSpeechCheck> {
  if (Platform.OS === 'web') {
    return {
      status: 'unsupported',
      titleAr: 'غير مدعوم في الويب',
      detailAr: 'فحص محرك Android المحلي متاح داخل نسخة Android المبنية عبر expo-dev-client.',
      isOnlineRequired: false,
      recognitionAvailable: false,
      onDeviceAvailable: false,
      arabicLocaleAvailable: false,
    };
  }

  const recognitionAvailable = safeCall(() => Boolean(ExpoSpeechRecognitionModule.isRecognitionAvailable()), false);
  const onDeviceAvailable = safeCall(() => Boolean(ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()), false);
  const defaultService = safeCall(() => ExpoSpeechRecognitionModule.getDefaultRecognitionService()?.packageName, undefined);
  let arabicLocale: string | undefined;
  let arabicLocaleAvailable = false;
  try {
    const locales = await ExpoSpeechRecognitionModule.getSupportedLocales({
      ...(defaultService ? { androidRecognitionServicePackage: defaultService } : {}),
    });
    const installedArabicLocale = locales.installedLocales?.find((locale) => /^ar(?:-|$)/i.test(locale));
    const supportedArabicLocale = locales.locales?.find((locale) => /^ar(?:-|$)/i.test(locale));
    arabicLocale = installedArabicLocale ?? supportedArabicLocale;
    arabicLocaleAvailable = Boolean(installedArabicLocale);
  } catch {
    // Locale enumeration is unavailable on Android 12 and older.
  }

  if (!recognitionAvailable) {
    return {
      status: 'unavailable',
      titleAr: 'محرك التعرف غير متاح',
      detailAr: 'ثبّت أو فعّل Google Speech أو محرك التعرف الافتراضي من إعدادات Android.',
      isOnlineRequired: false,
      recognitionAvailable,
      onDeviceAvailable,
      arabicLocaleAvailable,
      arabicLocale,
      defaultService,
    };
  }
  if (!onDeviceAvailable || !arabicLocaleAvailable) {
    return {
      status: 'needs_setup',
      titleAr: 'يحتاج إلى إعداد',
      detailAr: 'المحرك موجود، لكن حزمة التعرف العربية المحلية غير متاحة. نزّلها من إعدادات محرك الكلام.',
      isOnlineRequired: true,
      recognitionAvailable,
      onDeviceAvailable,
      arabicLocaleAvailable,
      arabicLocale,
      defaultService,
    };
  }
  return {
    status: 'ready',
    titleAr: 'جاهز للعمل دون اتصال',
    detailAr: 'محرك Android وحزمة التعرف على الكلام المحلية متاحان.',
    isOnlineRequired: false,
    recognitionAvailable,
    onDeviceAvailable,
    arabicLocaleAvailable,
    arabicLocale,
    defaultService,
  };
}

export async function getPreferredArabicRecognitionLocale(options: {
  requireInstalled?: boolean;
  androidRecognitionServicePackage?: string;
} = {}): Promise<string> {
  try {
    const locales = await ExpoSpeechRecognitionModule.getSupportedLocales({
      ...(options.androidRecognitionServicePackage ? { androidRecognitionServicePackage: options.androidRecognitionServicePackage } : {}),
    });
    const preferred = locales.installedLocales?.find((locale) => /^ar(?:-|$)/i.test(locale))
      ?? (options.requireInstalled ? undefined : locales.locales?.find((locale) => /^ar(?:-|$)/i.test(locale)));
    if (preferred) return preferred;
    if (options.requireInstalled) throw new Error('Arabic recognition pack is not installed.');
    return 'ar-SA';
  } catch {
    if (options.requireInstalled) throw new Error('Could not verify the installed Arabic recognition pack.');
    return 'ar-SA';
  }
}

export async function openSpeechRecognitionSettings(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.settings.SPEECH_RECOGNITION_SETTINGS');
      return;
    } catch {
      // Fall through to the generic app settings screen.
    }
  }
  await Linking.openSettings();
}

export async function openTextToSpeechSettings(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync('android.settings.TTS_SETTINGS');
      return;
    } catch {
      // Fall through to the generic app settings screen.
    }
  }
  await Linking.openSettings();
}

export function getSpeechEngineOption(id: string): SpeechEngineOption {
  return SPEECH_ENGINE_OPTIONS.find((engine) => engine.id === id) ?? SPEECH_ENGINE_OPTIONS[0];
}

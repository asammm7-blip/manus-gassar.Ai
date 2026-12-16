export type FontScale = 'small' | 'medium' | 'large';
export type FontFamily = 'system' | 'sans' | 'serif' | 'mono';
export type FontSetting = 'scale' | 'family';

export interface FontSettingsStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface FontSettings {
  fontScale: FontScale;
  fontFamily: FontFamily;
}

export interface FontSettingsCommitters {
  scale: (value: FontScale) => void;
  family: (value: FontFamily) => void;
}

const STORAGE_KEYS: Record<FontSetting, string> = {
  scale: 'gassar_font_scale',
  family: 'gassar_font_family',
};

const isFontScale = (value: string | null): value is FontScale =>
  value === 'small' || value === 'medium' || value === 'large';

const isFontFamily = (value: string | null): value is FontFamily =>
  value === 'system' || value === 'sans' || value === 'serif' || value === 'mono';

async function readSafely(storage: FontSettingsStorage, key: string): Promise<string | null> {
  try {
    return await storage.getItem(key);
  } catch {
    return null;
  }
}

export async function loadFontSettings(storage: FontSettingsStorage): Promise<FontSettings> {
  const [savedScale, savedFamily] = await Promise.all([
    readSafely(storage, STORAGE_KEYS.scale),
    readSafely(storage, STORAGE_KEYS.family),
  ]);

  return {
    fontScale: isFontScale(savedScale) ? savedScale : 'medium',
    fontFamily: isFontFamily(savedFamily) ? savedFamily : 'system',
  };
}

export interface FontSettingsWriter {
  (setting: 'scale', value: FontScale): Promise<void>;
  (setting: 'family', value: FontFamily): Promise<void>;
}

export function createFontSettingsWriter(
  storage: FontSettingsStorage,
  committers: FontSettingsCommitters,
): FontSettingsWriter {
  const pendingWrites = new Map<FontSetting, Promise<void>>();

  const write = (setting: FontSetting, value: string): Promise<void> => {
    const previousWrite = pendingWrites.get(setting) ?? Promise.resolve();
    const currentWrite = previousWrite
      .catch(() => undefined)
      .then(async () => {
        await storage.setItem(STORAGE_KEYS[setting], value);
        if (setting === 'scale') committers.scale(value as FontScale);
        else committers.family(value as FontFamily);
      });

    pendingWrites.set(setting, currentWrite);
    return currentWrite;
  };

  return write as FontSettingsWriter;
}

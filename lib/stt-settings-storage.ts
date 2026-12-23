export type SttSetting = 'allowFallback' | 'directSend';

export interface SttSettingsStorage {
  setItem(key: string, value: string): Promise<void>;
}

export interface SttSettingsCommitters {
  allowFallback: (value: boolean) => void;
  directSend: (value: boolean) => void;
}

export interface SttSettingsWriter {
  (setting: SttSetting, value: boolean): Promise<void>;
}

const STORAGE_KEYS: Record<SttSetting, string> = {
  allowFallback: 'gassar_stt_allow_fallback',
  directSend: 'gassar_stt_direct_send',
};

export function createSttSettingsWriter(
  storage: SttSettingsStorage,
  committers: SttSettingsCommitters,
): SttSettingsWriter {
  const pendingWrites = new Map<SttSetting, Promise<void>>();

  const write = (setting: SttSetting, value: boolean): Promise<void> => {
    const previousWrite = pendingWrites.get(setting) ?? Promise.resolve();
    const currentWrite = previousWrite
      .catch(() => undefined)
      .then(async () => {
        await storage.setItem(STORAGE_KEYS[setting], String(value));
        committers[setting](value);
      });

    pendingWrites.set(setting, currentWrite);
    return currentWrite;
  };

  return write;
}

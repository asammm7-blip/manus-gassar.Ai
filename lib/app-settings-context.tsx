import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createFontSettingsWriter, loadFontSettings, type FontFamily, type FontScale } from './font-settings-storage';

export type { FontFamily, FontScale } from './font-settings-storage';

const FONT_SCALE_VALUES: Record<FontScale, number> = {
  small: 0.9,
  medium: 1,
  large: 1.15,
};

interface AppSettingsContextValue {
  fontScale: FontScale;
  fontScaleFactor: number;
  fontFamily: FontFamily;
  fontFamilyValue: string | undefined;
  setFontScale: (scale: FontScale) => Promise<void>;
  setFontFamily: (family: FontFamily) => Promise<void>;
}

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

export function AppSettingsProvider({ children }: { children: React.ReactNode }) {
  const [fontScale, setFontScaleState] = useState<FontScale>('medium');
  const [fontFamily, setFontFamilyState] = useState<FontFamily>('system');
  const savedScaleWritesRef = useRef(0);
  const savedFamilyWritesRef = useRef(0);

  const fontSettingsWriter = useMemo(() => createFontSettingsWriter(AsyncStorage, {
    scale: (scale) => {
      savedScaleWritesRef.current += 1;
      setFontScaleState(scale);
    },
    family: (family) => {
      savedFamilyWritesRef.current += 1;
      setFontFamilyState(family);
    },
  }), []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    void loadFontSettings(AsyncStorage).then((settings) => {
      if (cancelled) return;
      if (savedScaleWritesRef.current === 0) setFontScaleState(settings.fontScale);
      if (savedFamilyWritesRef.current === 0) setFontFamilyState(settings.fontFamily);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const setFontScale = useCallback(
    (scale: FontScale) => fontSettingsWriter('scale', scale),
    [fontSettingsWriter],
  );

  const setFontFamily = useCallback(
    (family: FontFamily) => fontSettingsWriter('family', family),
    [fontSettingsWriter],
  );

  const fontFamilyValue = fontFamily === 'system'
    ? Platform.select({ ios: undefined, default: 'sans-serif' })
    : fontFamily === 'sans'
      ? Platform.select({ ios: 'Helvetica', default: 'sans-serif' })
      : fontFamily === 'serif'
        ? Platform.select({ ios: 'Georgia', default: 'serif' })
        : Platform.select({ ios: 'Courier', default: 'monospace' });

  const value = useMemo(
    () => ({
      fontScale,
      fontScaleFactor: FONT_SCALE_VALUES[fontScale],
      fontFamily,
      fontFamilyValue,
      setFontScale,
      setFontFamily,
    }),
    [fontFamily, fontFamilyValue, fontScale, setFontFamily, setFontScale],
  );

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>;
}

export function useAppSettings(): AppSettingsContextValue {
  const context = useContext(AppSettingsContext);
  if (!context) throw new Error('useAppSettings must be used inside AppSettingsProvider');
  return context;
}

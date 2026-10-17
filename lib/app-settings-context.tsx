import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type FontScale = 'small' | 'medium' | 'large';
export type FontFamily = 'system' | 'sans' | 'serif' | 'mono';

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

  useEffect(() => {
    if (typeof window === 'undefined') return;
    void Promise.all([
      AsyncStorage.getItem('gassar_font_scale'),
      AsyncStorage.getItem('gassar_font_family'),
    ]).then(([savedScale, savedFamily]) => {
      if (savedScale === 'small' || savedScale === 'medium' || savedScale === 'large') setFontScaleState(savedScale);
      if (savedFamily === 'system' || savedFamily === 'sans' || savedFamily === 'serif' || savedFamily === 'mono') setFontFamilyState(savedFamily);
    });
  }, []);

  const setFontScale = async (scale: FontScale) => {
    setFontScaleState(scale);
    await AsyncStorage.setItem('gassar_font_scale', scale);
  };

  const setFontFamily = async (family: FontFamily) => {
    setFontFamilyState(family);
    await AsyncStorage.setItem('gassar_font_family', family);
  };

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
    [fontFamily, fontFamilyValue, fontScale],
  );

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>;
}

export function useAppSettings(): AppSettingsContextValue {
  const context = useContext(AppSettingsContext);
  if (!context) throw new Error('useAppSettings must be used inside AppSettingsProvider');
  return context;
}

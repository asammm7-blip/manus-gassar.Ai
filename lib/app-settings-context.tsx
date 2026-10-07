import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type FontScale = 'small' | 'medium' | 'large';

const FONT_SCALE_VALUES: Record<FontScale, number> = {
  small: 0.9,
  medium: 1,
  large: 1.15,
};

interface AppSettingsContextValue {
  fontScale: FontScale;
  fontScaleFactor: number;
  setFontScale: (scale: FontScale) => Promise<void>;
}

const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);

export function AppSettingsProvider({ children }: { children: React.ReactNode }) {
  const [fontScale, setFontScaleState] = useState<FontScale>('medium');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    void AsyncStorage.getItem('gassar_font_scale').then((saved) => {
      if (saved === 'small' || saved === 'medium' || saved === 'large') setFontScaleState(saved);
    });
  }, []);

  const setFontScale = async (scale: FontScale) => {
    setFontScaleState(scale);
    await AsyncStorage.setItem('gassar_font_scale', scale);
  };

  const value = useMemo(
    () => ({
      fontScale,
      fontScaleFactor: FONT_SCALE_VALUES[fontScale],
      setFontScale,
    }),
    [fontScale],
  );

  return <AppSettingsContext.Provider value={value}>{children}</AppSettingsContext.Provider>;
}

export function useAppSettings(): AppSettingsContextValue {
  const context = useContext(AppSettingsContext);
  if (!context) throw new Error('useAppSettings must be used inside AppSettingsProvider');
  return context;
}

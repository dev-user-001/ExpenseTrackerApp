import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DARK_COLORS, LIGHT_COLORS, DARK_GRADIENTS, LIGHT_GRADIENTS } from '../theme';

const SETTINGS_KEY = '@settings';

const ThemeContext = createContext({
  colors: LIGHT_COLORS,
  gradients: LIGHT_GRADIENTS,
  themeMode: 'light',
  setThemeMode: () => {},
});

export function ThemeProvider({ children }) {
  const systemScheme = useColorScheme(); // 'light' | 'dark' | null
  const [themeMode, setThemeModeState] = useState('light'); // 'dark' | 'light' | 'system'

  // Load persisted themeMode on mount
  useEffect(() => {
    AsyncStorage.getItem(SETTINGS_KEY)
      .then((raw) => {
        if (raw) {
          const settings = JSON.parse(raw);
          if (settings.themeMode) {
            setThemeModeState(settings.themeMode);
          }
        }
      })
      .catch(() => {});
  }, []);

  const setThemeMode = useCallback(async (mode) => {
    setThemeModeState(mode);
    try {
      const raw = await AsyncStorage.getItem(SETTINGS_KEY);
      const settings = raw ? JSON.parse(raw) : {};
      settings.themeMode = mode;
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {}
  }, []);

  const resolvedScheme =
    themeMode === 'system'
      ? systemScheme === 'light'
        ? 'light'
        : 'dark'
      : themeMode;

  const colors = resolvedScheme === 'light' ? LIGHT_COLORS : DARK_COLORS;
  const gradients = resolvedScheme === 'light' ? LIGHT_GRADIENTS : DARK_GRADIENTS;

  return (
    <ThemeContext.Provider value={{ colors, gradients, themeMode, setThemeMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

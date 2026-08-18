import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CATEGORIES } from '../theme';

const CUSTOM_KEY = '@custom_categories';

const CategoriesContext = createContext({
  categories: CATEGORIES,
  allCategories: CATEGORIES,
  getCategoryById: () => CATEGORIES[CATEGORIES.length - 1],
  addCategory: () => {},
  refreshCategories: () => {},
});

export function CategoriesProvider({ children }) {
  const [customCategories, setCustomCategories] = useState([]);

  useEffect(() => {
    AsyncStorage.getItem(CUSTOM_KEY)
      .then((raw) => {
        if (raw) setCustomCategories(JSON.parse(raw));
      })
      .catch(() => {});
  }, []);

  const allCategories = [...CATEGORIES, ...customCategories];

  const getCategoryById = useCallback(
    (id) => allCategories.find((c) => c.id === id) || allCategories[allCategories.length - 1],
    [allCategories]
  );

  const addCategory = useCallback(async (cat) => {
    const updated = [...customCategories, cat];
    setCustomCategories(updated);
    await AsyncStorage.setItem(CUSTOM_KEY, JSON.stringify(updated));
  }, [customCategories]);

  const refreshCategories = useCallback(async () => {
    const raw = await AsyncStorage.getItem(CUSTOM_KEY).catch(() => null);
    if (raw) setCustomCategories(JSON.parse(raw));
  }, []);

  return (
    <CategoriesContext.Provider value={{
      categories: allCategories,
      allCategories,
      getCategoryById,
      addCategory,
      refreshCategories,
    }}>
      {children}
    </CategoriesContext.Provider>
  );
}

export function useCategories() {
  return useContext(CategoriesContext);
}

import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  StatusBar,
  Modal,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import {
  getMerchantCategoryMap, setMerchantCategory, deleteMerchantCategory,
  recategorizeMerchantExpenses,
} from '../utils/storage';

// Settings > "Manage Learned Categories" — lists every merchant/person the
// app has learned a category for (via SMSReviewScreen's category picker, or
// editing an SMS-sourced expense). Lets the user fix a wrong guess or forget
// one entirely, instead of the mapping only being visible/editable one
// transaction at a time.
export default function MerchantCategoriesScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const { categories, getCategoryById } = useCategories();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [entries, setEntries] = useState([]);
  const [categoryPickerKey, setCategoryPickerKey] = useState(null);

  const loadEntries = useCallback(async () => {
    const map = await getMerchantCategoryMap();
    // "VPA:" keys are a secondary, internal-only matching signal (see
    // storage.js) — this screen manages the name-based mappings only.
    const list = Object.entries(map)
      .filter(([key]) => !key.startsWith('VPA:'))
      .map(([key, categoryId]) => ({ key, categoryId }))
      .sort((a, b) => a.key.localeCompare(b.key));
    setEntries(list);
  }, []);

  useFocusEffect(useCallback(() => { loadEntries(); }, [loadEntries]));

  const handleChangeCategory = useCallback(async (categoryId) => {
    const key = categoryPickerKey;
    if (!key) return;
    await setMerchantCategory(key, categoryId);
    await recategorizeMerchantExpenses(key, categoryId);
    setCategoryPickerKey(null);
    loadEntries();
  }, [categoryPickerKey, loadEntries]);

  const handleDelete = useCallback((key) => {
    Alert.alert(
      'Forget This Merchant?',
      `"${key}" will no longer auto-categorize — the next SMS from them lands back in Pending.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Forget', style: 'destructive',
          onPress: async () => { await deleteMerchantCategory(key); loadEntries(); },
        },
      ]
    );
  }, [loadEntries]);

  const renderItem = useCallback(({ item }) => {
    const cat = getCategoryById(item.categoryId);
    return (
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.rowMain}
          onPress={() => setCategoryPickerKey(item.key)}
          activeOpacity={0.7}
        >
          <View style={[styles.catIcon, { backgroundColor: `${cat.color}22` }]}>
            <MaterialIcons name={cat.icon} size={20} color={cat.color} />
          </View>
          <View style={styles.rowInfo}>
            <Text style={styles.merchantName} numberOfLines={1}>{item.key}</Text>
            <Text style={styles.catLabel}>{cat.label}</Text>
          </View>
          <MaterialIcons name="edit" size={16} color={colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteBtn} onPress={() => handleDelete(item.key)}>
          <MaterialIcons name="delete-outline" size={20} color={colors.danger} />
        </TouchableOpacity>
      </View>
    );
  }, [colors, styles, getCategoryById, handleDelete]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Learned Categories</Text>
      </View>

      <FlatList
        data={entries}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialIcons name="school" size={48} color={colors.textMuted} />
            <Text style={styles.emptyText}>No learned categories yet</Text>
            <Text style={styles.emptySubtext}>
              Categorizing an SMS-detected transaction teaches the app that merchant — it'll show up here.
            </Text>
          </View>
        }
      />

      <Modal visible={!!categoryPickerKey} transparent animationType="fade" onRequestClose={() => setCategoryPickerKey(null)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setCategoryPickerKey(null)}>
          <TouchableOpacity activeOpacity={1} style={styles.modalBox} onPress={() => {}}>
            <LinearGradient
              colors={gradients.primary}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.modalHeader}
            >
              <View style={styles.modalIconCircle}>
                <MaterialIcons name="local-offer" size={20} color="#FFFFFF" />
              </View>
              <Text style={styles.modalTitle}>
                {categoryPickerKey ? `Category for "${categoryPickerKey}"` : 'Category'}
              </Text>
            </LinearGradient>

            <View style={styles.modalBody}>
              <View style={styles.categoryGrid}>
                {categories.map((c) => {
                  const active = entries.find((e) => e.key === categoryPickerKey)?.categoryId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.catChip,
                        active && { backgroundColor: `${c.color}33`, borderColor: c.color },
                      ]}
                      onPress={() => handleChangeCategory(c.id)}
                      activeOpacity={0.7}
                    >
                      <MaterialIcons name={c.icon} size={18} color={active ? c.color : colors.textSecondary} />
                      <Text style={[styles.catChipText, active && { color: c.color }]}>{c.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setCategoryPickerKey(null)}>
                <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backBtn: { marginRight: 12, padding: 2 },
    headerTitle: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.textPrimary },
    listContent: { padding: 16 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
    catIcon: { width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    rowInfo: { flex: 1 },
    merchantName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    catLabel: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    deleteBtn: { paddingHorizontal: 14, paddingVertical: 12, borderLeftWidth: 1, borderLeftColor: colors.border },
    empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 32 },
    emptyText: { fontSize: 16, color: colors.textSecondary, marginTop: 12 },
    emptySubtext: { fontSize: 13, color: colors.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 18 },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    modalBox: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.card,
      borderRadius: 20,
      overflow: 'hidden',
    },
    modalHeader: { paddingTop: 22, paddingBottom: 18, paddingHorizontal: 18, alignItems: 'center' },
    modalIconCircle: {
      width: 42, height: 42, borderRadius: 21,
      backgroundColor: 'rgba(255,255,255,0.2)',
      alignItems: 'center', justifyContent: 'center', marginBottom: 8,
    },
    modalTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF', textAlign: 'center' },
    modalBody: { padding: 18 },
    categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    catChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    catChipText: { fontSize: 13, color: colors.textSecondary, fontWeight: '600' },
    modalCancelBtn: { alignSelf: 'center', marginTop: 16, padding: 6 },
  });
}

import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  StatusBar,
  RefreshControl,
  Modal,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import { getPendingSMSExpenses, removePendingSMSExpense, updatePendingSMSExpense } from '../utils/smsParser';
import { scanSmsForExpenses } from '../utils/smsReader';
import { saveExpense, setMerchantCategory, recategorizeMerchantExpenses } from '../utils/storage';
import { formatCurrency } from '../theme';
import { formatTimeDisplay } from '../components/TimePicker';
import GradientButton from '../components/GradientButton';

export default function SMSReviewScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const { categories, getCategoryById } = useCategories();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [pending, setPending] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [categoryPickerItem, setCategoryPickerItem] = useState(null);

  const loadPending = useCallback(async () => {
    const list = await getPendingSMSExpenses();
    setPending(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadPending();
    }, [loadPending])
  );

  // Re-scans the inbox for anything missed since the last scan (e.g. an SMS
  // that arrived after the app was already open) and folds it into the same
  // Pending list — no separate "new" UI, it just shows up as another card.
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const result = await scanSmsForExpenses();
      await loadPending();
      if (result.ok === false && result.reason === 'permission_denied') {
        Alert.alert('Permission Needed', 'SMS read permission was denied, so bank messages could not be scanned.');
      }
    } finally {
      setRefreshing(false);
    }
  }, [loadPending]);

  // Recategorizing here (before Accept) rather than only after — teaches the
  // merchant->category memory immediately, so the *next* UPI/SMS spend from
  // this same merchant auto-categorizes on arrival instead of landing back
  // in Pending and needing this fix every time.
  const handleChangeCategory = useCallback(
    async (categoryId) => {
      const item = categoryPickerItem;
      if (!item) return;
      await updatePendingSMSExpense(item.pendingId, { category: categoryId });
      if (item.merchant) {
        await setMerchantCategory(item.merchant, categoryId, item.vpa);
        await recategorizeMerchantExpenses(item.merchant, categoryId, null, item.vpa);
      }
      setCategoryPickerItem(null);
      loadPending();
    },
    [categoryPickerItem, loadPending]
  );

  const handleAccept = useCallback(
    async (item) => {
      try {
        await saveExpense({
          amount: item.amount,
          note: item.merchant || '',
          merchant: item.merchant || '',
          bank: item.bank || '',
          category: item.category || 'pending',
          paymentMethod: item.paymentMethod || 'upi',
          date: item.date,
          time: item.time || null,
          source: 'sms',
          vpa: item.vpa || null,
        });
        await removePendingSMSExpense(item.pendingId);
        loadPending();
      } catch {
        Alert.alert('Error', 'Failed to save expense from SMS.');
      }
    },
    [loadPending]
  );

  const handleReject = useCallback(
    async (item) => {
      await removePendingSMSExpense(item.pendingId);
      loadPending();
    },
    [loadPending]
  );

  const handleAcceptAll = useCallback(async () => {
    Alert.alert('Accept All', `Accept all ${pending.length} SMS expenses?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Accept All',
        onPress: async () => {
          for (const item of pending) {
            await saveExpense({
              amount: item.amount,
              note: item.merchant || '',
              merchant: item.merchant || '',
              bank: item.bank || '',
              category: item.category || 'pending',
              paymentMethod: item.paymentMethod || 'upi',
              date: item.date,
              time: item.time || null,
              source: 'sms',
              vpa: item.vpa || null,
            });
            await removePendingSMSExpense(item.pendingId);
          }
          loadPending();
        },
      },
    ]);
  }, [pending, loadPending]);

  const renderItem = useCallback(
    ({ item }) => {
      const cat = getCategoryById(item.category);
      return (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={[styles.catIcon, { backgroundColor: `${cat.color}22` }]}>
              <MaterialIcons name={cat.icon} size={20} color={cat.color} />
            </View>
            <View style={styles.cardInfo}>
              <Text style={styles.merchant}>{item.merchant || 'Unknown'}</Text>
              <Text style={styles.sender}>
                {item.sender} · {item.date}{item.time ? ` · ${formatTimeDisplay(item.time)}` : ''}
              </Text>
            </View>
            <Text style={[styles.amount, { color: colors.danger }]}>
              -{formatCurrency(item.amount)}
            </Text>
          </View>
          <Text style={styles.rawSMS} numberOfLines={2}>{item.rawSMS}</Text>
          <TouchableOpacity
            style={styles.catPickerRow}
            onPress={() => setCategoryPickerItem(item)}
            activeOpacity={0.7}
          >
            <Text style={styles.catLabel}>Detected as: {cat.label}</Text>
            <MaterialIcons name="edit" size={13} color={colors.primary} style={{ marginLeft: 4 }} />
          </TouchableOpacity>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.actionBtn, styles.rejectBtn]}
              onPress={() => handleReject(item)}
            >
              <MaterialIcons name="close" size={16} color={colors.danger} />
              <Text style={[styles.actionBtnText, { color: colors.danger }]}>Reject</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, styles.acceptBtn]}
              onPress={() => handleAccept(item)}
            >
              <MaterialIcons name="check" size={16} color={colors.success} />
              <Text style={[styles.actionBtnText, { color: colors.success }]}>Accept</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    },
    [colors, styles, getCategoryById, handleAccept, handleReject]
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>SMS Review</Text>
        <TouchableOpacity onPress={onRefresh} style={styles.refreshBtn} disabled={refreshing}>
          <MaterialIcons name="refresh" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        {pending.length > 1 && (
          <GradientButton label="Accept All" onPress={handleAcceptAll} fullWidth={false} compact />
        )}
      </View>

      <FlatList
        data={pending}
        keyExtractor={(item) => item.pendingId}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialIcons name="sms" size={48} color={colors.textMuted} />
            <Text style={styles.emptyText}>No pending SMS expenses</Text>
          </View>
        }
      />

      <Modal visible={!!categoryPickerItem} transparent animationType="fade" onRequestClose={() => setCategoryPickerItem(null)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setCategoryPickerItem(null)}>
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
                {categoryPickerItem?.merchant ? `Category for "${categoryPickerItem.merchant}"` : 'Category'}
              </Text>
              {categoryPickerItem?.merchant ? (
                <Text style={styles.modalSub}>Future spends from this merchant will use this category too</Text>
              ) : null}
            </LinearGradient>

            <View style={styles.modalBody}>
              <View style={styles.categoryGrid}>
                {categories.map((c) => {
                  const active = categoryPickerItem?.category === c.id;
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
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setCategoryPickerItem(null)}>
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
    refreshBtn: { padding: 4, marginRight: 12 },
    listContent: { padding: 16 },
    card: {
      backgroundColor: colors.card,
      borderRadius: 14,
      padding: 14,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 10 },
    catIcon: { width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    cardInfo: { flex: 1 },
    merchant: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
    sender: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    amount: { fontSize: 16, fontWeight: '800' },
    rawSMS: { fontSize: 12, color: colors.textMuted, marginBottom: 6, lineHeight: 16 },
    catPickerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
    catLabel: { fontSize: 12, color: colors.primary, fontWeight: '600' },
    actions: { flexDirection: 'row', gap: 10 },
    actionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderRadius: 10,
      paddingVertical: 8,
      gap: 4,
    },
    rejectBtn: { borderColor: colors.danger },
    acceptBtn: { borderColor: colors.success },
    actionBtnText: { fontSize: 14, fontWeight: '700' },
    empty: { alignItems: 'center', paddingTop: 80 },
    emptyText: { fontSize: 15, color: colors.textSecondary, marginTop: 12 },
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
    modalSub: { fontSize: 12, color: 'rgba(255,255,255,0.85)', marginTop: 4, textAlign: 'center' },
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

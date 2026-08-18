import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  StatusBar,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { getIncome, deleteIncome } from '../utils/storage';
import { formatCurrency } from '../theme';
import TimeFilterBar from '../components/TimeFilterBar';

const INCOME_CATEGORIES = [
  { id: 'salary',     label: 'Salary',      icon: 'work',         color: '#66BB6A' },
  { id: 'freelance',  label: 'Freelance',   icon: 'laptop',       color: '#42A5F5' },
  { id: 'investment', label: 'Investment',  icon: 'trending-up',  color: '#FFA726' },
  { id: 'bonus',      label: 'Bonus',       icon: 'card-giftcard',color: '#EC407A' },
  { id: 'other',      label: 'Other',       icon: 'more-horiz',   color: '#78909C' },
];

function getCategoryById(id) {
  return INCOME_CATEGORIES.find((c) => c.id === id) || INCOME_CATEGORIES[INCOME_CATEGORIES.length - 1];
}

export default function IncomeScreen({ navigation }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [incomeList, setIncomeList] = useState([]);
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);

  const loadIncome = useCallback(async () => {
    try {
      const data = await getIncome();
      setIncomeList(data || []);
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadIncome();
    }, [loadIncome])
  );

  const handleRangeChange = useCallback((start, end) => {
    setStartDate(start);
    setEndDate(end);
  }, []);

  const filtered = useMemo(() => {
    if (!startDate && !endDate) return incomeList;
    return incomeList.filter((i) => {
      if (!i.date) return false;
      if (startDate && i.date < startDate) return false;
      if (endDate && i.date > endDate) return false;
      return true;
    });
  }, [incomeList, startDate, endDate]);

  const total = useMemo(
    () => filtered.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0),
    [filtered]
  );

  const handleDelete = useCallback(
    (item) => {
      Alert.alert('Delete Income', `Delete "${item.note || item.category}"?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteIncome(item.id);
            loadIncome();
          },
        },
      ]);
    },
    [loadIncome]
  );

  const renderItem = useCallback(
    ({ item }) => {
      const cat = getCategoryById(item.category);
      return (
        <TouchableOpacity
          style={styles.row}
          onLongPress={() => handleDelete(item)}
          activeOpacity={0.8}
        >
          <View style={[styles.icon, { backgroundColor: `${cat.color}22` }]}>
            <MaterialIcons name={cat.icon} size={20} color={cat.color} />
          </View>
          <View style={styles.rowInfo}>
            <Text style={styles.rowNote} numberOfLines={1}>
              {item.note || cat.label}
            </Text>
            <Text style={styles.rowMeta}>{cat.label} · {item.date || ''}</Text>
          </View>
          <Text style={[styles.rowAmount, { color: colors.success }]}>
            +{formatCurrency(item.amount)}
          </Text>
        </TouchableOpacity>
      );
    },
    [colors, styles, handleDelete]
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Income</Text>
      </View>

      <TimeFilterBar onRangeChange={handleRangeChange} />

      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>{filtered.length} entries</Text>
        <Text style={[styles.summaryTotal, { color: colors.success }]}>
          +{formatCurrency(total)}
        </Text>
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialIcons name="trending-up" size={48} color={colors.textMuted} />
            <Text style={styles.emptyText}>No income recorded</Text>
            <Text style={styles.emptyHint}>Long-press an entry to delete it</Text>
          </View>
        }
      />
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 4,
    },
    headerTitle: { fontSize: 26, fontWeight: '800', color: colors.textPrimary },
    summary: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    summaryLabel: { fontSize: 13, color: colors.textSecondary },
    summaryTotal: { fontSize: 16, fontWeight: '700' },
    listContent: { paddingHorizontal: 16, paddingBottom: 20 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 12,
      padding: 12,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 12,
    },
    icon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    rowInfo: { flex: 1 },
    rowNote: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    rowMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    rowAmount: { fontSize: 15, fontWeight: '700' },
    empty: { alignItems: 'center', paddingTop: 60 },
    emptyText: { fontSize: 15, color: colors.textSecondary, marginTop: 12 },
    emptyHint: { fontSize: 12, color: colors.textMuted, marginTop: 6 },
  });
}

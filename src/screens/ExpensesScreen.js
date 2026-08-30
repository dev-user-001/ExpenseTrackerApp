import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  SectionList,
  TouchableOpacity,
  StatusBar,
  Alert,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import { getExpenses, deleteExpense } from '../utils/storage';
import { formatCurrency, getTodayString } from '../theme';
import TimeFilterBar from '../components/TimeFilterBar';
import SwipeableRow from '../components/SwipeableRow';
import { formatTimeDisplay } from '../components/TimePicker';
import ScrollEdgeFade from '../components/ScrollEdgeFade';

// SMS-derived expenses often carry raw ALL-CAPS payee text as their note
// (e.g. "VEERANARAYANA TI") — Title Case it for display only, without
// touching manually-typed notes (which are left exactly as entered since
// they won't match the all-caps check).
function toDisplayCase(str) {
  if (!str) return str;
  if (str !== str.toUpperCase()) return str;
  return str.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

const MANUAL_BANK = 'Manual / Cash';
const UNKNOWN_BANK = 'Unknown Bank';
// Only expenses actually typed in by hand belong in "Manual / Cash" —
// an SMS-derived expense that's missing its bank (e.g. from a legacy
// bug) should say so honestly rather than being mislabeled as manual.
const bankOf = (e) => e.bank || (e.source === 'sms' ? UNKNOWN_BANK : MANUAL_BANK);

export default function ExpensesScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const { getCategoryById, allCategories } = useCategories();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [expenses, setExpenses] = useState([]);
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);
  const [groupByDay, setGroupByDay] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedBank, setSelectedBank] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [sortMode, setSortMode] = useState('date_desc'); // date_desc | date_asc | amount_desc | amount_asc

  const loadExpenses = useCallback(async () => {
    try {
      const data = await getExpenses();
      setExpenses(data || []);
    } catch {}
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadExpenses();
    }, [loadExpenses])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadExpenses();
    setRefreshing(false);
  }, [loadExpenses]);

  const handleDelete = useCallback((item) => {
    Alert.alert('Delete Expense', `Delete this expense?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          await deleteExpense(item.id);
          setExpenses(prev => prev.filter(e => e.id !== item.id));
        },
      },
    ]);
  }, []);

  const handleRangeChange = useCallback((start, end) => {
    setStartDate(start);
    setEndDate(end);
  }, []);

  // All banks seen across every expense (not just the date-filtered set)
  // so the filter row stays stable as the user changes the date range.
  const banks = useMemo(() => {
    const set = new Set(expenses.map(bankOf));
    return Array.from(set).sort();
  }, [expenses]);

  // Only categories that actually have an expense — computed from the full
  // list (not the filtered one) so the chip row stays stable as other
  // filters change, matching how the bank tabs behave above.
  const categoriesPresent = useMemo(() => {
    const ids = new Set(expenses.map((e) => e.category || 'other'));
    return allCategories.filter((c) => ids.has(c.id));
  }, [expenses, allCategories]);

  const filtered = useMemo(() => {
    const result = expenses.filter((e) => {
      if (!startDate && !endDate) {
        // no date filter
      } else {
        if (!e.date) return false;
        if (startDate && e.date < startDate) return false;
        if (endDate && e.date > endDate) return false;
      }
      if (selectedBank !== 'all' && bankOf(e) !== selectedBank) return false;
      if (selectedCategory !== 'all' && (e.category || 'other') !== selectedCategory) return false;
      return true;
    });

    const dateKey = (e) => `${e.date || ''}T${e.time || '00:00'}`;
    switch (sortMode) {
      case 'date_asc':
        result.sort((a, b) => dateKey(a).localeCompare(dateKey(b)));
        break;
      case 'amount_desc':
        result.sort((a, b) => (parseFloat(b.amount) || 0) - (parseFloat(a.amount) || 0));
        break;
      case 'amount_asc':
        result.sort((a, b) => (parseFloat(a.amount) || 0) - (parseFloat(b.amount) || 0));
        break;
      case 'category':
        // Groups same-category expenses together, alphabetically by label;
        // newest-first within each category so each group still reads sensibly.
        result.sort((a, b) => {
          const catCompare = getCategoryById(a.category).label.localeCompare(getCategoryById(b.category).label);
          return catCompare !== 0 ? catCompare : dateKey(b).localeCompare(dateKey(a));
        });
        break;
      case 'date_desc':
      default:
        result.sort((a, b) => dateKey(b).localeCompare(dateKey(a)));
        break;
    }
    return result;
  }, [expenses, startDate, endDate, selectedBank, selectedCategory, sortMode, getCategoryById]);

  const SORT_OPTIONS = [
    { key: 'date_desc', label: 'Newest First' },
    { key: 'date_asc', label: 'Oldest First' },
    { key: 'amount_desc', label: 'Highest Amount' },
    { key: 'amount_asc', label: 'Lowest Amount' },
    { key: 'category', label: 'Category (A-Z)' },
  ];

  const handleSortPress = useCallback(() => {
    Alert.alert(
      'Sort By',
      undefined,
      [
        ...SORT_OPTIONS.map((opt) => ({
          text: sortMode === opt.key ? `✓ ${opt.label}` : opt.label,
          onPress: () => setSortMode(opt.key),
        })),
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  }, [sortMode]);

  const total = useMemo(
    () => filtered.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0),
    [filtered]
  );

  const sections = useMemo(() => {
    if (!groupByDay) return null;
    const byDate = {};
    filtered.forEach(e => {
      const d = e.date || 'unknown';
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(e);
    });
    return Object.entries(byDate)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, data]) => ({
        date,
        dayTotal: data.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0),
        data,
      }));
  }, [filtered, groupByDay]);

  const renderItem = useCallback(
    ({ item }) => {
      const cat = getCategoryById(item.category);
      return (
        <SwipeableRow onDelete={() => handleDelete(item)} colors={colors}>
          <TouchableOpacity
            style={styles.row}
            onPress={() => navigation.navigate('AddExpense', { expense: item })}
            activeOpacity={0.8}
          >
            <View style={[styles.icon, { backgroundColor: `${cat.color}22` }]}>
              <MaterialIcons name={cat.icon} size={20} color={cat.color} />
            </View>
            <View style={styles.rowInfo}>
              <Text style={styles.rowNote} numberOfLines={1}>
                {toDisplayCase(item.note) || cat.label}
              </Text>
              <Text style={styles.rowMeta}>
                {cat.label}{item.bank ? ` · ${item.bank}` : ''}
                {groupByDay ? '' : ` · ${item.date || ''}`}
                {item.time ? ` · ${formatTimeDisplay(item.time)}` : ''}
              </Text>
            </View>
            <Text style={[styles.rowAmount, { color: colors.danger }]}>
              -{formatCurrency(item.amount)}
            </Text>
          </TouchableOpacity>
        </SwipeableRow>
      );
    },
    [colors, styles, getCategoryById, navigation, groupByDay, handleDelete]
  );

  const renderSectionHeader = useCallback(
    ({ section }) => (
      <View style={styles.dayHeader}>
        <Text style={styles.dayHeaderLabel}>{formatDateLabel(section.date)}</Text>
        <Text style={[styles.dayHeaderTotal, { color: colors.danger }]}>
          -{formatCurrency(section.dayTotal)}
        </Text>
      </View>
    ),
    [colors, styles]
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Expenses</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={[styles.iconBtn, sortMode !== 'date_desc' && { backgroundColor: colors.primary + '22', borderColor: colors.primary }]}
            onPress={handleSortPress}
          >
            <MaterialIcons name="sort" size={20} color={sortMode !== 'date_desc' ? colors.primary : colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.iconBtn, groupByDay && { backgroundColor: colors.primary + '22', borderColor: colors.primary }]}
            onPress={() => setGroupByDay(v => !v)}
          >
            <MaterialIcons name={groupByDay ? 'view-agenda' : 'format-list-bulleted'} size={20} color={groupByDay ? colors.primary : colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('AddExpense', {})} activeOpacity={0.85}>
            <LinearGradient
              colors={gradients.primary}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.addBtn}
            >
              <MaterialIcons name="add" size={24} color={colors.white} />
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>

      <TimeFilterBar onRangeChange={handleRangeChange} />

      {/* Bank filter — only worth showing once there's more than one source */}
      {banks.length > 1 && (
        <View style={styles.bankTabsWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bankTabsScroll}
            contentContainerStyle={styles.bankTabsContainer}
          >
            {['all', ...banks].map((b) => {
              const active = selectedBank === b;
              return (
                <TouchableOpacity
                  key={b}
                  style={[styles.bankTab, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                  onPress={() => setSelectedBank(b)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.bankTabText, active && { color: colors.white, fontWeight: '700' }]}>
                    {b === 'all' ? 'All Banks' : b}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <ScrollEdgeFade color={colors.background} />
        </View>
      )}

      {/* Category filter — only worth showing once there's more than one category in use */}
      {categoriesPresent.length > 1 && (
        <View style={styles.bankTabsWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bankTabsScroll}
            contentContainerStyle={styles.bankTabsContainer}
          >
            <TouchableOpacity
              style={[styles.bankTab, selectedCategory === 'all' && { backgroundColor: colors.primary, borderColor: colors.primary }]}
              onPress={() => setSelectedCategory('all')}
              activeOpacity={0.75}
            >
              <Text style={[styles.bankTabText, selectedCategory === 'all' && { color: colors.white, fontWeight: '700' }]}>
                All Categories
              </Text>
            </TouchableOpacity>
            {categoriesPresent.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.bankTab,
                    { flexDirection: 'row', alignItems: 'center', gap: 5 },
                    active && { backgroundColor: cat.color, borderColor: cat.color },
                  ]}
                  onPress={() => setSelectedCategory(cat.id)}
                  activeOpacity={0.75}
                >
                  <MaterialIcons name={cat.icon} size={13} color={active ? colors.white : cat.color} />
                  <Text style={[styles.bankTabText, active && { color: colors.white, fontWeight: '700' }]}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <ScrollEdgeFade color={colors.background} />
        </View>
      )}

      {/* Summary */}
      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>{filtered.length} transactions</Text>
        <Text style={[styles.summaryTotal, { color: colors.danger }]}>
          -{formatCurrency(total)}
        </Text>
      </View>

      {groupByDay ? (
        <SectionList
          sections={sections || []}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh}
              tintColor={colors.primary} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <MaterialIcons name="receipt-long" size={48} color={colors.textMuted} />
              <Text style={styles.emptyText}>No expenses in this period</Text>
            </View>
          }
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh}
              tintColor={colors.primary} colors={[colors.primary]} />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <MaterialIcons name="receipt-long" size={48} color={colors.textMuted} />
              <Text style={styles.emptyText}>No expenses in this period</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

// Local (not UTC) YYYY-MM-DD, matching how expense dates are stored —
// toISOString() would shift the date back a day for positive UTC offsets.
function toLocalDateString(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatDateLabel(dateStr) {
  if (!dateStr || dateStr === 'unknown') return 'Unknown Date';
  const today = new Date();
  const todayStr = getTodayString();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = toLocalDateString(yesterday);
  if (dateStr === todayStr) return 'Today';
  if (dateStr === yesterdayStr) return 'Yesterday';
  const d = new Date(dateStr + 'T00:00:00');
  const sameYear = d.getFullYear() === today.getFullYear();
  return d.toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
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
    addBtn: {
      width: 40, height: 40, borderRadius: 20,
      alignItems: 'center', justifyContent: 'center',
    },
    iconBtn: {
      width: 40, height: 40, borderRadius: 20,
      backgroundColor: colors.card,
      alignItems: 'center', justifyContent: 'center',
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 1 }, shadowRadius: 4,
    },
    dayHeader: {
      flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
      paddingVertical: 8, paddingHorizontal: 2, marginTop: 10, marginBottom: 6,
    },
    dayHeaderLabel: { fontSize: 13, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
    dayHeaderTotal: { fontSize: 13, fontWeight: '700' },
    bankTabsWrap: {
      position: 'relative',
    },
    // Fixed height so the row can't collapse and clip its text — seen on
    // Android when this ScrollView mounts late (after `banks` loads async).
    bankTabsScroll: {
      height: 44,
      flexGrow: 0,
    },
    bankTabsContainer: {
      paddingHorizontal: 16,
      paddingVertical: 6,
      gap: 8,
      flexDirection: 'row',
      alignItems: 'center',
    },
    bankTab: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 22,
      backgroundColor: colors.surface,
      justifyContent: 'center',
    },
    bankTabText: {
      lineHeight: 16,
      fontSize: 12.5,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    summary: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 10,
      paddingTop: 2,
    },
    summaryLabel: { fontSize: 13, color: colors.textSecondary },
    summaryTotal: { fontSize: 17, fontWeight: '800' },
    listContent: { paddingHorizontal: 16, paddingBottom: 20 },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 14,
      gap: 12,
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
    },
    icon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    rowInfo: { flex: 1 },
    rowNote: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
    rowMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
    rowAmount: { fontSize: 16, fontWeight: '800' },
    empty: { alignItems: 'center', paddingTop: 60 },
    emptyText: { fontSize: 15, color: colors.textSecondary, marginTop: 12 },
  });
}

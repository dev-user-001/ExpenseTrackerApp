import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity, RefreshControl, StatusBar,
  Modal, TextInput,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import { getExpenses, getCreditCards, getSettings, computeCardOutstanding } from '../utils/storage';
import { formatCurrency, CATEGORIES } from '../theme';
import ExpenseChart from '../components/ExpenseChart';
import TimeFilterBar from '../components/TimeFilterBar';
import GradientButton from '../components/GradientButton';

const CHARTS_KEY = '@dashboard_charts';
const FIELDS_KEY = '@dashboard_fields';
const PAYMENT_OPTS = [
  { id: 'all', label: 'All' },
  { id: 'upi', label: 'UPI' },
  { id: 'cash', label: 'Cash' },
  { id: 'credit', label: 'Credit' },
];
const CHART_TYPES = [
  { id: 'bar', icon: 'bar-chart', label: 'Bar' },
  { id: 'category', icon: 'show-chart', label: 'Category' },
  { id: 'pie', icon: 'pie-chart', label: 'Pie' },
];
function makeDefaultChart() {
  return { id: Date.now().toString(), title: 'Spending Chart', type: 'bar', paymentFilter: 'all', bankFilter: 'all', categoryFilter: [] };
}
const MANUAL_BANK = 'Manual / Cash';
const UNKNOWN_BANK = 'Unknown Bank';
// Only expenses actually typed in by hand belong in "Manual / Cash" —
// an SMS-derived expense that's missing its bank (e.g. from a legacy
// bug) should say so honestly rather than being mislabeled as manual.
const bankOf = (e) => e.bank || (e.source === 'sms' ? UNKNOWN_BANK : MANUAL_BANK);

// Available metric cards the user can toggle on/off
const ALL_FIELDS = [
  { id: 'total_spent', label: 'Total Spent', icon: 'payments' },
  { id: 'avg_per_day', label: 'Avg / Day', icon: 'trending-flat' },
  { id: 'top_category', label: 'Top Category', icon: 'pie-chart' },
  { id: 'transactions', label: 'Transactions', icon: 'receipt-long' },
  { id: 'card_outstanding', label: 'Card Outstanding', icon: 'credit-card' },
  { id: 'budget_used', label: 'Budget Used', icon: 'donut-large' },
  { id: 'largest_expense', label: 'Largest Expense', icon: 'arrow-upward' },
  { id: 'payment_breakdown', label: 'Payment Split', icon: 'account-balance-wallet' },
];

function StatCard({ field, expenses, allExpenses, cards, budget, allCategories, colors, styles }) {
  const total = expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0);

  const getValue = () => {
    switch (field.id) {
      case 'total_spent': return formatCurrency(total);
      case 'avg_per_day': {
        const days = new Set(expenses.map(e => e.date)).size || 1;
        return formatCurrency(total / days);
      }
      case 'top_category': {
        const totals = {};
        expenses.forEach(e => { totals[e.category || 'other'] = (totals[e.category || 'other'] || 0) + parseFloat(e.amount || 0); });
        const top = Object.entries(totals).sort((a, b) => b[1] - a[1])[0];
        if (!top) return '—';
        const cat = allCategories.find(c => c.id === top[0]) || allCategories[allCategories.length - 1];
        return cat.label || 'Other';
      }
      case 'transactions': return `${expenses.length}`;
      case 'card_outstanding': {
        // Balance is a running total, not scoped to the selected time range —
        // it always derives from the full expense ledger (allExpenses), not
        // the period-filtered `expenses` this card's other metrics use.
        const total = cards.reduce((s, c) => s + computeCardOutstanding(c, allExpenses, cards), 0);
        return formatCurrency(total);
      }
      case 'budget_used': {
        const pct = budget > 0 ? Math.round((total / budget) * 100) : 0;
        return `${pct}%`;
      }
      case 'largest_expense': {
        if (!expenses.length) return '—';
        const max = Math.max(...expenses.map(e => parseFloat(e.amount || 0)));
        return formatCurrency(max);
      }
      case 'payment_breakdown': {
        const upi = expenses.filter(e => e.paymentMethod === 'upi').length;
        const credit = expenses.filter(e => e.paymentMethod === 'credit').length;
        const cash = expenses.length - upi - credit;
        return `${cash}C / ${upi}U / ${credit}CC`;
      }
      default: return '—';
    }
  };

  const getSubtitle = () => {
    switch (field.id) {
      case 'total_spent': return 'this period';
      case 'avg_per_day': return 'daily average';
      case 'top_category': return 'most spent on';
      case 'transactions': return 'total entries';
      case 'card_outstanding': return `${cards.length} card${cards.length !== 1 ? 's' : ''}`;
      case 'budget_used': return `of ${formatCurrency(budget)}`;
      case 'largest_expense': return 'single transaction';
      case 'payment_breakdown': return 'Cash / UPI / Credit';
      default: return '';
    }
  };

  return (
    <View style={[styles.statCard, { backgroundColor: colors.card }]}>
      <View style={[styles.statIconBox, { backgroundColor: colors.primary + '20' }]}>
        <MaterialIcons name={field.icon} size={18} color={colors.primary} />
      </View>
      <Text style={[styles.statValue, { color: colors.textPrimary }]} numberOfLines={1}>{getValue()}</Text>
      <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{field.label}</Text>
      <Text style={[styles.statSub, { color: colors.textMuted }]}>{getSubtitle()}</Text>
    </View>
  );
}

export default function DashboardScreen() {
  const { colors } = useTheme();
  const { categories: allCategories } = useCategories();
  const [expenses, setExpenses] = useState([]);
  const [cards, setCards] = useState([]);
  const [budget, setBudget] = useState(50000);
  const [refreshing, setRefreshing] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showFieldPicker, setShowFieldPicker] = useState(false);
  const [enabledFields, setEnabledFields] = useState([]);
  const [chartConfigs, setChartConfigs] = useState([makeDefaultChart()]);
  const [editingChart, setEditingChart] = useState(null); // chart being configured

  const saveCharts = useCallback(async (configs) => {
    setChartConfigs(configs);
    await AsyncStorage.setItem(CHARTS_KEY, JSON.stringify(configs));
  }, []);

  const loadData = useCallback(async () => {
    const [exps, cds, settings, savedCharts, savedFields] = await Promise.all([
      getExpenses(), getCreditCards(), getSettings(),
      AsyncStorage.getItem(CHARTS_KEY).catch(() => null),
      AsyncStorage.getItem(FIELDS_KEY).catch(() => null),
    ]);
    setExpenses(exps);
    setCards(cds);
    setBudget(settings.monthlyBudget || 50000);
    if (savedCharts) setChartConfigs(JSON.parse(savedCharts));
    if (savedFields) setEnabledFields(JSON.parse(savedFields));
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const onRefresh = async () => { setRefreshing(true); await loadData(); setRefreshing(false); };

  const handleRangeChange = useCallback((start, end) => {
    setStartDate(start);
    setEndDate(end);
  }, []);

  const filtered = useMemo(() => {
    return expenses.filter(e =>
      (!startDate || e.date >= startDate) && (!endDate || e.date <= endDate)
    );
  }, [expenses, startDate, endDate]);

  const toggleField = (id) => {
    setEnabledFields(prev => {
      const updated = prev.includes(id) ? prev.filter(f => f !== id) : [...prev, id];
      AsyncStorage.setItem(FIELDS_KEY, JSON.stringify(updated)).catch(() => {});
      return updated;
    });
  };

  const banks = useMemo(() => {
    const set = new Set(expenses.map(bankOf));
    return Array.from(set).sort();
  }, [expenses]);

  const applyChartFilter = useCallback((expenses, config) => {
    const catFilter = config.categoryFilter;
    const activeCats = Array.isArray(catFilter) ? catFilter : (catFilter && catFilter !== 'all' ? [catFilter] : []);
    return expenses.filter(e => {
      if (config.paymentFilter !== 'all' && e.paymentMethod !== config.paymentFilter) return false;
      if (config.bankFilter && config.bankFilter !== 'all' && bankOf(e) !== config.bankFilter) return false;
      if (activeCats.length > 0 && !activeCats.includes(e.category)) return false;
      return true;
    });
  }, []);

  const handleAddChart = useCallback(() => {
    const nc = makeDefaultChart();
    setEditingChart({ ...nc, _isNew: true });
  }, []);

  const handleEditChart = useCallback((cfg) => {
    setEditingChart({ ...cfg });
  }, []);

  const handleDeleteChart = useCallback((id) => {
    const updated = chartConfigs.filter(c => c.id !== id);
    saveCharts(updated.length ? updated : [makeDefaultChart()]);
  }, [chartConfigs, saveCharts]);

  const handleSaveEdit = useCallback(async () => {
    if (!editingChart) return;
    const { _isNew, ...cfg } = editingChart;
    // ensure categoryFilter is always an array
    if (!Array.isArray(cfg.categoryFilter)) cfg.categoryFilter = [];
    let updated;
    if (_isNew) {
      updated = [...chartConfigs, cfg];
    } else {
      updated = chartConfigs.map(c => c.id === cfg.id ? cfg : c);
    }
    await saveCharts(updated);
    setEditingChart(null);
  }, [editingChart, chartConfigs, saveCharts]);

  // Called when user taps a chart type tab inside the chart widget — saves immediately
  const handleChartTypeChange = useCallback(async (chartId, newType) => {
    const updated = chartConfigs.map(c => c.id === chartId ? { ...c, type: newType } : c);
    await saveCharts(updated);
  }, [chartConfigs, saveCharts]);

  const activeFields = ALL_FIELDS.filter(f => enabledFields.includes(f.id));

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Dashboard</Text>
          <TouchableOpacity
            style={[styles.fieldBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setShowFieldPicker(v => !v)}
          >
            <MaterialIcons name="tune" size={16} color={colors.primary} />
            <Text style={[styles.fieldBtnTxt, { color: colors.primary }]}>Fields</Text>
          </TouchableOpacity>
        </View>

        {/* Field picker */}
        {showFieldPicker && (
          <View style={[styles.fieldPicker, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.fieldPickerTitle, { color: colors.textSecondary }]}>Select Metrics to Show</Text>
            <View style={styles.fieldGrid}>
              {ALL_FIELDS.map(f => {
                const active = enabledFields.includes(f.id);
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={[styles.fieldChip, { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '15' : colors.surface }]}
                    onPress={() => toggleField(f.id)}
                  >
                    <MaterialIcons name={f.icon} size={13} color={active ? colors.primary : colors.textMuted} />
                    <Text style={[styles.fieldChipTxt, { color: active ? colors.primary : colors.textMuted }]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* Time filter */}
        <TimeFilterBar onRangeChange={handleRangeChange} />

        {/* Stat cards grid */}
        {activeFields.length === 0 ? (
          <TouchableOpacity
            style={[styles.noFieldsHint, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => setShowFieldPicker(true)}
            activeOpacity={0.7}
          >
            <MaterialIcons name="add-chart" size={28} color={colors.primary} />
            <Text style={[styles.noFieldsText, { color: colors.textSecondary }]}>Tap Fields to choose your metrics</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.statGrid}>
            {activeFields.map(field => (
              <StatCard
                key={field.id}
                field={field}
                expenses={filtered}
                allExpenses={expenses}
                cards={cards}
                budget={budget}
                allCategories={allCategories}
                colors={colors}
                styles={styles}
              />
            ))}
          </View>
        )}

        {/* Charts section header */}
        <View style={styles.chartsSectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary, marginTop: 0, marginHorizontal: 0 }]}>Charts</Text>
          <TouchableOpacity
            style={[styles.addChartBtn, { backgroundColor: colors.primary + '20', borderColor: colors.primary }]}
            onPress={handleAddChart}
          >
            <MaterialIcons name="add" size={16} color={colors.primary} />
            <Text style={[styles.addChartTxt, { color: colors.primary }]}>Add Chart</Text>
          </TouchableOpacity>
        </View>

        {/* Chart widgets */}
        {chartConfigs.map(cfg => {
          const chartExpenses = applyChartFilter(filtered, cfg);
          return (
            <View key={cfg.id} style={[styles.chartCard, { backgroundColor: colors.card }]}>
              {/* Card header */}
              <View style={styles.chartCardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.chartCardTitle, { color: colors.textPrimary }]}>{cfg.title}</Text>
                  <View style={styles.filterPills}>
                    {cfg.paymentFilter !== 'all' && (
                      <View style={[styles.pill, { backgroundColor: colors.primary + '20' }]}>
                        <Text style={[styles.pillTxt, { color: colors.primary }]}>{cfg.paymentFilter.toUpperCase()}</Text>
                      </View>
                    )}
                    {cfg.bankFilter && cfg.bankFilter !== 'all' && (
                      <View style={[styles.pill, { backgroundColor: colors.primary + '20' }]}>
                        <Text style={[styles.pillTxt, { color: colors.primary }]}>{cfg.bankFilter}</Text>
                      </View>
                    )}
                    {(() => {
                      const cats = Array.isArray(cfg.categoryFilter) ? cfg.categoryFilter : (cfg.categoryFilter && cfg.categoryFilter !== 'all' ? [cfg.categoryFilter] : []);
                      return cats.map(cid => {
                        const cat = allCategories.find(c => c.id === cid);
                        if (!cat) return null;
                        return (
                          <View key={cid} style={[styles.pill, { backgroundColor: cat.color + '22' }]}>
                            <Text style={[styles.pillTxt, { color: cat.color }]}>{cat.label}</Text>
                          </View>
                        );
                      });
                    })()}
                    <View style={[styles.pill, { backgroundColor: colors.surface }]}>
                      <Text style={[styles.pillTxt, { color: colors.textMuted }]}>
                        {CHART_TYPES.find(t => t.id === cfg.type)?.label}
                      </Text>
                    </View>
                  </View>
                </View>
                <TouchableOpacity onPress={() => handleEditChart(cfg)} style={styles.chartActionBtn}>
                  <MaterialIcons name="tune" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
                {chartConfigs.length > 1 && (
                  <TouchableOpacity onPress={() => handleDeleteChart(cfg.id)} style={styles.chartActionBtn}>
                    <MaterialIcons name="close" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </View>
              <ExpenseChart
                expenses={chartExpenses}
                allExpenses={filtered}
                startDate={startDate}
                endDate={endDate}
                color={colors.primary}
                type={cfg.type}
                onTypeChange={(t) => handleChartTypeChange(cfg.id, t)}
              />
            </View>
          );
        })}

        {/* Summary row */}
        {filtered.length > 0 && (
          <View style={[styles.summaryRow, { backgroundColor: colors.card }]}>
            {[
              { label: 'Total', value: formatCurrency(filtered.reduce((s, e) => s + parseFloat(e.amount || 0), 0)) },
              { label: 'Entries', value: `${filtered.length}` },
              { label: 'Categories', value: `${new Set(filtered.map(e => e.category)).size}` },
            ].map((item, i) => (
              <View key={i} style={[styles.summaryItem, i > 0 && { borderLeftWidth: 1, borderLeftColor: colors.border }]}>
                <Text style={[styles.summaryValue, { color: colors.textPrimary }]}>{item.value}</Text>
                <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>{item.label}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Chart Config Modal */}
      {editingChart && (
        <Modal visible transparent animationType="slide">
          <View style={styles.modalOverlay}>
            <View style={[styles.modalBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                {editingChart._isNew ? 'Add Chart' : 'Configure Chart'}
              </Text>

              <ScrollView showsVerticalScrollIndicator={false} style={styles.modalScroll}>

              <TextInput
                style={[styles.modalInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                value={editingChart.title}
                onChangeText={v => setEditingChart(p => ({ ...p, title: v }))}
                placeholder="Chart title"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Chart Type</Text>
              <View style={styles.toggleRow}>
                {CHART_TYPES.map(t => {
                  const active = editingChart.type === t.id;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[styles.toggleBtn, { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border }]}
                      onPress={() => setEditingChart(p => ({ ...p, type: t.id }))}
                    >
                      <MaterialIcons name={t.icon} size={16} color={active ? '#fff' : colors.textSecondary} />
                      <Text style={[styles.toggleTxt, { color: active ? '#fff' : colors.textSecondary }]}>{t.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Payment Method</Text>
              <View style={styles.toggleRow}>
                {PAYMENT_OPTS.map(p => {
                  const active = editingChart.paymentFilter === p.id;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.toggleBtn, { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border }]}
                      onPress={() => setEditingChart(prev => ({ ...prev, paymentFilter: p.id }))}
                    >
                      <Text style={[styles.toggleTxt, { color: active ? '#fff' : colors.textSecondary }]}>{p.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {banks.length > 1 && (
                <>
                  <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Bank</Text>
                  <View style={styles.toggleRow}>
                    {['all', ...banks].map(b => {
                      const active = (editingChart.bankFilter || 'all') === b;
                      return (
                        <TouchableOpacity
                          key={b}
                          style={[styles.toggleBtn, { backgroundColor: active ? colors.primary : colors.surface, borderColor: active ? colors.primary : colors.border }]}
                          onPress={() => setEditingChart(prev => ({ ...prev, bankFilter: b }))}
                        >
                          <Text style={[styles.toggleTxt, { color: active ? '#fff' : colors.textSecondary }]}>{b === 'all' ? 'All' : b}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Categories (select to compare)</Text>
              <View style={[styles.toggleRow, { marginBottom: 4 }]}>
                {/* All button */}
                {(() => {
                  const cats = Array.isArray(editingChart.categoryFilter) ? editingChart.categoryFilter : [];
                  const allSelected = cats.length === 0;
                  return (
                    <TouchableOpacity
                      style={[styles.toggleBtn, { backgroundColor: allSelected ? colors.primary : colors.surface, borderColor: allSelected ? colors.primary : colors.border }]}
                      onPress={() => setEditingChart(prev => ({ ...prev, categoryFilter: [] }))}
                    >
                      <Text style={[styles.toggleTxt, { color: allSelected ? '#fff' : colors.textSecondary }]}>All</Text>
                    </TouchableOpacity>
                  );
                })()}
              </View>
              <View style={[styles.toggleRow, { marginBottom: 20 }]}>
                {allCategories.map(cat => {
                  const cats = Array.isArray(editingChart.categoryFilter) ? editingChart.categoryFilter : [];
                  const active = cats.includes(cat.id);
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.toggleBtn, {
                        backgroundColor: active ? cat.color + '30' : colors.surface,
                        borderColor: active ? cat.color : colors.border,
                      }]}
                      onPress={() => {
                        const current = Array.isArray(editingChart.categoryFilter) ? editingChart.categoryFilter : [];
                        const updated = active ? current.filter(id => id !== cat.id) : [...current, cat.id];
                        setEditingChart(prev => ({ ...prev, categoryFilter: updated }));
                      }}
                    >
                      <MaterialIcons name={cat.icon} size={13} color={active ? cat.color : colors.textSecondary} />
                      <Text style={[styles.toggleTxt, { color: active ? cat.color : colors.textSecondary }]}>{cat.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              </ScrollView>

              <View style={styles.modalBtns}>
                <TouchableOpacity style={[styles.modalBtn, { backgroundColor: colors.surface }]} onPress={() => setEditingChart(null)}>
                  <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <GradientButton
                  label="Save"
                  onPress={handleSaveEdit}
                  fullWidth={false}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const makeStyles = (colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8,
  },
  headerTitle: { fontSize: 22, fontWeight: '800', color: colors.textPrimary },
  fieldBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999,
    borderWidth: 1,
  },
  fieldBtnTxt: { fontSize: 13, fontWeight: '600' },
  fieldPicker: {
    marginHorizontal: 16, marginBottom: 8, padding: 12,
    borderRadius: 12, borderWidth: 1,
  },
  fieldPickerTitle: { fontSize: 12, fontWeight: '600', marginBottom: 8 },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fieldChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: 999, borderWidth: 1,
  },
  fieldChipTxt: { fontSize: 11, fontWeight: '600' },
  statGrid: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: 12, gap: 8, marginBottom: 8,
  },
  statCard: {
    width: '47%', borderRadius: 16,
    padding: 14, gap: 4,
    elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
  },
  statIconBox: {
    width: 32, height: 32, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  statValue: { fontSize: 18, fontWeight: '800' },
  statLabel: { fontSize: 12, fontWeight: '600' },
  statSub: { fontSize: 11 },
  noFieldsHint: {
    marginHorizontal: 16, marginVertical: 8, padding: 20, borderRadius: 14, borderWidth: 1,
    alignItems: 'center', gap: 8,
  },
  noFieldsText: { fontSize: 14, textAlign: 'center' },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginHorizontal: 16, marginTop: 12, marginBottom: 4 },
  chartsSectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginHorizontal: 16, marginTop: 12, marginBottom: 8,
  },
  addChartBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1,
  },
  addChartTxt: { fontSize: 13, fontWeight: '600' },
  chartCard: {
    marginHorizontal: 16, marginBottom: 14, borderRadius: 18, overflow: 'hidden',
    elevation: 2, shadowColor: '#000', shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 3 }, shadowRadius: 8,
  },
  chartCardHeader: {
    flexDirection: 'row', alignItems: 'flex-start',
    paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8,
  },
  chartCardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 4 },
  filterPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillTxt: { fontSize: 11, fontWeight: '600' },
  chartActionBtn: { padding: 4, marginLeft: 4 },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalBox: {
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 24, borderWidth: 1, borderBottomWidth: 0,
    maxHeight: '85%',
  },
  modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 16 },
  // Lets the modal's middle content scroll while title (above) and
  // Cancel/Save (below) stay fixed, now that the growing categories
  // list can exceed modalBox's 85%-of-screen maxHeight.
  modalScroll: { flexShrink: 1 },
  modalInput: {
    borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, marginBottom: 16,
  },
  modalSub: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  toggleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1,
  },
  toggleTxt: { fontSize: 13, fontWeight: '600' },
  modalBtns: { flexDirection: 'row', gap: 12 },
  modalBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  summaryRow: {
    flexDirection: 'row', marginHorizontal: 16, marginTop: 10,
    borderRadius: 16, overflow: 'hidden',
    elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
    shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
  },
  summaryItem: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  summaryValue: { fontSize: 16, fontWeight: '700' },
  summaryLabel: { fontSize: 11, marginTop: 2 },
});

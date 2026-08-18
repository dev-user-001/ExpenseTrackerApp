import React, { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Svg, { Path, Circle } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import { formatCurrency } from '../theme';

const CHART_HEIGHT = 110;
const spacing = { xs: 4, sm: 8, md: 16, lg: 24 };
const radius = { sm: 6, md: 10, lg: 14, full: 999 };

function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function buildTimePoints(expenses, startDate, endDate) {
  if (!startDate || !endDate) return [];
  const start = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T00:00:00');
  const days = Math.round((end - start) / 86400000) + 1;

  if (days <= 35) {
    const pts = [];
    const cur = new Date(start);
    while (cur <= end) {
      const ds = toISO(cur);
      const total = expenses.filter(e => e.date === ds).reduce((s, e) => s + parseFloat(e.amount || 0), 0);
      pts.push({ key: ds, label: String(cur.getDate()), total });
      cur.setDate(cur.getDate() + 1);
    }
    return pts;
  }

  if (days <= 91) {
    const pts = [];
    const cur = new Date(start);
    let wk = 1;
    while (cur <= end) {
      const wStart = toISO(cur);
      const wEndDate = new Date(cur);
      wEndDate.setDate(wEndDate.getDate() + 6);
      if (wEndDate > end) wEndDate.setTime(end.getTime());
      const wEnd = toISO(wEndDate);
      const total = expenses.filter(e => e.date >= wStart && e.date <= wEnd).reduce((s, e) => s + parseFloat(e.amount || 0), 0);
      pts.push({ key: wStart, label: `W${wk}`, total });
      cur.setDate(cur.getDate() + 7);
      wk++;
    }
    return pts;
  }

  const pts = [];
  const cur = new Date(start.getFullYear(), start.getMonth(), 1);
  while (cur <= end) {
    const mStart = toISO(cur);
    const mEnd = toISO(new Date(cur.getFullYear(), cur.getMonth() + 1, 0));
    const total = expenses.filter(e => e.date >= mStart && e.date <= mEnd).reduce((s, e) => s + parseFloat(e.amount || 0), 0);
    pts.push({ key: mStart, label: cur.toLocaleDateString('en-IN', { month: 'short' }), total });
    cur.setMonth(cur.getMonth() + 1);
  }
  return pts;
}

function buildCategoryPoints(expenses, allCategories) {
  const totals = {};
  expenses.forEach(e => {
    const cat = e.category || 'other';
    totals[cat] = (totals[cat] || 0) + parseFloat(e.amount || 0);
  });
  return Object.entries(totals)
    .map(([id, total]) => {
      const cat = allCategories.find(c => c.id === id) || allCategories[allCategories.length - 1];
      return { key: id, label: cat.label || cat.name, color: cat.color, icon: cat.icon, total };
    })
    .filter(p => p.total > 0)
    .sort((a, b) => b.total - a.total);
}

function DonutChart({ data, filteredTotal, grandTotal, colors }) {
  const SIZE = 200;
  const STROKE = 30;
  const R = (SIZE - STROKE) / 2;
  const CX = SIZE / 2;
  const CY = SIZE / 2;

  const showOther = grandTotal > filteredTotal && filteredTotal > 0;
  const segments = showOther
    ? [...data, { key: '__other__', color: '#607D8B', total: grandTotal - filteredTotal }]
    : data;
  const total = showOther ? grandTotal : filteredTotal;

  const arcs = [];
  let startAngle = -Math.PI / 2;
  segments.forEach((item) => {
    const pct = total > 0 ? item.total / total : 0;
    if (pct <= 0) return;
    const sweep = pct * 2 * Math.PI;
    // Handle 100% case: arc can't start and end at the same point
    const clampedSweep = Math.min(sweep, 2 * Math.PI - 0.001);
    const endAngle = startAngle + clampedSweep;
    const x1 = CX + R * Math.cos(startAngle);
    const y1 = CY + R * Math.sin(startAngle);
    const x2 = CX + R * Math.cos(endAngle);
    const y2 = CY + R * Math.sin(endAngle);
    const largeArc = clampedSweep > Math.PI ? 1 : 0;
    arcs.push({
      d: `M ${x1} ${y1} A ${R} ${R} 0 ${largeArc} 1 ${x2} ${y2}`,
      color: item.color,
    });
    startAngle = endAngle;
  });

  const selectedPct = grandTotal > 0 ? ((filteredTotal / grandTotal) * 100).toFixed(0) : '100';

  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
        <Svg width={SIZE} height={SIZE}>
          <Circle cx={CX} cy={CY} r={R} fill="none" stroke={colors.surface} strokeWidth={STROKE} />
          {arcs.map((seg, i) => (
            <Path key={i} d={seg.d} fill="none" stroke={seg.color} strokeWidth={STROKE} strokeLinecap="butt" />
          ))}
        </Svg>
        <View style={{ position: 'absolute', alignItems: 'center', paddingHorizontal: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '800', color: colors.textPrimary }} numberOfLines={1}>
            {formatCurrency(showOther ? filteredTotal : filteredTotal)}
          </Text>
          {showOther ? (
            <Text style={{ fontSize: 10, color: colors.primary, marginTop: 2, fontWeight: '700' }}>
              {selectedPct}% of total
            </Text>
          ) : (
            <Text style={{ fontSize: 10, color: colors.textSecondary, marginTop: 2 }}>Total</Text>
          )}
        </View>
      </View>
    </View>
  );
}

// type and onTypeChange are controlled from parent — no internal state
export default function ExpenseChart({ expenses, startDate, endDate, color, type, onTypeChange, allExpenses }) {
  const { colors } = useTheme();
  const { categories: allCategories } = useCategories();

  const chartType = type || 'bar';
  const handleType = (t) => { onTypeChange && onTypeChange(t); };

  const timeData = useMemo(() => buildTimePoints(expenses, startDate, endDate), [expenses, startDate, endDate]);
  const catData = useMemo(() => buildCategoryPoints(expenses, allCategories), [expenses, allCategories]);

  const barColor = color || colors.primary;
  const filteredTotal = useMemo(() => expenses.reduce((s, e) => s + parseFloat(e.amount || 0), 0), [expenses]);
  const grandTotal = useMemo(
    () => (allExpenses || expenses).reduce((s, e) => s + parseFloat(e.amount || 0), 0),
    [allExpenses, expenses]
  );
  const showOther = grandTotal > filteredTotal && filteredTotal > 0;

  const barW = timeData.length > 0 ? Math.max(26, Math.min(48, Math.floor(300 / timeData.length))) : 40;
  const catMax = catData.length > 0 ? catData[0].total : 1;
  const hasData = expenses.length > 0;

  const styles = useMemo(() => StyleSheet.create({
    wrap: { borderRadius: radius.lg, borderWidth: 1, overflow: 'hidden' },
    typeRow: { flexDirection: 'row', borderBottomWidth: 1 },
    typeBtn: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: 4, paddingVertical: 9, borderBottomWidth: 2, borderBottomColor: 'transparent',
    },
    typeTxt: { fontSize: 11, fontWeight: '600' },
    chartContent: { paddingHorizontal: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.xs, flexDirection: 'row' },
    barCol: { alignItems: 'center', paddingHorizontal: 2 },
    barSpace: { width: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingBottom: 1 },
    barAmt: { fontSize: 8, fontWeight: '700' },
    bar: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
    barLbl: { fontSize: 9, marginTop: 3, textAlign: 'center' },
    empty: { alignItems: 'center', paddingVertical: spacing.lg },
    emptyTxt: { fontSize: 13 },
    catList: { padding: spacing.sm, gap: 8 },
    catRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    catDot: { width: 30, height: 30, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    catInfo: { flex: 1 },
    catHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4, alignItems: 'center' },
    catName: { fontSize: 12, fontWeight: '500', flex: 1, marginRight: 6 },
    catAmtRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    catAmt: { fontSize: 12, fontWeight: '700' },
    pctBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.full },
    pctTxt: { fontSize: 10, fontWeight: '700' },
    catBarBg: { height: 5, borderRadius: radius.full, overflow: 'hidden' },
    catBarFill: { height: '100%', borderRadius: radius.full },
    pieWrap: { padding: spacing.sm },
    pieLegend: { gap: 7, marginTop: spacing.sm },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    legendIcon: { width: 26, height: 26, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    legendName: { flex: 1, fontSize: 12, fontWeight: '500' },
    legendAmt: { fontSize: 12, fontWeight: '700' },
    legendPctBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.full },
    legendPct: { fontSize: 11, fontWeight: '700' },
    comparisonBar: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      marginHorizontal: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.xs,
      paddingHorizontal: spacing.sm, paddingVertical: 8,
      borderRadius: radius.md,
    },
    comparisonTxt: { fontSize: 11, fontWeight: '600' },
  }), []);

  return (
    <View style={[styles.wrap, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {/* Type toggle */}
      <View style={[styles.typeRow, { borderBottomColor: colors.border }]}>
        {[
          { id: 'bar', icon: 'bar-chart', label: 'Timeline' },
          { id: 'category', icon: 'show-chart', label: 'Category' },
          { id: 'pie', icon: 'pie-chart', label: 'Pie' },
        ].map(t => (
          <TouchableOpacity
            key={t.id}
            style={[styles.typeBtn, chartType === t.id && { borderBottomColor: barColor }]}
            onPress={() => handleType(t.id)}
          >
            <MaterialIcons name={t.icon} size={14} color={chartType === t.id ? barColor : colors.textMuted} />
            <Text style={[styles.typeTxt, { color: chartType === t.id ? barColor : colors.textMuted }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Comparison banner when filtered < grand total */}
      {showOther && hasData && (
        <View style={[styles.comparisonBar, { backgroundColor: colors.primary + '12' }]}>
          <MaterialIcons name="filter-alt" size={13} color={colors.primary} />
          <Text style={[styles.comparisonTxt, { color: colors.primary }]}>
            Selected {formatCurrency(filteredTotal)} of {formatCurrency(grandTotal)} total
            ({((filteredTotal / grandTotal) * 100).toFixed(0)}%)
          </Text>
        </View>
      )}

      {!hasData ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyTxt, { color: colors.textMuted }]}>No data for this period</Text>
        </View>
      ) : chartType === 'bar' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chartContent}>
          {timeData.length === 0 ? (
            <View style={[styles.empty, { paddingHorizontal: 16 }]}>
              <Text style={[styles.emptyTxt, { color: colors.textMuted }]}>Select a time range to see timeline</Text>
            </View>
          ) : timeData.map(item => {
            const barH = item.total > 0 ? Math.max((item.total / Math.max(...timeData.map(d => d.total), 1)) * CHART_HEIGHT, 4) : 0;
            const spaceH = CHART_HEIGHT - barH;
            return (
              <View key={item.key} style={[styles.barCol, { width: barW }]}>
                <View style={[styles.barSpace, { height: spaceH }]}>
                  {item.total > 0 && (
                    <Text style={[styles.barAmt, { color: barColor }]} numberOfLines={1}>
                      {item.total >= 1000 ? `${(item.total / 1000).toFixed(0)}k` : Math.round(item.total)}
                    </Text>
                  )}
                </View>
                <View style={[styles.bar, { height: barH > 0 ? barH : 2, width: barW - 8, backgroundColor: barH > 0 ? barColor : colors.border, opacity: barH > 0 ? 1 : 0.3 }]} />
                <Text style={[styles.barLbl, { color: item.total > 0 ? colors.textSecondary : colors.textMuted }]}>{item.label}</Text>
              </View>
            );
          })}
        </ScrollView>
      ) : chartType === 'category' ? (
        <View style={styles.catList}>
          {catData.map(item => {
            const pctOfGrand = grandTotal > 0 ? (item.total / grandTotal * 100) : 0;
            const pctOfFiltered = filteredTotal > 0 ? (item.total / filteredTotal) : 0;
            return (
              <View key={item.key} style={styles.catRow}>
                <View style={[styles.catDot, { backgroundColor: item.color + '30' }]}>
                  <MaterialIcons name={item.icon} size={13} color={item.color} />
                </View>
                <View style={styles.catInfo}>
                  <View style={styles.catHeader}>
                    <Text style={[styles.catName, { color: colors.textPrimary }]} numberOfLines={1}>{item.label}</Text>
                    <View style={styles.catAmtRow}>
                      <Text style={[styles.catAmt, { color: colors.textPrimary }]}>{formatCurrency(item.total)}</Text>
                      <View style={[styles.pctBadge, { backgroundColor: item.color + '22' }]}>
                        <Text style={[styles.pctTxt, { color: item.color }]}>{pctOfGrand.toFixed(1)}%</Text>
                      </View>
                    </View>
                  </View>
                  <View style={[styles.catBarBg, { backgroundColor: colors.surface }]}>
                    <View style={[styles.catBarFill, { width: `${pctOfFiltered * 100}%`, backgroundColor: item.color }]} />
                  </View>
                </View>
              </View>
            );
          })}
          {/* "Other categories" row when a subset is selected */}
          {showOther && (
            <View style={[styles.catRow, { opacity: 0.55 }]}>
              <View style={[styles.catDot, { backgroundColor: '#607D8B22' }]}>
                <MaterialIcons name="more-horiz" size={13} color="#607D8B" />
              </View>
              <View style={styles.catInfo}>
                <View style={styles.catHeader}>
                  <Text style={[styles.catName, { color: colors.textSecondary }]}>Other Categories</Text>
                  <View style={styles.catAmtRow}>
                    <Text style={[styles.catAmt, { color: colors.textSecondary }]}>{formatCurrency(grandTotal - filteredTotal)}</Text>
                    <View style={[styles.pctBadge, { backgroundColor: '#607D8B22' }]}>
                      <Text style={[styles.pctTxt, { color: '#607D8B' }]}>{((grandTotal - filteredTotal) / grandTotal * 100).toFixed(1)}%</Text>
                    </View>
                  </View>
                </View>
                <View style={[styles.catBarBg, { backgroundColor: colors.surface }]}>
                  <View style={[styles.catBarFill, { width: `${(grandTotal - filteredTotal) / grandTotal * 100}%`, backgroundColor: '#607D8B' }]} />
                </View>
              </View>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.pieWrap}>
          <DonutChart
            data={catData}
            filteredTotal={filteredTotal}
            grandTotal={grandTotal}
            colors={colors}
          />
          <View style={styles.pieLegend}>
            {catData.map(item => {
              const pct = grandTotal > 0 ? ((item.total / grandTotal) * 100).toFixed(1) : '0.0';
              return (
                <View key={item.key} style={styles.legendRow}>
                  <View style={[styles.legendIcon, { backgroundColor: item.color + '25' }]}>
                    <MaterialIcons name={item.icon} size={13} color={item.color} />
                  </View>
                  <Text style={[styles.legendName, { color: colors.textPrimary }]} numberOfLines={1}>{item.label}</Text>
                  <Text style={[styles.legendAmt, { color: colors.textSecondary }]}>{formatCurrency(item.total)}</Text>
                  <View style={[styles.legendPctBadge, { backgroundColor: item.color + '20' }]}>
                    <Text style={[styles.legendPct, { color: item.color }]}>{pct}%</Text>
                  </View>
                </View>
              );
            })}
            {showOther && (
              <View style={[styles.legendRow, { opacity: 0.55 }]}>
                <View style={[styles.legendIcon, { backgroundColor: '#607D8B22' }]}>
                  <MaterialIcons name="more-horiz" size={13} color="#607D8B" />
                </View>
                <Text style={[styles.legendName, { color: colors.textSecondary }]}>Other</Text>
                <Text style={[styles.legendAmt, { color: colors.textMuted }]}>{formatCurrency(grandTotal - filteredTotal)}</Text>
                <View style={[styles.legendPctBadge, { backgroundColor: '#607D8B18' }]}>
                  <Text style={[styles.legendPct, { color: '#607D8B' }]}>{((grandTotal - filteredTotal) / grandTotal * 100).toFixed(1)}%</Text>
                </View>
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

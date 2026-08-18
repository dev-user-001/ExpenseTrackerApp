import React, { useState, useMemo, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  StatusBar, Alert, Modal, TextInput, ScrollView,
  KeyboardAvoidingView, Platform, Animated, Easing, RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import Svg, { Circle, Path, G, Text as SvgText, Defs, LinearGradient as SvgGradient, Stop } from 'react-native-svg';
import { useTheme } from '../context/ThemeContext';
import { getTripExpenses, saveTripExpense, deleteTripExpense, deleteTrip } from '../utils/storage';
import { formatCurrency, formatDateDisplay, getTodayString } from '../theme';
import CalendarPicker from '../components/CalendarPicker';
import SwipeableRow from '../components/SwipeableRow';

// ── Classic colour palette for trip screens ──────────────────────────────────
const CLASSIC = {
  navy:       '#0E1A2B',
  navyCard:   '#152032',
  navyBorder: '#1E3048',
  gold:       '#C9A84C',
  goldLight:  '#E8CC7A',
  cream:      '#F0EBE1',
  muted:      '#7A8FA8',
  green:      '#4A9B6F',
  red:        '#C45C5C',
  amber:      '#D4894A',
};

const CAT_COLORS = {
  food:          '#E07B5A',
  transport:     '#5A9EC9',
  shopping:      '#9B6BB5',
  entertainment: '#C9698A',
  health:        '#5ABFAA',
  cafe:          '#A0785A',
  petrol:        '#D4A84A',
  other:         '#7A9AB0',
};

const QUICK_CATS = [
  { id: 'food',          label: 'Food',      icon: 'restaurant',        color: CAT_COLORS.food },
  { id: 'transport',     label: 'Transport',  icon: 'directions-car',    color: CAT_COLORS.transport },
  { id: 'shopping',      label: 'Shopping',   icon: 'shopping-bag',      color: CAT_COLORS.shopping },
  { id: 'entertainment', label: 'Fun',        icon: 'movie',             color: CAT_COLORS.entertainment },
  { id: 'health',        label: 'Health',     icon: 'local-hospital',    color: CAT_COLORS.health },
  { id: 'cafe',          label: 'Cafe',       icon: 'local-cafe',        color: CAT_COLORS.cafe },
  { id: 'petrol',        label: 'Petrol',     icon: 'local-gas-station', color: CAT_COLORS.petrol },
  { id: 'other',         label: 'Other',      icon: 'more-horiz',        color: CAT_COLORS.other },
];

function getCat(id) {
  return QUICK_CATS.find(c => c.id === id) || QUICK_CATS[QUICK_CATS.length - 1];
}

// ── Donut chart ──────────────────────────────────────────────────────────────
function DonutChart({ spent, budget, color }) {
  const R = 70, STROKE = 14, SIZE = (R + STROKE) * 2 + 4;
  const circumference = 2 * Math.PI * R;
  const pct = budget > 0 ? Math.min(spent / budget, 1) : 0;
  const dashOffset = circumference * (1 - pct);

  return (
    <View style={{ alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={SIZE} height={SIZE}>
        {/* Track */}
        <Circle
          cx={SIZE / 2} cy={SIZE / 2} r={R}
          stroke={CLASSIC.navyBorder} strokeWidth={STROKE}
          fill="none" strokeLinecap="round"
        />
        {/* Progress — rotate so it starts from top */}
        <G rotation="-90" origin={`${SIZE / 2},${SIZE / 2}`}>
          <Circle
            cx={SIZE / 2} cy={SIZE / 2} r={R}
            stroke={color} strokeWidth={STROKE}
            fill="none" strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </G>
        {/* Centre text */}
        <SvgText
          x={SIZE / 2} y={SIZE / 2 - 8}
          textAnchor="middle" fill={CLASSIC.cream}
          fontSize="22" fontWeight="bold"
        >
          {(pct * 100).toFixed(0)}%
        </SvgText>
        <SvgText
          x={SIZE / 2} y={SIZE / 2 + 14}
          textAnchor="middle" fill={CLASSIC.muted}
          fontSize="11"
        >
          used
        </SvgText>
      </Svg>
    </View>
  );
}

// ── SVG donut pie chart helpers ──────────────────────────────────────────────
function polarToCart(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx, cy, outerR, innerR, startDeg, endDeg) {
  const gap = 1.5; // gap between segments in degrees
  const s = startDeg + gap / 2;
  const e = endDeg - gap / 2;
  const o1 = polarToCart(cx, cy, outerR, s);
  const o2 = polarToCart(cx, cy, outerR, e);
  const i1 = polarToCart(cx, cy, innerR, e);
  const i2 = polarToCart(cx, cy, innerR, s);
  const large = e - s > 180 ? 1 : 0;
  return [
    `M ${o1.x} ${o1.y}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${o2.x} ${o2.y}`,
    `L ${i1.x} ${i1.y}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${i2.x} ${i2.y}`,
    'Z',
  ].join(' ');
}

// ── Category Donut Chart + Legend ────────────────────────────────────────────
function CategoryChart({ expenses }) {
  const [selected, setSelected] = useState(null);

  const data = useMemo(() => {
    const map = {};
    expenses.forEach(e => {
      const id = e.category || 'other';
      map[id] = (map[id] || 0) + (parseFloat(e.amount) || 0);
    });
    const total = Object.values(map).reduce((s, v) => s + v, 0);
    if (!total) return [];
    return Object.entries(map)
      .map(([id, amt]) => ({ cat: getCat(id), amt, pct: amt / total }))
      .sort((a, b) => b.amt - a.amt);
  }, [expenses]);

  if (!data.length) return null;

  const total = data.reduce((s, d) => s + d.amt, 0);
  const SIZE = 200, cx = SIZE / 2, cy = SIZE / 2;
  const outerR = 82, innerR = 52;

  // Build segments
  let cursor = 0;
  const segments = data.map(item => {
    const sweep = item.pct * 360;
    const start = cursor;
    cursor += sweep;
    return { ...item, start, end: cursor };
  });

  const active = selected !== null ? data[selected] : null;

  return (
    <View>
      {/* Donut Chart */}
      <View style={catStyles.chartWrap}>
        <Svg width={SIZE} height={SIZE}>
          {segments.map((seg, i) => (
            <Path
              key={seg.cat.id}
              d={arcPath(cx, cy, outerR, innerR, seg.start, seg.end)}
              fill={seg.cat.color}
              opacity={selected === null || selected === i ? 1 : 0.3}
              onPress={() => setSelected(selected === i ? null : i)}
            />
          ))}
          {/* Centre label */}
          {active ? (
            <>
              <SvgText x={cx} y={cy - 10} textAnchor="middle" fill={active.cat.color} fontSize="11" fontWeight="700">
                {active.cat.label}
              </SvgText>
              <SvgText x={cx} y={cy + 8} textAnchor="middle" fill={CLASSIC.cream} fontSize="14" fontWeight="bold">
                {formatCurrency(active.amt)}
              </SvgText>
              <SvgText x={cx} y={cy + 24} textAnchor="middle" fill={CLASSIC.muted} fontSize="11">
                {(active.pct * 100).toFixed(1)}%
              </SvgText>
            </>
          ) : (
            <>
              <SvgText x={cx} y={cy - 8} textAnchor="middle" fill={CLASSIC.muted} fontSize="11">
                Total
              </SvgText>
              <SvgText x={cx} y={cy + 12} textAnchor="middle" fill={CLASSIC.cream} fontSize="15" fontWeight="bold">
                {formatCurrency(total)}
              </SvgText>
            </>
          )}
        </Svg>

        {/* Tap hint */}
        <Text style={catStyles.tapHint}>Tap a segment for details</Text>
      </View>

      {/* Legend grid */}
      <View style={catStyles.legendGrid}>
        {data.map((item, i) => {
          const isActive = selected === null || selected === i;
          return (
            <TouchableOpacity
              key={item.cat.id}
              style={[catStyles.legendItem, !isActive && catStyles.legendDim]}
              onPress={() => setSelected(selected === i ? null : i)}
              activeOpacity={0.7}
            >
              <View style={[catStyles.legendIcon, { backgroundColor: `${item.cat.color}22` }]}>
                <MaterialIcons name={item.cat.icon} size={18} color={item.cat.color} />
              </View>
              <View style={catStyles.legendInfo}>
                <Text style={catStyles.legendLabel} numberOfLines={1}>{item.cat.label}</Text>
                <Text style={[catStyles.legendAmt, { color: item.cat.color }]}>{formatCurrency(item.amt)}</Text>
              </View>
              <View style={catStyles.legendRight}>
                <Text style={catStyles.legendPct}>{(item.pct * 100).toFixed(0)}%</Text>
                <View style={catStyles.miniBarBg}>
                  <View style={[catStyles.miniBarFill, { width: `${item.pct * 100}%`, backgroundColor: item.cat.color }]} />
                </View>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const catStyles = StyleSheet.create({
  chartWrap: { alignItems: 'center', marginBottom: 4 },
  tapHint: { fontSize: 11, color: CLASSIC.muted, marginTop: 4, textAlign: 'center' },
  legendGrid: { gap: 8, marginTop: 8 },
  legendItem: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: CLASSIC.navy, borderRadius: 12, padding: 10,
    borderWidth: 1, borderColor: CLASSIC.navyBorder,
  },
  legendDim: { opacity: 0.35 },
  legendIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  legendInfo: { flex: 1 },
  legendLabel: { fontSize: 13, fontWeight: '600', color: CLASSIC.cream },
  legendAmt: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  legendRight: { alignItems: 'flex-end', minWidth: 48 },
  legendPct: { fontSize: 13, fontWeight: '700', color: CLASSIC.gold, marginBottom: 4 },
  miniBarBg: { width: 48, height: 4, backgroundColor: CLASSIC.navyBorder, borderRadius: 2, overflow: 'hidden' },
  miniBarFill: { height: 4, borderRadius: 2 },
});

// ── Date helpers ─────────────────────────────────────────────────────────────
function getTripDays(trip) {
  if (!trip.startDate || !trip.endDate) return null;
  const s = new Date(trip.startDate + 'T00:00:00');
  const e = new Date(trip.endDate + 'T00:00:00');
  return Math.max(Math.round((e - s) / 86400000) + 1, 1);
}

// Local (not UTC) YYYY-MM-DD — toISOString() would shift the date back a
// day for any positive UTC offset (e.g. IST), misaligning it against the
// local date strings expenses are actually stored under.
function toLocalDateString(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getDateRange(startDate, endDate) {
  const dates = [];
  const cur = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T00:00:00');
  while (cur <= end) {
    dates.push(toLocalDateString(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}

// ── Day Overview Table (overview tab) ────────────────────────────────────────
function DayOverview({ trip, expenses, total, onDayPress }) {
  const rows = useMemo(() => {
    // Build per-date totals
    const map = {};
    expenses.forEach(e => {
      if (!e.date) return;
      map[e.date] = (map[e.date] || 0) + (parseFloat(e.amount) || 0);
    });

    // Use full date range if available, otherwise fall back to expense dates
    let dates;
    if (trip.startDate && trip.endDate) {
      dates = getDateRange(trip.startDate, trip.endDate);
    } else {
      dates = Object.keys(map).sort();
    }

    let running = 0;
    return dates.map((date, idx) => {
      const amt = map[date] || 0;
      running += amt;
      return { date, dayNum: idx + 1, amt, running, hasExp: !!map[date] };
    });
  }, [trip, expenses]);

  if (!rows.length) return null;

  const maxAmt = Math.max(...rows.map(r => r.amt), 1);
  const tripTotal = total || 1;

  return (
    <View style={dovStyles.container}>
      {/* Column headers */}
      <View style={dovStyles.headerRow}>
        <Text style={[dovStyles.headerCell, { width: 36 }]}>Day</Text>
        <Text style={[dovStyles.headerCell, { flex: 1 }]}>Date</Text>
        <Text style={[dovStyles.headerCell, { width: 90, textAlign: 'right' }]}>Spent</Text>
        <Text style={[dovStyles.headerCell, { width: 52, textAlign: 'right' }]}>Σ Total</Text>
      </View>

      {rows.map((row, idx) => {
        const barPct = row.amt / maxAmt;
        const ofTotal = tripTotal > 0 ? ((row.amt / tripTotal) * 100).toFixed(0) : '0';
        const isBusiest = row.amt === maxAmt && row.hasExp;
        const d = new Date(row.date + 'T00:00:00');
        const dateLabel = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
        const barColor = isBusiest ? CLASSIC.amber : row.hasExp ? CLASSIC.gold : CLASSIC.navyBorder;

        return (
          <TouchableOpacity
            key={row.date}
            style={[dovStyles.row, isBusiest && dovStyles.rowBusiest]}
            onPress={() => row.hasExp && onDayPress(row.date)}
            activeOpacity={row.hasExp ? 0.7 : 1}
          >
            {/* Day number */}
            <View style={[dovStyles.dayNumBox, { backgroundColor: row.hasExp ? `${barColor}22` : 'transparent' }]}>
              <Text style={[dovStyles.dayNum, { color: row.hasExp ? barColor : CLASSIC.muted }]}>
                {row.dayNum}
              </Text>
            </View>

            {/* Date + bar */}
            <View style={dovStyles.midCol}>
              <Text style={[dovStyles.dateStr, { color: row.hasExp ? CLASSIC.cream : CLASSIC.muted }]}>
                {dateLabel}
              </Text>
              <View style={dovStyles.barBg}>
                {row.hasExp && (
                  <View style={[dovStyles.barFill, { width: `${barPct * 100}%`, backgroundColor: barColor }]} />
                )}
              </View>
            </View>

            {/* Amount + % */}
            <View style={dovStyles.amtCol}>
              {row.hasExp ? (
                <>
                  <Text style={[dovStyles.amt, { color: barColor }]}>{formatCurrency(row.amt)}</Text>
                  <Text style={dovStyles.pct}>{ofTotal}%</Text>
                </>
              ) : (
                <Text style={dovStyles.restLabel}>Rest</Text>
              )}
            </View>

            {/* Running total */}
            <View style={dovStyles.runCol}>
              <Text style={dovStyles.running}>{row.running > 0 ? formatCurrency(row.running) : '—'}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ── Category by Day (stacked bars) ──────────────────────────────────────────
function CategoryByDay({ trip, expenses }) {
  const { rows, catList } = useMemo(() => {
    // Build date range
    const map = {};
    expenses.forEach(e => {
      if (!e.date) return;
      if (!map[e.date]) map[e.date] = {};
      const id = e.category || 'other';
      map[e.date][id] = (map[e.date][id] || 0) + (parseFloat(e.amount) || 0);
    });

    let dates;
    if (trip.startDate && trip.endDate) {
      dates = getDateRange(trip.startDate, trip.endDate);
    } else {
      dates = Object.keys(map).sort();
    }

    // Collect all categories that appear
    const catSet = new Set();
    Object.values(map).forEach(bycat => Object.keys(bycat).forEach(id => catSet.add(id)));
    const catList = [...catSet].map(id => getCat(id)).sort((a, b) => {
      const totA = expenses.filter(e => e.category === a.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
      const totB = expenses.filter(e => e.category === b.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
      return totB - totA;
    });

    const rows = dates.map((date, idx) => {
      const bycat = map[date] || {};
      const total = Object.values(bycat).reduce((s, v) => s + v, 0);
      const d = new Date(date + 'T00:00:00');
      return {
        date, dayNum: idx + 1, bycat, total,
        label: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
      };
    });

    return { rows, catList };
  }, [trip, expenses]);

  if (!rows.length || !catList.length) return (
    <View style={cbdStyles.empty}>
      <Text style={cbdStyles.emptyText}>Add expenses to see category breakdown</Text>
    </View>
  );

  const maxDayTotal = Math.max(...rows.map(r => r.total), 1);

  return (
    <View>
      {rows.map(row => {
        if (!row.total) return (
          <View key={row.date} style={cbdStyles.row}>
            <View style={cbdStyles.dayCol}>
              <Text style={cbdStyles.dayNum}>D{row.dayNum}</Text>
              <Text style={cbdStyles.dayDate}>{row.label}</Text>
            </View>
            <View style={cbdStyles.barArea}>
              <Text style={cbdStyles.restText}>Rest day</Text>
            </View>
            <Text style={cbdStyles.dayAmt}>—</Text>
          </View>
        );

        return (
          <View key={row.date} style={cbdStyles.row}>
            <View style={cbdStyles.dayCol}>
              <Text style={cbdStyles.dayNum}>D{row.dayNum}</Text>
              <Text style={cbdStyles.dayDate}>{row.label}</Text>
            </View>
            <View style={cbdStyles.barArea}>
              {/* Stacked bar */}
              <View style={[cbdStyles.stackedBar, { width: `${(row.total / maxDayTotal) * 100}%` }]}>
                {catList.map(cat => {
                  const amt = row.bycat[cat.id] || 0;
                  if (!amt) return null;
                  const w = (amt / row.total) * 100;
                  return (
                    <View key={cat.id} style={{ width: `${w}%`, backgroundColor: cat.color, height: '100%' }} />
                  );
                })}
              </View>
              <Text style={cbdStyles.amtLabel}>{formatCurrency(row.total)}</Text>
            </View>
          </View>
        );
      })}

      {/* Category legend */}
      <View style={cbdStyles.legend}>
        {catList.map(cat => {
          const total = expenses.filter(e => e.category === cat.id).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
          return (
            <View key={cat.id} style={cbdStyles.legendItem}>
              <View style={[cbdStyles.legendDot, { backgroundColor: cat.color }]} />
              <Text style={cbdStyles.legendLabel}>{cat.label}</Text>
              <Text style={[cbdStyles.legendAmt, { color: cat.color }]}>{formatCurrency(total)}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const cbdStyles = StyleSheet.create({
  empty: { paddingVertical: 20, alignItems: 'center' },
  emptyText: { fontSize: 13, color: CLASSIC.muted },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 },
  dayCol: { width: 52 },
  dayNum: { fontSize: 12, fontWeight: '800', color: CLASSIC.gold },
  dayDate: { fontSize: 9, color: CLASSIC.muted, marginTop: 1 },
  barArea: { flex: 1, justifyContent: 'center' },
  stackedBar: {
    height: 18, borderRadius: 4, flexDirection: 'row', overflow: 'hidden',
    marginBottom: 2,
  },
  amtLabel: { fontSize: 10, color: CLASSIC.muted },
  restText: { fontSize: 11, color: CLASSIC.muted, fontStyle: 'italic' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: CLASSIC.navyBorder },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: '45%' },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { flex: 1, fontSize: 12, color: CLASSIC.cream },
  legendAmt: { fontSize: 12, fontWeight: '700' },
});

const dovStyles = StyleSheet.create({
  container: { borderRadius: 10, overflow: 'hidden' },
  headerRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 8, paddingVertical: 6,
    backgroundColor: CLASSIC.navyBorder,
    borderRadius: 8, marginBottom: 4,
  },
  headerCell: { fontSize: 10, fontWeight: '700', color: CLASSIC.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  row: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 7, paddingHorizontal: 4,
    borderBottomWidth: 1, borderBottomColor: `${CLASSIC.navyBorder}80`,
    gap: 6,
  },
  rowBusiest: { backgroundColor: `${CLASSIC.amber}0D` },
  dayNumBox: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dayNum: { fontSize: 12, fontWeight: '800' },
  midCol: { flex: 1 },
  dateStr: { fontSize: 12, fontWeight: '500', marginBottom: 4 },
  barBg: { height: 4, backgroundColor: CLASSIC.navyBorder, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  amtCol: { width: 80, alignItems: 'flex-end' },
  amt: { fontSize: 12, fontWeight: '700' },
  pct: { fontSize: 10, color: CLASSIC.muted },
  restLabel: { fontSize: 11, color: CLASSIC.muted, fontStyle: 'italic' },
  runCol: { width: 52, alignItems: 'flex-end' },
  running: { fontSize: 10, color: CLASSIC.muted },
});

// ── Day-by-Day Timeline ──────────────────────────────────────────────────────
function DayTimeline({ trip, expenses, onAddExpense, onEditExpense }) {
  const { expByDate, dateRange, total } = useMemo(() => {
    const map = {};
    expenses.forEach(e => {
      const d = e.date || 'unknown';
      if (!map[d]) map[d] = [];
      map[d].push(e);
    });

    let range;
    if (trip.startDate && trip.endDate) {
      range = getDateRange(trip.startDate, trip.endDate);
    } else {
      // Fall back to expense dates
      const dates = Object.keys(map).filter(d => d !== 'unknown').sort();
      range = dates.length ? dates : [];
    }

    const total = expenses.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
    return { expByDate: map, dateRange: range, total };
  }, [trip, expenses]);

  const [collapsed, setCollapsed] = useState({});
  let running = 0;

  if (!dateRange.length && !expenses.length) {
    return (
      <View style={tlStyles.empty}>
        <MaterialIcons name="event-note" size={40} color={CLASSIC.muted} />
        <Text style={tlStyles.emptyText}>No days to show yet</Text>
        <Text style={tlStyles.emptyHint}>Set trip dates or add expenses to see the timeline</Text>
      </View>
    );
  }

  return (
    <View>
      {/* Running total header */}
      <View style={tlStyles.totalHeader}>
        <Text style={tlStyles.totalLabel}>Trip Total</Text>
        <Text style={tlStyles.totalAmt}>{formatCurrency(total)}</Text>
      </View>

      {dateRange.map((date, idx) => {
        const items = expByDate[date] || [];
        const dayTotal = items.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
        running += dayTotal;
        const isLast = idx === dateRange.length - 1;
        const isCollapsed = collapsed[date];
        const hasExp = items.length > 0;
        const d = new Date(date + 'T00:00:00');
        const dateLabel = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

        return (
          <View key={date} style={tlStyles.dayBlock}>
            {/* Timeline spine */}
            <View style={tlStyles.spine}>
              <View style={[tlStyles.dot, { backgroundColor: hasExp ? CLASSIC.gold : CLASSIC.navyBorder }]} />
              {!isLast && <View style={tlStyles.line} />}
            </View>

            {/* Day content */}
            <View style={tlStyles.dayContent}>
              {/* Day header */}
              <TouchableOpacity
                style={tlStyles.dayHeader}
                onPress={() => hasExp && setCollapsed(c => ({ ...c, [date]: !c[date] }))}
                activeOpacity={hasExp ? 0.7 : 1}
              >
                <View style={tlStyles.dayLeft}>
                  <Text style={[tlStyles.dayNum, { color: hasExp ? CLASSIC.gold : CLASSIC.muted }]}>
                    Day {idx + 1}
                  </Text>
                  <Text style={tlStyles.dateStr}>{dateLabel}</Text>
                </View>
                <View style={tlStyles.dayRight}>
                  {hasExp ? (
                    <>
                      <Text style={tlStyles.dayTotal}>-{formatCurrency(dayTotal)}</Text>
                      <Text style={tlStyles.runningTotal}>Σ {formatCurrency(running)}</Text>
                    </>
                  ) : (
                    <Text style={tlStyles.restDay}>Rest day</Text>
                  )}
                  {hasExp && (
                    <MaterialIcons
                      name={isCollapsed ? 'keyboard-arrow-down' : 'keyboard-arrow-up'}
                      size={16} color={CLASSIC.muted}
                    />
                  )}
                </View>
              </TouchableOpacity>

              {/* Expense items */}
              {hasExp && !isCollapsed && (
                <View style={tlStyles.expList}>
                  {items.map(item => {
                    const cat = getCat(item.category);
                    return (
                      <TouchableOpacity
                        key={item.id}
                        style={tlStyles.expRow}
                        onPress={() => onEditExpense(item)}
                        activeOpacity={0.75}
                      >
                        <View style={[tlStyles.expIcon, { backgroundColor: `${cat.color}22` }]}>
                          <MaterialIcons name={cat.icon} size={16} color={cat.color} />
                        </View>
                        <View style={tlStyles.expInfo}>
                          <Text style={tlStyles.expNote} numberOfLines={1}>{item.note || cat.label}</Text>
                          <Text style={tlStyles.expCat}>{cat.label}</Text>
                        </View>
                        <Text style={[tlStyles.expAmt, { color: CLASSIC.red }]}>
                          -{formatCurrency(item.amount)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {/* Add expense to this day */}
                  <TouchableOpacity style={tlStyles.addDayBtn} onPress={() => onAddExpense(date)}>
                    <MaterialIcons name="add" size={14} color={CLASSIC.gold} />
                    <Text style={tlStyles.addDayText}>Add to Day {idx + 1}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Rest day add button */}
              {!hasExp && (
                <TouchableOpacity style={tlStyles.restAddBtn} onPress={() => onAddExpense(date)}>
                  <MaterialIcons name="add-circle-outline" size={15} color={CLASSIC.muted} />
                  <Text style={tlStyles.restAddText}>Add expense</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })}

      {/* Expenses not in date range */}
      {expByDate['unknown'] && (
        <View style={tlStyles.dayBlock}>
          <View style={tlStyles.spine}>
            <View style={[tlStyles.dot, { backgroundColor: CLASSIC.amber }]} />
          </View>
          <View style={tlStyles.dayContent}>
            <View style={tlStyles.dayHeader}>
              <Text style={[tlStyles.dayNum, { color: CLASSIC.amber }]}>Other</Text>
            </View>
            <View style={tlStyles.expList}>
              {expByDate['unknown'].map(item => {
                const cat = getCat(item.category);
                return (
                  <TouchableOpacity key={item.id} style={tlStyles.expRow} onPress={() => onEditExpense(item)}>
                    <View style={[tlStyles.expIcon, { backgroundColor: `${cat.color}22` }]}>
                      <MaterialIcons name={cat.icon} size={16} color={cat.color} />
                    </View>
                    <View style={tlStyles.expInfo}>
                      <Text style={tlStyles.expNote} numberOfLines={1}>{item.note || cat.label}</Text>
                    </View>
                    <Text style={[tlStyles.expAmt, { color: CLASSIC.red }]}>-{formatCurrency(item.amount)}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const tlStyles = StyleSheet.create({
  empty: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 15, fontWeight: '700', color: CLASSIC.muted, marginTop: 12 },
  emptyHint: { fontSize: 12, color: CLASSIC.muted, textAlign: 'center', marginTop: 6, lineHeight: 18 },
  totalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 4, marginBottom: 8,
    borderBottomWidth: 1, borderBottomColor: CLASSIC.navyBorder,
  },
  totalLabel: { fontSize: 12, color: CLASSIC.muted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  totalAmt: { fontSize: 16, fontWeight: '800', color: CLASSIC.gold },
  dayBlock: { flexDirection: 'row', marginBottom: 4 },
  spine: { width: 28, alignItems: 'center', paddingTop: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, marginBottom: 0 },
  line: { width: 2, flex: 1, backgroundColor: CLASSIC.navyBorder, marginTop: 4 },
  dayContent: { flex: 1, paddingBottom: 12 },
  dayHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 6, paddingRight: 4 },
  dayLeft: {},
  dayNum: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  dateStr: { fontSize: 11, color: CLASSIC.muted, marginTop: 1 },
  dayRight: { alignItems: 'flex-end' },
  dayTotal: { fontSize: 14, fontWeight: '700', color: CLASSIC.red },
  runningTotal: { fontSize: 10, color: CLASSIC.muted, marginTop: 2 },
  restDay: { fontSize: 11, color: CLASSIC.muted, fontStyle: 'italic' },
  expList: { backgroundColor: CLASSIC.navy, borderRadius: 10, padding: 8, gap: 2, marginRight: 4 },
  expRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 4 },
  expIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  expInfo: { flex: 1 },
  expNote: { fontSize: 13, fontWeight: '600', color: CLASSIC.cream },
  expCat: { fontSize: 11, color: CLASSIC.muted },
  expAmt: { fontSize: 13, fontWeight: '700' },
  addDayBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 4,
    marginTop: 2, borderTopWidth: 1, borderTopColor: CLASSIC.navyBorder,
  },
  addDayText: { fontSize: 12, color: CLASSIC.gold, fontWeight: '600' },
  restAddBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingLeft: 4 },
  restAddText: { fontSize: 12, color: CLASSIC.muted },
});

// ── Main Screen ──────────────────────────────────────────────────────────────
export default function TripDetailScreen({ route, navigation }) {
  const { colors } = useTheme();
  const [expenses, setExpenses] = useState([]);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'days' | 'category' | 'expenses'
  const [showAdd, setShowAdd] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('food');
  const [date, setDate] = useState(getTodayString());
  const [saving, setSaving] = useState(false);

  const sheetAnim = useRef(new Animated.Value(0)).current;
  const { trip } = route.params;

  const openSheet = useCallback((item = null, presetDate = null) => {
    setEditItem(typeof item === 'object' && item?.id ? item : null);
    const isEdit = typeof item === 'object' && item?.id;
    setAmount(isEdit ? String(item.amount) : '');
    setNote(isEdit ? (item.note || '') : '');
    setCategory(isEdit ? (item.category || 'food') : 'food');
    setDate(isEdit ? (item.date || getTodayString()) : (presetDate || getTodayString()));
    setShowAdd(true);
    Animated.spring(sheetAnim, { toValue: 1, tension: 65, friction: 11, useNativeDriver: true }).start();
  }, [sheetAnim]);

  const closeSheet = useCallback(() => {
    Animated.timing(sheetAnim, { toValue: 0, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setShowAdd(false));
  }, [sheetAnim]);

  const loadExpenses = useCallback(async () => {
    const data = await getTripExpenses(trip.id);
    setExpenses(data || []);
  }, [trip.id]);

  useFocusEffect(useCallback(() => { loadExpenses(); }, [loadExpenses]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadExpenses();
    setRefreshing(false);
  }, [loadExpenses]);

  const total = useMemo(
    () => expenses.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0),
    [expenses]
  );

  const budget = parseFloat(trip.budget) || 0;
  const pct = budget > 0 ? Math.min(total / budget, 1) : 0;
  const donutColor = pct > 0.9 ? CLASSIC.red : pct > 0.75 ? CLASSIC.amber : CLASSIC.green;
  const tripDays = getTripDays(trip);
  const activeDays = useMemo(() => {
    const s = new Set(expenses.map(e => e.date).filter(Boolean));
    return s.size;
  }, [expenses]);

  const handleSave = useCallback(async () => {
    const amt = parseFloat(amount);
    if (!amt || amt <= 0) { Alert.alert('Enter amount', 'Please enter a valid amount.'); return; }
    setSaving(true);
    try {
      await saveTripExpense({
        ...(editItem || {}),
        tripId: trip.id, amount: amt,
        note: note.trim(), category, date,
      });
      await loadExpenses();
      closeSheet();
    } finally { setSaving(false); }
  }, [amount, note, category, date, editItem, trip.id, loadExpenses, closeSheet]);

  const handleDelete = useCallback((item) => {
    Alert.alert('Delete Expense', 'Remove this expense?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        await deleteTripExpense(item.id);
        setExpenses(prev => prev.filter(e => e.id !== item.id));
      }},
    ]);
  }, []);

  const handleDeleteTrip = useCallback(() => {
    Alert.alert('Delete Trip', `Delete "${trip.name}" and all ${expenses.length} expenses?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await deleteTrip(trip.id); navigation.goBack(); }},
    ]);
  }, [trip, expenses.length, navigation]);

  const grouped = useMemo(() => {
    const byDate = {};
    expenses.forEach(e => {
      const d = e.date || 'unknown';
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(e);
    });
    return Object.entries(byDate).sort((a, b) => b[0].localeCompare(a[0]));
  }, [expenses]);

  const sheetTranslate = sheetAnim.interpolate({ inputRange: [0, 1], outputRange: [700, 0] });

  const renderExpenseRow = useCallback((item) => (
    <SwipeableRow key={item.id} onDelete={() => handleDelete(item)} colors={{ danger: CLASSIC.red }}>
      <TouchableOpacity style={styles.row} onPress={() => openSheet(item)} activeOpacity={0.8}>
        <View style={[styles.catIcon, { backgroundColor: `${getCat(item.category).color}22` }]}>
          <MaterialIcons name={getCat(item.category).icon} size={20} color={getCat(item.category).color} />
        </View>
        <View style={styles.rowInfo}>
          <Text style={styles.rowNote} numberOfLines={1}>{item.note || getCat(item.category).label}</Text>
          <Text style={styles.rowMeta}>{getCat(item.category).label}</Text>
        </View>
        <Text style={[styles.rowAmount, { color: CLASSIC.red }]}>-{formatCurrency(item.amount)}</Text>
      </TouchableOpacity>
    </SwipeableRow>
  ), [handleDelete, openSheet]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={CLASSIC.navy} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={22} color={CLASSIC.cream} />
        </TouchableOpacity>
        <View style={styles.headerMid}>
          <Text style={styles.headerTitle} numberOfLines={1}>{trip.name}</Text>
          {trip.destination ? (
            <View style={styles.destRow}>
              <MaterialIcons name="place" size={12} color={CLASSIC.gold} />
              <Text style={styles.destText}>{trip.destination}</Text>
            </View>
          ) : null}
        </View>
        <TouchableOpacity onPress={handleDeleteTrip}>
          <MaterialIcons name="delete-outline" size={22} color={CLASSIC.red} />
        </TouchableOpacity>
      </View>

      {/* Tab bar */}
      <View style={styles.tabBar}>
        {[
          { id: 'overview',  label: 'Overview' },
          { id: 'days',      label: `Days${tripDays ? ` (${tripDays})` : ''}` },
          { id: 'expenses',  label: `All (${expenses.length})` },
        ].map(tab => (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tab, activeTab === tab.id && styles.tabActive]}
            onPress={() => setActiveTab(tab.id)}
          >
            <Text style={[styles.tabText, activeTab === tab.id && styles.tabTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {activeTab === 'overview' ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.overviewContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={CLASSIC.gold} />}
        >
          {/* Budget Ring + Summary */}
          <View style={styles.profileCard}>
            <View style={styles.profileTop}>
              {budget > 0 ? (
                <DonutChart spent={total} budget={budget} color={donutColor} />
              ) : (
                <View style={styles.noBudgetCircle}>
                  <MaterialIcons name="flight-takeoff" size={36} color={CLASSIC.gold} />
                </View>
              )}

              <View style={styles.profileRight}>
                <Text style={styles.profileLabel}>Total Spent</Text>
                <Text style={[styles.profileAmount, { color: donutColor }]}>
                  {formatCurrency(total)}
                </Text>
                {budget > 0 && (
                  <>
                    <Text style={styles.profileSubLabel}>Budget</Text>
                    <Text style={styles.profileBudget}>{formatCurrency(budget)}</Text>
                    <View style={[styles.budgetBadge, { backgroundColor: pct > 0.9 ? `${CLASSIC.red}22` : `${CLASSIC.green}22` }]}>
                      <Text style={[styles.budgetBadgeText, { color: pct > 0.9 ? CLASSIC.red : CLASSIC.green }]}>
                        {pct > 1 ? `Over by ${formatCurrency(total - budget)}` : `${formatCurrency(budget - total)} left`}
                      </Text>
                    </View>
                  </>
                )}
                {(trip.startDate || trip.endDate) && (
                  <View style={styles.dateBadge}>
                    <MaterialIcons name="date-range" size={11} color={CLASSIC.gold} />
                    <Text style={styles.dateBadgeText}>
                      {formatDateDisplay(trip.startDate)}{trip.endDate ? ` – ${formatDateDisplay(trip.endDate)}` : ''}
                    </Text>
                  </View>
                )}
                {tripDays && (
                  <View style={[styles.dateBadge, { marginTop: 4 }]}>
                    <MaterialIcons name="today" size={11} color={CLASSIC.amber} />
                    <Text style={[styles.dateBadgeText, { color: CLASSIC.amber }]}>
                      {tripDays} {tripDays === 1 ? 'day' : 'days'} · {activeDays} active
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          {/* ── Day by Day Overview ── */}
          {expenses.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <MaterialIcons name="event" size={16} color={CLASSIC.gold} />
                <Text style={styles.sectionTitle}>Day by Day</Text>
                <TouchableOpacity onPress={() => setActiveTab('days')} style={styles.seeAllBtn}>
                  <Text style={styles.seeAllText}>Full timeline →</Text>
                </TouchableOpacity>
              </View>
              <DayOverview
                trip={trip}
                expenses={expenses}
                total={total}
                onDayPress={(date) => setActiveTab('days')}
              />
            </View>
          )}

          {/* ── Whole Trip — Category Breakdown ── */}
          {expenses.length > 0 && (
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <MaterialIcons name="pie-chart" size={16} color={CLASSIC.gold} />
                <Text style={styles.sectionTitle}>Whole Trip · By Category</Text>
              </View>
              <CategoryChart expenses={expenses} />
            </View>
          )}

          {/* ── Whole Trip Stats ── */}
          <View style={styles.sectionHeader} >
            <MaterialIcons name="summarize" size={16} color={CLASSIC.gold} />
            <Text style={styles.sectionTitle}>Whole Trip · Summary</Text>
          </View>
          <View style={styles.statsRow}>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>{expenses.length}</Text>
              <Text style={styles.statLabel}>Transactions</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>
                {tripDays ? formatCurrency(total / tripDays) : (activeDays > 0 ? formatCurrency(total / activeDays) : '₹0')}
              </Text>
              <Text style={styles.statLabel}>Avg / Day</Text>
            </View>
            <View style={styles.statCard}>
              <Text style={styles.statValue}>
                {expenses.length > 0
                  ? formatCurrency(Math.max(...expenses.map(e => parseFloat(e.amount) || 0)))
                  : '₹0'}
              </Text>
              <Text style={styles.statLabel}>Largest</Text>
            </View>
          </View>

          <View style={{ height: 100 }} />
        </ScrollView>

      ) : activeTab === 'days' ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.daysContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={CLASSIC.gold} />}
        >
          <DayTimeline
            trip={trip}
            expenses={expenses}
            onAddExpense={(date) => { openSheet(null, date); }}
            onEditExpense={(item) => openSheet(item)}
          />
          <View style={{ height: 100 }} />
        </ScrollView>
      ) : (
        <FlatList
          data={grouped}
          keyExtractor={([d]) => d}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={CLASSIC.gold} />}
          renderItem={({ item: [date, items] }) => (
            <View>
              <View style={styles.dayHeader}>
                <Text style={styles.dayLabel}>{formatDateDisplay(date)}</Text>
                <Text style={[styles.dayTotal, { color: CLASSIC.red }]}>
                  -{formatCurrency(items.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0))}
                </Text>
              </View>
              {items.map(renderExpenseRow)}
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <MaterialIcons name="luggage" size={52} color={CLASSIC.muted} />
              <Text style={styles.emptyTitle}>No expenses yet</Text>
              <Text style={styles.emptyHint}>Tap + to add your first trip expense</Text>
            </View>
          }
        />
      )}

      {/* FAB */}
      <TouchableOpacity style={styles.fab} onPress={() => { setActiveTab('days'); openSheet(); }}>
        <MaterialIcons name="add" size={28} color={CLASSIC.navy} />
      </TouchableOpacity>

      {/* Add/Edit Sheet */}
      {showAdd && (
        <Modal transparent visible animationType="none" onRequestClose={closeSheet}>
          <TouchableOpacity style={styles.sheetOverlay} activeOpacity={1} onPress={closeSheet} />
          <Animated.View style={[styles.sheet, { transform: [{ translateY: sheetTranslate }] }]}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>{editItem ? 'Edit Expense' : 'Add Trip Expense'}</Text>
                <TouchableOpacity onPress={closeSheet}>
                  <MaterialIcons name="close" size={22} color={CLASSIC.muted} />
                </TouchableOpacity>
              </View>

              <View style={styles.amountBox}>
                <Text style={styles.rupee}>₹</Text>
                <TextInput
                  style={styles.amountInput}
                  value={amount} onChangeText={setAmount}
                  placeholder="0" placeholderTextColor={CLASSIC.muted}
                  keyboardType="decimal-pad" autoFocus={!editItem}
                />
              </View>

              <TextInput
                style={styles.noteInput}
                value={note} onChangeText={setNote}
                placeholder="Note (optional)" placeholderTextColor={CLASSIC.muted}
              />

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
                {QUICK_CATS.map(cat => {
                  const active = category === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.catChip, active && { backgroundColor: `${cat.color}33`, borderColor: cat.color }]}
                      onPress={() => setCategory(cat.id)}
                    >
                      <MaterialIcons name={cat.icon} size={16} color={active ? cat.color : CLASSIC.muted} />
                      <Text style={[styles.catLabel, active && { color: cat.color }]}>{cat.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.dateRow}>
                <CalendarPicker label="Date" value={date} onChange={setDate} />
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, { opacity: amount.trim() ? 1 : 0.5 }]}
                onPress={handleSave} disabled={saving || !amount.trim()}
              >
                <Text style={styles.saveBtnText}>{saving ? 'Saving…' : editItem ? 'Update' : 'Add Expense'}</Text>
              </TouchableOpacity>

              {editItem && (
                <TouchableOpacity style={styles.deleteExpBtn} onPress={() => { closeSheet(); handleDelete(editItem); }}>
                  <MaterialIcons name="delete-outline" size={18} color={CLASSIC.red} />
                  <Text style={[styles.deleteExpText, { color: CLASSIC.red }]}>Delete Expense</Text>
                </TouchableOpacity>
              )}
              <View style={{ height: 24 }} />
            </KeyboardAvoidingView>
          </Animated.View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: CLASSIC.navy },

  // Header
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, gap: 10,
  },
  backBtn: { padding: 2 },
  headerMid: { flex: 1 },
  headerTitle: { fontSize: 20, fontWeight: '800', color: CLASSIC.cream },
  destRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  destText: { fontSize: 12, color: CLASSIC.muted },

  // Tabs
  tabBar: {
    flexDirection: 'row', marginHorizontal: 16, marginBottom: 12,
    backgroundColor: CLASSIC.navyCard, borderRadius: 12,
    borderWidth: 1, borderColor: CLASSIC.navyBorder, padding: 4,
  },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabActive: { backgroundColor: CLASSIC.gold },
  tabText: { fontSize: 13, fontWeight: '600', color: CLASSIC.muted },
  tabTextActive: { color: CLASSIC.navy, fontWeight: '700' },

  // Overview
  overviewContent: { paddingHorizontal: 16, paddingBottom: 20 },
  daysContent: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },

  profileCard: {
    backgroundColor: CLASSIC.navyCard, borderRadius: 18,
    padding: 18, marginBottom: 14,
    borderWidth: 1, borderColor: CLASSIC.navyBorder,
  },
  profileTop: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  noBudgetCircle: {
    width: 152, height: 152, borderRadius: 76,
    borderWidth: 2, borderColor: CLASSIC.navyBorder,
    alignItems: 'center', justifyContent: 'center',
  },
  profileRight: { flex: 1 },
  profileLabel: { fontSize: 11, color: CLASSIC.muted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 },
  profileAmount: { fontSize: 28, fontWeight: '900', marginBottom: 10 },
  profileSubLabel: { fontSize: 10, color: CLASSIC.muted, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 },
  profileBudget: { fontSize: 16, fontWeight: '700', color: CLASSIC.cream, marginBottom: 8 },
  budgetBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, alignSelf: 'flex-start', marginBottom: 8 },
  budgetBadgeText: { fontSize: 11, fontWeight: '700' },
  dateBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  dateBadgeText: { fontSize: 11, color: CLASSIC.gold },

  sectionCard: {
    backgroundColor: CLASSIC.navyCard, borderRadius: 16,
    padding: 16, marginBottom: 14,
    borderWidth: 1, borderColor: CLASSIC.navyBorder,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  sectionTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: CLASSIC.cream },
  seeAllBtn: { paddingHorizontal: 6 },
  seeAllText: { fontSize: 12, color: CLASSIC.gold, fontWeight: '600' },

  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  statCard: {
    flex: 1, backgroundColor: CLASSIC.navyCard, borderRadius: 14,
    padding: 14, alignItems: 'center',
    borderWidth: 1, borderColor: CLASSIC.navyBorder,
  },
  statValue: { fontSize: 15, fontWeight: '800', color: CLASSIC.gold, marginBottom: 4 },
  statLabel: { fontSize: 11, color: CLASSIC.muted, textAlign: 'center' },

  // Expense list
  listContent: { paddingHorizontal: 16, paddingBottom: 100 },
  dayHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 6, marginTop: 8, marginBottom: 4,
    borderBottomWidth: 1, borderBottomColor: CLASSIC.navyBorder,
  },
  dayLabel: { fontSize: 12, fontWeight: '700', color: CLASSIC.gold, textTransform: 'uppercase', letterSpacing: 0.5 },
  dayTotal: { fontSize: 13, fontWeight: '700' },
  row: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: CLASSIC.navyCard, borderRadius: 12, padding: 12,
    borderWidth: 1, borderColor: CLASSIC.navyBorder, gap: 12,
  },
  catIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowInfo: { flex: 1 },
  rowNote: { fontSize: 14, fontWeight: '600', color: CLASSIC.cream },
  rowMeta: { fontSize: 12, color: CLASSIC.muted, marginTop: 2 },
  rowAmount: { fontSize: 15, fontWeight: '700' },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 40 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: CLASSIC.muted, marginTop: 16 },
  emptyHint: { fontSize: 13, color: CLASSIC.muted, textAlign: 'center', marginTop: 8, lineHeight: 20 },

  // FAB
  fab: {
    position: 'absolute', right: 20, bottom: 24,
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: CLASSIC.gold, alignItems: 'center', justifyContent: 'center',
    elevation: 8, shadowColor: CLASSIC.gold, shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4, shadowRadius: 8,
  },

  // Sheet
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)' },
  sheet: {
    backgroundColor: CLASSIC.navyCard, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    borderWidth: 1, borderColor: CLASSIC.navyBorder, paddingHorizontal: 20, paddingTop: 8,
  },
  sheetHandle: { width: 40, height: 4, backgroundColor: CLASSIC.navyBorder, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: CLASSIC.cream },
  amountBox: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: CLASSIC.navy, borderRadius: 14,
    borderWidth: 1, borderColor: CLASSIC.navyBorder, padding: 14, marginBottom: 12,
  },
  rupee: { fontSize: 26, fontWeight: '700', color: CLASSIC.muted, marginRight: 8 },
  amountInput: { flex: 1, fontSize: 34, fontWeight: '800', color: CLASSIC.cream },
  noteInput: {
    backgroundColor: CLASSIC.navy, borderRadius: 12, borderWidth: 1,
    borderColor: CLASSIC.navyBorder, color: CLASSIC.cream,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginBottom: 12,
  },
  catScroll: { marginBottom: 12 },
  catChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20,
    backgroundColor: CLASSIC.navy, borderWidth: 1,
    borderColor: CLASSIC.navyBorder, marginRight: 8,
  },
  catLabel: { fontSize: 13, color: CLASSIC.muted, fontWeight: '500' },
  dateRow: { marginBottom: 16 },
  saveBtn: {
    backgroundColor: CLASSIC.gold, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', marginBottom: 8,
  },
  saveBtnText: { color: CLASSIC.navy, fontSize: 16, fontWeight: '800' },
  deleteExpBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  deleteExpText: { fontSize: 14, fontWeight: '600' },
});

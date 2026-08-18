import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useTheme } from '../context/ThemeContext';
import CalendarPicker from './CalendarPicker';
import ScrollEdgeFade from './ScrollEdgeFade';

const TABS = [
  { key: 'week',       label: 'This Week' },
  { key: 'month',      label: 'This Month' },
  { key: 'lastMonth',  label: 'Last Month' },
  { key: 'year',       label: 'This Year' },
  { key: 'all',        label: 'All Time' },
  { key: 'custom',     label: 'Custom' },
];

function toStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getRangeForKey(key) {
  const now = new Date();
  const today = toStr(now);

  switch (key) {
    case 'week': {
      const dow = now.getDay();
      const start = new Date(now);
      start.setDate(now.getDate() - dow);
      return { startDate: toStr(start), endDate: today };
    }
    case 'month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: toStr(start), endDate: today };
    }
    case 'lastMonth': {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return { startDate: toStr(start), endDate: toStr(end) };
    }
    case 'year': {
      const start = new Date(now.getFullYear(), 0, 1);
      return { startDate: toStr(start), endDate: today };
    }
    case 'all':
    default:
      return { startDate: null, endDate: null };
  }
}

export default function TimeFilterBar({ onRangeChange }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [activeKey, setActiveKey] = useState('month');
  const today = toStr(new Date());

  // Custom range state
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return toStr(d);
  });
  const [customEnd, setCustomEnd] = useState(today);

  // Fire the default range on mount — otherwise the parent's startDate/endDate
  // stay empty until the user taps a tab, even though "This Month" shows as active.
  useEffect(() => {
    const range = getRangeForKey(activeKey);
    onRangeChange(range.startDate, range.endDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTab = useCallback(
    (key) => {
      setActiveKey(key);
      if (key !== 'custom') {
        const range = getRangeForKey(key);
        onRangeChange(range.startDate, range.endDate);
      } else {
        onRangeChange(customStart, customEnd);
      }
    },
    [onRangeChange, customStart, customEnd]
  );

  const handleCustomStartChange = useCallback(
    (val) => {
      setCustomStart(val);
      onRangeChange(val, customEnd);
    },
    [customEnd, onRangeChange]
  );

  const handleCustomEndChange = useCallback(
    (val) => {
      setCustomEnd(val);
      onRangeChange(customStart, val);
    },
    [customStart, onRangeChange]
  );

  return (
    <View>
      <View style={styles.tabsWrap}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsContainer}
        >
          {TABS.map((tab) => {
            const active = activeKey === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tab, active && styles.tabActive]}
                onPress={() => handleTab(tab.key)}
                activeOpacity={0.75}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <ScrollEdgeFade color={colors.background} />
      </View>

      {activeKey === 'custom' && (
        <View style={styles.customRow}>
          <View style={styles.customField}>
            <CalendarPicker
              label="From"
              value={customStart}
              onChange={handleCustomStartChange}
              maxDate={customEnd}
            />
          </View>
          <View style={styles.customSeparator}>
            <Text style={styles.customSeparatorText}>→</Text>
          </View>
          <View style={styles.customField}>
            <CalendarPicker
              label="To"
              value={customEnd}
              onChange={handleCustomEndChange}
              maxDate={today}
            />
          </View>
        </View>
      )}
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    tabsWrap: {
      position: 'relative',
    },
    tabsContainer: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      gap: 8,
      flexDirection: 'row',
    },
    tab: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    tabActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    tabText: {
      fontSize: 13,
      color: colors.textSecondary,
      fontWeight: '500',
    },
    tabTextActive: {
      color: colors.white,
      fontWeight: '700',
    },
    customRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 8,
      gap: 8,
    },
    customField: {
      flex: 1,
    },
    customSeparator: {
      paddingTop: 18, // align with field (below label)
    },
    customSeparatorText: {
      color: colors.textSecondary,
      fontSize: 16,
    },
  });
}

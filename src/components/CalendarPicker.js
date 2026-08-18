import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  ScrollView,
  Pressable,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseDateStr(str) {
  if (!str) return new Date();
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysInMonth(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

function getFirstDayOfWeek(year, month) {
  return new Date(year, month, 1).getDay();
}

export default function CalendarPicker({ value, onChange, maxDate, label }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [open, setOpen] = useState(false);

  const selected = useMemo(() => (value ? parseDateStr(value) : new Date()), [value]);
  const [viewYear, setViewYear] = useState(selected.getFullYear());
  const [viewMonth, setViewMonth] = useState(selected.getMonth());

  const maxDateObj = useMemo(() => (maxDate ? parseDateStr(maxDate) : null), [maxDate]);

  const daysInMonth = getDaysInMonth(viewYear, viewMonth);
  const firstDow = getFirstDayOfWeek(viewYear, viewMonth);

  const handleOpen = useCallback(() => {
    setViewYear(selected.getFullYear());
    setViewMonth(selected.getMonth());
    setOpen(true);
  }, [selected]);

  const handleClose = useCallback(() => setOpen(false), []);

  const handlePrevMonth = useCallback(() => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }, [viewMonth]);

  const handleNextMonth = useCallback(() => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }, [viewMonth]);

  const handleSelectDay = useCallback(
    (day) => {
      const d = new Date(viewYear, viewMonth, day);
      if (maxDateObj && d > maxDateObj) return;
      onChange(toDateStr(d));
      setOpen(false);
    },
    [viewYear, viewMonth, maxDateObj, onChange]
  );

  const isSelected = useCallback(
    (day) => {
      return (
        selected.getFullYear() === viewYear &&
        selected.getMonth() === viewMonth &&
        selected.getDate() === day
      );
    },
    [selected, viewYear, viewMonth]
  );

  const isDisabled = useCallback(
    (day) => {
      if (!maxDateObj) return false;
      const d = new Date(viewYear, viewMonth, day);
      return d > maxDateObj;
    },
    [maxDateObj, viewYear, viewMonth]
  );

  // Build calendar grid
  const cells = useMemo(() => {
    const arr = [];
    for (let i = 0; i < firstDow; i++) arr.push(null);
    for (let d = 1; d <= daysInMonth; d++) arr.push(d);
    return arr;
  }, [firstDow, daysInMonth]);

  const displayValue = value ? value.split('-').reverse().join('/') : 'Select date';

  return (
    <>
      <TouchableOpacity style={styles.trigger} onPress={handleOpen} activeOpacity={0.7}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        <View style={styles.triggerInner}>
          <MaterialIcons name="calendar-today" size={16} color={colors.primary} />
          <Text style={styles.triggerText}>{displayValue}</Text>
          <MaterialIcons name="arrow-drop-down" size={20} color={colors.textSecondary} />
        </View>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={handleClose}>
        <Pressable style={styles.overlay} onPress={handleClose}>
          <Pressable style={styles.modal} onPress={() => {}}>
            {/* Header */}
            <View style={styles.header}>
              <TouchableOpacity onPress={handlePrevMonth} style={styles.navBtn}>
                <MaterialIcons name="chevron-left" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.monthTitle}>
                {MONTH_NAMES[viewMonth]} {viewYear}
              </Text>
              <TouchableOpacity onPress={handleNextMonth} style={styles.navBtn}>
                <MaterialIcons name="chevron-right" size={24} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {/* Day names */}
            <View style={styles.dayNamesRow}>
              {DAY_NAMES.map((d) => (
                <Text key={d} style={styles.dayName}>
                  {d}
                </Text>
              ))}
            </View>

            {/* Grid */}
            <View style={styles.grid}>
              {cells.map((day, idx) => {
                if (!day) return <View key={`empty-${idx}`} style={styles.cell} />;
                const selected_ = isSelected(day);
                const disabled = isDisabled(day);
                return (
                  <TouchableOpacity
                    key={`day-${day}`}
                    style={[
                      styles.cell,
                      selected_ && styles.cellSelected,
                      disabled && styles.cellDisabled,
                    ]}
                    onPress={() => handleSelectDay(day)}
                    disabled={disabled}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        selected_ && styles.dayTextSelected,
                        disabled && styles.dayTextDisabled,
                      ]}
                    >
                      {day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Cancel */}
            <TouchableOpacity style={styles.cancelBtn} onPress={handleClose}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    trigger: {
      marginBottom: 4,
    },
    label: {
      fontSize: 12,
      color: colors.textSecondary,
      marginBottom: 4,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    triggerInner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 10,
      gap: 8,
    },
    triggerText: {
      flex: 1,
      fontSize: 15,
      color: colors.textPrimary,
    },
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    modal: {
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 16,
      width: 320,
      borderWidth: 1,
      borderColor: colors.border,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    navBtn: {
      padding: 4,
    },
    monthTitle: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    dayNamesRow: {
      flexDirection: 'row',
      marginBottom: 4,
    },
    dayName: {
      width: `${100 / 7}%`,
      textAlign: 'center',
      fontSize: 11,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
    },
    cell: {
      width: `${100 / 7}%`,
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 20,
    },
    cellSelected: {
      backgroundColor: colors.primary,
    },
    cellDisabled: {
      opacity: 0.3,
    },
    dayText: {
      fontSize: 14,
      color: colors.textPrimary,
    },
    dayTextSelected: {
      color: colors.white,
      fontWeight: '700',
    },
    dayTextDisabled: {
      color: colors.textMuted,
    },
    cancelBtn: {
      marginTop: 12,
      alignItems: 'center',
      paddingVertical: 8,
    },
    cancelText: {
      fontSize: 14,
      color: colors.textSecondary,
    },
  });
}

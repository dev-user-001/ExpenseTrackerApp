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

const HOURS_12 = Array.from({ length: 12 }, (_, i) => i + 1); // 1..12
const MINUTES = Array.from({ length: 60 }, (_, i) => i); // 0..59

// value is stored as 24h "HH:mm"
function parseTimeStr(str) {
  if (!str) {
    const now = new Date();
    return { h24: now.getHours(), m: now.getMinutes() };
  }
  const [h, m] = str.split(':').map(Number);
  return { h24: h, m };
}

function to12h(h24) {
  const period = h24 >= 12 ? 'PM' : 'AM';
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return { h12, period };
}

function to24h(h12, period) {
  let h24 = h12 % 12;
  if (period === 'PM') h24 += 12;
  return h24;
}

function toTimeStr(h24, m) {
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTimeDisplay(timeStr) {
  if (!timeStr) return '';
  const { h24, m } = parseTimeStr(timeStr);
  const { h12, period } = to12h(h24);
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export default function TimePicker({ value, onChange, label }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [open, setOpen] = useState(false);

  const current = useMemo(() => parseTimeStr(value), [value]);
  const currentDisplay = useMemo(() => to12h(current.h24), [current]);

  const [pickH12, setPickH12] = useState(currentDisplay.h12);
  const [pickM, setPickM] = useState(current.m);
  const [pickPeriod, setPickPeriod] = useState(currentDisplay.period);

  const handleOpen = useCallback(() => {
    setPickH12(currentDisplay.h12);
    setPickM(current.m);
    setPickPeriod(currentDisplay.period);
    setOpen(true);
  }, [currentDisplay, current]);

  const handleClose = useCallback(() => setOpen(false), []);

  const handleConfirm = useCallback(() => {
    const h24 = to24h(pickH12, pickPeriod);
    onChange(toTimeStr(h24, pickM));
    setOpen(false);
  }, [pickH12, pickM, pickPeriod, onChange]);

  const displayValue = value ? formatTimeDisplay(value) : 'Select time';

  return (
    <>
      <TouchableOpacity style={styles.trigger} onPress={handleOpen} activeOpacity={0.7}>
        {label ? <Text style={styles.label}>{label}</Text> : null}
        <View style={styles.triggerInner}>
          <MaterialIcons name="access-time" size={16} color={colors.primary} />
          <Text style={styles.triggerText}>{displayValue}</Text>
          <MaterialIcons name="arrow-drop-down" size={20} color={colors.textSecondary} />
        </View>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={handleClose}>
        <Pressable style={styles.overlay} onPress={handleClose}>
          <Pressable style={styles.modal} onPress={() => {}}>
            <Text style={styles.title}>Select Time</Text>

            <View style={styles.columns}>
              {/* Hour */}
              <ScrollView style={styles.column} showsVerticalScrollIndicator={false}>
                {HOURS_12.map((h) => (
                  <TouchableOpacity
                    key={h}
                    style={[styles.cell, pickH12 === h && styles.cellSelected]}
                    onPress={() => setPickH12(h)}
                  >
                    <Text style={[styles.cellText, pickH12 === h && styles.cellTextSelected]}>
                      {String(h).padStart(2, '0')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.colon}>:</Text>

              {/* Minute */}
              <ScrollView style={styles.column} showsVerticalScrollIndicator={false}>
                {MINUTES.map((m) => (
                  <TouchableOpacity
                    key={m}
                    style={[styles.cell, pickM === m && styles.cellSelected]}
                    onPress={() => setPickM(m)}
                  >
                    <Text style={[styles.cellText, pickM === m && styles.cellTextSelected]}>
                      {String(m).padStart(2, '0')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* AM/PM */}
              <View style={styles.periodColumn}>
                {['AM', 'PM'].map((p) => (
                  <TouchableOpacity
                    key={p}
                    style={[styles.periodBtn, pickPeriod === p && styles.periodBtnSelected]}
                    onPress={() => setPickPeriod(p)}
                  >
                    <Text style={[styles.periodText, pickPeriod === p && styles.periodTextSelected]}>
                      {p}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.actions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={handleClose}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm}>
                <Text style={styles.confirmText}>Done</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    trigger: { marginBottom: 4 },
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
    triggerText: { flex: 1, fontSize: 15, color: colors.textPrimary },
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
      width: 280,
      borderWidth: 1,
      borderColor: colors.border,
    },
    title: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 12,
      textAlign: 'center',
    },
    columns: {
      flexDirection: 'row',
      height: 180,
      alignItems: 'center',
      gap: 4,
    },
    column: { flex: 1 },
    colon: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
    cell: {
      paddingVertical: 10,
      alignItems: 'center',
      borderRadius: 8,
      marginVertical: 1,
    },
    cellSelected: { backgroundColor: colors.primary },
    cellText: { fontSize: 15, color: colors.textSecondary },
    cellTextSelected: { color: colors.white, fontWeight: '700' },
    periodColumn: { gap: 8, marginLeft: 4 },
    periodBtn: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
    },
    periodBtnSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    periodText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    periodTextSelected: { color: colors.white },
    actions: { flexDirection: 'row', gap: 12, marginTop: 16 },
    cancelBtn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      backgroundColor: colors.surface,
    },
    cancelText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    confirmBtn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 10,
      alignItems: 'center',
      backgroundColor: colors.primary,
    },
    confirmText: { fontSize: 14, fontWeight: '700', color: colors.white },
  });
}

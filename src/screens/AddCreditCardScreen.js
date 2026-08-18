import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { saveCreditCard, deleteCreditCard } from '../utils/storage';
import { CARD_GRADIENTS, getTodayString } from '../theme';
import CalendarPicker from '../components/CalendarPicker';
import GradientButton from '../components/GradientButton';

const COLOR_OPTIONS = CARD_GRADIENTS.map(([start], idx) => ({ idx, color: start }));

export default function AddCreditCardScreen({ route, navigation }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const existingCard = route?.params?.card || null;
  const isEditing = !!existingCard;

  const [cardName, setCardName] = useState(existingCard?.cardName || '');
  const [bankName, setBankName] = useState(existingCard?.bankName || '');
  const [lastFour, setLastFour] = useState(existingCard?.lastFour || '');
  const [creditLimit, setCreditLimit] = useState(
    existingCard?.creditLimit ? String(existingCard.creditLimit) : ''
  );
  const [openingBalance, setOpeningBalance] = useState(
    existingCard?.openingBalance != null
      ? String(existingCard.openingBalance)
      : existingCard?.outstanding ? String(existingCard.outstanding) : ''
  );
  // Defaults to today for a brand-new card (there's no history before "now").
  // An existing card without one yet (pre-opening-balance data) also defaults
  // here rather than its original creation date — see getCreditCards().
  const [baselineDate, setBaselineDate] = useState(existingCard?.baselineDate || getTodayString());
  const [minDue, setMinDue] = useState(
    existingCard?.minDue ? String(existingCard.minDue) : ''
  );
  const [statementDay, setStatementDay] = useState(existingCard?.statementDay || 0);
  const [dueDay, setDueDay] = useState(existingCard?.dueDay || 0);
  const [colorIndex, setColorIndex] = useState(existingCard?.colorIndex || 0);
  const [saving, setSaving] = useState(false);

  const cardPreviewColor = CARD_GRADIENTS[colorIndex % CARD_GRADIENTS.length][0];

  const validate = useCallback(() => {
    if (!cardName.trim()) {
      Alert.alert('Validation', 'Card name is required.');
      return false;
    }
    if (!bankName.trim()) {
      Alert.alert('Validation', 'Bank name is required.');
      return false;
    }
    if (lastFour && !/^\d{4}$/.test(lastFour.trim())) {
      Alert.alert('Validation', 'Last four digits must be exactly 4 digits.');
      return false;
    }
    const limit = parseFloat(creditLimit);
    if (creditLimit && (isNaN(limit) || limit < 0)) {
      Alert.alert('Validation', 'Credit limit must be a valid positive number.');
      return false;
    }
    const ob = parseFloat(openingBalance);
    if (openingBalance && (isNaN(ob) || ob < 0)) {
      Alert.alert('Validation', 'Opening balance must be a valid positive number.');
      return false;
    }
    if (statementDay && (statementDay < 1 || statementDay > 28)) {
      Alert.alert('Validation', 'Statement day must be between 1 and 28.');
      return false;
    }
    if (dueDay && (dueDay < 1 || dueDay > 28)) {
      Alert.alert('Validation', 'Due day must be between 1 and 28.');
      return false;
    }
    return true;
  }, [cardName, bankName, lastFour, creditLimit, openingBalance, statementDay, dueDay]);

  const handleSave = useCallback(async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      // Drop the legacy `outstanding` key rather than carry it forward —
      // openingBalance + baselineDate fully replace it, and leaving the old
      // field lying around unused invites some future read site to trust it.
      const { outstanding: _legacyOutstanding, ...rest } = existingCard || {};
      const card = {
        ...rest,
        cardName: cardName.trim(),
        bankName: bankName.trim(),
        lastFour: lastFour.trim(),
        creditLimit: parseFloat(creditLimit) || 0,
        openingBalance: parseFloat(openingBalance) || 0,
        baselineDate: baselineDate || getTodayString(),
        minDue: parseFloat(minDue) || 0,
        statementDay: statementDay || 0,
        dueDay: dueDay || 0,
        colorIndex,
      };
      await saveCreditCard(card);
      navigation.goBack();
    } catch (err) {
      Alert.alert('Error', 'Failed to save card. Please try again.');
    } finally {
      setSaving(false);
    }
  }, [
    validate,
    existingCard,
    cardName,
    bankName,
    lastFour,
    creditLimit,
    openingBalance,
    baselineDate,
    minDue,
    statementDay,
    dueDay,
    colorIndex,
    navigation,
  ]);

  const handleDelete = useCallback(() => {
    Alert.alert(
      'Delete Card',
      `Are you sure you want to delete "${existingCard?.cardName}"? This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteCreditCard(existingCard.id);
              navigation.goBack();
            } catch {
              Alert.alert('Error', 'Failed to delete card.');
            }
          },
        },
      ]
    );
  }, [existingCard, navigation]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="arrow-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{isEditing ? 'Edit Card' : 'Add Card'}</Text>
        <GradientButton
          label={saving ? 'Saving…' : 'Save'}
          onPress={handleSave}
          loading={saving}
          fullWidth={false}
          compact
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Card Preview */}
        <View style={[styles.cardPreview, { backgroundColor: cardPreviewColor }]}>
          <View style={styles.cardPreviewTop}>
            <View>
              <Text style={styles.previewBank}>{bankName || 'Bank Name'}</Text>
              <Text style={styles.previewCardName}>{cardName || 'Card Name'}</Text>
            </View>
            <MaterialIcons name="credit-card" size={36} color="rgba(255,255,255,0.5)" />
          </View>
          <Text style={styles.previewLastFour}>
            •••• •••• •••• {lastFour || '****'}
          </Text>
        </View>

        {/* Color Picker */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Card Color</Text>
          <View style={styles.colorRow}>
            {COLOR_OPTIONS.map(({ idx, color }) => (
              <TouchableOpacity
                key={idx}
                style={[
                  styles.colorSwatch,
                  { backgroundColor: color },
                  colorIndex === idx && styles.colorSwatchSelected,
                ]}
                onPress={() => setColorIndex(idx)}
              >
                {colorIndex === idx && (
                  <MaterialIcons name="check" size={16} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Form Fields */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Card Details</Text>

          <View style={styles.fieldGroup}>
            <InputField
              label="Card Name *"
              value={cardName}
              onChangeText={setCardName}
              placeholder="e.g. HDFC Millennia"
              colors={colors}
            />
            <InputField
              label="Bank Name *"
              value={bankName}
              onChangeText={setBankName}
              placeholder="e.g. HDFC Bank"
              colors={colors}
            />
            <InputField
              label="Last 4 Digits"
              value={lastFour}
              onChangeText={(t) => setLastFour(t.replace(/\D/g, '').slice(0, 4))}
              placeholder="e.g. 4321"
              keyboardType="number-pad"
              maxLength={4}
              colors={colors}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Financials (₹)</Text>

          <View style={styles.fieldGroup}>
            <InputField
              label="Credit Limit"
              value={creditLimit}
              onChangeText={setCreditLimit}
              placeholder="e.g. 200000"
              keyboardType="decimal-pad"
              colors={colors}
            />
            <InputField
              label="Opening Balance"
              value={openingBalance}
              onChangeText={setOpeningBalance}
              placeholder="e.g. 15000"
              keyboardType="decimal-pad"
              colors={colors}
            />
            <Text style={styles.hint}>
              What you already owed on this card before tracking it here. Spends
              and bill payments you log from the date below onward adjust the
              balance automatically — no need to keep typing an updated figure.
            </Text>
            <View style={{ marginTop: 12, marginBottom: 4 }}>
              <CalendarPicker
                label="As Of"
                value={baselineDate}
                onChange={setBaselineDate}
                maxDate={getTodayString()}
              />
            </View>
            <InputField
              label="Minimum Due"
              value={minDue}
              onChangeText={setMinDue}
              placeholder="e.g. 2500"
              keyboardType="decimal-pad"
              colors={colors}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Billing Cycle</Text>
          <View style={[styles.fieldGroup, { paddingBottom: 4 }]}>
            <DayPicker
              label="Statement Day"
              hint="Day statement is generated"
              value={statementDay}
              onChange={setStatementDay}
              colors={colors}
              accentColor={colors.primary}
            />
            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 12 }} />
            <DayPicker
              label="Due Day"
              hint="Payment due date each month"
              value={dueDay}
              onChange={setDueDay}
              colors={colors}
              accentColor="#FF7043"
            />
          </View>
        </View>

        {/* Delete button */}
        {isEditing && (
          <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete}>
            <MaterialIcons name="delete-outline" size={20} color={colors.danger} />
            <Text style={styles.deleteBtnText}>Delete Card</Text>
          </TouchableOpacity>
        )}

        <View style={styles.bottomPad} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DayPicker({ label, hint, value, onChange, colors, accentColor }) {
  const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
  const COLS = 7;
  const rows = [];
  for (let i = 0; i < DAYS.length; i += COLS) {
    rows.push(DAYS.slice(i, i + COLS));
  }
  return (
    <View style={{ marginBottom: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Text style={{ fontSize: 12, color: colors.textSecondary, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 }}>
          {label}
        </Text>
        {value > 0 ? (
          <View style={{ backgroundColor: accentColor + '22', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 3 }}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: accentColor }}>Day {value}</Text>
          </View>
        ) : (
          <Text style={{ fontSize: 12, color: colors.textMuted }}>Not set</Text>
        )}
      </View>
      {rows.map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
          {row.map(day => {
            const selected = value === day;
            return (
              <TouchableOpacity
                key={day}
                onPress={() => onChange(selected ? 0 : day)}
                style={{
                  width: 36, height: 36, borderRadius: 18,
                  alignItems: 'center', justifyContent: 'center',
                  backgroundColor: selected ? accentColor : colors.surface,
                  borderWidth: 1,
                  borderColor: selected ? accentColor : colors.border,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: selected ? '800' : '500', color: selected ? '#fff' : colors.textSecondary }}>
                  {day}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
      {hint ? <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>{hint}</Text> : null}
    </View>
  );
}

function InputField({ label, value, onChangeText, placeholder, keyboardType, maxLength, colors }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 5, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 }}>
        {label}
      </Text>
      <TextInput
        style={{
          backgroundColor: colors.surface,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: colors.border,
          color: colors.textPrimary,
          fontSize: 15,
          paddingHorizontal: 12,
          paddingVertical: 10,
        }}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType || 'default'}
        maxLength={maxLength}
      />
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backBtn: {
      marginRight: 12,
      padding: 2,
    },
    headerTitle: {
      flex: 1,
      fontSize: 20,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      padding: 16,
    },
    cardPreview: {
      borderRadius: 16,
      padding: 20,
      marginBottom: 20,
    },
    cardPreviewTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 24,
    },
    previewBank: {
      fontSize: 12,
      color: 'rgba(255,255,255,0.7)',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    previewCardName: {
      fontSize: 20,
      fontWeight: '700',
      color: '#FFFFFF',
      marginTop: 2,
    },
    previewLastFour: {
      fontSize: 15,
      color: 'rgba(255,255,255,0.85)',
      letterSpacing: 2,
      fontFamily: 'monospace',
    },
    section: {
      marginBottom: 20,
    },
    sectionLabel: {
      fontSize: 13,
      color: colors.textSecondary,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginBottom: 10,
    },
    fieldGroup: {
      backgroundColor: colors.card,
      borderRadius: 14,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
    },
    colorRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    colorSwatch: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    colorSwatchSelected: {
      borderWidth: 3,
      borderColor: '#FFFFFF',
    },
    twoCol: {
      flexDirection: 'row',
      gap: 12,
    },
    twoColItem: {
      flex: 1,
    },
    hint: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 4,
      lineHeight: 16,
    },
    deleteBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 12,
      paddingVertical: 14,
      gap: 8,
      marginTop: 8,
      marginBottom: 8,
    },
    deleteBtnText: {
      color: colors.danger,
      fontSize: 15,
      fontWeight: '700',
    },
    bottomPad: {
      height: 40,
    },
  });
}

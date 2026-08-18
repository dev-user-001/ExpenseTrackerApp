import React, { useState, useMemo, useCallback } from 'react';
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
  Modal,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import { saveExpense, deleteExpense, setMerchantCategory, recategorizeMerchantExpenses, getCreditCards } from '../utils/storage';
import { getTodayString, getCurrentTimeString } from '../theme';
import CalendarPicker from '../components/CalendarPicker';
import TimePicker from '../components/TimePicker';
import GradientButton from '../components/GradientButton';

const PRESET_COLORS = [
  '#FF6B6B','#4FC3F7','#CE93D8','#F48FB1','#FFD54F',
  '#4DD0C4','#81C784','#FFB74D','#A1887F','#90A4AE',
];
const PRESET_ICONS = [
  'restaurant','directions-car','shopping-bag','movie','local-gas-station',
  'fitness-center','flight','school','home','medical-services',
  'pets','coffee','sports-esports','work','child-care',
];
const PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash', icon: 'payments' },
  { id: 'upi', label: 'UPI', icon: 'qr-code' },
  { id: 'credit', label: 'Credit', icon: 'credit-card' },
];

export default function AddExpenseScreen({ route, navigation }) {
  const { colors } = useTheme();
  const { categories, addCategory } = useCategories();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState(PRESET_COLORS[0]);
  const [newCatIcon, setNewCatIcon] = useState(PRESET_ICONS[0]);

  const existingExpense = route?.params?.expense || null;
  const isEditing = !!existingExpense;
  // Auto-detected transactions stay a faithful record of the source bank
  // SMS — editing is blocked entirely rather than just discouraged, since a
  // silently-edited amount/date would no longer match what the bank actually
  // sent. Manually-entered expenses are unaffected.
  const readOnly = isEditing && existingExpense?.source === 'sms';

  const [amount, setAmount] = useState(
    existingExpense?.amount ? String(existingExpense.amount) : ''
  );
  const [note, setNote] = useState(existingExpense?.note || '');
  const [category, setCategory] = useState(existingExpense?.category || 'other');
  const [date, setDate] = useState(existingExpense?.date || getTodayString());
  const [time, setTime] = useState(existingExpense?.time || getCurrentTimeString());
  const [paymentMethod, setPaymentMethod] = useState(existingExpense?.paymentMethod || 'cash');
  const [cardId, setCardId] = useState(existingExpense?.cardId || null);
  const [cards, setCards] = useState([]);
  const [saving, setSaving] = useState(false);

  useFocusEffect(
    useCallback(() => {
      getCreditCards().then(setCards).catch(() => {});
    }, [])
  );

  // Only 'credit' spends and 'card_payment' bill payments actually belong to
  // a specific card. With 0 or 1 cards there's nothing to choose, so the
  // picker only shows once it'd be ambiguous which card is meant.
  const linksToCard = paymentMethod === 'credit' || category === 'card_payment';
  const showCardPicker = linksToCard && cards.length > 1;

  const handleSave = useCallback(async () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt <= 0) {
      Alert.alert('Validation', 'Please enter a valid amount.');
      return;
    }
    setSaving(true);
    try {
      const effectiveCardId = linksToCard
        ? (cardId || (cards.length === 1 ? cards[0].id : undefined))
        : undefined;
      await saveExpense({
        ...(existingExpense || {}),
        amount: amt,
        note: note.trim(),
        category,
        date,
        time,
        paymentMethod,
        cardId: effectiveCardId,
        source: existingExpense?.source || 'manual',
      });
      // Remember this category for the merchant/person so future SMS
      // detections for them skip Pending and use it automatically —
      // and backfill any of their other still-Pending expenses too.
      if (existingExpense?.merchant && category !== 'pending') {
        await setMerchantCategory(existingExpense.merchant, category, existingExpense.vpa);
        await recategorizeMerchantExpenses(existingExpense.merchant, category, existingExpense.id, existingExpense.vpa);
      }
      navigation.goBack();
    } catch {
      Alert.alert('Error', 'Failed to save expense.');
    } finally {
      setSaving(false);
    }
  }, [amount, note, category, date, time, paymentMethod, cardId, cards, linksToCard, existingExpense, navigation]);

  const handleAddCategory = useCallback(async () => {
    const name = newCatName.trim();
    if (!name) return;
    const id = name.toLowerCase().replace(/\s+/g, '_') + '_' + Date.now();
    await addCategory({ id, label: name, icon: newCatIcon, color: newCatColor });
    setCategory(id);
    setNewCatName('');
    setNewCatColor(PRESET_COLORS[0]);
    setNewCatIcon(PRESET_ICONS[0]);
    setShowNewCat(false);
  }, [newCatName, newCatColor, newCatIcon, addCategory]);

  const handleDelete = useCallback(() => {
    Alert.alert('Delete Expense', 'Delete this expense?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteExpense(existingExpense.id);
          navigation.goBack();
        },
      },
    ]);
  }, [existingExpense, navigation]);

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <MaterialIcons name="close" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{readOnly ? 'Transaction Details' : isEditing ? 'Edit Expense' : 'Add Expense'}</Text>
        <GradientButton
          label={saving ? 'Saving…' : 'Save'}
          onPress={handleSave}
          loading={saving}
          fullWidth={false}
          compact
        />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {readOnly && (
          <View style={[styles.lockedBanner, { backgroundColor: `${colors.primary}15`, borderColor: colors.primary }]}>
            <MaterialIcons name="lock-outline" size={16} color={colors.primary} />
            <Text style={[styles.lockedBannerText, { color: colors.primary }]}>
              Auto-detected from bank SMS — amount, date, and payment details are locked to match
              the original transaction. You can still fix the category below.
            </Text>
          </View>
        )}

        <View pointerEvents={readOnly ? 'none' : 'auto'}>
        {/* Amount */}
        <View style={styles.amountBox}>
          <Text style={styles.currencySymbol}>₹</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            keyboardType="decimal-pad"
            autoFocus={!isEditing}
          />
        </View>

        {/* Note */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Note</Text>
          <TextInput
            style={styles.noteInput}
            value={note}
            onChangeText={setNote}
            placeholder="What was this for?"
            placeholderTextColor={colors.textMuted}
            multiline
          />
        </View>

        {/* Date & Time */}
        <View style={styles.section}>
          <View style={styles.dateTimeRow}>
            <View style={styles.dateTimeField}>
              <CalendarPicker
                label="Date"
                value={date}
                onChange={setDate}
                maxDate={getTodayString()}
              />
            </View>
            <View style={styles.dateTimeField}>
              <TimePicker label="Time" value={time} onChange={setTime} />
            </View>
          </View>
        </View>

        {/* Payment Method */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Payment Method</Text>
          <View style={styles.categoryGrid}>
            {PAYMENT_METHODS.map((pm) => {
              const active = paymentMethod === pm.id;
              return (
                <TouchableOpacity
                  key={pm.id}
                  style={[
                    styles.catChip,
                    active && { backgroundColor: `${colors.primary}33`, borderColor: colors.primary },
                  ]}
                  onPress={() => setPaymentMethod(pm.id)}
                  activeOpacity={0.7}
                >
                  <MaterialIcons name={pm.icon} size={18} color={active ? colors.primary : colors.textSecondary} />
                  <Text style={[styles.catLabel, active && { color: colors.primary }]}>
                    {pm.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        </View>

        {/* Category — stays editable even when readOnly. Amount/date/merchant
            must match the bank SMS verbatim, but miscategorized ("Pending")
            transactions still need to be fixable, so category is the one
            field exempted from the lock. */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Category</Text>
          {existingExpense?.merchant ? (
            <Text style={styles.categoryHint}>
              Future spends from "{existingExpense.merchant}" will use this category too
            </Text>
          ) : null}
          <View style={styles.categoryGrid}>
            {categories.map((cat) => {
              const active = category === cat.id;
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.catChip,
                    active && { backgroundColor: `${cat.color}33`, borderColor: cat.color },
                  ]}
                  onPress={() => setCategory(cat.id)}
                  activeOpacity={0.7}
                >
                  <MaterialIcons name={cat.icon} size={18} color={active ? cat.color : colors.textSecondary} />
                  <Text style={[styles.catLabel, active && { color: cat.color }]}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {/* Add new category button */}
            <TouchableOpacity
              style={[styles.catChip, { borderStyle: 'dashed', borderColor: colors.primary }]}
              onPress={() => setShowNewCat(true)}
              activeOpacity={0.7}
            >
              <MaterialIcons name="add" size={18} color={colors.primary} />
              <Text style={[styles.catLabel, { color: colors.primary }]}>New</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View pointerEvents={readOnly ? 'none' : 'auto'}>
        {/* Credit Card — only asked when it'd actually be ambiguous */}
        {showCardPicker && (
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>Credit Card</Text>
            <View style={styles.categoryGrid}>
              {cards.map((c) => {
                const active = cardId === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.catChip,
                      active && { backgroundColor: `${colors.primary}33`, borderColor: colors.primary },
                    ]}
                    onPress={() => setCardId(active ? null : c.id)}
                    activeOpacity={0.7}
                  >
                    <MaterialIcons name="credit-card" size={18} color={active ? colors.primary : colors.textSecondary} />
                    <Text style={[styles.catLabel, active && { color: colors.primary }]}>
                      {c.cardName}{c.lastFour ? ` ••${c.lastFour}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}
        </View>

        {/* New Category Modal */}
        <Modal visible={showNewCat} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={[styles.modalBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>New Category</Text>

              <TextInput
                style={[styles.modalInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                value={newCatName}
                onChangeText={setNewCatName}
                placeholder="Category name"
                placeholderTextColor={colors.textMuted}
                autoFocus
              />

              <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Color</Text>
              <View style={styles.colorRow}>
                {PRESET_COLORS.map(c => (
                  <TouchableOpacity
                    key={c}
                    style={[styles.colorDot, { backgroundColor: c }, newCatColor === c && styles.colorDotSelected]}
                    onPress={() => setNewCatColor(c)}
                  />
                ))}
              </View>

              <Text style={[styles.modalSub, { color: colors.textSecondary }]}>Icon</Text>
              <View style={styles.iconGrid}>
                {PRESET_ICONS.map(ic => (
                  <TouchableOpacity
                    key={ic}
                    style={[styles.iconBtn, { backgroundColor: newCatIcon === ic ? newCatColor + '33' : colors.surface, borderColor: newCatIcon === ic ? newCatColor : colors.border }]}
                    onPress={() => setNewCatIcon(ic)}
                  >
                    <MaterialIcons name={ic} size={20} color={newCatIcon === ic ? newCatColor : colors.textSecondary} />
                  </TouchableOpacity>
                ))}
              </View>

              {/* Preview */}
              <View style={[styles.catChipPreview, { backgroundColor: newCatColor + '33', borderColor: newCatColor }]}>
                <MaterialIcons name={newCatIcon} size={18} color={newCatColor} />
                <Text style={[styles.catLabel, { color: newCatColor }]}>{newCatName || 'Preview'}</Text>
              </View>

              <View style={styles.modalBtns}>
                <TouchableOpacity style={[styles.modalBtn, { backgroundColor: colors.surface }]} onPress={() => setShowNewCat(false)}>
                  <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalBtn, { backgroundColor: newCatName.trim() ? colors.primary : colors.border }]}
                  onPress={handleAddCategory}
                  disabled={!newCatName.trim()}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Add</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {isEditing && (
          <TouchableOpacity style={styles.deleteBtn} onPress={handleDelete}>
            <MaterialIcons name="delete-outline" size={20} color={colors.danger} />
            <Text style={styles.deleteBtnText}>Delete Expense</Text>
          </TouchableOpacity>
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    </KeyboardAvoidingView>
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
    lockedBanner: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 16,
    },
    lockedBannerText: { flex: 1, fontSize: 12, fontWeight: '600', lineHeight: 17 },
    content: { padding: 16 },
    amountBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 16,
      padding: 20,
      marginBottom: 20,
      borderWidth: 1,
      borderColor: colors.border,
    },
    currencySymbol: { fontSize: 32, color: colors.textSecondary, marginRight: 8, fontWeight: '700' },
    amountInput: { flex: 1, fontSize: 40, fontWeight: '800', color: colors.textPrimary },
    section: { marginBottom: 16 },
    dateTimeRow: { flexDirection: 'row', gap: 10 },
    dateTimeField: { flex: 1 },
    sectionLabel: {
      fontSize: 12,
      color: colors.textSecondary,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 8,
    },
    noteInput: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.textPrimary,
      fontSize: 15,
      paddingHorizontal: 14,
      paddingVertical: 12,
      minHeight: 50,
    },
    categoryHint: {
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 8,
      fontStyle: 'italic',
    },
    categoryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    catChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 20,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    catLabel: { fontSize: 13, color: colors.textSecondary, fontWeight: '500' },
    modalOverlay: {
      flex: 1, backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center', alignItems: 'center', padding: 20,
    },
    modalBox: {
      width: '100%', borderRadius: 20, padding: 20, borderWidth: 1,
    },
    modalTitle: { fontSize: 18, fontWeight: '800', marginBottom: 16 },
    modalInput: {
      borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12,
      fontSize: 15, marginBottom: 16,
    },
    modalSub: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
    colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
    colorDot: { width: 30, height: 30, borderRadius: 15 },
    colorDotSelected: { borderWidth: 3, borderColor: '#fff', transform: [{ scale: 1.15 }] },
    iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
    iconBtn: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    catChipPreview: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20,
      borderWidth: 1, alignSelf: 'center', marginBottom: 20,
    },
    modalBtns: { flexDirection: 'row', gap: 12 },
    modalBtn: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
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
    },
    deleteBtnText: { color: colors.danger, fontSize: 15, fontWeight: '700' },
  });
}

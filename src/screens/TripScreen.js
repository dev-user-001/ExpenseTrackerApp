import React, { useState, useMemo, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  StatusBar, Modal, TextInput, Alert, KeyboardAvoidingView,
  Platform, ScrollView,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { getTrips, saveTrip, getTripExpenses } from '../utils/storage';
import { formatCurrency, formatDateDisplay, getTodayString } from '../theme';
import CalendarPicker from '../components/CalendarPicker';
import GradientButton from '../components/GradientButton';

export default function TripScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [trips, setTrips] = useState([]);
  const [expenseTotals, setExpenseTotals] = useState({});
  const [showModal, setShowModal] = useState(false);

  // New trip form state
  const [name, setName] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState(getTodayString());
  const [endDate, setEndDate] = useState('');
  const [budget, setBudget] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    // Trip expenses live in a separate store (see storage.js), not @expenses
    const [tripsData, allTripExpenses] = await Promise.all([getTrips(), getTripExpenses()]);
    setTrips(tripsData || []);
    // Calculate total spent per trip
    const totals = {};
    (allTripExpenses || []).forEach((e) => {
      if (e.tripId) {
        totals[e.tripId] = (totals[e.tripId] || 0) + (parseFloat(e.amount) || 0);
      }
    });
    setExpenseTotals(totals);
  }, []);

  useFocusEffect(useCallback(() => { loadData(); }, [loadData]));

  const resetForm = useCallback(() => {
    setName('');
    setDestination('');
    setStartDate(getTodayString());
    setEndDate('');
    setBudget('');
  }, []);

  const handleCreate = useCallback(async () => {
    if (!name.trim()) {
      Alert.alert('Validation', 'Please enter a trip name.');
      return;
    }
    setSaving(true);
    try {
      await saveTrip({
        name: name.trim(),
        destination: destination.trim(),
        startDate,
        endDate: endDate || '',
        budget: parseFloat(budget) || 0,
      });
      resetForm();
      setShowModal(false);
      loadData();
    } finally {
      setSaving(false);
    }
  }, [name, destination, startDate, endDate, budget, resetForm, loadData]);

  const renderTrip = useCallback(
    ({ item }) => {
      const spent = expenseTotals[item.id] || 0;
      const bgt = parseFloat(item.budget) || 0;
      const progress = bgt > 0 ? Math.min(spent / bgt, 1) : 0;
      const over = bgt > 0 && spent > bgt;

      return (
        <TouchableOpacity
          style={styles.card}
          onPress={() => navigation.navigate('TripDetail', { trip: item })}
          activeOpacity={0.8}
        >
          <View style={styles.cardTop}>
            <View style={styles.tripIconBox}>
              <MaterialIcons name="flight-takeoff" size={22} color={colors.primary} />
            </View>
            <View style={styles.cardInfo}>
              <Text style={styles.tripName} numberOfLines={1}>{item.name}</Text>
              {item.destination ? (
                <View style={styles.destRow}>
                  <MaterialIcons name="place" size={13} color={colors.textSecondary} />
                  <Text style={styles.destText}>{item.destination}</Text>
                </View>
              ) : null}
              {(item.startDate || item.endDate) ? (
                <Text style={styles.dateText}>
                  {formatDateDisplay(item.startDate)}
                  {item.endDate ? ` → ${formatDateDisplay(item.endDate)}` : ''}
                </Text>
              ) : null}
            </View>
            <View style={styles.amountBox}>
              <Text style={[styles.spentAmount, { color: over ? colors.danger : colors.textPrimary }]}>
                {formatCurrency(spent)}
              </Text>
              {bgt > 0 ? (
                <Text style={styles.budgetText}>/ {formatCurrency(bgt)}</Text>
              ) : null}
            </View>
          </View>
          {bgt > 0 && (
            <View style={styles.progressBg}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${progress * 100}%`,
                    backgroundColor: over ? colors.danger : colors.primary,
                  },
                ]}
              />
            </View>
          )}
        </TouchableOpacity>
      );
    },
    [colors, styles, expenseTotals, navigation]
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Trips</Text>
        <TouchableOpacity onPress={() => setShowModal(true)} activeOpacity={0.85}>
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

      <FlatList
        data={trips}
        keyExtractor={(item) => item.id}
        renderItem={renderTrip}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialIcons name="flight-takeoff" size={56} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No Trips Yet</Text>
            <Text style={styles.emptyHint}>Tap + to create your first trip and track expenses separately</Text>
          </View>
        }
      />

      {/* New Trip Modal */}
      <Modal visible={showModal} transparent animationType="slide" onRequestClose={() => setShowModal(false)}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>New Trip</Text>
              <TouchableOpacity onPress={() => { resetForm(); setShowModal(false); }}>
                <MaterialIcons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.fieldLabel}>Trip Name *</Text>
              <TextInput
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                value={name}
                onChangeText={setName}
                placeholder="e.g. Goa Vacation"
                placeholderTextColor={colors.textMuted}
                autoFocus
              />

              <Text style={styles.fieldLabel}>Destination</Text>
              <TextInput
                style={[styles.input, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surface }]}
                value={destination}
                onChangeText={setDestination}
                placeholder="e.g. Goa"
                placeholderTextColor={colors.textMuted}
              />

              <View style={styles.dateRow}>
                <View style={{ flex: 1 }}>
                  <CalendarPicker label="Start Date" value={startDate} onChange={setStartDate} />
                </View>
                <View style={{ flex: 1 }}>
                  <CalendarPicker label="End Date (optional)" value={endDate || getTodayString()} onChange={setEndDate} />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Budget (optional)</Text>
              <View style={[styles.budgetInput, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <Text style={[styles.currencySymbol, { color: colors.textSecondary }]}>₹</Text>
                <TextInput
                  style={[styles.budgetField, { color: colors.textPrimary }]}
                  value={budget}
                  onChangeText={setBudget}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                />
              </View>

              <GradientButton
                label={saving ? 'Creating…' : 'Create Trip'}
                onPress={handleCreate}
                loading={saving}
                disabled={!name.trim()}
                style={styles.createBtn}
              />

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8,
    },
    headerTitle: { fontSize: 26, fontWeight: '800', color: colors.textPrimary },
    addBtn: {
      width: 40, height: 40, borderRadius: 20,
      alignItems: 'center', justifyContent: 'center',
    },
    listContent: { paddingHorizontal: 16, paddingBottom: 20, paddingTop: 8 },
    card: {
      backgroundColor: colors.card, borderRadius: 14,
      padding: 14, marginBottom: 10,
      borderWidth: 1, borderColor: colors.border,
    },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
    tripIconBox: {
      width: 42, height: 42, borderRadius: 12,
      backgroundColor: `${colors.primary}22`,
      alignItems: 'center', justifyContent: 'center',
    },
    cardInfo: { flex: 1 },
    tripName: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, marginBottom: 3 },
    destRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginBottom: 2 },
    destText: { fontSize: 13, color: colors.textSecondary },
    dateText: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    amountBox: { alignItems: 'flex-end' },
    spentAmount: { fontSize: 17, fontWeight: '800' },
    budgetText: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
    progressBg: {
      height: 4, backgroundColor: colors.border, borderRadius: 2,
      overflow: 'hidden', marginTop: 10,
    },
    progressFill: { height: 4, borderRadius: 2 },
    empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 40 },
    emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.textSecondary, marginTop: 16 },
    emptyHint: { fontSize: 14, color: colors.textMuted, textAlign: 'center', marginTop: 8, lineHeight: 20 },
    modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
    modalSheet: {
      borderTopLeftRadius: 24, borderTopRightRadius: 24,
      borderWidth: 1, padding: 20, maxHeight: '90%',
    },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
    modalTitle: { fontSize: 20, fontWeight: '800' },
    fieldLabel: {
      fontSize: 12, color: colors.textSecondary, fontWeight: '700',
      textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8, marginTop: 16,
    },
    input: {
      borderRadius: 12, borderWidth: 1,
      paddingHorizontal: 14, paddingVertical: 12,
      fontSize: 15, marginBottom: 4,
    },
    dateRow: { flexDirection: 'row', gap: 10, marginTop: 16, marginBottom: 4 },
    budgetInput: {
      flexDirection: 'row', alignItems: 'center',
      borderRadius: 12, borderWidth: 1,
      paddingHorizontal: 14, paddingVertical: 4,
    },
    currencySymbol: { fontSize: 20, fontWeight: '700', marginRight: 6 },
    budgetField: { flex: 1, fontSize: 18, fontWeight: '700', paddingVertical: 8 },
    createBtn: { marginTop: 24 },
  });
}

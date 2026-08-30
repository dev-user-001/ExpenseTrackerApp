import React, { useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  StatusBar,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import GradientButton from '../components/GradientButton';
import { getCreditCards, getExpenses, computeCardOutstanding } from '../utils/storage';
import { getDaysUntilDue, formatCurrency, CARD_GRADIENTS } from '../theme';

export default function CreditCardsScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [cards, setCards] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadCards = useCallback(async () => {
    try {
      const [cardData, expenseData] = await Promise.all([getCreditCards(), getExpenses()]);
      setCards(cardData || []);
      setExpenses(expenseData || []);
    } catch (err) {
      Alert.alert('Error', 'Failed to load credit cards.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCards();
    }, [loadCards])
  );

  // Live balance per card — derived from the ledger, not the stored (legacy)
  // `outstanding` field, so it can't drift out of sync with actual spending.
  const outstandingByCard = useMemo(() => {
    const map = {};
    cards.forEach((c) => { map[c.id] = computeCardOutstanding(c, expenses, cards); });
    return map;
  }, [cards, expenses]);

  const handleAddCard = useCallback(() => {
    navigation.navigate('AddCreditCard', {});
  }, [navigation]);

  const handleEditCard = useCallback(
    (card) => {
      navigation.navigate('AddCreditCard', { card });
    },
    [navigation]
  );

  // Totals
  const totals = useMemo(() => {
    const totalLimit = cards.reduce((s, c) => s + (parseFloat(c.creditLimit) || 0), 0);
    const totalOutstanding = cards.reduce((s, c) => s + (outstandingByCard[c.id] || 0), 0);
    const totalMinDue = cards.reduce((s, c) => s + (parseFloat(c.minDue) || 0), 0);
    return { totalLimit, totalOutstanding, totalMinDue };
  }, [cards, outstandingByCard]);

  const renderCard = useCallback(
    ({ item }) => {
      const outstanding = outstandingByCard[item.id] || 0;
      const daysUntil = getDaysUntilDue(item.dueDay);
      const utilization =
        item.creditLimit > 0 ? (outstanding / item.creditLimit) * 100 : 0;
      const gradientIdx = (item.colorIndex || 0) % CARD_GRADIENTS.length;
      const [gradStart] = CARD_GRADIENTS[gradientIdx];

      let dueLabel = '';
      let dueColor = colors.textSecondary;
      if (daysUntil !== null) {
        if (daysUntil === 0) {
          dueLabel = 'Due Today!';
          dueColor = colors.danger;
        } else if (daysUntil < 0) {
          dueLabel = `Overdue by ${Math.abs(daysUntil)}d`;
          dueColor = colors.danger;
        } else if (daysUntil <= 5) {
          dueLabel = `Due in ${daysUntil}d`;
          dueColor = colors.warning;
        } else {
          dueLabel = `Due in ${daysUntil}d`;
          dueColor = colors.success;
        }
      }

      const utilizationColor =
        utilization > 80
          ? colors.danger
          : utilization > 50
          ? colors.warning
          : colors.success;

      return (
        <TouchableOpacity
          style={styles.cardContainer}
          onPress={() => handleEditCard(item)}
          activeOpacity={0.85}
        >
          {/* Card visual header */}
          <View style={[styles.cardHeader, { backgroundColor: gradStart }]}>
            <View style={styles.cardHeaderTop}>
              <View>
                <Text style={styles.cardBankName}>{item.bankName || 'Bank'}</Text>
                <Text style={styles.cardName}>{item.cardName || 'Credit Card'}</Text>
              </View>
              <MaterialIcons name="credit-card" size={32} color="rgba(255,255,255,0.6)" />
            </View>
            <Text style={styles.cardLastFour}>
              •••• •••• •••• {item.lastFour || '****'}
            </Text>
          </View>

          {/* Card body */}
          <View style={styles.cardBody}>
            <View style={styles.cardRow}>
              <View style={styles.cardStat}>
                <Text style={styles.cardStatLabel}>Outstanding</Text>
                <Text style={[styles.cardStatValue, { color: colors.danger }]}>
                  {formatCurrency(outstanding)}
                </Text>
              </View>
              <View style={styles.cardStat}>
                <Text style={styles.cardStatLabel}>Min Due</Text>
                <Text style={[styles.cardStatValue, { color: colors.warning }]}>
                  {formatCurrency(item.minDue || 0)}
                </Text>
              </View>
              <View style={styles.cardStat}>
                <Text style={styles.cardStatLabel}>Credit Limit</Text>
                <Text style={styles.cardStatValue}>
                  {formatCurrency(item.creditLimit || 0)}
                </Text>
              </View>
            </View>

            {/* Utilization bar */}
            <View style={styles.utilizationContainer}>
              <View style={styles.utilizationHeader}>
                <Text style={styles.utilizationLabel}>Utilization</Text>
                <Text style={[styles.utilizationPct, { color: utilizationColor }]}>
                  {utilization.toFixed(1)}%
                </Text>
              </View>
              <View style={styles.utilizationTrack}>
                <View
                  style={[
                    styles.utilizationFill,
                    {
                      width: `${Math.min(utilization, 100)}%`,
                      backgroundColor: utilizationColor,
                    },
                  ]}
                />
              </View>
            </View>

            {/* Due info */}
            <View style={styles.dueRow}>
              <MaterialIcons name="schedule" size={14} color={dueColor} />
              <Text style={[styles.dueText, { color: dueColor }]}>{dueLabel}</Text>
              {item.statementDay ? (
                <Text style={styles.statementText}>
                  {'  •  '}Statement: {item.statementDay}th
                </Text>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      );
    },
    [colors, styles, handleEditCard, outstandingByCard]
  );

  const ListHeader = useMemo(
    () => (
      <View>
        {/* Summary */}
        {cards.length > 0 && (
          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>Portfolio Overview</Text>
            <View style={styles.summaryRow}>
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatLabel}>Total Outstanding</Text>
                <Text style={[styles.summaryStatValue, { color: colors.danger }]}>
                  {formatCurrency(totals.totalOutstanding)}
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatLabel}>Total Min Due</Text>
                <Text style={[styles.summaryStatValue, { color: colors.warning }]}>
                  {formatCurrency(totals.totalMinDue)}
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryStat}>
                <Text style={styles.summaryStatLabel}>Total Limit</Text>
                <Text style={styles.summaryStatValue}>
                  {formatCurrency(totals.totalLimit)}
                </Text>
              </View>
            </View>
          </View>
        )}
        <Text style={styles.sectionTitle}>
          {cards.length > 0 ? `${cards.length} Card${cards.length > 1 ? 's' : ''}` : ''}
        </Text>
      </View>
    ),
    [cards.length, totals, colors, styles]
  );

  const ListEmpty = useMemo(
    () => (
      <View style={styles.emptyContainer}>
        <MaterialIcons name="credit-card" size={64} color={colors.textMuted} />
        <Text style={styles.emptyTitle}>No Credit Cards</Text>
        <Text style={styles.emptySubtitle}>
          Add your credit cards to track outstanding amounts and due dates.
        </Text>
        <GradientButton label="Add Credit Card" onPress={handleAddCard} fullWidth={false} />
      </View>
    ),
    [colors, styles, handleAddCard]
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Credit Cards</Text>
        <TouchableOpacity onPress={handleAddCard} activeOpacity={0.85}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.addButton}
          >
            <MaterialIcons name="add" size={24} color={colors.white} />
          </LinearGradient>
        </TouchableOpacity>
      </View>

      <FlatList
        data={cards}
        keyExtractor={(item) => item.id}
        renderItem={renderCard}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={loading ? null : ListEmpty}
        contentContainerStyle={[
          styles.listContent,
          cards.length === 0 && styles.listContentEmpty,
        ]}
        showsVerticalScrollIndicator={false}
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
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 16,
      paddingBottom: 8,
    },
    headerTitle: {
      fontSize: 26,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    addButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
    },
    listContent: {
      padding: 16,
      paddingTop: 8,
    },
    listContentEmpty: {
      flex: 1,
    },
    summaryCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 18,
      marginBottom: 18,
      elevation: 2, shadowColor: '#000', shadowOpacity: 0.08,
      shadowOffset: { width: 0, height: 3 }, shadowRadius: 8,
    },
    summaryTitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: 12,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    summaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    summaryStat: {
      flex: 1,
      alignItems: 'center',
    },
    summaryDivider: {
      width: 1,
      height: 36,
      backgroundColor: colors.border,
    },
    summaryStatLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      marginBottom: 4,
    },
    summaryStatValue: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    sectionTitle: {
      fontSize: 13,
      color: colors.textMuted,
      marginBottom: 8,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    cardContainer: {
      backgroundColor: colors.card,
      borderRadius: 20,
      marginBottom: 16,
      overflow: 'hidden',
      elevation: 3, shadowColor: '#000', shadowOpacity: 0.1,
      shadowOffset: { width: 0, height: 4 }, shadowRadius: 10,
    },
    cardHeader: {
      padding: 16,
      paddingBottom: 20,
    },
    cardHeaderTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 16,
    },
    cardBankName: {
      fontSize: 12,
      color: 'rgba(255,255,255,0.7)',
      fontWeight: '500',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    cardName: {
      fontSize: 18,
      fontWeight: '700',
      color: '#FFFFFF',
      marginTop: 2,
    },
    cardLastFour: {
      fontSize: 14,
      color: 'rgba(255,255,255,0.85)',
      letterSpacing: 2,
      fontFamily: 'monospace',
    },
    cardBody: {
      padding: 16,
    },
    cardRow: {
      flexDirection: 'row',
      marginBottom: 12,
    },
    cardStat: {
      flex: 1,
      alignItems: 'center',
    },
    cardStatLabel: {
      fontSize: 11,
      color: colors.textSecondary,
      marginBottom: 3,
    },
    cardStatValue: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    utilizationContainer: {
      marginBottom: 10,
    },
    utilizationHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    utilizationLabel: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    utilizationPct: {
      fontSize: 12,
      fontWeight: '700',
    },
    utilizationTrack: {
      height: 6,
      backgroundColor: colors.border,
      borderRadius: 3,
      overflow: 'hidden',
    },
    utilizationFill: {
      height: 6,
      borderRadius: 3,
    },
    dueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    dueText: {
      fontSize: 13,
      fontWeight: '600',
    },
    statementText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    emptyContainer: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 32,
    },
    emptyTitle: {
      fontSize: 20,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 16,
      marginBottom: 8,
    },
    emptySubtitle: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: 24,
    },
  });
}

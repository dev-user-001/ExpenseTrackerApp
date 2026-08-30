import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  StatusBar, Animated, Easing, RefreshControl, Alert, AppState,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import { useCategories } from '../context/CategoriesContext';
import GradientButton from '../components/GradientButton';
import SmsPendingModal from '../components/SmsPendingModal';
import {
  getExpenses, getSettings, getCreditCards,
  getLastCardDueAlertDate, setLastCardDueAlertDate,
} from '../utils/storage';
import { formatCurrency, getDaysUntilDue, getTodayString, CARD_GRADIENTS } from '../theme';
import { scanSmsForExpenses } from '../utils/smsReader';
import { reclassifyPendingSMS, getPendingSMSExpenses } from '../utils/smsParser';

// Same "due soon" threshold the Upcoming Card Dues section uses for its
// warning color, so the popup and the list agree on what counts as urgent.
const DUE_ALERT_THRESHOLD_DAYS = 3;

// SMS-derived expenses often carry raw ALL-CAPS payee text as their note
// (e.g. "VEERANARAYANA TI") — Title Case it for display only, without
// touching manually-typed notes (which are left exactly as entered since
// they won't match the all-caps check).
function toDisplayCase(str) {
  if (!str) return str;
  if (str !== str.toUpperCase()) return str;
  return str.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function getThisMonthRange() {
  const now = new Date();
  const sy = now.getFullYear();
  const sm = String(now.getMonth() + 1).padStart(2, '0');
  return { startDate: `${sy}-${sm}-01`, endDate: getTodayString() };
}

// Staggered fade+slide for each section
function AnimatedSection({ children, delay = 0, style }) {
  const anim = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(24)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(anim, {
        toValue: 1, duration: 350, delay,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
      Animated.timing(slide, {
        toValue: 0, duration: 350, delay,
        easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }),
    ]).start();
  }, []);

  return (
    <Animated.View style={[style, { opacity: anim, transform: [{ translateY: slide }] }]}>
      {children}
    </Animated.View>
  );
}

export default function HomeScreen({ navigation }) {
  const { colors, gradients } = useTheme();
  const { getCategoryById } = useCategories();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [expenses, setExpenses] = useState([]);
  const [settings, setSettings] = useState({});
  const [cards, setCards] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [smsPromptCount, setSmsPromptCount] = useState(0);

  // Animated values
  const progressAnim = useRef(new Animated.Value(0)).current;
  const counterAnim = useRef(new Animated.Value(0)).current;
  const [displaySpent, setDisplaySpent] = useState(0);

  useEffect(() => {
    const id = counterAnim.addListener(({ value }) => setDisplaySpent(value));
    return () => counterAnim.removeListener(id);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [exp, set, crd] = await Promise.all([
        getExpenses(), getSettings(), getCreditCards(),
      ]);
      setExpenses(exp || []);
      setSettings(set || {});
      setCards(crd || []);
    } catch {}
  }, []);

  useFocusEffect(useCallback(() => {
    loadData();
  }, [loadData]));

  // Scans the inbox for bank SMS and, if anything is sitting in the Pending
  // queue afterward (this scan's finds plus any earlier "Later" deferrals),
  // prompts to review. Shared by the mount-time auto-scan and manual
  // pull-to-refresh so both surface missed messages the same way — neither
  // auto-adds anything as a real expense, they only automate *finding* them.
  const scanAndPromptSms = useCallback(async () => {
    const result = await scanSmsForExpenses();
    if (!result.ok) return;
    const pending = await getPendingSMSExpenses();
    if (pending.length > 0) {
      setSmsPromptCount(pending.length);
    }
  }, []);

  // Automatic SMS detection — scans the inbox for new bank spends whenever
  // the user actually opens/returns to the app, unless they've turned that
  // off in Settings (smsAutoDetect). Pull-to-refresh below runs the same
  // scan regardless of that setting, since pulling to refresh is an
  // explicit ask.
  //
  // IMPORTANT: this used to run inside a plain `useEffect(fn, [])`, which
  // only fires once per *component mount* — not once per app launch as the
  // old comment here claimed. HomeScreen lives on a bottom-tab navigator, so
  // React never remounts it just because the user backgrounds the app and
  // reopens it later; on Android the JS process routinely stays alive for
  // days. In practice that meant the very first open after installing an
  // update ran the scan exactly once, and then automatic detection went
  // silent for as long as the process kept running — indistinguishable from
  // "SMS capture stopped working". Re-running this on every screen focus
  // AND every foreground transition (below) fixes that; scanSmsForExpenses
  // is idempotent (tracks already-scanned message ids and already-pending
  // raw SMS) so calling it redundantly is harmless.
  const runAutoScan = useCallback(async () => {
    // Re-run category detection against anything already stuck as Pending
    // (queued or already-accepted) using the current keyword lists — an
    // app update that improves guessCategory() only affects *new* SMS
    // otherwise, leaving the existing backlog stuck the way it was parsed.
    const { expensesUpdated } = await reclassifyPendingSMS();
    if (expensesUpdated > 0) loadData();

    // Read fresh rather than relying on the `settings` state var, which may
    // not have loaded yet the first time this runs.
    const currentSettings = await getSettings();
    if (currentSettings.smsAutoDetect === false) return;

    await scanAndPromptSms();
  }, [loadData, scanAndPromptSms]);

  // Covers: first mount, and returning to the Home tab from another tab.
  useFocusEffect(useCallback(() => {
    runAutoScan();
  }, [runAutoScan]));

  // Covers: app backgrounded (lock screen, home button, app switcher) and
  // then resumed — the scenario useFocusEffect alone can't see, since
  // navigation focus doesn't change when the OS merely backgrounds the app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') runAutoScan();
    });
    return () => sub.remove();
  }, [runAutoScan]);

  const { startDate, endDate } = getThisMonthRange();

  const thisMonthExpenses = useMemo(() =>
    expenses.filter(e => e.date && e.date >= startDate && e.date <= endDate),
    [expenses, startDate, endDate]
  );

  const totalSpent = useMemo(
    () => thisMonthExpenses.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0),
    [thisMonthExpenses]
  );

  const budget = parseFloat(settings.monthlyBudget) || 0;
  const budgetUsedPct = budget > 0 ? Math.min((totalSpent / budget) * 100, 100) : 0;
  const budgetColor =
    budgetUsedPct > 90 ? colors.danger :
    budgetUsedPct > 70 ? colors.warning : colors.success;

  // Animate counter + progress bar whenever data changes
  useEffect(() => {
    counterAnim.setValue(0);
    progressAnim.setValue(0);
    Animated.parallel([
      Animated.timing(counterAnim, {
        toValue: totalSpent, duration: 900,
        easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }),
      Animated.timing(progressAnim, {
        toValue: budgetUsedPct, duration: 900,
        easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }),
    ]).start();
  }, [totalSpent, budgetUsedPct]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
    extrapolate: 'clamp',
  });

  const recentExpenses = useMemo(() => expenses.slice(0, 5), [expenses]);

  const spendingByCategory = useMemo(() => {
    const map = {};
    thisMonthExpenses.forEach(e => {
      const cat = e.category || 'other';
      map[cat] = (map[cat] || 0) + (parseFloat(e.amount) || 0);
    });
    return Object.entries(map)
      .map(([id, amount]) => ({ id, amount, cat: getCategoryById(id) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 4);
  }, [thisMonthExpenses, getCategoryById]);

  const upcomingDues = useMemo(() =>
    cards
      .map(c => ({ ...c, daysUntil: getDaysUntilDue(c.dueDay) }))
      .filter(c => c.daysUntil !== null && c.daysUntil <= 10)
      .sort((a, b) => a.daysUntil - b.daysUntil),
    [cards]
  );

  // Proactive popup for cards due today/overdue/within the threshold — the
  // "Upcoming Card Dues" list below is easy to miss since it's mid-scroll,
  // so this surfaces the same data immediately on open. Capped to once per
  // calendar day (not once per app open) so it stays a reminder, not a nag.
  useEffect(() => {
    const urgentDues = upcomingDues.filter(c => c.daysUntil <= DUE_ALERT_THRESHOLD_DAYS);
    if (urgentDues.length === 0) return;

    (async () => {
      const today = getTodayString();
      const lastShown = await getLastCardDueAlertDate();
      if (lastShown === today) return;

      const lines = urgentDues.map(c => {
        const label =
          c.daysUntil === 0 ? 'due today' :
          c.daysUntil < 0 ? `overdue by ${Math.abs(c.daysUntil)}d` :
          `due in ${c.daysUntil}d`;
        return `${c.cardName} (${c.bankName}) — ${formatCurrency(c.minDue || 0)} ${label}`;
      });

      Alert.alert(
        urgentDues.length > 1 ? 'Card Dues Pending' : 'Card Due Pending',
        lines.join('\n'),
        [
          { text: 'Later', style: 'cancel' },
          { text: 'View Cards', onPress: () => navigation.navigate('CreditCards') },
        ]
      );
      await setLastCardDueAlertDate(today);
    })();
  }, [upcomingDues, navigation]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData();
    // Explicit pull-to-refresh always checks SMS for anything missed,
    // regardless of the SMS Auto-Detect setting (that toggle only governs
    // the silent scan-on-launch, not a manual refresh the user asked for).
    await scanAndPromptSms();
    setRefreshing(false);
  }, [loadData, scanAndPromptSms]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* Greeting */}
        <AnimatedSection delay={0}>
          <View style={styles.greetingRow}>
            <View>
              <Text style={styles.greeting}>
                {settings.userName ? `Hi, ${settings.userName}` : 'Hello!'}
              </Text>
              <Text style={styles.greetingSub}>
                {new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('AddExpense', {})}
              activeOpacity={0.85}
            >
              <LinearGradient
                colors={gradients.primary}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.addFab}
              >
                <MaterialIcons name="add" size={26} color={colors.white} />
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </AnimatedSection>

        {/* Budget card with animated counter + bar */}
        <AnimatedSection delay={80}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.budgetCard}
          >
            <View style={styles.budgetRow}>
              <View>
                <Text style={styles.budgetLabel}>Spent This Month</Text>
                <Text style={styles.budgetAmount}>
                  ₹{displaySpent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </Text>
              </View>
              {budget > 0 && (
                <View style={styles.budgetRight}>
                  <Text style={styles.budgetLimitLabel}>of {formatCurrency(budget)}</Text>
                  <View style={[styles.budgetPctBadge, { backgroundColor: budgetColor }]}>
                    <Text style={styles.budgetPctText}>{budgetUsedPct.toFixed(0)}%</Text>
                  </View>
                </View>
              )}
            </View>
            {budget > 0 && (
              <View style={styles.budgetTrack}>
                <Animated.View style={[styles.budgetFill, { width: progressWidth }]} />
              </View>
            )}
          </LinearGradient>
        </AnimatedSection>

        {/* Upcoming dues */}
        {upcomingDues.length > 0 && (
          <AnimatedSection delay={160}>
            <Text style={styles.sectionTitle}>Upcoming Card Dues</Text>
            {upcomingDues.map(card => {
              const grad = CARD_GRADIENTS[(card.colorIndex || 0) % CARD_GRADIENTS.length];
              const dueColor =
                card.daysUntil <= 0 ? colors.danger :
                card.daysUntil <= 3 ? colors.warning : colors.textSecondary;
              return (
                <TouchableOpacity
                  key={card.id}
                  style={styles.dueCard}
                  onPress={() => navigation.navigate('CreditCards')}
                  activeOpacity={0.8}
                >
                  <View style={[styles.dueColorBar, { backgroundColor: grad[0] }]} />
                  <View style={styles.dueInfo}>
                    <Text style={styles.dueCardName}>{card.cardName}</Text>
                    <Text style={styles.dueBank}>{card.bankName}</Text>
                  </View>
                  <View style={styles.dueRight}>
                    <Text style={styles.dueAmount}>{formatCurrency(card.minDue || 0)}</Text>
                    <Text style={[styles.dueDays, { color: dueColor }]}>
                      {card.daysUntil === 0 ? 'Due Today' :
                       card.daysUntil < 0 ? `${Math.abs(card.daysUntil)}d overdue` :
                       `${card.daysUntil}d left`}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </AnimatedSection>
        )}

        {/* Top categories */}
        {spendingByCategory.length > 0 && (
          <AnimatedSection delay={220}>
            <Text style={styles.sectionTitle}>Top Spending</Text>
            <View style={styles.categoryGrid}>
              {spendingByCategory.map(({ id, amount, cat }) => (
                <View key={id} style={styles.categoryChip}>
                  <View style={[styles.categoryIcon, { backgroundColor: `${cat.color}22` }]}>
                    <MaterialIcons name={cat.icon} size={18} color={cat.color} />
                  </View>
                  <Text style={styles.categoryLabel}>{cat.label}</Text>
                  <Text style={[styles.categoryAmount, { color: cat.color }]}>
                    {formatCurrency(amount)}
                  </Text>
                </View>
              ))}
            </View>
          </AnimatedSection>
        )}

        {/* Recent expenses */}
        <AnimatedSection delay={300}>
          <View style={styles.sectionRow}>
            <Text style={styles.sectionTitle}>Recent Expenses</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Expenses')}>
              <Text style={styles.seeAll}>See All</Text>
            </TouchableOpacity>
          </View>

          {recentExpenses.length === 0 ? (
            <View style={styles.emptyBox}>
              <MaterialIcons name="receipt-long" size={40} color={colors.textMuted} />
              <Text style={styles.emptyText}>No expenses yet</Text>
              <GradientButton
                label="Add Expense"
                onPress={() => navigation.navigate('AddExpense', {})}
                fullWidth={false}
                style={{ marginTop: 4 }}
              />
            </View>
          ) : (
            recentExpenses.map((exp, idx) => {
              const cat = getCategoryById(exp.category);
              return (
                <AnimatedSection key={exp.id} delay={300 + idx * 60}>
                  <TouchableOpacity
                    style={styles.expenseRow}
                    onPress={() => navigation.navigate('AddExpense', { expense: exp })}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.expIcon, { backgroundColor: `${cat.color}22` }]}>
                      <MaterialIcons name={cat.icon} size={20} color={cat.color} />
                    </View>
                    <View style={styles.expInfo}>
                      <Text style={styles.expNote} numberOfLines={1}>
                        {toDisplayCase(exp.note) || cat.label}
                      </Text>
                      <Text style={styles.expDate}>{exp.date || ''}</Text>
                    </View>
                    <Text style={[styles.expAmount, { color: colors.danger }]}>
                      -{formatCurrency(exp.amount)}
                    </Text>
                  </TouchableOpacity>
                </AnimatedSection>
              );
            })
          )}
        </AnimatedSection>

        <View style={{ height: 30 }} />
      </ScrollView>

      <SmsPendingModal
        visible={smsPromptCount > 0}
        count={smsPromptCount}
        onLater={() => setSmsPromptCount(0)}
        onReview={() => { setSmsPromptCount(0); navigation.navigate('SMSReview'); }}
      />
    </View>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16 },
    greetingRow: {
      flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', marginBottom: 20, marginTop: 8,
    },
    greeting: { fontSize: 24, fontWeight: '800', color: colors.textPrimary },
    greetingSub: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    addFab: {
      width: 44, height: 44, borderRadius: 22,
      alignItems: 'center', justifyContent: 'center',
    },
    budgetCard: {
      borderRadius: 24, padding: 22, marginBottom: 22,
      elevation: 4, shadowColor: '#000', shadowOpacity: 0.12,
      shadowOffset: { width: 0, height: 6 }, shadowRadius: 12,
    },
    budgetRow: {
      flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'flex-end', marginBottom: 12,
    },
    budgetLabel: { fontSize: 12, color: 'rgba(255,255,255,0.85)', marginBottom: 4 },
    budgetAmount: { fontSize: 30, fontWeight: '800', color: '#FFFFFF' },
    budgetRight: { alignItems: 'flex-end' },
    budgetLimitLabel: { fontSize: 12, color: 'rgba(255,255,255,0.85)', marginBottom: 6 },
    budgetPctBadge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 20 },
    budgetPctText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
    budgetTrack: { height: 6, backgroundColor: 'rgba(255,255,255,0.25)', borderRadius: 3, overflow: 'hidden', marginTop: 14 },
    budgetFill: { height: 6, borderRadius: 3, backgroundColor: '#FFFFFF' },
    sectionTitle: {
      fontSize: 17, fontWeight: '800', color: colors.textPrimary,
      marginBottom: 12, marginTop: 6, letterSpacing: -0.2,
    },
    sectionRow: {
      flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', marginBottom: 12, marginTop: 6,
    },
    seeAll: { fontSize: 13, color: colors.primary, fontWeight: '700' },
    dueCard: {
      flexDirection: 'row', alignItems: 'center',
      backgroundColor: colors.card, borderRadius: 16, marginBottom: 10,
      overflow: 'hidden',
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
    },
    dueColorBar: { width: 4, alignSelf: 'stretch' },
    dueInfo: { flex: 1, padding: 12 },
    dueCardName: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
    dueBank: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    dueRight: { padding: 12, alignItems: 'flex-end' },
    dueAmount: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
    dueDays: { fontSize: 12, marginTop: 2, fontWeight: '600' },
    categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 18 },
    categoryChip: {
      flex: 1, minWidth: '45%', backgroundColor: colors.card,
      borderRadius: 16, padding: 14,
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
    },
    categoryIcon: {
      width: 36, height: 36, borderRadius: 11,
      alignItems: 'center', justifyContent: 'center', marginBottom: 8,
    },
    categoryLabel: { fontSize: 12, color: colors.textSecondary, marginBottom: 2 },
    categoryAmount: { fontSize: 16, fontWeight: '800' },
    expenseRow: {
      flexDirection: 'row', alignItems: 'center',
      backgroundColor: colors.card, borderRadius: 16, padding: 14,
      gap: 12,
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
    },
    expIcon: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    expInfo: { flex: 1 },
    expNote: { fontSize: 15, fontWeight: '700', color: colors.textPrimary },
    expDate: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
    expAmount: { fontSize: 16, fontWeight: '800' },
    emptyBox: {
      alignItems: 'center', backgroundColor: colors.card,
      borderRadius: 20, padding: 32,
      elevation: 1, shadowColor: '#000', shadowOpacity: 0.06,
      shadowOffset: { width: 0, height: 2 }, shadowRadius: 6,
    },
    emptyText: { fontSize: 16, color: colors.textSecondary, marginTop: 12, marginBottom: 16 },
  });
}

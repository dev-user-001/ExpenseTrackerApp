import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, Alert } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';

import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { CategoriesProvider } from './src/context/CategoriesContext';
import { getSettings, runMigration } from './src/utils/storage';
import { installGlobalErrorLogger } from './src/utils/logger';
import ErrorBoundary from './src/components/ErrorBoundary';

installGlobalErrorLogger();

// ─── Lazy screen imports ──────────────────────────────────────────────────────
// Using require() inside components to avoid circular issues at startup
const HomeScreen          = require('./src/screens/HomeScreen').default;
const ExpensesScreen      = require('./src/screens/ExpensesScreen').default;
const CreditCardsScreen   = require('./src/screens/CreditCardsScreen').default;
const DashboardScreen     = require('./src/screens/DashboardScreen').default;
const IncomeScreen        = require('./src/screens/IncomeScreen').default;
const SettingsScreen      = require('./src/screens/SettingsScreen').default;
const AddExpenseScreen    = require('./src/screens/AddExpenseScreen').default;
const AddCreditCardScreen = require('./src/screens/AddCreditCardScreen').default;
const OnboardingScreen    = require('./src/screens/OnboardingScreen').default;
const TripScreen          = require('./src/screens/TripScreen').default;
const TripDetailScreen    = require('./src/screens/TripDetailScreen').default;
const SMSReviewScreen     = require('./src/screens/SMSReviewScreen').default;
const MerchantCategoriesScreen = require('./src/screens/MerchantCategoriesScreen').default;

const Tab   = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

// ─── Tab icon helper ──────────────────────────────────────────────────────────
function TabIcon({ name, focused, color, size }) {
  return <MaterialIcons name={name} size={size} color={color} />;
}

// ─────────────────────────────────────────────────────────────────────────────
// CRITICAL: Tab structure is ALWAYS rendered with all screens present.
// Income tab visibility is controlled by tabBarButton/tabBarItemStyle props,
// NOT by conditionally adding/removing screens. This prevents NavigationContainer
// from remounting and causing white screens on Credit Cards tab.
// ─────────────────────────────────────────────────────────────────────────────
function TabNavigator({ incomeTabEnabled, onSettingsChange }) {
  const { colors } = useTheme();

  const incomeTabStyle = incomeTabEnabled
    ? undefined
    : { display: 'none' };

  const incomeTabButton = incomeTabEnabled ? undefined : () => null;

  return (
    <Tab.Navigator
      sceneContainerStyle={{ backgroundColor: colors.background }}
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          paddingBottom: 4,
          paddingTop: 4,
          height: 60,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="home" focused={focused} color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Expenses"
        component={ExpensesScreen}
        options={{
          tabBarLabel: 'Expenses',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="receipt-long" focused={focused} color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          tabBarLabel: 'Dashboard',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="dashboard" focused={focused} color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="CreditCards"
        component={CreditCardsScreen}
        options={{
          tabBarLabel: 'Cards',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="credit-card" focused={focused} color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Trips"
        component={TripScreen}
        options={{
          tabBarLabel: 'Trips',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="flight-takeoff" focused={focused} color={color} size={size} />
          ),
        }}
      />
      {/* Income tab — always present in the navigator, visibility controlled by style */}
      <Tab.Screen
        name="Income"
        component={IncomeScreen}
        options={{
          tabBarLabel: 'Income',
          tabBarItemStyle: incomeTabStyle,
          tabBarButton: incomeTabButton,
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="trending-up" focused={focused} color={color} size={size} />
          ),
        }}
      />
      <Tab.Screen
        name="Settings"
        options={{
          tabBarLabel: 'Settings',
          tabBarIcon: ({ focused, color, size }) => (
            <TabIcon name="settings" focused={focused} color={color} size={size} />
          ),
        }}
      >
        {(props) => <SettingsScreen {...props} onSettingsChange={onSettingsChange} />}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

// ─── Root Stack ───────────────────────────────────────────────────────────────
function RootStack({ incomeTabEnabled, onSettingsChange }) {
  const { colors } = useTheme();

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_bottom',
      }}
    >
      <Stack.Screen name="Main">
        {() => (
          <TabNavigator
            incomeTabEnabled={incomeTabEnabled}
            onSettingsChange={onSettingsChange}
          />
        )}
      </Stack.Screen>
      <Stack.Screen
        name="AddExpense"
        component={AddExpenseScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="AddCreditCard"
        component={AddCreditCardScreen}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="TripDetail"
        component={TripDetailScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="SMSReview"
        component={SMSReviewScreen}
        options={{ animation: 'slide_from_right' }}
      />
      <Stack.Screen
        name="MerchantCategories"
        component={MerchantCategoriesScreen}
        options={{ animation: 'slide_from_right' }}
      />
    </Stack.Navigator>
  );
}

// ─── App Inner (has access to theme) ─────────────────────────────────────────
function AppInner() {
  const { colors } = useTheme();
  const [loading, setLoading] = useState(true);
  const [migrationInfo, setMigrationInfo] = useState(null);
  const [incomeTabEnabled, setIncomeTabEnabled] = useState(false);
  const [userName, setUserName] = useState(null); // null = not loaded yet
  const migrationAlertShown = useRef(false);

  // Load settings and run migration on mount
  useEffect(() => {
    let mounted = true;

    async function init() {
      try {
        // 1. Run migration first
        const migResult = await runMigration();
        if (mounted) setMigrationInfo(migResult);

        // 2. Load settings
        const s = await getSettings();
        if (mounted) {
          setIncomeTabEnabled(!!s.incomeTabEnabled);
          setUserName(s.userName || '');
        }
      } catch (err) {
        console.warn('App init error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    init();
    return () => { mounted = false; };
  }, []);

  // Show migration alert after loading completes (only once)
  useEffect(() => {
    if (!loading && migrationInfo && !migrationAlertShown.current) {
      migrationAlertShown.current = true;
      if (migrationInfo.migrated) {
        Alert.alert(
          'Data Updated',
          `App data was migrated successfully (${migrationInfo.count} expenses).`,
          [{ text: 'OK' }]
        );
      }
    }
  }, [loading, migrationInfo]);

  const handleSettingsChange = useCallback(async (newSettings) => {
    if (!newSettings) return;
    // After import: reload all state from storage
    if (newSettings._reload) {
      const s = await getSettings();
      setIncomeTabEnabled(!!s.incomeTabEnabled);
      return;
    }
    if (typeof newSettings.incomeTabEnabled === 'boolean') {
      setIncomeTabEnabled(newSettings.incomeTabEnabled);
    }
  }, []);

  // Loading gate — show blank screen matching background color
  if (loading || userName === null) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  // Show onboarding if no name set yet
  if (!userName) {
    return (
      <OnboardingScreen
        onDone={(name) => setUserName(name)}
      />
    );
  }

  return (
    <NavigationContainer>
      <RootStack
        incomeTabEnabled={incomeTabEnabled}
        onSettingsChange={handleSettingsChange}
      />
      <StatusBar style="light" backgroundColor={colors.background} translucent={false} />
    </NavigationContainer>
  );
}

// ─── Root export ──────────────────────────────────────────────────────────────
export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <CategoriesProvider>
            <AppInner />
          </CategoriesProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

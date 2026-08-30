import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  StatusBar,
  Share,
  Platform,
  Modal,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import Constants from 'expo-constants';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import GradientButton from '../components/GradientButton';
import { getSettings, saveSettings, exportAllData, importAllData, deleteAllData, SCHEMA_VERSION, getExpenses, getCreditCards, getIncome } from '../utils/storage';
import { encryptBackup, decryptBackup } from '../utils/crypto';
import { scanSmsForExpenses } from '../utils/smsReader';
import { getPendingSMSExpenses } from '../utils/smsParser';
import { formatLogsForExport, clearLogs } from '../utils/logger';

const THEME_OPTIONS = [
  { key: 'dark',   label: 'Dark',   icon: 'brightness-2' },
  { key: 'light',  label: 'Light',  icon: 'brightness-7' },
  { key: 'system', label: 'System', icon: 'brightness-auto' },
];

const APP_FEATURES = [
  { icon: 'receipt-long',          label: 'Expense Tracking',       desc: 'Add, edit & delete expenses with notes' },
  { icon: 'sms',                   label: 'Bank SMS Auto-Detect',   desc: 'Finds spends from bank SMS automatically — review before they\'re added' },
  { icon: 'auto-awesome',          label: 'Auto Category Detection', desc: 'Recognizes hundreds of known merchants and sorts spends on its own' },
  { icon: 'school',                label: 'Learned Categories',     desc: 'Categorize a merchant once — it\'s remembered for every future spend' },
  { icon: 'label',                 label: 'Custom Categories',      desc: 'Create your own with icon & color' },
  { icon: 'credit-card',           label: 'Credit Card Manager',    desc: 'Billing cycles, outstanding & due dates' },
  { icon: 'dashboard',             label: 'Smart Dashboard',        desc: 'Configurable metric cards at a glance' },
  { icon: 'pie-chart',             label: 'Multi-Category Charts',  desc: 'Bar, category & pie with total comparison' },
  { icon: 'view-agenda',           label: 'Day-wise Grouping',      desc: 'Group expenses by date in the list' },
  { icon: 'lock',                  label: 'Encrypted Backup',       desc: 'Export & restore with passphrase protection' },
  { icon: 'trending-up',           label: 'Income Tracking',        desc: 'Record income entries (enable in Features)' },
  { icon: 'brightness-2',          label: 'Dark / Light Theme',     desc: 'Three theme modes including system default' },
  { icon: 'wifi-off',              label: 'Offline First',          desc: 'No internet needed — all data stays on device' },
];

export default function SettingsScreen({ navigation, onSettingsChange }) {
  const { colors, themeMode, setThemeMode } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [settings, setSettings] = useState(null);
  const [userName, setUserName] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState('');
  const [incomeTabEnabled, setIncomeTabEnabled] = useState(false);
  const [smsAutoDetect, setSmsAutoDetect] = useState(true);
  const [useAiSmsParsing, setUseAiSmsParsing] = useState(false);

  // Passphrase modal state
  const [ppModal, setPpModal] = useState(null); // { mode: 'export' | 'import', onConfirm }
  const [ppInput, setPpInput] = useState('');
  const [ppVisible, setPpVisible] = useState(false); // show/hide passphrase text

  const loadSettings = useCallback(async () => {
    try {
      const s = await getSettings();
      setSettings(s);
      setUserName(s.userName || '');
      setMonthlyBudget(s.monthlyBudget ? String(s.monthlyBudget) : '');
      setIncomeTabEnabled(!!s.incomeTabEnabled);
      setSmsAutoDetect(s.smsAutoDetect !== false);
      setUseAiSmsParsing(!!s.useAiSmsParsing);
    } catch {}
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Persists one or more fields immediately (autosave on blur — no manual
  // Save button). Reads the latest stored settings rather than trusting
  // `settings` state, so a field's autosave can't clobber another field's
  // autosave that landed a moment earlier.
  const saveField = useCallback(
    async (patch) => {
      try {
        const s = await getSettings();
        const updated = { ...s, ...patch };
        setSettings(updated);
        await saveSettings(updated);
        if (onSettingsChange) onSettingsChange(updated);
      } catch {}
    },
    [onSettingsChange]
  );

  const handleToggleIncomeTab = useCallback(
    async (val) => {
      setIncomeTabEnabled(val);
      try {
        const s = await getSettings();
        s.incomeTabEnabled = val;
        await saveSettings(s);
        if (onSettingsChange) onSettingsChange(s);
      } catch {}
    },
    [onSettingsChange]
  );

  const handleToggleSmsAutoDetect = useCallback(
    async (val) => {
      setSmsAutoDetect(val);
      try {
        const s = await getSettings();
        s.smsAutoDetect = val;
        await saveSettings(s);
        if (onSettingsChange) onSettingsChange(s);
      } catch {}
    },
    [onSettingsChange]
  );

  // Opt-in, default off (see DEFAULT_SETTINGS in storage.js). When on, SMS
  // scanning tries Gemini/OpenRouter (using the user's own API keys) first
  // and only falls back to the regex parser on failure/offline — see
  // scanSmsForExpenses() in smsReader.js.
  const handleToggleAiSmsParsing = useCallback(
    async (val) => {
      setUseAiSmsParsing(val);
      try {
        const s = await getSettings();
        s.useAiSmsParsing = val;
        await saveSettings(s);
        if (onSettingsChange) onSettingsChange(s);
      } catch {}
    },
    [onSettingsChange]
  );

  const handleThemeChange = useCallback(
    async (mode) => {
      await setThemeMode(mode);
      try {
        const s = await getSettings();
        s.themeMode = mode;
        await saveSettings(s);
      } catch {}
    },
    [setThemeMode]
  );

  // ── Export ────────────────────────────────────────────────────────────────────
  const doExport = useCallback(async (passphrase) => {
    try {
      const result = await exportAllData();
      if (!result.success) {
        Alert.alert('Export Failed', result.error || 'Unknown error');
        return;
      }
      const namePart = userName.trim() ? `_${userName.trim().replace(/\s+/g, '_')}` : '';
      const datePart = new Date().toISOString().slice(0, 10);

      let payload, fileName;
      if (passphrase) {
        const json = JSON.stringify(result);
        const cipher = encryptBackup(json, passphrase);
        payload = JSON.stringify({ encrypted: true, appName: 'ExpenseTrackerPro', exportedAt: result.exportedAt, cipher });
        fileName = `ExpenseTracker${namePart}_${datePart}_encrypted.json`;
      } else {
        payload = JSON.stringify(result, null, 2);
        fileName = `ExpenseTracker${namePart}_${datePart}.json`;
      }

      await Share.share({ message: payload, title: fileName });
    } catch (err) {
      Alert.alert('Export Error', err.message || 'Could not export data.');
    }
  }, [userName]);

  // ── Diagnostics ──────────────────────────────────────────────────────────────
  // Bundles device/app info, DB counts (not the data itself — just sizes, to
  // keep this safe to hand to anyone), and recent log events into one text
  // blob so a UI glitch or a mis-parsed transaction can be described from a
  // file instead of from memory.
  const handleExportDiagnostics = useCallback(async () => {
    try {
      const [expenses, cards, income, logText] = await Promise.all([
        getExpenses().catch(() => []),
        getCreditCards().catch(() => []),
        getIncome().catch(() => []),
        formatLogsForExport(),
      ]);

      const header = [
        'ExpenseTracker Diagnostics',
        `Generated: ${new Date().toISOString()}`,
        `App version: ${Constants.expoConfig?.version || 'unknown'} (build ${Constants.expoConfig?.android?.versionCode ?? 'unknown'})`,
        `Schema version: ${SCHEMA_VERSION}`,
        `Platform: ${Platform.OS} ${Platform.Version}`,
        `Theme: ${themeMode}`,
        '',
        'Data counts:',
        `  Expenses: ${expenses.length}`,
        `  Credit cards: ${cards.length}`,
        `  Income entries: ${income.length}`,
        '',
        `── Recent events (last ${Math.min(300, logText.split('\n').length)} lines) ──`,
      ].join('\n');

      const payload = `${header}\n${logText}`;
      await Share.share({ message: payload, title: `ExpenseTracker-diagnostics_${new Date().toISOString().slice(0, 10)}.txt` });
    } catch (err) {
      Alert.alert('Export Failed', err.message || 'Could not build diagnostics.');
    }
  }, [themeMode]);

  const handleClearDiagnostics = useCallback(() => {
    Alert.alert('Clear Diagnostic Logs', 'This removes the locally recorded event log. Your expenses and other data are unaffected.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => clearLogs() },
    ]);
  }, []);

  const handleExport = useCallback(() => {
    setPpInput('');
    setPpVisible(false);
    setPpModal({
      mode: 'export',
      title: 'Export Backup',
      subtitle: 'Enter a passphrase to encrypt your backup, or leave blank to export plain.',
      confirmLabel: 'Export',
      onConfirm: (pp) => doExport(pp),
    });
  }, [doExport]);

  // ── Import ────────────────────────────────────────────────────────────────────
  const doImportData = useCallback(async (dataToImport, backupKeyMap, backupSchemaVersion) => {
    const importResult = await importAllData(dataToImport, backupKeyMap, backupSchemaVersion);
    if (importResult.success) {
      loadSettings();
      Alert.alert(
        'Import Successful',
        'Your data has been restored.',
        [{
          text: 'View Data',
          onPress: async () => {
            const s = await getSettings();
            if (onSettingsChange) onSettingsChange(s);
            if (navigation) navigation.navigate('Home');
          },
        }]
      );
    } else {
      Alert.alert('Import Failed', importResult.error || 'Unknown error');
    }
  }, [loadSettings, onSettingsChange, navigation]);

  const handleImport = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return;

      const asset = result.assets?.[0];
      if (!asset?.uri) { Alert.alert('Error', 'Could not read the selected file.'); return; }

      const text = await (await fetch(asset.uri)).text();
      let parsed;
      try { parsed = JSON.parse(text); }
      catch { Alert.alert('Invalid File', 'The selected file is not valid JSON.'); return; }

      // Encrypted backup
      if (parsed.encrypted === true && parsed.cipher) {
        setPpInput('');
        setPpVisible(false);
        setPpModal({
          mode: 'import',
          title: 'Encrypted Backup',
          subtitle: 'This backup is encrypted. Enter your passphrase to restore.',
          confirmLabel: 'Decrypt & Import',
          onConfirm: (pp) => {
            if (!pp.trim()) { Alert.alert('Error', 'Passphrase cannot be empty for an encrypted backup.'); return; }
            const decrypted = decryptBackup(parsed.cipher, pp.trim());
            if (!decrypted) { Alert.alert('Wrong Passphrase', 'Could not decrypt the backup. Please check your passphrase.'); return; }
            let inner;
            try { inner = JSON.parse(decrypted); }
            catch { Alert.alert('Corrupt Backup', 'Decrypted data is not valid.'); return; }
            const dataToImport = inner.data || inner;
            if (typeof dataToImport !== 'object') { Alert.alert('Invalid Backup', 'File does not appear to be an Expense Tracker backup.'); return; }
            Alert.alert('Import Backup', 'This will overwrite your existing data. Are you sure?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Import', style: 'destructive', onPress: () => doImportData(dataToImport, inner.keyMap || null, inner.schemaVersion || null) },
            ]);
          },
        });
        return;
      }

      // Plain backup
      const dataToImport = parsed.data || parsed;
      if (typeof dataToImport !== 'object') { Alert.alert('Invalid Backup', 'File does not appear to be an Expense Tracker backup.'); return; }
      Alert.alert('Import Backup', 'This will overwrite your existing data. Are you sure?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Import', style: 'destructive', onPress: () => doImportData(dataToImport, parsed.keyMap || null, parsed.schemaVersion || null) },
      ]);
    } catch (err) {
      Alert.alert('Import Error', err.message || 'Could not import data.');
    }
  }, [doImportData]);

  const handleScanSms = useCallback(async () => {
    const result = await scanSmsForExpenses();
    if (!result.ok) {
      if (result.reason === 'permission_denied') {
        Alert.alert('Permission Needed', 'SMS read permission was denied, so bank messages could not be scanned.');
      } else {
        Alert.alert('Scan Failed', 'Could not read SMS on this device.');
      }
      return;
    }
    // Check the total pending backlog, not just what this scan newly added —
    // items left over from a previous "Later" still need a way back into
    // SMSReview, otherwise a scan that finds 0 new messages strands them.
    const pending = await getPendingSMSExpenses();
    if (pending.length === 0) {
      Alert.alert('No New Expenses', 'No new bank spend messages were found.');
      return;
    }
    navigation.navigate('SMSReview');
  }, [navigation]);

  const closePpModal = useCallback(() => { setPpModal(null); setPpInput(''); }, []);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

      <View style={styles.header}>
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* Profile */}
        <SectionHeader title="Profile" colors={colors} />
        <View style={styles.card}>
          <FieldRow label="Your Name" colors={colors}>
            <TextInput style={styles.input} value={userName} onChangeText={setUserName}
              onBlur={() => saveField({ userName: userName.trim() })}
              placeholder="Enter your name" placeholderTextColor={colors.textMuted} />
          </FieldRow>
          <Divider colors={colors} />
          <FieldRow label="Monthly Budget (₹)" colors={colors}>
            <TextInput style={styles.input} value={monthlyBudget} onChangeText={setMonthlyBudget}
              onBlur={() => saveField({ monthlyBudget: parseFloat(monthlyBudget) || 0 })}
              placeholder="e.g. 30000" placeholderTextColor={colors.textMuted} keyboardType="decimal-pad" />
          </FieldRow>
        </View>

        {/* Appearance */}
        <SectionHeader title="Appearance" colors={colors} />
        <View style={styles.card}>
          <Text style={styles.themeLabel}>Theme Mode</Text>
          <View style={styles.themeRow}>
            {THEME_OPTIONS.map((opt) => {
              const active = themeMode === opt.key;
              return (
                <TouchableOpacity key={opt.key}
                  style={[styles.themeOption, active && styles.themeOptionActive]}
                  onPress={() => handleThemeChange(opt.key)} activeOpacity={0.75}>
                  <MaterialIcons name={opt.icon} size={20} color={active ? colors.white : colors.textSecondary} />
                  <Text style={[styles.themeOptionText, active && styles.themeOptionTextActive]}>{opt.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* App Features */}
        <SectionHeader title="App Features" colors={colors} />
        <View style={styles.card}>
          <ToggleRow label="Income Tab" sublabel="Show income tracking in navigation"
            value={incomeTabEnabled} onValueChange={handleToggleIncomeTab} colors={colors} />
          <Divider colors={colors} />
          <ToggleRow label="SMS Auto-Detect" sublabel="Scan bank SMS for new spends automatically on app open"
            value={smsAutoDetect} onValueChange={handleToggleSmsAutoDetect} colors={colors} />
          <Divider colors={colors} />
          <ToggleRow label="Use AI to Detect Expenses from Messages"
            value={useAiSmsParsing} onValueChange={handleToggleAiSmsParsing} colors={colors} />
          <Divider colors={colors} />
          <TouchableOpacity style={styles.actionRow} onPress={handleScanSms} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.primary}22` }]}>
              <MaterialIcons name="sms" size={20} color={colors.primary} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Scan SMS for Expenses</Text>
              <Text style={styles.actionSubtitle}>Auto-detect spends from bank SMS (HDFC, SBI, ICICI, Axis, Kotak, PNB, Union Bank, IndusInd + generic)</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
          <Divider colors={colors} />
          <TouchableOpacity style={styles.actionRow} onPress={() => navigation.navigate('MerchantCategories')} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.accent}22` }]}>
              <MaterialIcons name="school" size={20} color={colors.accent} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Learned Categories</Text>
              <Text style={styles.actionSubtitle}>Manage the merchants the app auto-categorizes for you</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Data Management */}
        <SectionHeader title="Data Management" colors={colors} />
        <View style={styles.card}>
          <TouchableOpacity style={styles.actionRow} onPress={handleExport} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.primary}22` }]}>
              <MaterialIcons name="upload" size={20} color={colors.primary} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Export Backup</Text>
              <Text style={styles.actionSubtitle}>Share data · optional passphrase encryption</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
          <Divider colors={colors} />
          <TouchableOpacity style={styles.actionRow} onPress={handleImport} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.success}22` }]}>
              <MaterialIcons name="download" size={20} color={colors.success} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Import Backup</Text>
              <Text style={styles.actionSubtitle}>Restore from plain or encrypted backup</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Support & Diagnostics */}
        <SectionHeader title="Support & Diagnostics" colors={colors} />
        <View style={styles.card}>
          <TouchableOpacity style={styles.actionRow} onPress={handleExportDiagnostics} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.primary}22` }]}>
              <MaterialIcons name="bug-report" size={20} color={colors.primary} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Export Diagnostics</Text>
              <Text style={styles.actionSubtitle}>App/device info + recent event log — share when reporting an issue</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
          <Divider colors={colors} />
          <TouchableOpacity style={styles.actionRow} onPress={handleClearDiagnostics} activeOpacity={0.7}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.textMuted}22` }]}>
              <MaterialIcons name="delete-sweep" size={20} color={colors.textMuted} />
            </View>
            <View style={styles.actionText}>
              <Text style={styles.actionTitle}>Clear Diagnostic Logs</Text>
              <Text style={styles.actionSubtitle}>Removes the locally recorded event log only</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Danger Zone */}
        <SectionHeader title="Danger Zone" colors={colors} />
        <View style={styles.card}>
          <TouchableOpacity style={styles.actionRow} activeOpacity={0.7} onPress={() => {
            Alert.alert('Delete All Data',
              'This will permanently delete ALL your expenses, credit cards, and settings.',
              [{ text: 'Cancel', style: 'cancel' },
               { text: 'Delete Everything', style: 'destructive', onPress: () => {
                 Alert.alert('Are you sure?', 'Last chance — all data will be erased.',
                   [{ text: 'Cancel', style: 'cancel' },
                    { text: 'Yes, Delete All', style: 'destructive', onPress: async () => {
                      await deleteAllData();
                      Alert.alert('Done', 'All data deleted. Please restart the app.');
                    }}]);
               }}]);
          }}>
            <View style={[styles.actionIcon, { backgroundColor: `${colors.danger}22` }]}>
              <MaterialIcons name="delete-forever" size={20} color={colors.danger} />
            </View>
            <View style={styles.actionText}>
              <Text style={[styles.actionTitle, { color: colors.danger }]}>Delete All Data</Text>
              <Text style={styles.actionSubtitle}>Erase everything and start fresh</Text>
            </View>
            <MaterialIcons name="chevron-right" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* About */}
        <SectionHeader title="About" colors={colors} />
        <View style={styles.card}>
          <View style={styles.appHeader}>
            <View style={[styles.appIconBox, { backgroundColor: colors.primary + '20' }]}>
              <MaterialIcons name="account-balance-wallet" size={28} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.appName, { color: colors.textPrimary }]}>Expense Tracker Pro</Text>
              <Text style={[styles.appVer, { color: colors.textSecondary }]}>
                v{Constants.expoConfig?.version || '3.3.0'} · Build {Constants.expoConfig?.android?.versionCode ?? 15}
              </Text>
            </View>
          </View>
          <Divider colors={colors} />
          <Text style={[styles.featuresTitle, { color: colors.textSecondary }]}>What's included</Text>
          {APP_FEATURES.map((f, i) => (
            <View key={f.label}>
              <View style={styles.featureRow}>
                <View style={[styles.featureIcon, { backgroundColor: colors.primary + '18' }]}>
                  <MaterialIcons name={f.icon} size={15} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.featureLabel, { color: colors.textPrimary }]}>{f.label}</Text>
                  <Text style={[styles.featureDesc, { color: colors.textSecondary }]}>{f.desc}</Text>
                </View>
              </View>
              {i < APP_FEATURES.length - 1 && <Divider colors={colors} />}
            </View>
          ))}
        </View>

        <View style={styles.bottomPad} />
      </ScrollView>

      {/* Passphrase Modal */}
      {ppModal && (
        <Modal visible transparent animationType="fade">
          <View style={styles.ppOverlay}>
            <View style={[styles.ppBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.ppIconRow, { backgroundColor: colors.primary + '18' }]}>
                <MaterialIcons name="lock" size={24} color={colors.primary} />
              </View>
              <Text style={[styles.ppTitle, { color: colors.textPrimary }]}>{ppModal.title}</Text>
              <Text style={[styles.ppSubtitle, { color: colors.textSecondary }]}>{ppModal.subtitle}</Text>

              <View style={[styles.ppInputWrap, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                <TextInput
                  style={[styles.ppInput, { color: colors.textPrimary }]}
                  value={ppInput}
                  onChangeText={setPpInput}
                  placeholder={ppModal.mode === 'export' ? 'Passphrase (optional)' : 'Enter passphrase'}
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!ppVisible}
                  autoFocus
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setPpVisible(v => !v)} style={styles.ppEye}>
                  <MaterialIcons name={ppVisible ? 'visibility-off' : 'visibility'} size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {ppModal.mode === 'export' && (
                <View style={[styles.ppHintBox, { backgroundColor: colors.surface }]}>
                  <MaterialIcons name="info-outline" size={13} color={colors.textMuted} />
                  <Text style={[styles.ppHint, { color: colors.textMuted }]}>
                    If you set a passphrase, you'll need it to restore this backup. Leave blank to export without encryption.
                  </Text>
                </View>
              )}

              <View style={styles.ppBtns}>
                <TouchableOpacity style={[styles.ppBtn, { backgroundColor: colors.surface }]} onPress={closePpModal}>
                  <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                {ppModal.mode === 'export' && (
                  <TouchableOpacity
                    style={[styles.ppBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
                    onPress={() => { closePpModal(); doExport(''); }}
                  >
                    <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>No Encryption</Text>
                  </TouchableOpacity>
                )}
                <GradientButton
                  label={ppModal.confirmLabel}
                  onPress={() => { const pp = ppInput.trim(); closePpModal(); ppModal.onConfirm(pp); }}
                  icon={<MaterialIcons name="lock" size={14} color="#fff" />}
                  fullWidth={false}
                  style={{ flex: 1, minWidth: 80 }}
                />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────
function SectionHeader({ title, colors }) {
  return (
    <Text style={{
      fontSize: 12, fontWeight: '700', color: colors.textSecondary,
      textTransform: 'uppercase', letterSpacing: 0.8,
      marginTop: 20, marginBottom: 8, marginLeft: 4,
    }}>{title}</Text>
  );
}
function Divider({ colors }) {
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 2 }} />;
}
function FieldRow({ label, children, colors }) {
  return (
    <View style={{ paddingVertical: 10 }}>
      <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 4, fontWeight: '600' }}>{label}</Text>
      {children}
    </View>
  );
}
function ToggleRow({ label, sublabel, value, onValueChange, colors }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, color: colors.textPrimary, fontWeight: '500' }}>{label}</Text>
        {sublabel ? <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{sublabel}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onValueChange}
        trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.white} />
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
    scroll: { flex: 1 },
    scrollContent: { padding: 16, paddingTop: 4 },
    card: {
      backgroundColor: colors.card, borderRadius: 14,
      paddingHorizontal: 14, paddingVertical: 4,
      borderWidth: 1, borderColor: colors.border,
    },
    input: { fontSize: 15, color: colors.textPrimary, paddingVertical: 0 },
    themeLabel: {
      fontSize: 12, fontWeight: '600', color: colors.textSecondary,
      marginTop: 12, marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5,
    },
    themeRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
    themeOption: {
      flex: 1, flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      paddingVertical: 10, borderRadius: 10, backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.border, gap: 4,
    },
    themeOptionActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    themeOptionText: { fontSize: 12, color: colors.textSecondary, fontWeight: '500' },
    themeOptionTextActive: { color: colors.white, fontWeight: '700' },
    actionRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 },
    actionIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    actionText: { flex: 1 },
    actionTitle: { fontSize: 15, fontWeight: '600', color: colors.textPrimary },
    actionSubtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    // About
    appHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
    appIconBox: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    appName: { fontSize: 16, fontWeight: '800' },
    appVer: { fontSize: 12, marginTop: 2 },
    featuresTitle: {
      fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6,
      marginTop: 10, marginBottom: 6,
    },
    featureRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 9 },
    featureIcon: { width: 28, height: 28, borderRadius: 7, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
    featureLabel: { fontSize: 13, fontWeight: '600' },
    featureDesc: { fontSize: 11, marginTop: 1 },
    // Passphrase modal
    ppOverlay: {
      flex: 1, backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'center', alignItems: 'center', padding: 24,
    },
    ppBox: {
      width: '100%', borderRadius: 20, padding: 20,
      borderWidth: 1, alignItems: 'center',
    },
    ppIconRow: {
      width: 52, height: 52, borderRadius: 16,
      alignItems: 'center', justifyContent: 'center', marginBottom: 12,
    },
    ppTitle: { fontSize: 17, fontWeight: '800', marginBottom: 6, textAlign: 'center' },
    ppSubtitle: { fontSize: 13, textAlign: 'center', marginBottom: 16, lineHeight: 18 },
    ppInputWrap: {
      flexDirection: 'row', alignItems: 'center',
      borderWidth: 1, borderRadius: 12,
      paddingHorizontal: 12, marginBottom: 10, width: '100%',
    },
    ppInput: { flex: 1, fontSize: 15, paddingVertical: 12 },
    ppEye: { padding: 4 },
    ppHintBox: {
      flexDirection: 'row', gap: 6, padding: 10,
      borderRadius: 10, marginBottom: 16, width: '100%', alignItems: 'flex-start',
    },
    ppHint: { flex: 1, fontSize: 11, lineHeight: 16 },
    ppBtns: { flexDirection: 'row', gap: 8, width: '100%', flexWrap: 'wrap' },
    ppBtn: {
      flex: 1, flexDirection: 'row', gap: 4,
      alignItems: 'center', justifyContent: 'center',
      paddingVertical: 13, borderRadius: 12, minWidth: 80,
    },
    bottomPad: { height: 40 },
  });
}

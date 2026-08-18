import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  ScrollView,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import GradientButton from '../components/GradientButton';
import { getSettings, saveSettings } from '../utils/storage';

const AVATARS = ['👤','👨','👩','👧','👦','👩‍💼','👨‍💼','👨‍💻','👩‍💻'];

export default function OnboardingScreen({ onDone }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [name, setName] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState(0);
  const [saving, setSaving] = useState(false);

  const handleContinue = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      const s = await getSettings();
      await saveSettings({ ...s, userName: trimmed, avatar: AVATARS[selectedAvatar] });
      onDone(trimmed);
    } catch {
      onDone(trimmed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <ScrollView
        contentContainerStyle={styles.inner}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* App branding */}
        <View style={styles.brandWrap}>
          <View style={styles.iconCircle}>
            <MaterialIcons name="account-balance-wallet" size={48} color="#C9A227" />
          </View>
          <Text style={styles.appName}>Expense Tracker Pro</Text>
          <Text style={styles.tagline}>Your personal finance companion</Text>
        </View>

        {/* Name section */}
        <Text style={styles.heading}>What should we call you?</Text>
        <Text style={styles.subheading}>Choose an avatar and enter your name</Text>

        {/* Avatar grid */}
        <View style={styles.avatarGrid}>
          {AVATARS.map((emoji, idx) => (
            <TouchableOpacity
              key={idx}
              style={[styles.avatarBtn, selectedAvatar === idx && styles.avatarBtnSelected]}
              onPress={() => setSelectedAvatar(idx)}
              activeOpacity={0.7}
            >
              <Text style={styles.avatarEmoji}>{emoji}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Name input */}
        <View style={styles.inputRow}>
          <Text style={styles.inputAvatar}>{AVATARS[selectedAvatar]}</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="Enter your name..."
            placeholderTextColor={colors.textMuted}
            returnKeyType="done"
            onSubmitEditing={handleContinue}
          />
        </View>

        {/* Continue button */}
        <GradientButton
          label={saving ? 'Setting up…' : 'Continue'}
          onPress={handleContinue}
          disabled={!name.trim()}
          loading={saving}
          icon={<MaterialIcons name="arrow-forward" size={20} color="#fff" />}
          iconPosition="right"
          style={styles.btn}
        />

        {/* Pagination dots */}
        <View style={styles.dots}>
          <View style={[styles.dot, styles.dotActive]} />
          <View style={styles.dot} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    inner: {
      alignItems: 'center',
      paddingHorizontal: 28,
      paddingTop: 60,
      paddingBottom: 40,
    },
    brandWrap: {
      alignItems: 'center',
      marginBottom: 36,
    },
    iconCircle: {
      width: 90,
      height: 90,
      borderRadius: 45,
      backgroundColor: '#1A2540',
      borderWidth: 2,
      borderColor: '#C9A227',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 14,
    },
    appName: {
      fontSize: 24,
      fontWeight: '800',
      color: colors.textPrimary,
      marginBottom: 4,
    },
    tagline: {
      fontSize: 13,
      color: colors.textSecondary,
    },
    heading: {
      fontSize: 22,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 6,
      textAlign: 'center',
    },
    subheading: {
      fontSize: 13,
      color: colors.textSecondary,
      marginBottom: 24,
      textAlign: 'center',
    },
    avatarGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: 10,
      marginBottom: 28,
    },
    avatarBtn: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#1A2540',
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarBtnSelected: {
      borderWidth: 2.5,
      borderColor: '#C9A227',
    },
    avatarEmoji: {
      fontSize: 28,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      width: '100%',
      backgroundColor: '#1A2540',
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 4,
      marginBottom: 20,
      borderWidth: 1,
      borderColor: colors.border,
    },
    inputAvatar: {
      fontSize: 24,
      marginRight: 10,
    },
    input: {
      flex: 1,
      fontSize: 16,
      color: colors.textPrimary,
      paddingVertical: 14,
    },
    btn: {
      marginBottom: 24,
    },
    dots: {
      flexDirection: 'row',
      gap: 8,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.border,
    },
    dotActive: {
      width: 24,
      backgroundColor: colors.primary,
    },
  });
}

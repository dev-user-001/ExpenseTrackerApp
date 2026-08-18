import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import GradientButton from './GradientButton';

// Replaces the native Alert.alert() that used to fire for "new SMS spends
// found" — a plain OS dialog stood out against the rest of the bold/vibrant
// reskin, so this reuses the same gradient language as the budget card / FAB.
export default function SmsPendingModal({ visible, count, onLater, onReview }) {
  const { colors, gradients } = useTheme();
  const styles = React.useMemo(() => makeStyles(colors), [colors]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onLater}>
      <View style={styles.overlay}>
        <View style={styles.box}>
          <LinearGradient
            colors={gradients.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.header}
          >
            <View style={styles.iconCircle}>
              <MaterialIcons name="sms" size={26} color="#FFFFFF" />
            </View>
            <Text style={styles.headerTitle}>
              {count} Transaction{count !== 1 ? 's' : ''} Pending Review
            </Text>
          </LinearGradient>

          <View style={styles.body}>
            <Text style={styles.bodyText}>
              {count === 1
                ? 'A bank spend was detected from SMS. Review and categorize it now?'
                : `${count} bank spends were detected from SMS. Review and categorize them now?`}
            </Text>

            <GradientButton label="Review Now" onPress={onReview} style={styles.reviewBtn} />
            <TouchableOpacity onPress={onLater} style={styles.laterBtn} activeOpacity={0.7}>
              <Text style={styles.laterText}>Later</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function makeStyles(colors) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 28,
    },
    box: {
      width: '100%',
      maxWidth: 400,
      borderRadius: 20,
      overflow: 'hidden',
      backgroundColor: colors.card,
    },
    header: {
      paddingTop: 28,
      paddingBottom: 22,
      paddingHorizontal: 20,
      alignItems: 'center',
    },
    iconCircle: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: 'rgba(255,255,255,0.2)',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: '800',
      color: '#FFFFFF',
      textAlign: 'center',
    },
    body: { padding: 20 },
    bodyText: {
      fontSize: 14,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: 20,
    },
    reviewBtn: { marginBottom: 10 },
    laterBtn: { alignItems: 'center', paddingVertical: 6 },
    laterText: { fontSize: 14, color: colors.textSecondary, fontWeight: '600' },
  });
}

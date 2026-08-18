import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';

// Shared primary-CTA button for the bold/vibrant theme — every "Save",
// "Continue", "Add" action across the app should render through this
// instead of a flat colors.primary fill, so the app reads as one gradient
// language rather than each screen inventing its own.
export default function GradientButton({
  label,
  onPress,
  icon,
  disabled = false,
  loading = false,
  gradient,
  style,
  textStyle,
  fullWidth = true,
  compact = false,
  iconPosition = 'left',
}) {
  const { colors, gradients } = useTheme();
  const activeGradient = disabled ? [colors.border, colors.border] : (gradient || gradients.primary);

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      style={[fullWidth && styles.fullWidth, style]}
    >
      <LinearGradient
        colors={activeGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={compact ? styles.gradientCompact : styles.gradient}
      >
        {loading ? (
          <ActivityIndicator color={colors.white} size={compact ? 'small' : 'small'} />
        ) : (
          <View style={styles.content}>
            {icon && iconPosition === 'left' ? icon : null}
            <Text style={[compact ? styles.textCompact : styles.text, textStyle]}>{label}</Text>
            {icon && iconPosition === 'right' ? icon : null}
          </View>
        )}
      </LinearGradient>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  fullWidth: { width: '100%' },
  gradient: {
    borderRadius: 14,
    paddingVertical: 15,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradientCompact: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  textCompact: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
});

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Share } from 'react-native';
import { logError } from '../utils/logger';

// Catches render-time errors that ErrorUtils.setGlobalHandler misses (React
// only ever reports those to an error boundary, never to the global
// handler). Without this, a render crash was previously a silent white
// screen with nothing in the diagnostics export to explain why.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    logError('render_error', error?.message || 'Unknown render error', {
      stack: error?.stack,
      componentStack: info?.componentStack,
    });
  }

  handleShare = () => {
    const { error } = this.state;
    Share.share({
      message: `ExpenseTracker crash report\n\n${error?.message || ''}\n\n${error?.stack || ''}`,
    });
  };

  render() {
    if (this.state.error) {
      return (
        <View style={styles.wrap}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.msg}>{this.state.error?.message || 'Unknown error'}</Text>
          <Text style={styles.hint}>
            This has been recorded to the app's diagnostic log — you can export it from
            Settings → Export Diagnostics.
          </Text>
          <TouchableOpacity style={styles.btn} onPress={this.handleShare}>
            <Text style={styles.btnTxt}>Share Crash Details</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#080C14' },
  title: { fontSize: 18, fontWeight: '800', color: '#FFFFFF', marginBottom: 8 },
  msg: { fontSize: 13, color: '#8899AA', textAlign: 'center', marginBottom: 16 },
  hint: { fontSize: 12, color: '#556677', textAlign: 'center', marginBottom: 20 },
  btn: { backgroundColor: '#4C93F0', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10 },
  btnTxt: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
});

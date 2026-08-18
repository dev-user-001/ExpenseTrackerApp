import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';

// A soft fade at the trailing edge of a horizontally-scrolling row, so
// content that continues off-screen reads as "scroll for more" instead
// of an abrupt hard cut. `color` should match the screen's background.
export default function ScrollEdgeFade({ color, width = 28 }) {
  return (
    <Svg
      width={width}
      style={styles.fade}
      pointerEvents="none"
    >
      <Defs>
        <LinearGradient id="edgeFade" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={color} stopOpacity="0" />
          <Stop offset="1" stopColor={color} stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#edgeFade)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
  },
});

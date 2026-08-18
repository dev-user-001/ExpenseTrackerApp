import React, { useRef } from 'react';
import { Animated, PanResponder, View, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

const DELETE_WIDTH = 75;

export default function SwipeableRow({ children, onDelete, colors }) {
  const translateX = useRef(new Animated.Value(0)).current;

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) =>
        Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 8,
      onPanResponderMove: (_, { dx }) => {
        if (dx < 0) translateX.setValue(Math.max(dx, -DELETE_WIDTH));
      },
      onPanResponderRelease: (_, { dx }) => {
        if (dx < -DELETE_WIDTH / 2) {
          Animated.spring(translateX, {
            toValue: -DELETE_WIDTH,
            useNativeDriver: true,
            tension: 80,
            friction: 10,
          }).start();
        } else {
          Animated.spring(translateX, {
            toValue: 0,
            useNativeDriver: true,
            tension: 80,
            friction: 10,
          }).start();
        }
      },
    })
  ).current;

  const close = () =>
    Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();

  return (
    <View style={styles.wrapper}>
      <View style={[styles.deleteArea, { backgroundColor: colors.danger }]}>
        <TouchableOpacity
          style={styles.deleteTouch}
          onPress={() => { close(); onDelete(); }}
        >
          <MaterialIcons name="delete" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <Animated.View
        style={{ transform: [{ translateX }] }}
        {...panResponder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { overflow: 'hidden', borderRadius: 12, marginBottom: 8 },
  deleteArea: {
    position: 'absolute', right: 0, top: 0, bottom: 0,
    width: DELETE_WIDTH, justifyContent: 'center', alignItems: 'center',
    borderRadius: 12,
  },
  deleteTouch: {
    flex: 1, width: '100%',
    justifyContent: 'center', alignItems: 'center',
  },
});

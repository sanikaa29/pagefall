/**
 * The big heart that pops in the middle of a card on double-tap, like
 * Instagram: it grows past full size, settles, then fades out.
 *
 * Increase `trigger` (e.g. trigger + 1) to play the animation again.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';

export function HeartPop({ trigger, color }: { trigger: number; color: string }) {
  const [progress] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (trigger === 0) return; // nothing to play on first render
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 800,
      easing: Easing.out(Easing.quad),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [trigger, progress]);

  // 0 → 0.25: pop in and overshoot; 0.25 → 0.4: settle; 0.6 → 1: fade out.
  const scale = progress.interpolate({ inputRange: [0, 0.25, 0.4, 1], outputRange: [0.3, 1.2, 1, 1] });
  const opacity = progress.interpolate({ inputRange: [0, 0.1, 0.6, 1], outputRange: [0, 1, 1, 0] });

  return (
    <Animated.View pointerEvents="none" style={[styles.center, { opacity, transform: [{ scale }] }]}>
      <Ionicons name="heart" size={110} color={color} style={styles.shadow} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  shadow: { textShadowColor: '#0006', textShadowRadius: 18, textShadowOffset: { width: 0, height: 4 } },
});

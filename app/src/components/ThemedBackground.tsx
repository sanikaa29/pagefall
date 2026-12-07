/**
 * Full-screen genre background that cross-fades when the theme changes
 * (e.g. swiping from a Horror card to a Romance card).
 *
 * It keeps two layers: the previous theme underneath and the new theme on
 * top, fading the top layer in from transparent over ~0.45 s.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import type { GenreTheme } from '@/lib/themes';
import { Atmosphere } from './Atmosphere';

export function ThemedBackground({ theme }: { theme: GenreTheme }) {
  const [current, setCurrent] = useState(theme);
  const [previous, setPrevious] = useState(theme);
  const [fade] = useState(() => new Animated.Value(1));

  // When a new theme arrives, the old one becomes the bottom layer.
  // (Updating state during render like this is React's documented way to
  // react to a changed prop without an extra render pass.)
  if (theme.key !== current.key) {
    setPrevious(current);
    setCurrent(theme);
  }

  // Fade the new top layer in.
  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 450, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [current.key, fade]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Layer theme={previous} />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: fade }]}>
        <Layer theme={current} />
      </Animated.View>
    </View>
  );
}

function Layer({ theme }: { theme: GenreTheme }) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <LinearGradient colors={theme.screen} style={StyleSheet.absoluteFill} />
      <Atmosphere pattern={theme.screenPattern} />
    </View>
  );
}

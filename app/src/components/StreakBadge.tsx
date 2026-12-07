/**
 * The streak badge in the header: a ring that fills toward today's page goal,
 * a flame in the middle, and the streak's day count beside it.
 *
 *   ◔🔥 3     ring = today's pages / goal, 3 = days in a row the goal was met
 *
 * The flame is an outline until today's goal is met, then filled. When the
 * goal is reached the ring gives one soft pulse and a few sparks fly out:
 * a light celebration, with no pop-up to dismiss.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useGoalCelebration, useReading } from '@/lib/reading';
import { FONTS } from '@/lib/theme';

const SIZE = 44; // touch target and ring size
const STROKE = 3;
const RADIUS = (SIZE - STROKE) / 2 - 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const SPARKS = 8;

type Props = { color: string; onPress: () => void };

export function StreakBadge({ color, onPress }: Props) {
  const { todayPages, goal, goalMet, streak } = useReading();
  const celebrate = useGoalCelebration();
  const [anim] = useState(() => new Animated.Value(0));

  // Play the pulse + sparks each time `celebrate` goes up.
  useEffect(() => {
    if (celebrate === 0) return;
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 900,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [celebrate, anim]);

  const progress = Math.min(1, todayPages / Math.max(1, goal));
  const pulse = anim.interpolate({ inputRange: [0, 0.3, 1], outputRange: [1, 1.18, 1] });
  const sparkOpacity = anim.interpolate({ inputRange: [0, 0.15, 0.8, 1], outputRange: [0, 1, 0.6, 0] });
  const sparkDistance = anim.interpolate({ inputRange: [0, 1], outputRange: [12, 30] });

  const label = `${streak}-day streak. ${Math.min(todayPages, goal)} of ${goal} pages today${goalMet ? ', goal reached' : ''}.`;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.wrap} hitSlop={4}>
      <Animated.View style={[styles.ring, { transform: [{ scale: pulse }] }]}>
        <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
          {/* Faint full track, then the progress arc starting at 12 o'clock. */}
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke={color} strokeOpacity={0.22} strokeWidth={STROKE} fill="none" />
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke={color}
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        </Svg>
        <Ionicons name={goalMet ? 'flame' : 'flame-outline'} size={19} color={color} />

        {/* Sparks: small dots flying outward from the ring. */}
        {Array.from({ length: SPARKS }, (_, i) => {
          const angle = (i / SPARKS) * 2 * Math.PI;
          return (
            <Animated.View
              key={i}
              pointerEvents="none"
              style={[
                styles.spark,
                {
                  backgroundColor: color,
                  opacity: sparkOpacity,
                  transform: [
                    { translateX: Animated.multiply(sparkDistance, Math.cos(angle)) },
                    { translateY: Animated.multiply(sparkDistance, Math.sin(angle)) },
                  ],
                },
              ]}
            />
          );
        })}
      </Animated.View>
      <Text style={[styles.count, { color }]}>{streak}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', minHeight: SIZE, paddingRight: 4 },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  spark: { position: 'absolute', width: 4, height: 4, borderRadius: 2 },
  count: { fontFamily: FONTS.uiMedium, fontSize: 15, marginLeft: 2, minWidth: 10 },
});

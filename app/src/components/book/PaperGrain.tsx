/**
 * A very faint paper grain, drawn in code: a tile of tiny dots in random
 * (but fixed) places, repeated across the page with an SVG pattern. Plus a
 * soft darkening toward the page edges, like real paper catching less light.
 */
import { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';

const TILE = 120;

// A fixed pseudo-random sequence (the same dots on every page and every run).
function dots() {
  let seed = 7;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 170 }, () => ({ x: next() * TILE, y: next() * TILE, r: 0.35 + next() * 0.65, o: 0.35 + next() * 0.65 }));
}
const DOTS = dots();

export function PaperGrain({ color, opacity, edge = 0.06 }: { color: string; opacity: number; edge?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id={`g${id}`} width={TILE} height={TILE} patternUnits="userSpaceOnUse">
          {DOTS.map((d, i) => (
            <Circle key={i} cx={d.x} cy={d.y} r={d.r} fill={color} opacity={d.o} />
          ))}
        </Pattern>
        <RadialGradient id={`v${id}`} cx="50%" cy="45%" r="75%">
          <Stop offset="0.6" stopColor={color} stopOpacity={0} />
          <Stop offset="1" stopColor={color} stopOpacity={edge} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#g${id})`} opacity={opacity} />
      <Rect width="100%" height="100%" fill={`url(#v${id})`} />
    </Svg>
  );
}

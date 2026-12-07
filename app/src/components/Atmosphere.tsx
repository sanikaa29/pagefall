/**
 * Faint SVG "atmosphere" drawn over a gradient: no image files, just shapes.
 *
 *   vignette  edges fade towards a colour (Horror, Fantasy, Classic)
 *   fog       two soft drifting bands of mist (Mystery)
 *   glow      two warm blurry blooms (Romance)
 *   stars     a tile of tiny dots of different sizes (Sci-fi)
 *   grid      a map grid with every fourth line stronger (Adventure)
 */
import { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Defs, Ellipse, Path, Pattern as SvgPattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { Pattern } from '@/lib/themes';

// Star positions in a 160×160 tile: [x, y, radius, brightness 0..1].
const STARS: [number, number, number, number][] = [
  [12, 18, 1.1, 0.9], [47, 6, 0.6, 0.5], [83, 31, 0.8, 0.7], [131, 12, 1.3, 1],
  [150, 58, 0.6, 0.4], [104, 72, 0.9, 0.6], [62, 55, 0.5, 0.4], [21, 79, 0.7, 0.6],
  [37, 121, 1.2, 0.9], [78, 104, 0.6, 0.5], [118, 133, 0.8, 0.7], [146, 101, 0.5, 0.4],
  [9, 148, 0.6, 0.5], [92, 152, 1, 0.8], [60, 140, 0.5, 0.3],
];

export function Atmosphere({ pattern }: { pattern: Pattern }) {
  // SVG ids must be unique on a web page, and React ids contain ":" which
  // can't be used inside url(#...), so strip it.
  const id = 'atm' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const { kind, color, opacity } = pattern;
  if (kind === 'none' || opacity <= 0) return null;

  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      {kind === 'vignette' && (
        <>
          <Defs>
            <RadialGradient id={id} cx="50%" cy="45%" r="75%">
              <Stop offset="0.55" stopColor={color} stopOpacity={0} />
              <Stop offset="1" stopColor={color} stopOpacity={opacity} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </>
      )}

      {(kind === 'fog' || kind === 'glow') && (
        <>
          <Defs>
            <RadialGradient id={id} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={color} stopOpacity={opacity} />
              <Stop offset="1" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          {kind === 'fog' ? (
            <>
              <Ellipse cx="25%" cy="28%" rx="80%" ry="16%" fill={`url(#${id})`} />
              <Ellipse cx="80%" cy="74%" rx="75%" ry="14%" fill={`url(#${id})`} />
            </>
          ) : (
            <>
              <Ellipse cx="15%" cy="12%" rx="60%" ry="35%" fill={`url(#${id})`} />
              <Ellipse cx="95%" cy="85%" rx="55%" ry="32%" fill={`url(#${id})`} />
            </>
          )}
        </>
      )}

      {kind === 'stars' && (
        <>
          <Defs>
            <SvgPattern id={id} width={160} height={160} patternUnits="userSpaceOnUse">
              {STARS.map(([x, y, r, b], i) => (
                <Circle key={i} cx={x} cy={y} r={r} fill={color} fillOpacity={b * opacity} />
              ))}
            </SvgPattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </>
      )}

      {kind === 'grid' && (
        <>
          <Defs>
            <SvgPattern id={id} width={128} height={128} patternUnits="userSpaceOnUse">
              {/* Fine lines every 32 px, a stronger line every 128 px. */}
              <Path d="M32 0V128M64 0V128M96 0V128M0 32H128M0 64H128M0 96H128" stroke={color} strokeOpacity={opacity * 0.6} strokeWidth={0.75} />
              <Path d="M0 0V128M0 0H128" stroke={color} strokeOpacity={opacity} strokeWidth={1.25} />
            </SvgPattern>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#${id})`} />
        </>
      )}
    </Svg>
  );
}

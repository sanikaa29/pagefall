/**
 * A book's cover, designed in code: no downloaded images. The genre's theme
 * gives the colours (paper.ts coverColors: its accent, deepened, with the
 * contrast-checked button text colour for the type), and each genre has its
 * own emblem made only of SVG shapes:
 *
 *   Mystery    a magnifying glass over a keyhole
 *   Horror     a full moon over a crooked house and bare branches, with bats
 *   Romance    two interlaced rings and a heart
 *   Adventure  a compass rose over waves
 *   Sci-fi     a ringed planet, a moon and stars
 *   Fantasy    a castle on a hill under a crescent moon
 *   Classic    a laurel wreath around a diamond
 *
 * Layout: a double frame, "GENRE · YEAR" at the top, the emblem, then the
 * title (sized to its length) and the author.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Polygon, Rect } from 'react-native-svg';
import type { Book } from '@/lib/data';
import { coverColors } from '@/lib/paper';
import { FONTS } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';

type Props = { book: Book; theme: GenreTheme; width: number; height: number; serif: { regular: string; italic: string; medium: string } };

export function Cover({ book, theme, width, height, serif }: Props) {
  const c = coverColors(theme.accent, theme.onAccent);
  const inset = Math.round(width * 0.05);
  const emblem = Math.min(width * 0.62, height * 0.36);
  const long = book.title.length;
  const titleSize = Math.round(Math.min(width * (long > 28 ? 0.075 : long > 16 ? 0.092 : 0.112), 46));
  const meta = [book.genre.toUpperCase(), book.year ? String(book.year) : null].filter(Boolean).join('  ·  ');

  return (
    <View style={[styles.cover, { width, height }]} accessible accessibilityLabel={`Cover: ${book.title} by ${book.author}`}>
      <LinearGradient colors={[c.top, c.bottom]} style={StyleSheet.absoluteFill} />
      {/* Light falling across the cover, and the spine's crease on the left. */}
      <LinearGradient
        colors={['#ffffff1f', '#ffffff00', '#00000022']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient colors={['#00000040', '#00000000']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.spine} />
      <View style={[styles.frame, { margin: inset, borderColor: c.frame }]}>
        <View style={[styles.innerFrame, { borderColor: c.frame }]}>
          <Text style={[styles.meta, { color: c.ink }]}>{meta}</Text>
          <Svg width={emblem} height={emblem} viewBox="0 0 200 200">
            <Emblem genre={book.genre} m={c.motif} f={c.frame} k={c.ink} />
          </Svg>
          <View style={styles.titles}>
            <Text
              style={[styles.title, { color: c.ink, fontFamily: serif.medium, fontSize: titleSize, lineHeight: Math.round(titleSize * 1.18) }]}
              numberOfLines={4}
              adjustsFontSizeToFit
            >
              {book.title}
            </Text>
            <View style={[styles.rule, { backgroundColor: c.frame }]} />
            <Text style={[styles.author, { color: c.ink, fontFamily: serif.italic, fontSize: Math.max(13, Math.round(titleSize * 0.46)) }]} numberOfLines={2}>
              {book.author}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/** The genre's emblem, in a 200 x 200 box. m = shapes, f = highlights, k = small details. */
function Emblem({ genre, m, f, k }: { genre: string; m: string; f: string; k: string }) {
  switch (genre) {
    case 'Mystery':
      return (
        <G>
          <Circle cx={88} cy={88} r={64} fill={m} opacity={0.35} />
          <Circle cx={88} cy={88} r={58} stroke={f} strokeWidth={9} fill="none" />
          <Line x1={130} y1={130} x2={178} y2={178} stroke={f} strokeWidth={16} strokeLinecap="round" />
          <Circle cx={88} cy={74} r={14} fill={k} opacity={0.85} />
          <Polygon points="80,82 96,82 102,118 74,118" fill={k} opacity={0.85} />
          <Path d="M52 64 Q60 44 82 38" stroke={k} strokeWidth={4} strokeLinecap="round" fill="none" opacity={0.6} />
        </G>
      );
    case 'Horror':
      return (
        <G>
          <Circle cx={112} cy={72} r={48} fill={f} opacity={0.9} />
          <Circle cx={98} cy={64} r={8} fill={m} opacity={0.5} />
          <Circle cx={126} cy={88} r={5} fill={m} opacity={0.5} />
          <Path d="M20 196 L20 132 L48 104 L76 132 L76 196 Z" fill={m} />
          <Rect x={40} y={140} width={14} height={20} fill={f} opacity={0.8} />
          <Path d="M110 196 L112 150 Q120 128 146 116 M114 160 Q128 150 150 150 M118 140 Q104 124 96 128" stroke={m} strokeWidth={6} strokeLinecap="round" fill="none" />
          <Path d="M0 196 Q100 176 200 196 L200 200 L0 200 Z" fill={m} />
          {[
            [40, 40],
            [62, 26],
            [160, 140],
          ].map(([x, y], i) => (
            <Path key={i} d={`M${x - 12} ${y} Q${x - 6} ${y - 7} ${x} ${y} Q${x + 6} ${y - 7} ${x + 12} ${y} Q${x + 6} ${y - 2} ${x} ${y + 4} Q${x - 6} ${y - 2} ${x - 12} ${y} Z`} fill={k} opacity={0.75} />
          ))}
        </G>
      );
    case 'Romance':
      return (
        <G>
          <Circle cx={78} cy={104} r={52} stroke={m} strokeWidth={10} fill="none" />
          <Circle cx={122} cy={104} r={52} stroke={f} strokeWidth={10} fill="none" />
          <Path d="M100 150 C60 122 64 82 88 82 C96 82 100 90 100 96 C100 90 104 82 112 82 C136 82 140 122 100 150 Z" fill={k} opacity={0.9} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Circle key={i} cx={100 + 86 * Math.cos((i * Math.PI) / 3)} cy={104 + 86 * Math.sin((i * Math.PI) / 3)} r={4} fill={f} opacity={0.8} />
          ))}
        </G>
      );
    case 'Adventure':
      return (
        <G>
          <Circle cx={100} cy={88} r={70} stroke={f} strokeWidth={3} fill="none" />
          <Circle cx={100} cy={88} r={58} fill={m} opacity={0.35} />
          <Polygon points="100,18 112,88 100,158 88,88" fill={f} />
          <Polygon points="30,88 100,76 170,88 100,100" fill={k} opacity={0.75} />
          <Polygon points="100,18 112,88 100,88" fill={k} opacity={0.9} />
          <Polygon points="52,40 104,84 96,92" fill={f} opacity={0.6} />
          <Polygon points="148,136 96,92 104,84" fill={f} opacity={0.6} />
          <Circle cx={100} cy={88} r={7} fill={k} />
          <Path d="M10 178 Q30 166 50 178 T90 178 T130 178 T170 178 T210 178" stroke={f} strokeWidth={5} fill="none" strokeLinecap="round" />
          <Path d="M0 194 Q20 182 40 194 T80 194 T120 194 T160 194 T200 194" stroke={m} strokeWidth={5} fill="none" strokeLinecap="round" />
        </G>
      );
    case 'Sci-fi':
      return (
        <G>
          {[
            [24, 30, 2.5],
            [176, 22, 2],
            [160, 60, 1.6],
            [30, 150, 2],
            [186, 170, 2.6],
            [60, 186, 1.6],
            [14, 92, 1.4],
          ].map(([x, y, r], i) => (
            <Circle key={i} cx={x} cy={y} r={r} fill={k} opacity={0.9} />
          ))}
          <Circle cx={100} cy={104} r={52} fill={m} />
          <Path d="M58 86 Q100 74 142 92" stroke={f} strokeWidth={6} opacity={0.5} fill="none" />
          <Path d="M52 112 Q100 100 148 120" stroke={f} strokeWidth={5} opacity={0.35} fill="none" />
          <Ellipse cx={100} cy={106} rx={90} ry={22} stroke={f} strokeWidth={6} fill="none" transform="rotate(-16 100 106)" />
          <Circle cx={158} cy={44} r={13} fill={f} />
        </G>
      );
    case 'Fantasy':
      return (
        <G>
          <Path d="M150 30 A28 28 0 1 0 172 70 A22 22 0 1 1 150 30 Z" fill={f} />
          {[
            [30, 40],
            [70, 22],
            [112, 46],
            [184, 108],
          ].map(([x, y], i) => (
            <Polygon key={i} points={`${x},${y - 6} ${x + 2},${y - 2} ${x + 6},${y} ${x + 2},${y + 2} ${x},${y + 6} ${x - 2},${y + 2} ${x - 6},${y} ${x - 2},${y - 2}`} fill={k} opacity={0.85} />
          ))}
          <Path d="M0 200 Q100 150 200 200 Z" fill={m} />
          <Rect x={70} y={104} width={60} height={64} fill={m} />
          <Rect x={52} y={88} width={22} height={80} fill={m} />
          <Rect x={126} y={88} width={22} height={80} fill={m} />
          <Polygon points="52,88 63,62 74,88" fill={f} />
          <Polygon points="126,88 137,62 148,88" fill={f} />
          <Rect x={88} y={80} width={24} height={30} fill={m} />
          <Polygon points="88,80 100,50 112,80" fill={f} />
          <Path d="M92 168 L92 146 Q100 134 108 146 L108 168 Z" fill={k} opacity={0.8} />
          {[78, 96, 114].map((x) => (
            <Rect key={x} x={x} y={98} width={8} height={6} fill={m} />
          ))}
        </G>
      );
    default: // Classic
      return (
        <G>
          {[-1, 1].map((side) => (
            <G key={side}>
              <Path d={side < 0 ? 'M100 176 Q34 150 40 60' : 'M100 176 Q166 150 160 60'} stroke={f} strokeWidth={3} fill="none" />
              {[0, 1, 2, 3, 4, 5, 6].map((i) => {
                const t = i / 7;
                const x = 100 + side * (66 * Math.sin(t * 1.7) + 4);
                const y = 170 - 112 * t;
                return <Ellipse key={i} cx={x} cy={y} rx={6} ry={15} fill={m} transform={`rotate(${side * (40 - t * 40)} ${x} ${y})`} />;
              })}
            </G>
          ))}
          <Polygon points="100,62 128,104 100,146 72,104" stroke={f} strokeWidth={3} fill="none" />
          <Polygon points="100,80 116,104 100,128 84,104" fill={k} opacity={0.85} />
          <Circle cx={100} cy={40} r={5} fill={f} />
        </G>
      );
  }
}

const styles = StyleSheet.create({
  cover: { overflow: 'hidden', borderRadius: 3 },
  spine: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 18 },
  frame: { flex: 1, borderWidth: 1.5, padding: 5 },
  innerFrame: { flex: 1, borderWidth: 0.75, alignItems: 'center', justifyContent: 'space-between', paddingVertical: '9%', paddingHorizontal: '8%' },
  meta: { fontFamily: FONTS.uiMedium, fontSize: 11, letterSpacing: 2.4 },
  titles: { alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  title: { textAlign: 'center' },
  rule: { width: 36, height: 1.5, borderRadius: 1 },
  author: { textAlign: 'center' },
});

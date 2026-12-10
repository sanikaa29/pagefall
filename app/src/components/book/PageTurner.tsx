/**
 * Shows one page (or a two-page spread) and turns pages: swipe left/right,
 * tap the left/right edge, or use the arrow keys (web).
 *
 * The turn: the page lifts and swings around the spine (a 3D rotation with
 * perspective) while the next page is revealed underneath. On a spread the
 * right-hand page swings over first, then the new left-hand page lands. With
 * the system's Reduce Motion setting on, pages simply slide instead.
 *
 * Spreads pair pages like a printed book: the cover alone on the right, then
 * left/right pairs with odd page numbers on the right. `shift` (0 or 1) says
 * how page indexes line up with that (index + shift even = a left page).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { Side } from './BookPage';

type Props = {
  count: number; // pages
  index: number; // the page showing (on a spread: either of the two)
  spread: boolean;
  shift: 0 | 1;
  pageWidth: number;
  pageHeight: number;
  reduceMotion: boolean;
  renderPage: (index: number, side: Side) => ReactNode; // index may be -1 or count (off the ends): the caller draws a blank
  onTurn: (index: number) => void;
};

type Turn = { dir: 1 | -1; from: ReactNode[]; to: ReactNode[] };

export function PageTurner({ count, index, spread, shift, pageWidth, pageHeight, reduceMotion, renderPage, onTurn }: Props) {
  const [turn, setTurn] = useState<Turn | null>(null);
  const [progress] = useState(() => new Animated.Value(0));

  // A "unit" is what's on screen: one page, or one spread.
  const unitOf = (i: number) => (spread ? Math.floor((i + shift) / 2) : i);
  const pagesOf = (u: number): number[] => (spread ? [2 * u - shift, 2 * u + 1 - shift] : [u]);
  const draw = (u: number) => {
    const [a, b] = pagesOf(u);
    return spread ? [renderPage(a, 'left'), renderPage(b, 'right')] : [renderPage(a, 'single')];
  };

  const go = (dir: 1 | -1) => {
    const target = unitOf(index) + dir;
    const ids = pagesOf(target).filter((i) => i >= 0 && i < count);
    if (!ids.length) return; // the first or last page
    progress.stopAnimation();
    setTurn({ dir, from: draw(unitOf(index)), to: draw(target) });
    onTurn(ids[0]);
    progress.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: reduceMotion ? 280 : spread ? 700 : 520,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => finished && setTurn(null));
  };
  // The key and swipe handlers are made once; they call the latest `go` through this ref.
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });

  // Arrow keys, Page Up/Down and space on the web.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) goRef.current(1);
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) goRef.current(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Horizontal swipes (taken over from the edge buttons once the finger moves sideways).
  const swiped = (dx: number) => {
    if (Math.abs(dx) > 40) goRef.current(dx < 0 ? 1 : -1);
  };
  // goRef is only read inside the touch handler, never while rendering.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderRelease: (_, g) => swiped(g.dx),
      onPanResponderTerminationRequest: () => false,
    }),
  );

  const width = spread ? pageWidth * 2 : pageWidth;
  const box = { width, height: pageHeight };

  let content: ReactNode;
  if (!turn) {
    content = <Row nodes={draw(unitOf(index))} />;
  } else if (reduceMotion) {
    const slide = (from: number, to: number) => ({ transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }] });
    content = (
      <>
        <Animated.View style={[StyleSheet.absoluteFill, slide(0, -turn.dir * width)]}>
          <Row nodes={turn.from} />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, slide(turn.dir * width, 0)]}>
          <Row nodes={turn.to} />
        </Animated.View>
      </>
    );
  } else {
    content = spread ? <SpreadTurn turn={turn} p={progress} w={pageWidth} /> : <SingleTurn turn={turn} p={progress} />;
  }

  return (
    <View style={box} {...pan.panHandlers}>
      <View style={[box, styles.stage]}>{content}</View>
      {/* Tap zones on the outer edges. */}
      <Pressable style={[styles.edge, { left: 0, width: width * 0.22 }]} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel="Previous page" />
      <Pressable style={[styles.edge, { right: 0, width: width * 0.22 }]} onPress={() => go(1)} accessibilityRole="button" accessibilityLabel="Next page" />
    </View>
  );
}

function Row({ nodes }: { nodes: ReactNode[] }) {
  return <View style={styles.row}>{nodes.map((n, i) => <View key={i}>{n}</View>)}</View>;
}

const PERSPECTIVE = 1800;

/** Rotation around one vertical edge, with a shadow that deepens as the page turns away. */
function Leaf({ children, rotate, origin, shade, opacity }: { children: ReactNode; rotate: Animated.AnimatedInterpolation<string>; origin: 'left' | 'right'; shade: Animated.AnimatedInterpolation<number>; opacity?: Animated.AnimatedInterpolation<number> }) {
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { transformOrigin: origin === 'left' ? 'left center' : 'right center', transform: [{ perspective: PERSPECTIVE }, { rotateY: rotate }], backfaceVisibility: 'hidden' },
        opacity ? { opacity } : null,
      ]}
    >
      {children}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade, { opacity: shade }]} />
    </Animated.View>
  );
}

/** Single page. Forward: the old page swings away to the left; back: the previous page swings in from the left. */
function SingleTurn({ turn, p }: { turn: Turn; p: Animated.Value }) {
  const forward = turn.dir === 1;
  const rotate = p.interpolate({ inputRange: [0, 1], outputRange: forward ? ['0deg', '-90deg'] : ['-90deg', '0deg'] });
  const shade = p.interpolate({ inputRange: [0, 1], outputRange: forward ? [0, 0.35] : [0.35, 0] });
  const under = p.interpolate({ inputRange: [0, 1], outputRange: forward ? [0.25, 0] : [0, 0.25] });
  return (
    <>
      <View style={StyleSheet.absoluteFill}>
        {forward ? turn.to[0] : turn.from[0]}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade, { opacity: under }]} />
      </View>
      <Leaf rotate={rotate} origin="left" shade={shade}>
        {forward ? turn.from[0] : turn.to[0]}
      </Leaf>
    </>
  );
}

/** Spread: the turning leaf is the old right page, then the new left page (forward), or the mirror (back). */
function SpreadTurn({ turn, p, w }: { turn: Turn; p: Animated.Value; w: number }) {
  const [fromL, fromR] = turn.from;
  const [toL, toR] = turn.to;
  const firstHalf = p.interpolate({ inputRange: [0, 0.5, 0.501, 1], outputRange: [1, 1, 0, 0] });
  const secondHalf = p.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [0, 0, 1, 1] });
  const shadeOut = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.4, 0.4] });
  const shadeIn = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.4, 0.4, 0] });
  const slot = (left: boolean): object => ({ position: 'absolute', top: 0, bottom: 0, width: w, left: left ? 0 : w });

  if (turn.dir === 1) {
    return (
      <>
        <View style={slot(true)}>{fromL}</View>
        <View style={slot(false)}>{toR}</View>
        <View style={slot(false)}>
          <Leaf rotate={p.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '-90deg', '-90deg'] })} origin="left" shade={shadeOut} opacity={firstHalf}>
            {fromR}
          </Leaf>
        </View>
        <View style={slot(true)}>
          <Leaf rotate={p.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['90deg', '90deg', '0deg'] })} origin="right" shade={shadeIn} opacity={secondHalf}>
            {toL}
          </Leaf>
        </View>
      </>
    );
  }
  return (
    <>
      <View style={slot(true)}>{toL}</View>
      <View style={slot(false)}>{fromR}</View>
      <View style={slot(true)}>
        <Leaf rotate={p.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '90deg', '90deg'] })} origin="right" shade={shadeOut} opacity={firstHalf}>
          {fromL}
        </Leaf>
      </View>
      <View style={slot(false)}>
        <Leaf rotate={p.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['-90deg', '-90deg', '0deg'] })} origin="left" shade={shadeIn} opacity={secondHalf}>
          {toR}
        </Leaf>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  stage: { overflow: 'visible' },
  row: { flexDirection: 'row' },
  edge: { position: 'absolute', top: 0, bottom: 0 },
  shade: { backgroundColor: '#000' },
});

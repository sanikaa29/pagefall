/**
 * The reader's page sizes and the font measurements its pagination needs.
 *
 * useBookLayout: how big a page is on this screen, its margins, the text
 * size, and so how many lines fit (the Geometry lib/paginate.ts packs pages
 * to). Phones get one page that fills the screen; wide screens (tablets,
 * desktop browsers, phones in landscape) can show two side by side. Pages
 * keep a book-like shape on big screens rather than stretching.
 *
 * useGlyphWidths: the prose font's character widths, measured once per font:
 * with a canvas on the web (exact, instant), and on phones with hidden
 * <Text>s whose laid-out widths we read back (GlyphProbe, rendered by the
 * reader until it's done).
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProse, type Prose } from './layout';
import { canSpread, canvasWidths, CHARSET, finish, type Geometry, type Widths } from './paginate';
import type { ReaderMode } from './settings';

/** What the reader shows: the setting, resolved for this screen. */
export type ViewMode = 'scroll' | 'single' | 'spread';

export type BookLayout = {
  view: ViewMode;
  canSpread: boolean;
  compact: boolean; // short screen (phone in landscape): slimmer bars and margins
  page: { width: number; height: number }; // one page
  margin: { top: number; bottom: number; inner: number; outer: number }; // inside a page
  headHeight: number; // running head and page number rows (inside the top/bottom margins)
  geometry: Geometry; // the text area, for pagination (always one page's, so scroll mode's page numbers match)
  prose: Prose;
  desk: number; // space between the book and the screen edge
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** `bars`: height of the top and bottom bars together. */
export function useBookLayout(setting: ReaderMode, bars: number): BookLayout {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = canSpread(width, height);
  const view: ViewMode = setting === 'scroll' ? 'scroll' : (setting === 'spread' || setting === 'auto') && wide ? 'spread' : 'single';

  const compact = height - insets.top - insets.bottom < 520;
  const desk = width < 500 ? 8 : compact ? 10 : 22;
  const availW = width - insets.left - insets.right - desk * 2;
  const availH = height - insets.top - insets.bottom - bars - desk * 2;

  // A page: never wider than a comfortable book page; on tall screens it fills the height.
  const two = view === 'spread';
  const maxW = two ? 560 : 640;
  const pageW = Math.floor(Math.min(two ? availW / 2 : availW, maxW, Math.max(availH * (two ? 0.78 : 0.74), two ? 300 : 420)));
  const pageH = Math.floor(two ? Math.min(availH, pageW * 1.62) : availH);

  // Type: 15.5 px on the narrowest pages up to 19.5 px on big ones, then the Text size setting.
  // (A bit smaller on short pages, e.g. a phone on its side, so a page holds a fair amount.)
  const prose = useProse(clamp(15.5 + (pageW - 300) / 70, 15.5, 19.5) - (compact ? 1.5 : 0));
  const side = Math.round(clamp(pageW * 0.085, 16, 46));
  const headHeight = compact ? 22 : 30;
  const margin = {
    top: headHeight + (compact ? 4 : 12),
    bottom: headHeight + (compact ? 4 : 10),
    inner: side + (two ? 8 : 0), // a little extra by the spine
    outer: side,
  };
  const textW = pageW - margin.inner - margin.outer;
  const textH = pageH - margin.top - margin.bottom;
  const geometry: Geometry = { width: textW, lines: Math.max(4, Math.floor(textH / prose.line)), size: prose.size, line: prose.line };

  return { view, canSpread: wide, compact, page: { width: pageW, height: pageH }, margin, headHeight, geometry, prose, desk };
}

// ---- Glyph widths -------------------------------------------------------------

const measured = new Map<string, Widths>();

/** The font's glyph widths (null while measuring) and, on phones, the hidden element that measures them. */
export function useGlyphWidths(family: string): { widths: Widths | null; probe: ReactNode } {
  const [, setMeasuredAt] = useState(0); // re-render when a measurement finishes
  const widths = measured.get(family) ?? null;
  const setWidths = (w: Widths) => {
    measured.set(family, w);
    setMeasuredAt(Date.now());
  };

  useEffect(() => {
    if (measured.has(family) || Platform.OS !== 'web') return; // phones: GlyphProbe below does it
    let cancelled = false;
    // Wait until the browser has the font, or the canvas would measure a fallback font.
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    (fonts ? fonts.load(`100px "${family}"`).catch(() => null) : Promise.resolve()).then(() => {
      const w = canvasWidths(family);
      if (!w || cancelled) return;
      measured.set(family, w);
      setMeasuredAt(Date.now());
    });
    return () => {
      cancelled = true;
    };
  }, [family]);

  const probe =
    Platform.OS !== 'web' && !widths ? (
      <GlyphProbe
        family={family}
        onDone={setWidths}
      />
    ) : null;
  return { widths, probe };
}

const REPEAT = 10;
// A run of spaces may be trimmed at the end of a line, so spaces are measured between "i"s.
const SPACE_TEXT = 'i' + ' i'.repeat(REPEAT);

/** Hidden <Text>s, one per character (repeated, for precision), at 100 px. */
function GlyphProbe({ family, onDone }: { family: string; onDone: (w: Widths) => void }) {
  const [sizes] = useState(() => new Map<string, number>());
  const chars = [...new Set(CHARSET)].filter((c) => c !== ' ');
  const record = (key: string, w: number) => {
    sizes.set(key, w);
    if (sizes.size < chars.length + 1) return;
    const out: Record<string, number> = {};
    for (const c of chars) out[c] = sizes.get(c)! / REPEAT;
    out[' '] = (sizes.get(' ')! - (REPEAT + 1) * out.i) / REPEAT;
    onDone(finish(family, out));
  };
  return (
    <View style={styles.probe} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {chars.map((c) => (
        <Text key={c} style={[styles.probeText, { fontFamily: family }]} onLayout={(e) => record(c, e.nativeEvent.layout.width)}>
          {c.repeat(REPEAT)}
        </Text>
      ))}
      <Text style={[styles.probeText, { fontFamily: family }]} onLayout={(e) => record(' ', e.nativeEvent.layout.width)}>
        {SPACE_TEXT}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  probe: { position: 'absolute', left: -20000, top: 0, width: 20000, opacity: 0 },
  probeText: { position: 'absolute', fontSize: 100, includeFontPadding: false },
});

/**
 * One printed page of the reader: cream paper with a faint grain, and on it
 * the cover, the title page, a page of text or "The End".
 *
 * A text page has a small running head (the book's title on left-hand pages,
 * the chapter on right-hand ones; none on a chapter's opening page), the text
 * on an exact line grid (lib/paginate.ts decided which lines go here), and the
 * page number at the bottom: in the outer corner on a two-page spread,
 * centred on a single page.
 *
 * The text is drawn line by line exactly as lib/paginate.ts broke it
 * (hyphenated, with a first-line indent): each line is a row of words spread
 * to the full width (justified), except a paragraph's last line. That's the
 * same on every platform, and a page can never overflow. Screen readers get
 * each paragraph as one piece of text, not word by word.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BookLayout } from '@/lib/bookLayout';
import type { Book } from '@/lib/data';
import { chapterLabel, headingMetrics, INDENT_EM, type Page } from '@/lib/paginate';
import { coverColors, type PaperPalette } from '@/lib/paper';
import { FONTS } from '@/lib/theme';
import type { GenreTheme } from '@/lib/themes';
import { Cover } from './Cover';
import { PaperGrain } from './PaperGrain';

export type Side = 'left' | 'right' | 'single';

// Web, scroll mode: let the browser hyphenate the free-flowing text (paged text is hyphenated by paginate.ts).
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('pf-book-css')) {
  const css = document.createElement('style');
  css.id = 'pf-book-css';
  css.textContent = '[data-bookprose]{hyphens:auto;-webkit-hyphens:auto;text-align:justify}';
  document.head.appendChild(css);
}

type Props = {
  page: Page | null; // null: the inside of the front cover (left of the cover on a spread)
  blank?: boolean; // just paper (beside the last page, or before text still loading)
  side: Side;
  number: number | null; // the printed page number
  layout: BookLayout;
  space: number; // the width of a space at the text size (for lines that aren't justified)
  paper: PaperPalette;
  theme: GenreTheme;
  book: Book;
  endNote: string;
  onOpenGutenberg: () => void;
};

export function BookPage({ page, blank, side, number, layout, space, paper, theme, book, endNote, onOpenGutenberg }: Props) {
  const { width, height } = layout.page;
  const corners = side === 'left' ? styles.leftCorners : side === 'right' ? styles.rightCorners : styles.allCorners;

  if (page?.kind === 'cover') {
    return (
      <View style={[{ width, height }, corners, styles.clip]}>
        <Cover book={book} theme={theme} width={width} height={height} serif={layout.prose.font} />
      </View>
    );
  }
  if (!page) {
    // Endpaper: the cover's colour, softened.
    const c = coverColors(theme.accent, theme.onAccent);
    return (
      <View style={[{ width, height, backgroundColor: c.bottom }, corners, styles.clip]}>
        <PaperGrain color="#000000" opacity={0.25} edge={0.15} />
      </View>
    );
  }

  if (blank) {
    return (
      <View style={[{ width, height }, corners, styles.clip]}>
        <LinearGradient colors={paper.page} style={StyleSheet.absoluteFill} />
        <PaperGrain color={paper.grain} opacity={paper.grainOpacity} />
        <Gutter side={side} color={paper.shadow} />
      </View>
    );
  }

  const { margin, prose, geometry: g } = layout;
  const pad = {
    paddingTop: margin.top,
    paddingBottom: margin.bottom,
    paddingLeft: side === 'left' ? margin.outer : margin.inner,
    paddingRight: side === 'left' ? margin.inner : margin.outer,
  };
  // Which side a single page counts as (for the running head): even pages are left-hand pages.
  const hand = side !== 'single' ? side : number !== null && number % 2 === 0 ? 'left' : 'right';
  const head = page.kind === 'text' && !page.heading ? (hand === 'left' ? book.title : chapterLabel(page.chapter) || book.title) : null;

  return (
    <View style={[{ width, height }, corners, styles.clip]}>
      <LinearGradient colors={paper.page} style={StyleSheet.absoluteFill} />
      <PaperGrain color={paper.grain} opacity={paper.grainOpacity} />
      <Gutter side={side} color={paper.shadow} />

      {head ? (
        <Text
          style={[
            styles.head,
            { top: Math.round(margin.top - layout.headHeight - 2), height: layout.headHeight, color: paper.mute, left: pad.paddingLeft, right: pad.paddingRight },
            { textAlign: hand === 'left' ? 'left' : 'right' },
          ]}
          numberOfLines={1}
        >
          {head}
        </Text>
      ) : null}

      <View style={[styles.body, pad]}>
        {page.kind === 'text' ? (
          <View style={{ height: g.lines * g.line, overflow: 'hidden' }}>
            {page.heading ? <Heading page={page} layout={layout} paper={paper} /> : null}
            {page.blocks.map((b) => (
              <View key={`${b.pid}:${b.start}`} accessible accessibilityLabel={b.text}>
                {b.lines.map((line, j) => (
                  <View
                    key={j}
                    style={[
                      styles.line,
                      { height: g.line, paddingLeft: b.indent && j === 0 ? g.size * INDENT_EM : 0 },
                      line.justify && line.words.length > 1 ? styles.justify : { columnGap: space },
                    ]}
                    importantForAccessibility="no-hide-descendants"
                    accessibilityElementsHidden
                  >
                    {line.words.map((word, k) => (
                      <Text key={k} style={[styles.word, { color: paper.ink, fontFamily: prose.font.regular, fontSize: g.size, lineHeight: g.line }]}>
                        {word}
                      </Text>
                    ))}
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : page.kind === 'title' ? (
          <TitlePage book={book} layout={layout} paper={paper} />
        ) : (
          <EndPage book={book} layout={layout} paper={paper} note={endNote} onOpenGutenberg={onOpenGutenberg} />
        )}
      </View>

      {number !== null ? (
        <Text
          style={[
            styles.number,
            { bottom: Math.round(margin.bottom - layout.headHeight), height: layout.headHeight, color: paper.mute, left: pad.paddingLeft, right: pad.paddingRight },
            { textAlign: side === 'left' ? 'left' : side === 'right' ? 'right' : 'center' },
          ]}
          accessibilityLabel={`Page ${number}`}
        >
          {number}
        </Text>
      ) : null}
    </View>
  );
}

/** The soft shadow where the page curves into the spine. */
function Gutter({ side, color }: { side: Side; color: string }) {
  const strength = side === 'single' ? '14' : '30';
  if (side === 'left')
    return <LinearGradient colors={[color + '00', color + strength]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.gutter, { right: 0 }]} pointerEvents="none" />;
  return <LinearGradient colors={[color + strength, color + '00']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[styles.gutter, { left: 0 }]} pointerEvents="none" />;
}

/** A chapter's opening: space, "CHAPTER XVII", the title, an ornament. Exactly page.headingLines lines tall. */
function Heading({ page, layout, paper }: { page: Extract<Page, { kind: 'text' }>; layout: BookLayout; paper: PaperPalette }) {
  const g = layout.geometry;
  const m = headingMetrics(g);
  const h = page.heading!;
  return (
    <View style={{ height: page.headingLines * g.line, justifyContent: 'flex-end', alignItems: 'center' }} accessibilityRole="header">
      {h.kicker ? (
        <Text style={[styles.kicker, { color: paper.mute, fontSize: m.kickerSize, lineHeight: g.line }]}>{h.kicker.toUpperCase()}</Text>
      ) : null}
      {h.title ? (
        <Text style={{ width: m.titleWidth, textAlign: 'center', color: paper.ink, fontFamily: layout.prose.font.medium, fontSize: m.titleSize, lineHeight: m.titleLine }}>
          {h.title}
        </Text>
      ) : null}
      <View style={[styles.ornament, { height: g.line }]}>
        <View style={[styles.ornamentLine, { backgroundColor: paper.rule }]} />
        <View style={[styles.diamond, { borderColor: paper.rule }]} />
        <View style={[styles.ornamentLine, { backgroundColor: paper.rule }]} />
      </View>
      <View style={{ height: g.line }} />
    </View>
  );
}

function TitlePage({ book, layout, paper }: { book: Book; layout: BookLayout; paper: PaperPalette }) {
  const size = Math.round(Math.min(layout.page.width * 0.085, 34));
  return (
    <View style={styles.titlePage}>
      <View style={styles.titleTop}>
        <Text style={{ textAlign: 'center', color: paper.ink, fontFamily: layout.prose.font.medium, fontSize: size, lineHeight: Math.round(size * 1.22) }}>
          {book.title}
        </Text>
        <View style={[styles.titleRule, { backgroundColor: paper.rule }]} />
        <Text style={{ textAlign: 'center', color: paper.ink, fontFamily: layout.prose.font.italic, fontSize: Math.round(size * 0.55) }}>{book.author}</Text>
        {book.year ? <Text style={[styles.small, { color: paper.mute }]}>First published {book.year}</Text> : null}
      </View>
      <Text style={[styles.small, { color: paper.mute, textAlign: 'center' }]}>Text from Project Gutenberg{'\n'}Public domain</Text>
    </View>
  );
}

function EndPage({ book, layout, paper, note, onOpenGutenberg }: { book: Book; layout: BookLayout; paper: PaperPalette; note: string; onOpenGutenberg: () => void }) {
  return (
    <View style={styles.endPage}>
      <Text style={{ color: paper.ink, fontFamily: layout.prose.font.italic, fontSize: 28 }}>The End</Text>
      <View style={[styles.titleRule, { backgroundColor: paper.rule }]} />
      <Text style={[styles.note, { color: paper.mute }]}>{note}</Text>
      <Pressable onPress={onOpenGutenberg} accessibilityRole="link" style={styles.touch}>
        <Text style={[styles.link, { color: paper.ink }]}>{book.title} on Project Gutenberg</Text>
      </Pressable>
    </View>
  );
}

const R = 4;
const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  allCorners: { borderRadius: R },
  leftCorners: { borderTopLeftRadius: R, borderBottomLeftRadius: R },
  rightCorners: { borderTopRightRadius: R, borderBottomRightRadius: R },
  gutter: { position: 'absolute', top: 0, bottom: 0, width: 34 },
  head: { position: 'absolute', fontFamily: FONTS.ui, fontSize: 11, letterSpacing: 0.6, textAlignVertical: 'bottom', paddingTop: 8 },
  number: { position: 'absolute', fontFamily: FONTS.ui, fontSize: 12, paddingTop: 6 },
  body: { flex: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', overflow: 'visible' },
  justify: { justifyContent: 'space-between' },
  word: { flexShrink: 0 },
  kicker: { fontFamily: FONTS.uiMedium, letterSpacing: 2.2, textAlign: 'center' },
  ornament: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  ornamentLine: { width: 28, height: 1 },
  diamond: { width: 7, height: 7, borderWidth: 1, transform: [{ rotate: '45deg' }] },
  titlePage: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingVertical: '12%' },
  titleTop: { alignItems: 'center', gap: 14, paddingTop: '10%' },
  titleRule: { width: 44, height: 1 },
  small: { fontFamily: FONTS.ui, fontSize: 12, lineHeight: 18 },
  endPage: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 8 },
  note: { fontFamily: FONTS.ui, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  touch: { minHeight: 44, justifyContent: 'center' },
  link: { fontFamily: FONTS.uiMedium, fontSize: 14, textDecorationLine: 'underline', textAlign: 'center' },
});

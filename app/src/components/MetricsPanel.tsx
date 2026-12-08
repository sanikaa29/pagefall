/**
 * Settings > Metrics: is the recommender any good?
 *
 * From reading_events (the database's feed_metrics()), per feed:
 *   cards     feed cards seen
 *   dwell     average seconds on a card
 *   continue  share of cards opened with "Continue reading"
 *   liked     share hearted or saved
 *   skipped   share skipped (Skip, or gone in under 1.5 s)
 * The headline compares For you with All (a random shuffle): if For you's
 * continue rate is higher, the taste vector is doing its job.
 * "You" = just your reading; "Everyone" = all readers together (totals only).
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fetchMetrics, type EventSource, type MetricsRow } from '@/lib/ai';
import { useSyncStatus } from '@/lib/sync';
import { FONTS, type Palette } from '@/lib/theme';
import { Segmented } from './Segmented';

const FEEDS: { source: EventSource; label: string }[] = [
  { source: 'for_you', label: 'For you' },
  { source: 'random', label: 'All (random)' },
  { source: 'genre', label: 'Genre chips' },
  { source: 'mood', label: 'Moods' },
];

const pct = (x: number) => `${Math.round(x * 100)}%`;

export function MetricsPanel({ c }: { c: Palette }) {
  const [who, setWho] = useState<'me' | 'everyone'>('me');
  const [rows, setRows] = useState<MetricsRow[] | 'offline' | null>(null);
  const { lastSynced } = useSyncStatus(); // refresh once new events have reached the cloud

  useEffect(() => {
    let cancelled = false;
    fetchMetrics(who === 'everyone').then((r) => !cancelled && setRows(r ?? 'offline'));
    return () => {
      cancelled = true;
    };
  }, [who, lastSynced]);

  const by = (s: EventSource) => (Array.isArray(rows) ? rows.find((r) => r.source === s) : undefined);
  const forYou = by('for_you');
  const random = by('random');

  return (
    <View style={{ gap: 10 }}>
      <Segmented
        options={[
          { value: 'me', label: 'You' },
          { value: 'everyone', label: 'Everyone' },
        ]}
        value={who}
        onChange={setWho}
        c={c}
      />
      {rows === null ? (
        <ActivityIndicator color={c.ink} />
      ) : rows === 'offline' ? (
        <Text style={[styles.note, { color: c.mute }]}>Connect to the internet to see the metrics.</Text>
      ) : (
        <>
          <Headline forYou={forYou} random={random} c={c} />
          <View style={[styles.table, { borderColor: c.line, backgroundColor: c.paper }]} accessibilityRole="summary">
            <Row cells={['Feed', 'Cards', 'Dwell', 'Cont.', 'Liked', 'Skip']} c={c} head />
            {FEEDS.map(({ source, label }) => {
              const r = by(source);
              return (
                <Row
                  key={source}
                  c={c}
                  cells={
                    r
                      ? [label, String(r.views), `${(r.avg_dwell_ms / 1000).toFixed(1)} s`, pct(r.continue_rate), pct(r.like_rate), pct(r.skip_rate)]
                      : [label, '0', '–', '–', '–', '–']
                  }
                />
              );
            })}
          </View>
          <Text style={[styles.note, { color: c.mute }]}>
            Dwell: average time on a card. Cont.: cards opened with Continue reading. Liked: hearted or saved. Skip:
            Skip, or gone in under 1.5 s.
          </Text>
        </>
      )}
    </View>
  );
}

/** "For you: 18% continue vs 6% on random (3.0×)". */
function Headline({ forYou, random, c }: { forYou?: MetricsRow; random?: MetricsRow; c: Palette }) {
  let text = 'Read some cards in For you and in All to compare them.';
  if (forYou && random) {
    const ratio = random.continue_rate > 0 ? ` (${(forYou.continue_rate / random.continue_rate).toFixed(1)}×)` : '';
    text =
      `For you vs random: ${pct(forYou.continue_rate)} vs ${pct(random.continue_rate)} continue rate${ratio}, ` +
      `${(forYou.avg_dwell_ms / 1000).toFixed(1)} s vs ${(random.avg_dwell_ms / 1000).toFixed(1)} s average dwell.`;
  }
  return <Text style={[styles.headline, { color: c.ink }]}>{text}</Text>;
}

function Row({ cells, c, head }: { cells: string[]; c: Palette; head?: boolean }) {
  return (
    <View style={[styles.row, { borderBottomColor: c.line }]}>
      {cells.map((cell, i) => (
        <Text
          key={i}
          style={[
            styles.cell,
            i === 0 ? styles.first : null,
            { color: head ? c.mute : c.ink, fontFamily: head || i === 0 ? FONTS.uiMedium : FONTS.ui },
          ]}
          numberOfLines={1}
        >
          {cell}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  headline: { fontFamily: FONTS.uiMedium, fontSize: 15, lineHeight: 21 },
  table: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  cell: { flex: 1, fontSize: 12, textAlign: 'right' },
  first: { flex: 2, textAlign: 'left' },
  note: { fontFamily: FONTS.ui, fontSize: 13, lineHeight: 19 },
});

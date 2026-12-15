import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { CHART_HEIGHT, WeightProgressChart } from '@/components/WeightProgressChart';
import { useWeightProgress } from '@/hooks/useWeightProgress';
import { formatDate, formatShortDate } from '@/lib/format';
import { formatWeight, type UnitSystem } from '@/lib/units';
import { recordedTime } from '@/lib/weighIns';
import {
  buildProgress,
  DEFAULT_PROGRESS_RANGE,
  PROGRESS_RANGES,
  type ProgressRange,
  rangeLabel,
  rangeTrend,
  shownPoint,
} from '@/lib/weightProgress';
import { radius, spacing, useAppTheme } from '@/theme';

const TREND_ARROW = { up: '↑', down: '↓', same: '→' } as const;

/**
 * The Weight Progress card on Form (#40). Top to bottom:
 * - an insight row: the shown Day's Daily average (the latest Day until you pick one),
 *   its date and how many Weigh-ins it averages (#40 A9). Tapping a point on the chart
 *   (or the headline) expands that Day's Weigh-ins, read-only, with a link to edit them
 *   on the Weight screen; tapping the same point again collapses them (A12, A13);
 * - range chips (always opening on 7 days, not saved, #39 D8);
 * - the chart, or an empty state. "Log a weigh-in" opens the existing Weight screen (D9d);
 * - with two or more Days, the change from the first to the last recorded Day in the
 *   range: an exact difference of two Daily averages, nothing smoothed or predicted (A8).
 */
export function WeightProgressCard({ units }: { units: UnitSystem }) {
  const { colors } = useAppTheme();
  const [range, setRange] = useState<ProgressRange>(DEFAULT_PROGRESS_RANGE);
  // A selection belongs to the range it was made in, so switching range resets it.
  const [selection, setSelection] = useState<{ range: ProgressRange; day: string } | null>(null);
  // The Weigh-ins breakdown: collapsed by default; a tapped point (or the headline)
  // toggles it, a drag keeps it as it is, and changing range collapses it (#40 A13).
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const changeRange = (next: ProgressRange) => {
    setRange(next);
    // Every range change starts fresh on the latest Day: returning to a range never
    // restores an earlier selection (#40 A2).
    setSelection(null);
    setBreakdownOpen(false);
  };
  const { days, today, loading, loaded, error, retry } = useWeightProgress(range);

  const progress = useMemo(() => buildProgress(days, range, today, units), [days, range, today, units]);
  const selectedDay = selection?.range === range ? selection.day : null;
  const shown = shownPoint(progress.points, selectedDay);
  // Tapping a point opens that Day's Weigh-ins; tapping the same point again closes
  // them. Tapping a different point switches the list to that Day (#40 A13).
  const tapDay = (day: string) => {
    const sameDayOpen = breakdownOpen && shown?.day === day;
    setSelection({ range, day });
    setBreakdownOpen(!sameDayOpen);
  };
  const trend = rangeTrend(progress.points, units);

  let body;
  if (error) {
    body = (
      <View style={styles.state}>
        <Ionicons name="cloud-offline-outline" size={26} color={colors.textMuted} />
        <AppText variant="body">Weight progress couldn’t be loaded.</AppText>
        <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.link}>
          <AppText variant="small" tone="highlight">
            Try again →
          </AppText>
        </Pressable>
      </View>
    );
  } else if (!loaded && loading) {
    body = (
      <View style={styles.state}>
        <ActivityIndicator color={colors.chart} />
      </View>
    );
  } else if (!shown) {
    body = (
      <View style={styles.state}>
        <Ionicons name="analytics-outline" size={28} color={colors.chart} />
        <AppText variant="body" style={styles.center}>
          {range === 'all' ? 'No weigh-ins yet.' : `No weigh-ins in the ${rangeLabel(range)}.`}
        </AppText>
        <AppText variant="small" tone="muted" style={styles.center}>
          Each Day you weigh in becomes a point here.
        </AppText>
        <Link href="/weight" style={styles.link}>
          <AppText variant="small" tone="highlight">
            Log a weigh-in →
          </AppText>
        </Link>
      </View>
    );
  } else {
    body = (
      <>
        <WeightProgressChart
          progress={progress}
          units={units}
          shownDay={shown.day}
          onSelect={(day) => setSelection({ range, day })}
          onTap={tapDay}
        />
        <AppText variant="small" tone="muted" style={styles.hint}>
          {progress.points.length === 1
            ? 'One recorded Day. Record at least one more Day in this range to see a trend.'
            : 'Tap or drag the chart to see a Day.'}
        </AppText>
        {trend ? (
          <View
            style={[styles.trend, { borderTopColor: colors.border }]}
            accessible
            accessibilityLabel={`Change from first to last recorded Day, ${trend.spoken}, ${formatDate(
              progress.points[0].day,
            )} to ${formatDate(progress.points[progress.points.length - 1].day)}`}
          >
            <AppText variant="label" tone="muted">
              First to last recorded Day
            </AppText>
            <View style={styles.trendRow}>
              <AppText variant="body">
                {trend.direction === 'same'
                  ? `${TREND_ARROW.same} No change`
                  : `${TREND_ARROW[trend.direction]} ${trend.value.replace(/^[+−]/, '')} ${trend.unit}`}
              </AppText>
              <AppText variant="small" tone="muted">
                {formatShortDate(progress.points[0].day)} →{' '}
                {formatShortDate(progress.points[progress.points.length - 1].day)}
              </AppText>
            </View>
          </View>
        ) : null}
      </>
    );
  }

  const weight = shown ? formatWeight(shown.averageKg, units) : null;
  const isSelected = shown !== null && shown.day === selectedDay;
  const headline = isSelected ? 'Daily average' : 'Daily average · Latest';

  return (
    <Card style={styles.card}>
      {shown && weight ? (
        <View style={styles.header}>
          <Pressable
            style={styles.insightRow}
            onPress={() => setBreakdownOpen((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: breakdownOpen }}
            accessibilityLabel={`${headline}, ${weight.spoken}, ${formatDate(shown.day)}, ${
              shown.count >= 2 ? `average of ${shown.count} weigh-ins` : '1 weigh-in'
            }`}
            accessibilityHint={breakdownOpen ? 'Hides the weigh-ins' : 'Shows the weigh-ins'}
          >
            <View style={styles.insight}>
              <AppText variant="label" tone="muted">
                {headline}
              </AppText>
              <AppText variant="metric">
                {weight.value}
                <AppText variant="body" tone="muted">{` ${weight.unit}`}</AppText>
              </AppText>
              <AppText variant="small" tone="muted">
                {formatDate(shown.day)} ·{' '}
                {shown.count >= 2 ? `avg of ${shown.count} weigh-ins` : '1 weigh-in'}
              </AppText>
            </View>
            <Ionicons
              name={breakdownOpen ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.textMuted}
            />
          </Pressable>

          {/* The Day's own Weigh-ins, read-only, so the average is traceable (#40 A12).
              Collapsed until the headline is tapped (A13). Editing stays on the Weight screen. */}
          {breakdownOpen ? (
            <View style={[styles.weighIns, { borderLeftColor: colors.border }]}>
              {shown.weighIns.map((w) => {
                const time = recordedTime(w);
                const value = formatWeight(w.weightKg, units);
                return (
                  <View
                    key={w.id}
                    style={styles.weighInRow}
                    accessible
                    accessibilityLabel={`${time ?? 'Time not recorded'}, ${value?.spoken ?? ''}`}
                  >
                    <AppText variant="small" tone="muted">
                      {time ?? 'Time not recorded'}
                    </AppText>
                    <AppText variant="small">
                      {value?.value} {value?.unit}
                    </AppText>
                  </View>
                );
              })}
              {/* A compact pill in the chart colour. Its label uses `surface`: ivory on the
                  burgundy of light mode, charcoal on the gold of dark mode, so it stays
                  readable in both (white on gold would be about 1.4:1). */}
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/weight')}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.editButton,
                  { backgroundColor: colors.chart },
                  pressed && styles.pressed,
                ]}
              >
                <AppText variant="button" style={[styles.editButtonText, { color: colors.surface }]}>
                  Edit in Weigh-ins
                </AppText>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.chips} role="radiogroup" aria-label="Weight progress range">
        {PROGRESS_RANGES.map((option) => {
          const selected = option.value === range;
          return (
            <Pressable
              key={option.value}
              role="radio"
              aria-checked={selected}
              onPress={() => changeRange(option.value)}
              style={[styles.chip, selected && { backgroundColor: colors.brand }]}
            >
              <AppText variant="button" style={{ color: selected ? colors.onBrand : colors.textMuted }}>
                {option.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: spacing.md, gap: spacing.md },
  header: { gap: spacing.sm },
  insightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  insight: { flexShrink: 1, gap: 2 },
  weighIns: { borderLeftWidth: StyleSheet.hairlineWidth, paddingLeft: spacing.sm, gap: 2 },
  weighInRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  editButton: {
    alignSelf: 'flex-start',
    marginTop: spacing.sm,
    paddingVertical: 7,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
  },
  editButtonText: { fontSize: 11, lineHeight: 14, letterSpacing: 1 },
  pressed: { opacity: 0.8 },
  trend: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md, gap: spacing.xs },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  chips: { flexDirection: 'row', gap: spacing.xs },
  chip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  state: { minHeight: CHART_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  center: { textAlign: 'center' },
  link: { paddingVertical: 10, marginVertical: -6 },
  hint: { textAlign: 'center', fontSize: 11, lineHeight: 15 },
});

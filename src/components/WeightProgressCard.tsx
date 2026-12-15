import Ionicons from '@expo/vector-icons/Ionicons';
import { Link } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { Card } from '@/components/Card';
import { CHART_HEIGHT, WeightProgressChart } from '@/components/WeightProgressChart';
import { useWeightProgress } from '@/hooks/useWeightProgress';
import { formatDate } from '@/lib/format';
import { formatWeight, type UnitSystem } from '@/lib/units';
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
 *   its date and how many Weigh-ins it averages, plus the trend across the range;
 * - range chips (always opening on 7 days, not saved, #39 D8);
 * - the chart, or an empty state. "Log a weigh-in" opens the existing Weight screen (D9d).
 */
export function WeightProgressCard({ units }: { units: UnitSystem }) {
  const { colors } = useAppTheme();
  const [range, setRange] = useState<ProgressRange>(DEFAULT_PROGRESS_RANGE);
  // A selection belongs to the range it was made in, so switching range resets it.
  const [selection, setSelection] = useState<{ range: ProgressRange; day: string } | null>(null);
  const { days, today, loading, loaded, error, retry } = useWeightProgress(range);

  const progress = useMemo(() => buildProgress(days, range, today, units), [days, range, today, units]);
  const selectedDay = selection?.range === range ? selection.day : null;
  const shown = shownPoint(progress.points, selectedDay);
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
        />
        <AppText variant="small" tone="muted" style={styles.hint}>
          {progress.points.length === 1
            ? 'Log another Day to start your trend.'
            : 'Tap or drag the chart to see a Day.'}
        </AppText>
      </>
    );
  }

  const weight = shown ? formatWeight(shown.averageKg, units) : null;
  const isSelected = shown !== null && shown.day === selectedDay;

  return (
    <Card style={styles.card}>
      {shown && weight ? (
        <View style={styles.header}>
          <View
            style={styles.insight}
            accessible
            accessibilityLabel={`${isSelected ? 'Selected' : 'Latest'}, ${weight.spoken}, ${formatDate(shown.day)}, ${
              shown.count >= 2 ? `average of ${shown.count} weigh-ins` : '1 weigh-in'
            }`}
          >
            <AppText variant="label" tone="muted">
              {isSelected ? 'Selected' : 'Latest'}
            </AppText>
            <AppText variant="metric">
              {weight.value}
              <AppText variant="body" tone="muted">{` ${weight.unit}`}</AppText>
            </AppText>
            <AppText variant="small" tone="muted">
              {formatDate(shown.day)} · {shown.count >= 2 ? `avg of ${shown.count} weigh-ins` : '1 weigh-in'}
            </AppText>
          </View>
          {trend ? (
            <View
              style={[styles.trend, { borderColor: colors.border, backgroundColor: colors.background }]}
              accessible
              accessibilityLabel={`Trend, ${trend.spoken}, ${rangeLabel(range)}`}
            >
              <AppText variant="body" style={{ color: colors.chart }}>
                {trend.direction === 'same'
                  ? `${TREND_ARROW.same} Stable`
                  : `${TREND_ARROW[trend.direction]} ${trend.value.replace(/^[+−]/, '')} ${trend.unit}`}
              </AppText>
              <AppText variant="small" tone="muted" style={styles.trendNote}>
                {rangeLabel(range)}
              </AppText>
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
              onPress={() => setRange(option.value)}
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
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  insight: { flexShrink: 1, gap: 2 },
  trend: {
    alignItems: 'flex-end',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  trendNote: { fontSize: 11, lineHeight: 15 },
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

import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { EmptyState } from '@/components/EmptyState';
import { SegmentedControl } from '@/components/SegmentedControl';
import { WeightProgressChart } from '@/components/WeightProgressChart';
import { useWeightProgress } from '@/hooks/useWeightProgress';
import type { UnitSystem } from '@/lib/units';
import {
  buildProgress,
  DEFAULT_PROGRESS_RANGE,
  PROGRESS_RANGES,
  type ProgressRange,
} from '@/lib/weightProgress';
import { spacing, useAppTheme } from '@/theme';

const LOG_ACTION = { label: 'Log a weigh-in', href: '/weight' } as const;

/**
 * The Weight Progress card on Form (#40): a range control (always opening on 7 days,
 * not saved, #39 D8) and the chart, or an honest empty state. "Log a weigh-in" opens
 * the existing Weight screen (D9d).
 */
export function WeightProgressCard({ units }: { units: UnitSystem }) {
  const { colors } = useAppTheme();
  const [range, setRange] = useState<ProgressRange>(DEFAULT_PROGRESS_RANGE);
  const { days, today, loading, loaded, error, retry } = useWeightProgress(range);

  const progress = useMemo(() => buildProgress(days, range, today, units), [days, range, today, units]);

  let body;
  if (error) {
    body = (
      <View style={styles.message}>
        <AppText variant="small" tone="muted">
          Weight progress couldn’t be loaded.
        </AppText>
        <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retry}>
          <AppText variant="small" tone="highlight">
            Try again →
          </AppText>
        </Pressable>
      </View>
    );
  } else if (!loaded && loading) {
    body = <ActivityIndicator color={colors.primary} style={styles.loading} />;
  } else if (progress.points.length === 0) {
    body = (
      <EmptyState
        message={range === 'all' ? 'No weigh-ins yet.' : `No weigh-ins in the ${rangeText(range)}.`}
        action={LOG_ACTION}
      />
    );
  } else {
    // Keyed by range so a selection never carries over to another range.
    body = <WeightProgressChart key={range} progress={progress} units={units} />;
  }

  return (
    <View style={styles.card}>
      <SegmentedControl
        options={PROGRESS_RANGES}
        value={range}
        onChange={setRange}
        accessibilityLabel="Weight progress range"
      />
      {body}
    </View>
  );
}

const rangeText = (range: Exclude<ProgressRange, 'all'>) =>
  ({ '7d': 'last 7 days', '30d': 'last 30 days', '90d': 'last 90 days' })[range];

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  message: { gap: spacing.xs },
  retry: { paddingVertical: 10, marginVertical: -10, alignSelf: 'flex-start' },
  loading: { paddingVertical: spacing.lg },
});

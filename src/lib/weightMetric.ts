import type { MetricCircleProps } from '@/components/MetricCircle';
import { formatDate } from '@/lib/format';
import { formatWeight, formatWeightChange, type UnitSystem } from '@/lib/units';
import { currentWeight, weightChange } from '@/lib/weight';
import type { DailyWeight } from '@/lib/weighIns';

type Metric = Omit<MetricCircleProps, 'size'>;

type Input = {
  /** The two most recent recorded Days. */
  latest: DailyWeight | null;
  previous: DailyWeight | null;
  profileWeightKg: number | null;
  units: UnitSystem;
  /** The first weigh-in read has succeeded. */
  loaded: boolean;
  /** A weigh-in read failed. */
  error: Error | null;
};

const base = { label: 'Weight', href: '/weight' } as const;

/**
 * The Home "Weight" gauge. Uses the single current-weight rule (latest Daily average,
 * else the Profile weight marked "From profile", else empty). When the latest Day has
 * two or more Weigh-ins the caption says "avg of N" (#36 decision 3); otherwise it shows
 * the change between the two most recent Days (never against the undated Profile
 * weight), as a signed value rather than a color. Both are always spoken. Until weigh-ins load it shows a neutral placeholder, so the
 * Profile fallback never flashes up before the real latest weigh-in.
 */
export function weightMetric({ latest, previous, profileWeightKg, units, loaded, error }: Input): Metric {
  if (!loaded) {
    return error
      ? {
          ...base,
          icon: 'scale-outline',
          caption: 'Unavailable',
          accessibilityLabel: 'Weight couldn’t be loaded. Opens your weigh-ins to try again.',
        }
      : { ...base, icon: 'scale-outline', caption: 'Loading', accessibilityLabel: 'Weight, loading.' };
  }

  const current = currentWeight(latest, profileWeightKg);
  if (current.source === 'none') {
    return {
      ...base,
      icon: 'scale-outline',
      caption: 'Add yours',
      accessibilityLabel: 'Weight, not set. Opens your weigh-ins to log one.',
    };
  }

  const weight = formatWeight(current.weightKg, units);
  if (!weight) throw new Error('A current weight always formats');

  if (current.source === 'profile') {
    return {
      ...base,
      value: weight.value,
      unit: weight.unit,
      caption: 'From profile',
      accessibilityLabel: `Weight from your profile, ${weight.spoken}. Opens your weigh-ins.`,
    };
  }

  const change = weightChange(latest, previous);
  const formatted = change ? formatWeightChange(change.deltaKg, units) : null;
  const changeSpoken =
    change && formatted ? `, ${formatted.spoken} since ${formatDate(change.sinceDate)}` : '';
  const moved = formatted && formatted.direction !== 'same' ? formatted : null;
  const spokenChange = changeSpoken || ', first weigh-in, no change to report yet';
  const averaged = current.count >= 2;
  const spokenAverage = averaged ? `, average of ${current.count} weigh-ins` : '';
  // "avg of N" when the Day is averaged. Otherwise a neutral arrow beside the signed
  // change, or a dash: "No change" between two equal Days; "First log" with only one
  // Day, so no change to report yet. (Kept short: the 4-across gauges fit about ten
  // characters.)
  const caption = averaged
    ? `avg of ${current.count}`
    : moved
      ? `${moved.value} ${moved.unit}`
      : formatted
        ? 'No change'
        : 'First log';
  const captionIcon = averaged
    ? undefined
    : moved
      ? moved.direction === 'down'
        ? 'arrow-down'
        : 'arrow-up'
      : 'remove';
  return {
    ...base,
    value: weight.value,
    unit: weight.unit,
    caption,
    captionIcon,
    accessibilityLabel: `Weight, ${weight.spoken}${spokenAverage}${spokenChange}. Opens your weigh-ins.`,
  };
}

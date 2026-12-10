import { formatWeight, type UnitSystem } from '@/lib/units';
import type { DailyWeight, EntryUnit } from '@/lib/weighIns';

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * The local calendar day of `date` as 'YYYY-MM-DD'.
 *
 * Built from local date parts on purpose: `date.toISOString().slice(0, 10)` gives the
 * UTC day, which is already "tomorrow" on a US evening.
 */
export function todayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** True for a real calendar day written as 'YYYY-MM-DD' (rejects '2026-02-30', '2026-1-5'). */
export function isDayKey(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** The unit a Weigh-in was typed in, recorded with it (#36: `entry_unit`). */
export const entryUnitFor = (units: UnitSystem): EntryUnit => (units === 'metric' ? 'kg' : 'lb');

/** True for a weight that can be stored: a finite number above zero. */
export const isValidWeightKg = (kg: number): boolean => Number.isFinite(kg) && kg > 0;

export type WeightChange = {
  /** latest − previous Daily average, in kg. Negative means weight went down. */
  deltaKg: number;
  /** The earlier Day, so the UI can say "since Mon". */
  sinceDate: string;
};

/**
 * Change between the two most recent recorded Days' Daily averages, in canonical kg.
 * Null with fewer than two Days: a single Day has no trend.
 * Display goes through formatWeight(Math.abs(deltaKg), units) plus a sign.
 */
export function weightChange(latest: DailyWeight | null, previous: DailyWeight | null): WeightChange | null {
  if (!latest || !previous) return null;
  return { deltaKg: latest.averageKg - previous.averageKg, sinceDate: previous.day };
}

/**
 * True when two weights look the same in the user's units, so re-saving 165 lbs as
 * 165 lbs is a no-op rather than an edit.
 */
export const sameDisplayedWeight = (aKg: number, bKg: number, units: UnitSystem): boolean =>
  formatWeight(aKg, units)?.value === formatWeight(bKg, units)?.value;

/**
 * The single rule for "Current weight", used by Home, Form, Profile and BMI:
 * 1. the latest Daily average (the most recent recorded Day), else
 * 2. the undated Profile weight (shown as "From profile"), else
 * 3. nothing.
 * The caller decides what to show while Weigh-ins are still loading.
 */
export type CurrentWeight =
  | { source: 'weigh-in'; weightKg: number; date: string; count: number }
  | { source: 'profile'; weightKg: number }
  | { source: 'none' };

export function currentWeight(latest: DailyWeight | null, profileWeightKg: number | null): CurrentWeight {
  if (latest) {
    return { source: 'weigh-in', weightKg: latest.averageKg, date: latest.day, count: latest.count };
  }
  if (profileWeightKg != null && isValidWeightKg(profileWeightKg)) {
    return { source: 'profile', weightKg: profileWeightKg };
  }
  return { source: 'none' };
}

/**
 * Whether to offer "Log your Profile weight as today's weigh-in": only when there's a
 * valid Profile weight, weigh-ins have loaded, and none exist yet. Never automatic.
 */
export function canImportProfileWeight({
  profileWeightKg,
  weighInsLoaded,
  dayCount,
}: {
  profileWeightKg: number | null;
  weighInsLoaded: boolean;
  dayCount: number;
}): boolean {
  return weighInsLoaded && dayCount === 0 && profileWeightKg != null && isValidWeightKg(profileWeightKg);
}

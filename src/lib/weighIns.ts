/**
 * Weigh-ins (several per Day) and their Daily averages (#25, spec #36).
 *
 * Pure functions only: the SQL lives in src/db/weighIns.ts, and screens read these
 * through the shared store in src/hooks/useWeighIns.ts.
 */

import { formatTime } from '@/lib/format';

/** Where `measuredAt` came from. */
export type MeasuredAtSource =
  /** The actual save time of a Weigh-in logged in the app. */
  | 'recorded'
  /** A best-available time for a migrated legacy row: never shown as a recorded time. */
  | 'inferred';

/** The unit the user typed, or null when it wasn't recorded (migrated rows). */
export type EntryUnit = 'kg' | 'lb';

export type WeighIn = {
  /** UUID: v4 for new Weigh-ins, deterministic v5 for migrated ones. */
  id: string;
  /** Local Day, 'YYYY-MM-DD', fixed when logged; never recomputed (time-zone safe). */
  day: string;
  /** Full precision; rounded only for display. */
  weightKg: number;
  /** ISO 8601 UTC. Orders Weigh-ins within a Day. */
  measuredAt: string;
  measuredAtSource: MeasuredAtSource;
  entryUnit: EntryUnit | null;
  createdAt: string;
  updatedAt: string;
};

/** One recorded Day. Days without Weigh-ins have no DailyWeight: they're gaps. */
export type DailyWeight = {
  day: string;
  /** Mean of the Day's Weigh-ins, from unrounded kg. */
  averageKg: number;
  count: number;
  /** Oldest first. */
  weighIns: WeighIn[];
};

/** Mean of the weights in kg, unrounded. A single Weigh-in is its own average. */
export function averageKg(weighIns: readonly WeighIn[]): number {
  if (weighIns.length === 0) throw new Error('A Daily average needs at least one Weigh-in');
  return weighIns.reduce((sum, w) => sum + w.weightKg, 0) / weighIns.length;
}

/**
 * Groups Weigh-ins into Days, newest Day first, each with its Daily average and
 * Weigh-ins oldest first. Only Days that have Weigh-ins appear; nothing is filled in.
 */
export function groupIntoDays(weighIns: readonly WeighIn[]): DailyWeight[] {
  const byDay = new Map<string, WeighIn[]>();
  for (const weighIn of weighIns) {
    const list = byDay.get(weighIn.day);
    if (list) list.push(weighIn);
    else byDay.set(weighIn.day, [weighIn]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([day, list]) => {
      const sorted = [...list].sort(
        (a, b) => a.measuredAt.localeCompare(b.measuredAt) || a.id.localeCompare(b.id),
      );
      return { day, averageKg: averageKg(sorted), count: sorted.length, weighIns: sorted };
    });
}

/** True once a Day has at least one Weigh-in (reminders skip the rest of that Day). */
export const hasWeighInOnDay = (days: readonly DailyWeight[], day: string): boolean =>
  days.some((d) => d.day === day && d.count > 0);

/**
 * The clock time to show for a Weigh-in, or null when there's no recorded time. A
 * migrated Weigh-in's time is inferred, so it's never shown as if the user had
 * recorded it (#36 decision 7, story 8).
 */
export const recordedTime = (weighIn: WeighIn): string | null =>
  weighIn.measuredAtSource === 'recorded' ? formatTime(weighIn.measuredAt) : null;

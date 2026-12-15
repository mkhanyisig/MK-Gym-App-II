import { formatDate } from '@/lib/format';
import {
  type FormattedWeightChange,
  formatWeight,
  formatWeightChange,
  kgToLbs,
  type UnitSystem,
} from '@/lib/units';
import type { DailyWeight, WeighIn } from '@/lib/weighIns';

/**
 * Pure calculations for the Weight Progress chart (#40). No React, no SQL: the chart
 * gets Daily summaries from `listDaysBetween` (averaged by `groupIntoDays`) and this
 * module only places them on a calendar.
 */

export type ProgressRange = '7d' | '14d' | '30d' | '60d' | 'all';

export const PROGRESS_RANGES: { value: ProgressRange; label: string }[] = [
  { value: '7d', label: '7d' },
  { value: '14d', label: '14d' },
  { value: '30d', label: '30d' },
  { value: '60d', label: '60d' },
  { value: 'all', label: 'All' },
];

/** The chart always opens on 7 days; the choice isn't saved (#39 D8). */
export const DEFAULT_PROGRESS_RANGE: ProgressRange = '7d';

const RANGE_DAYS: Record<Exclude<ProgressRange, 'all'>, number> = {
  '7d': 7,
  '14d': 14,
  '30d': 30,
  '60d': 60,
};

/** The smallest Y-axis span, in display units, so daily noise isn't exaggerated (#39 D4). */
export const MIN_SPAN: Record<UnitSystem, number> = { metric: 2, imperial: 5 };

const MS_PER_DAY = 86_400_000;
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * A Day key as a whole number of days. Uses UTC on the date parts only, so a
 * daylight-saving change can never make a day 23 or 25 hours long.
 */
export function dayNumber(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / MS_PER_DAY;
}

export function dayFromNumber(n: number): string {
  const d = new Date(n * MS_PER_DAY);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export const addDays = (day: string, days: number): string => dayFromNumber(dayNumber(day) + days);

/** The first Day of a bounded range ending today (7d = today and the 6 Days before), or null for All. */
export function rangeStart(range: ProgressRange, today: string): string | null {
  return range === 'all' ? null : addDays(today, -(RANGE_DAYS[range] - 1));
}

/**
 * The query bounds for a range (#40 D10): bounded ranges stop at today, so a Day after
 * today never appears in them; All is open at both ends.
 */
export function rangeBounds(
  range: ProgressRange,
  today: string,
): { fromDay: string | null; toDay: string | null } {
  return range === 'all'
    ? { fromDay: null, toDay: null }
    : { fromDay: rangeStart(range, today), toDay: today };
}

export type ProgressPoint = {
  day: string;
  /** The Day's Daily average, unrounded kg. */
  averageKg: number;
  count: number;
  /** The Day's Weigh-ins, oldest first, shown under the selected Day (#40 A12). */
  weighIns: WeighIn[];
  /** The Daily average in display units, unrounded (rounding is for labels only). */
  value: number;
};

export type Progress = {
  /** Oldest first. Empty when the range has no recorded Days. */
  points: ProgressPoint[];
  /** The X domain; null when there are no points. */
  startDay: string | null;
  endDay: string | null;
  /** Runs of points on consecutive calendar Days (two or more), joined by a line (#39 D1). */
  segments: ProgressPoint[][];
  /** The Y domain in display units, at least MIN_SPAN wide; null when there are no points. */
  yMin: number | null;
  yMax: number | null;
  /** What VoiceOver reads for the whole chart. */
  summary: string;
};

/** "last 14 days" or "all time", for the summary and empty states. */
export const rangeLabel = (range: ProgressRange) =>
  range === 'all' ? 'all time' : `last ${RANGE_DAYS[range]} days`;

const spoken = (kg: number, units: UnitSystem) => formatWeight(kg, units)?.spoken ?? '';

function describe(range: ProgressRange, points: ProgressPoint[], units: UnitSystem): string {
  const prefix = `Weight progress, ${rangeLabel(range)}`;
  if (points.length === 0) return `${prefix}: no weigh-ins${range === 'all' ? ' yet' : ''}.`;
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length === 1) {
    return `${prefix}: 1 Day recorded: ${spoken(first.averageKg, units)} on ${formatDate(first.day)}.`;
  }
  return (
    `${prefix}: ${points.length} Days recorded, from ${spoken(first.averageKg, units)} on ` +
    `${formatDate(first.day)} to ${spoken(last.averageKg, units)} on ${formatDate(last.day)}.`
  );
}

/**
 * Places Daily summaries on the range's calendar. Days without Weigh-ins get no point
 * and break the line; nothing is filled in. `days` may arrive in any order.
 */
export function buildProgress(
  days: readonly DailyWeight[],
  range: ProgressRange,
  today: string,
  units: UnitSystem,
): Progress {
  const { fromDay, toDay } = rangeBounds(range, today);
  const points: ProgressPoint[] = days
    .filter((d) => (fromDay === null || d.day >= fromDay) && (toDay === null || d.day <= toDay))
    .map((d) => ({
      day: d.day,
      averageKg: d.averageKg,
      count: d.count,
      weighIns: d.weighIns,
      value: units === 'metric' ? d.averageKg : kgToLbs(d.averageKg),
    }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

  const summary = describe(range, points, units);
  if (points.length === 0) {
    return { points, startDay: null, endDay: null, segments: [], yMin: null, yMax: null, summary };
  }

  const latest = points[points.length - 1].day;
  const startDay = fromDay ?? points[0].day;
  const endDay = toDay ?? (latest > today ? latest : today);

  const segments: ProgressPoint[][] = [];
  let run: ProgressPoint[] = [points[0]];
  for (const point of points.slice(1)) {
    if (dayNumber(point.day) - dayNumber(run[run.length - 1].day) === 1) {
      run.push(point);
    } else {
      if (run.length >= 2) segments.push(run);
      run = [point];
    }
  }
  if (run.length >= 2) segments.push(run);

  const values = points.map((p) => p.value);
  let yMin = Math.min(...values);
  let yMax = Math.max(...values);
  if (yMax - yMin < MIN_SPAN[units]) {
    const middle = (yMin + yMax) / 2;
    yMin = middle - MIN_SPAN[units] / 2;
    yMax = middle + MIN_SPAN[units] / 2;
  }

  return { points, startDay, endDay, segments, yMin, yMax, summary };
}

/**
 * The change across the range: last point's Daily average minus the first's, in the
 * user's units, via the app's one change formatter ("−1.4 kg", or "same" when it rounds
 * to zero). Null with fewer than two points: one Day has no trend.
 */
export function rangeTrend(
  points: readonly ProgressPoint[],
  units: UnitSystem,
): FormattedWeightChange | null {
  if (points.length < 2) return null;
  return formatWeightChange(points[points.length - 1].averageKg - points[0].averageKg, units);
}

/** The point the insight row shows: the selected Day if it's still plotted, else the latest. */
export function shownPoint(
  points: readonly ProgressPoint[],
  selectedDay: string | null,
): ProgressPoint | null {
  return points.find((p) => p.day === selectedDay) ?? points[points.length - 1] ?? null;
}

/** The selected-value row, e.g. "Tue, Dec 9, 2026 · 80.4 kg · avg of 3" (#39 D6). */
export function readout(point: ProgressPoint, units: UnitSystem): { text: string; spoken: string } {
  const weight = formatWeight(point.averageKg, units);
  const date = formatDate(point.day);
  const avg = point.count >= 2 ? ` · avg of ${point.count}` : '';
  const spokenAvg = point.count >= 2 ? `, average of ${point.count} weigh-ins` : '';
  return {
    text: `${date} · ${weight?.value} ${weight?.unit}${avg}`,
    spoken: `${date}, ${weight?.spoken}${spokenAvg}`,
  };
}

/** X position of a Day across `width`. A one-Day domain sits in the middle. */
export function xFor(day: string, startDay: string, endDay: string, width: number): number {
  const span = dayNumber(endDay) - dayNumber(startDay);
  return span === 0 ? width / 2 : ((dayNumber(day) - dayNumber(startDay)) / span) * width;
}

/** Y position of a value across `height`; larger values are higher (smaller y). */
export function yFor(value: number, yMin: number, yMax: number, height: number): number {
  return height - ((value - yMin) / (yMax - yMin)) * height;
}

/**
 * The point closest to x (in the same coordinates as `xFor`), the later one on a tie.
 * Null when there are no points.
 */
export function nearestPoint(
  points: readonly ProgressPoint[],
  x: number,
  startDay: string,
  endDay: string,
  width: number,
): ProgressPoint | null {
  let best: ProgressPoint | null = null;
  let bestDistance = Infinity;
  for (const point of points) {
    const distance = Math.abs(xFor(point.day, startDay, endDay, width) - x);
    if (distance <= bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

/** How far a finger may move (pt) and still count as a tap. */
export const GESTURE_SLOP = 6;

/**
 * Classifies a touch on the chart by how far it has moved since it began. Only a tap or
 * a mostly horizontal drag selects a Day; a mostly vertical move belongs to scrolling, so
 * scrolling past the chart never changes the selection (#40 A11).
 */
export function gestureKind(dx: number, dy: number): 'tap' | 'horizontal' | 'vertical' {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax <= GESTURE_SLOP && ay <= GESTURE_SLOP) return 'tap';
  return ax > ay ? 'horizontal' : 'vertical';
}

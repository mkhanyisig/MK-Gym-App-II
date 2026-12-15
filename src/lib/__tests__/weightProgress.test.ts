import { formatDate } from '@/lib/format';
import { kgToLbs } from '@/lib/units';
import { groupIntoDays, type DailyWeight, type WeighIn } from '@/lib/weighIns';
import {
  addDays,
  buildProgress,
  dayNumber,
  gestureKind,
  nearestPoint,
  rangeBounds,
  rangeStart,
  rangeTrend,
  readout,
  shownPoint,
  xFor,
  yFor,
  type ProgressPoint,
} from '@/lib/weightProgress';

let seq = 0;
function weighIn(day: string, weightKg: number): WeighIn {
  seq += 1;
  const measuredAt = `${day}T12:00:${String(seq % 60).padStart(2, '0')}.000Z`;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    day,
    weightKg,
    measuredAt,
    measuredAtSource: 'recorded',
    entryUnit: 'kg',
    createdAt: measuredAt,
    updatedAt: measuredAt,
  };
}

/** Daily summaries built by the app's own averaging, never by the test. */
const days = (...entries: [string, ...number[]][]): DailyWeight[] =>
  groupIntoDays(entries.flatMap(([day, ...weights]) => weights.map((w) => weighIn(day, w))));

const TODAY = '2026-12-15';

describe('Day arithmetic and ranges', () => {
  it('7d is today and the 6 Days before; 14d, 30d and 60d work the same way; All is open', () => {
    expect(rangeStart('7d', TODAY)).toBe('2026-12-09');
    expect(rangeStart('14d', TODAY)).toBe('2026-12-02');
    expect(rangeStart('30d', TODAY)).toBe('2026-11-16');
    expect(rangeStart('60d', TODAY)).toBe('2026-10-17');
    expect(rangeStart('all', TODAY)).toBeNull();
  });

  it('crosses month and year boundaries', () => {
    expect(rangeStart('7d', '2026-03-03')).toBe('2026-02-25');
    expect(rangeStart('7d', '2027-01-02')).toBe('2026-12-27');
  });

  it('counts whole days across a daylight-saving change', () => {
    // US clocks change on 2026-03-08 and 2026-11-01.
    expect(dayNumber('2026-03-09') - dayNumber('2026-03-08')).toBe(1);
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(rangeStart('7d', '2026-11-04')).toBe('2026-10-29');
  });

  it('bounded ranges stop at today; All has no bounds', () => {
    expect(rangeBounds('30d', TODAY)).toEqual({ fromDay: '2026-11-16', toDay: TODAY });
    expect(rangeBounds('all', TODAY)).toEqual({ fromDay: null, toDay: null });
  });
});

describe('buildProgress', () => {
  it('has no points, domain or segments for zero Days', () => {
    const progress = buildProgress([], '7d', TODAY, 'metric');
    expect(progress).toMatchObject({ points: [], segments: [], startDay: null, yMin: null });
    expect(progress.summary).toBe('Weight progress, last 7 days: no weigh-ins.');
    expect(buildProgress([], 'all', TODAY, 'metric').summary).toBe(
      'Weight progress, all time: no weigh-ins yet.',
    );
  });

  it('shows one Day as a single point with no line, centred in the minimum span', () => {
    const progress = buildProgress(days(['2026-12-12', 80]), '7d', TODAY, 'metric');
    expect(progress.points).toHaveLength(1);
    expect(progress.segments).toEqual([]);
    expect([progress.yMin, progress.yMax]).toEqual([79, 81]);
    expect(progress.summary).toBe(
      `Weight progress, last 7 days: 1 Day recorded: 80 kilograms on ${formatDate('2026-12-12')}.`,
    );
  });

  it('joins consecutive calendar Days and breaks the line at a gap', () => {
    const progress = buildProgress(
      days(
        ['2026-12-09', 81],
        ['2026-12-10', 80.8],
        ['2026-12-13', 80.5],
        ['2026-12-14', 80.4],
        ['2026-12-15', 80.2],
      ),
      '7d',
      TODAY,
      'metric',
    );
    expect(progress.segments.map((run) => run.map((p) => p.day))).toEqual([
      ['2026-12-09', '2026-12-10'],
      ['2026-12-13', '2026-12-14', '2026-12-15'],
    ]);
  });

  it('gives an isolated Day no segment', () => {
    const progress = buildProgress(
      days(['2026-12-09', 81], ['2026-12-11', 80], ['2026-12-12', 80]),
      '7d',
      TODAY,
      'metric',
    );
    expect(progress.points.map((p) => p.day)).toEqual(['2026-12-09', '2026-12-11', '2026-12-12']);
    expect(progress.segments.map((run) => run.map((p) => p.day))).toEqual([['2026-12-11', '2026-12-12']]);
  });

  it('plots each Day at the Daily average from groupIntoDays (1 and 3 Weigh-ins)', () => {
    const input = days(['2026-12-14', 82.55381134], ['2026-12-15', 80.1, 80.2, 80.4]);
    const progress = buildProgress(input, '7d', TODAY, 'metric');
    expect(progress.points.map((p) => [p.averageKg, p.count])).toEqual([
      [82.55381134, 1],
      [input[0].averageKg, 3],
    ]);
    expect(progress.points[1].value).toBeCloseTo((80.1 + 80.2 + 80.4) / 3, 12);
  });

  it("keeps each Day's own Weigh-ins, oldest first, for the list under the selected Day", () => {
    const input = days(['2026-12-15', 80.1, 80.2, 80.4]);
    const [point] = buildProgress(input, '7d', TODAY, 'metric').points;
    expect(point.weighIns).toBe(input[0].weighIns);
    expect(point.weighIns.map((w) => w.weightKg)).toEqual([80.1, 80.2, 80.4]);
  });

  it('keeps a bounded range inside its window, ending today', () => {
    const progress = buildProgress(
      days(['2026-12-08', 81], ['2026-12-09', 80], ['2026-12-16', 79]),
      '7d',
      TODAY,
      'metric',
    );
    expect(progress.points.map((p) => p.day)).toEqual(['2026-12-09']);
    expect([progress.startDay, progress.endDay]).toEqual(['2026-12-09', TODAY]);
  });

  it('All starts at the first recorded Day and extends to a future-dated Day', () => {
    const input = days(['2026-01-05', 85], ['2026-12-16', 79]);
    expect(buildProgress(input, 'all', TODAY, 'metric')).toMatchObject({
      startDay: '2026-01-05',
      endDay: '2026-12-16',
    });
    const past = days(['2026-01-05', 85], ['2026-06-01', 82]);
    expect(buildProgress(past, 'all', TODAY, 'metric')).toMatchObject({
      startDay: '2026-01-05',
      endDay: TODAY,
    });
  });

  it('never makes the Y-axis narrower than 2 kg or 5 lb, and keeps a wider spread as it is', () => {
    const narrow = days(['2026-12-14', 80], ['2026-12-15', 80.5]);
    const metric = buildProgress(narrow, '7d', TODAY, 'metric');
    expect(metric.yMax! - metric.yMin!).toBeCloseTo(2, 12);
    const imperial = buildProgress(narrow, '7d', TODAY, 'imperial');
    expect(imperial.yMax! - imperial.yMin!).toBeCloseTo(5, 12);

    const wide = buildProgress(days(['2026-12-14', 78], ['2026-12-15', 83]), '7d', TODAY, 'metric');
    expect([wide.yMin, wide.yMax]).toEqual([78, 83]);
  });

  it('converts values to lb for imperial, unrounded', () => {
    const [point] = buildProgress(days(['2026-12-15', 80]), '7d', TODAY, 'imperial').points;
    expect(point.value).toBe(kgToLbs(80));
    expect(point.averageKg).toBe(80);
  });

  it('summarises several Days from first to last', () => {
    const progress = buildProgress(days(['2026-11-20', 81.2], ['2026-12-15', 79.8]), '30d', TODAY, 'metric');
    expect(progress.summary).toBe(
      `Weight progress, last 30 days: 2 Days recorded, from 81.2 kilograms on ${formatDate('2026-11-20')} ` +
        `to 79.8 kilograms on ${formatDate('2026-12-15')}.`,
    );
  });
});

describe('positions and selection', () => {
  const point = (day: string): ProgressPoint => ({ day, averageKg: 80, count: 1, value: 80, weighIns: [] });
  const points = ['2026-12-09', '2026-12-11', '2026-12-15'].map(point);
  const [start, end, width] = ['2026-12-09', '2026-12-15', 600] as const;

  it('maps Days across the width and values up the height', () => {
    expect(xFor('2026-12-09', start, end, width)).toBe(0);
    expect(xFor('2026-12-12', start, end, width)).toBe(300);
    expect(xFor('2026-12-15', start, end, width)).toBe(600);
    expect(xFor('2026-12-15', '2026-12-15', '2026-12-15', width)).toBe(300);
    expect(yFor(81, 79, 81, 100)).toBe(0);
    expect(yFor(79, 79, 81, 100)).toBe(100);
  });

  it('picks the nearest point, clamping before the first and after the last', () => {
    expect(nearestPoint(points, -50, start, end, width)?.day).toBe('2026-12-09');
    expect(nearestPoint(points, 900, start, end, width)?.day).toBe('2026-12-15');
    expect(nearestPoint(points, 180, start, end, width)?.day).toBe('2026-12-11');
  });

  it('prefers the later point on a tie, and handles one or no points', () => {
    // Dec 9 is at 0 and Dec 11 at 200: x = 100 is exactly between them.
    expect(nearestPoint(points, 100, start, end, width)?.day).toBe('2026-12-11');
    expect(nearestPoint([point(TODAY)], 10, TODAY, TODAY, width)?.day).toBe(TODAY);
    expect(nearestPoint([], 10, start, end, width)).toBeNull();
  });

  it('reads out the Day and Daily average, with "avg of N" only for two or more', () => {
    expect(readout({ day: TODAY, averageKg: 80.4, count: 3, value: 80.4, weighIns: [] }, 'metric')).toEqual({
      text: `${formatDate(TODAY)} · 80.4 kg · avg of 3`,
      spoken: `${formatDate(TODAY)}, 80.4 kilograms, average of 3 weigh-ins`,
    });
    expect(readout({ day: TODAY, averageKg: 80, count: 1, value: 80, weighIns: [] }, 'imperial').text).toBe(
      `${formatDate(TODAY)} · 176.4 lbs`,
    );
  });
});

describe('trend and the shown point', () => {
  const point = (day: string, averageKg: number): ProgressPoint => ({
    day,
    averageKg,
    count: 1,
    value: averageKg,
    weighIns: [],
  });

  it('gives the change from the first to the last Day, signed, in the user units', () => {
    const points = [point('2026-12-09', 81.4), point('2026-12-12', 82), point('2026-12-15', 80)];
    expect(rangeTrend(points, 'metric')).toMatchObject({ value: '−1.4', unit: 'kg', direction: 'down' });
    expect(rangeTrend([point('2026-12-09', 80), point('2026-12-15', 81)], 'imperial')).toMatchObject({
      value: '+2.2',
      unit: 'lbs',
      direction: 'up',
    });
  });

  it('calls a change that rounds to zero "same", and gives no trend for one or no Days', () => {
    expect(rangeTrend([point('2026-12-09', 80), point('2026-12-15', 80.02)], 'metric')?.direction).toBe(
      'same',
    );
    expect(rangeTrend([point('2026-12-15', 80)], 'metric')).toBeNull();
    expect(rangeTrend([], 'metric')).toBeNull();
  });

  it('shows the selected Day while it is plotted, otherwise the latest Day', () => {
    const points = [point('2026-12-09', 81), point('2026-12-15', 80)];
    expect(shownPoint(points, '2026-12-09')?.day).toBe('2026-12-09');
    expect(shownPoint(points, null)?.day).toBe('2026-12-15');
    expect(shownPoint(points, '2026-11-01')?.day).toBe('2026-12-15');
    expect(shownPoint([], null)).toBeNull();
  });
});

describe('gestureKind', () => {
  it('treats no movement, or jitter within the slop, as a tap', () => {
    expect(gestureKind(0, 0)).toBe('tap');
    expect(gestureKind(5, -6)).toBe('tap');
  });

  it('lets the larger axis decide once the slop is passed', () => {
    expect(gestureKind(20, 3)).toBe('horizontal');
    expect(gestureKind(-12, 4)).toBe('horizontal');
    expect(gestureKind(3, 25)).toBe('vertical');
    expect(gestureKind(10, -14)).toBe('vertical');
  });

  it('gives an exact diagonal to scrolling, so a swipe never selects by accident', () => {
    expect(gestureKind(10, 10)).toBe('vertical');
  });
});

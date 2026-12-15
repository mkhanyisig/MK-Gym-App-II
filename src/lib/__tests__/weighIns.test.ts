import { averageKg, groupIntoDays, hasWeighInOnDay, recordedTime, type WeighIn } from '@/lib/weighIns';

let seq = 0;
function weighIn(day: string, weightKg: number, measuredAt: string): WeighIn {
  seq += 1;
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

describe('averageKg', () => {
  it('is the mean of unrounded kg', () => {
    const list = [
      weighIn('2026-11-26', 80.1, '2026-11-26T12:00:00.000Z'),
      weighIn('2026-11-26', 80.2, '2026-11-26T17:00:00.000Z'),
      weighIn('2026-11-26', 80.4, '2026-11-26T23:00:00.000Z'),
    ];
    expect(averageKg(list)).toBeCloseTo((80.1 + 80.2 + 80.4) / 3, 12);
  });

  it('is the Weigh-in itself when there is only one', () => {
    expect(averageKg([weighIn('2026-11-26', 82.55381134, '2026-11-26T12:00:00.000Z')])).toBe(82.55381134);
  });

  it('refuses an empty Day', () => {
    expect(() => averageKg([])).toThrow();
  });
});

describe('groupIntoDays', () => {
  it('groups by Day, newest Day first, Weigh-ins oldest first', () => {
    const late = weighIn('2026-11-26', 81, '2026-11-26T23:00:00.000Z');
    const early = weighIn('2026-11-26', 80, '2026-11-26T12:00:00.000Z');
    const older = weighIn('2026-11-20', 82, '2026-11-20T12:00:00.000Z');

    const days = groupIntoDays([older, late, early]);

    expect(days.map((d) => d.day)).toEqual(['2026-11-26', '2026-11-20']);
    expect(days[0]).toMatchObject({ averageKg: 80.5, count: 2 });
    expect(days[0].weighIns).toEqual([early, late]);
  });

  it('leaves Days without Weigh-ins as gaps', () => {
    const days = groupIntoDays([
      weighIn('2026-11-26', 80, '2026-11-26T12:00:00.000Z'),
      weighIn('2026-11-20', 82, '2026-11-20T12:00:00.000Z'),
    ]);
    expect(days).toHaveLength(2);
  });

  it('returns no Days for no Weigh-ins', () => {
    expect(groupIntoDays([])).toEqual([]);
  });
});

describe('hasWeighInOnDay', () => {
  const days = groupIntoDays([weighIn('2026-11-26', 80, '2026-11-26T12:00:00.000Z')]);

  it('is true once a Day has a Weigh-in', () => {
    expect(hasWeighInOnDay(days, '2026-11-26')).toBe(true);
  });

  it('is false for a Day without one', () => {
    expect(hasWeighInOnDay(days, '2026-11-27')).toBe(false);
  });
});

describe('recordedTime', () => {
  it('shows the clock time of a Weigh-in logged in the app', () => {
    // 12:05Z is 7:05 in New York (the test run's zone, jest.globalSetup.js).
    expect(recordedTime(weighIn('2026-11-26', 80, '2026-11-26T12:05:00.000Z'))).toMatch(/^7:05\sAM$/);
  });

  it('never shows an inferred (migrated) time', () => {
    const migrated: WeighIn = {
      ...weighIn('2026-11-26', 80, '2026-11-26T12:05:00.000Z'),
      measuredAtSource: 'inferred',
      entryUnit: null,
    };
    expect(recordedTime(migrated)).toBeNull();
  });
});

import { createTestDb, type TestDb } from '@/db/testing/nodeSqliteDb';
import { WeighInError } from '@/db/weighIns';
import { createWeightStore, type WeightStore } from '@/hooks/useWeighIns';
import { currentWeight } from '@/lib/weight';

// The store behind useWeighIns, against real SQLite (migrated to the current schema).
// Each test gets a fresh store and database.

let db: TestDb;
let store: WeightStore;

beforeEach(async () => {
  db = await createTestDb();
  store = createWeightStore();
});

/** Local time on a Day ('YYYY-MM-DD'), so the Weigh-in lands on that Day. */
const on = (day: string, hour = 8) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour);
};
const add = (day: string, weightKg: number, hour?: number) =>
  store.addWeighIn({ weightKg, entryUnit: 'kg' }, on(day, hour));

const days = () => store.getSnapshot().days.map((d) => d.day);
const summary = () => store.getSnapshot().days.map((d) => [d.day, d.averageKg, d.count]);

describe('loading', () => {
  it('starts empty and loads once, however many screens ask', async () => {
    expect(store.getSnapshot()).toMatchObject({ days: [], loaded: false });
    const readsBefore = db.readCount(); // migrating the test database reads too

    await Promise.all([store.ensureLoaded(db), store.ensureLoaded(db), store.ensureLoaded(db)]);
    await store.ensureLoaded(db);

    expect(db.readCount() - readsBefore).toBe(1);
    expect(store.getSnapshot()).toMatchObject({ days: [], loaded: true, loading: false, error: null });
  });

  it('reloads when the database is reopened', async () => {
    await store.ensureLoaded(db);
    const reopened = await createTestDb();
    await reopened.runAsync(
      `INSERT INTO weigh_ins (id, day, weight_kg, measured_at, measured_at_source, entry_unit, created_at, updated_at)
       VALUES ('00000000-0000-4000-8000-000000000001', '2026-11-27', 75, 'x', 'recorded', 'kg', 'x', 'x')`,
    );
    await store.ensureLoaded(reopened);
    expect(days()).toEqual(['2026-11-27']);
  });
});

describe('writes', () => {
  beforeEach(() => store.ensureLoaded(db));

  it('notifies every subscriber after SQLite confirms the write', async () => {
    const a = jest.fn();
    const b = jest.fn();
    store.subscribe(a);
    store.subscribe(b);

    const saved = await add('2026-11-27', 74.8);

    expect(saved).toMatchObject({ weightKg: 74.8, day: '2026-11-27', measuredAtSource: 'recorded' });
    expect(store.getSnapshot().days).toEqual([
      { day: '2026-11-27', averageKg: 74.8, count: 1, weighIns: [saved] },
    ]);
    expect(a).toHaveBeenCalled();
    expect(b).toHaveBeenCalled();
  });

  it('logging the same Day again adds a Weigh-in and averages them (never replaces)', async () => {
    await add('2026-11-27', 75, 7);
    await add('2026-11-27', 74.2, 13);
    await add('2026-11-27', 74.6, 21);
    expect(summary()).toEqual([['2026-11-27', expect.closeTo(74.6, 10), 3]]);
    expect(store.getSnapshot().days[0].weighIns.map((w) => w.weightKg)).toEqual([75, 74.2, 74.6]);
  });

  it('runs concurrent writes one at a time, in order', async () => {
    await Promise.all([add('2026-11-26', 75), add('2026-11-27', 74.5), add('2026-11-26', 74.9, 9)]);
    expect(summary()).toEqual([
      ['2026-11-27', 74.5, 1],
      ['2026-11-26', expect.closeTo(74.95, 10), 2],
    ]);
  });

  it('editing or deleting a Weigh-in recalculates the Daily average; the last one leaves a gap', async () => {
    const first = await add('2026-11-27', 75, 7);
    const second = await add('2026-11-27', 74, 13);
    await add('2026-11-25', 76);

    await store.updateWeighInWeight(second.id, 76);
    expect(summary()[0]).toEqual(['2026-11-27', 75.5, 2]);

    await store.removeWeighIn(first.id);
    expect(summary()[0]).toEqual(['2026-11-27', 76, 1]);

    await store.removeWeighIn(second.id);
    expect(days()).toEqual(['2026-11-25']); // the Day is unrecorded, nothing filled in
  });

  it('rejects a failed write without changing state, and later writes still run', async () => {
    await add('2026-11-27', 75);
    const before = store.getSnapshot().days;

    await expect(add('2026-11-28', -1)).rejects.toBeInstanceOf(WeighInError);
    expect(store.getSnapshot().days).toBe(before);

    await add('2026-11-28', 74.5);
    expect(days()).toEqual(['2026-11-28', '2026-11-27']);
  });
});

describe('read failures', () => {
  it('keeps the last good Days, reports the error, and recovers on refresh', async () => {
    await store.ensureLoaded(db);
    await add('2026-11-27', 75);

    db.failNextRead(new Error('disk I/O error'));
    await store.refresh();
    expect(store.getSnapshot().error?.message).toBe('disk I/O error');
    expect(days()).toEqual(['2026-11-27']); // not blanked

    await store.refresh();
    expect(store.getSnapshot().error).toBeNull();
    expect(days()).toEqual(['2026-11-27']);
  });

  it('a failed first load can be retried', async () => {
    db.failNextRead();
    await store.ensureLoaded(db);
    expect(store.getSnapshot()).toMatchObject({ loaded: false, error: expect.any(Error) });

    await store.refresh();
    expect(store.getSnapshot()).toMatchObject({ loaded: true, error: null });
  });
});

describe('Current weight as Weigh-ins change (store + rule together)', () => {
  it('follows the latest Daily average, then the previous Day, then the Profile weight', async () => {
    await store.ensureLoaded(db);
    const older = await add('2026-11-24', 75);
    const a = await add('2026-11-27', 74, 7);
    const b = await add('2026-11-27', 74.4, 19);
    const current = () => currentWeight(store.getSnapshot().days[0] ?? null, 80);

    expect(current()).toMatchObject({ source: 'weigh-in', weightKg: 74.2, count: 2 });
    await store.removeWeighIn(a.id);
    await store.removeWeighIn(b.id);
    expect(current()).toMatchObject({ source: 'weigh-in', weightKg: 75, date: '2026-11-24', count: 1 });
    await store.removeWeighIn(older.id);
    expect(current()).toEqual({ source: 'profile', weightKg: 80 });
  });
});

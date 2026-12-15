import { createTestDb, type TestDb } from '@/db/testing/nodeSqliteDb';
import { createWeightStore, type WeightStore } from '@/hooks/useWeighIns';
import { createProgressLoader, type ProgressLoader } from '@/hooks/useWeightProgress';
import type { ProgressRange } from '@/lib/weightProgress';

// The loader behind useWeightProgress, against real SQLite, with the real shared store
// providing the revision exactly as the hook does. Each test gets fresh copies.

let db: TestDb;
let store: WeightStore;
let loader: ProgressLoader;

const TODAY = '2026-12-15';
const on = (day: string, hour = 8) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour);
};
const add = (day: string, weightKg: number) => store.addWeighIn({ weightKg, entryUnit: 'kg' }, on(day));

/** What the hook's effect does: load with the current store `days` as the revision. */
const load = (range: ProgressRange = '7d', today = TODAY) =>
  loader.load({ db, range, today, revision: store.getSnapshot().days });

/** How many chart queries `fn` runs (store reads are excluded by measuring around it). */
async function queriesDuring(fn: () => Promise<unknown>): Promise<number> {
  const before = db.readCount();
  await fn();
  return db.readCount() - before;
}

const chartDays = () => loader.getSnapshot().days.map((d) => d.day);

beforeEach(async () => {
  db = await createTestDb();
  store = createWeightStore();
  loader = createProgressLoader();
  await store.ensureLoaded(db);
  await add('2026-12-01', 81);
  await add('2026-12-14', 80.5);
});

describe('queries', () => {
  it('runs one query on mount and none for the same request again', async () => {
    expect(await queriesDuring(() => load())).toBe(1);
    expect(chartDays()).toEqual(['2026-12-14']);
    expect(await queriesDuring(() => Promise.all([load(), load(), load()]))).toBe(0);
  });

  it('runs one query per range change, with the new bounds', async () => {
    await load('7d');
    expect(await queriesDuring(() => load('30d'))).toBe(1);
    expect(chartDays()).toEqual(['2026-12-14', '2026-12-01']);
    expect(await queriesDuring(() => load('all'))).toBe(1);
  });

  it('runs exactly one more query after each add, edit and delete', async () => {
    await load();
    const saved = await add(TODAY, 80);
    expect(await queriesDuring(() => load())).toBe(1);
    expect(chartDays()).toEqual([TODAY, '2026-12-14']);

    await store.updateWeighInWeight(saved.id, 79);
    expect(await queriesDuring(() => load())).toBe(1);
    expect(loader.getSnapshot().days[0].averageKg).toBe(79);

    await store.removeWeighIn(saved.id);
    expect(await queriesDuring(() => load())).toBe(1);
    expect(chartDays()).toEqual(['2026-12-14']);
  });

  it('runs none on focus on the same day, and one when the day has changed', async () => {
    await load('7d', TODAY);
    expect(await queriesDuring(() => load('7d', TODAY))).toBe(0);
    expect(await queriesDuring(() => load('7d', '2026-12-16'))).toBe(1);
  });

  it('settles: repeated loads after a change never keep querying', async () => {
    await load();
    await add(TODAY, 80);
    let total = 0;
    for (let i = 0; i < 5; i += 1) total += await queriesDuring(() => load());
    expect(total).toBe(1);
  });
});

describe('stale results and errors', () => {
  it('ignores a slower, older response', async () => {
    const slow = load('30d');
    const fast = load('7d');
    await Promise.all([slow, fast]);
    expect(chartDays()).toEqual(['2026-12-14']);
  });

  it('ignores a response that arrives after cancel (unmount)', async () => {
    const pending = load('30d');
    loader.cancel();
    await pending;
    expect(loader.getSnapshot()).toMatchObject({ days: [], loaded: false });
  });

  it('keeps the last good Days on a failed read, and "Try again" queries once', async () => {
    await load('7d');
    db.failNextRead(new Error('disk I/O error'));
    await load('30d');
    expect(loader.getSnapshot()).toMatchObject({ loading: false, error: { message: 'disk I/O error' } });
    expect(chartDays()).toEqual(['2026-12-14']);

    expect(await queriesDuring(() => loader.retry())).toBe(1);
    expect(loader.getSnapshot().error).toBeNull();
    expect(chartDays()).toEqual(['2026-12-14', '2026-12-01']);
  });
});

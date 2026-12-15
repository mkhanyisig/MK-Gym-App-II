import { createTestDb } from '@/db/testing/nodeSqliteDb';
import { listDaysBetween } from '@/db/weighIns';
import { assertSeedDatabaseName, initSeedDatabase, readSeedMode, seedDatabaseName } from '@/dev/seedDatabase';
import {
  generateSeedHistory,
  HISTORY_DAYS,
  LEGACY_DAYS,
  MAX_KG,
  MIN_KG,
  recordedDays,
  SEED_SCENARIOS,
} from '@/dev/seedWeightHistory';
import { isUuid, uuidVersion } from '@/lib/uuid';
import { groupIntoDays } from '@/lib/weighIns';
import { addDays, dayNumber } from '@/lib/weightProgress';

const REF = '2026-12-15';
const lastWeek = (days: string[]) => days.filter((d) => d >= addDays(REF, -6));

describe('generateSeedHistory', () => {
  it('is reproducible from the seed and reference date, and changes when either does', () => {
    expect(generateSeedHistory('realistic', REF, 7)).toEqual(generateSeedHistory('realistic', REF, 7));
    expect(generateSeedHistory('realistic', REF, 8)).not.toEqual(generateSeedHistory('realistic', REF, 7));
    expect(generateSeedHistory('realistic', '2026-12-16', 7).weighIns[0].day).toBe(
      addDays(generateSeedHistory('realistic', REF, 7).weighIns[0].day, 1),
    );
  });

  it.each(SEED_SCENARIOS)(
    '%s: 120 calendar days ending on the reference date, weights within 113–118 kg',
    (s) => {
      const history = generateSeedHistory(s, REF);
      const days = recordedDays(history);
      expect(days[0]).toBe(addDays(REF, -(HISTORY_DAYS - 1)));
      expect(days[days.length - 1] <= REF).toBe(true);
      for (const w of [...history.weighIns, ...history.legacy]) {
        expect(w.weightKg).toBeGreaterThanOrEqual(MIN_KG);
        expect(w.weightKg).toBeLessThanOrEqual(MAX_KG);
      }
    },
  );

  it('realistic: at least 6 of the last 7 Days, consecutive gaps, 1–4 Weigh-ins per Day, legacy Days', () => {
    const history = generateSeedHistory('realistic', REF);
    const days = recordedDays(history);
    expect(lastWeek(days).length).toBeGreaterThanOrEqual(6);
    const gapRuns = days.slice(1).map((d, i) => dayNumber(d) - dayNumber(days[i]) - 1);
    expect(gapRuns.some((g) => g >= 2)).toBe(true);
    expect(days.length).toBeGreaterThan(30); // older than the Weight screen's 30 Days
    const counts = groupIntoDays(
      history.weighIns.map((w) => ({
        ...w,
        measuredAtSource: 'recorded' as const,
        createdAt: w.measuredAt,
        updatedAt: w.measuredAt,
      })),
    ).map((d) => d.count);
    expect(Math.min(...counts)).toBe(1);
    expect(Math.max(...counts)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...counts)).toBeLessThanOrEqual(4);
    expect(history.legacy).toHaveLength(LEGACY_DAYS);
  });

  it('is not a smooth trend: daily values go both up and down', () => {
    const history = generateSeedHistory('realistic', REF);
    const byDay = new Map<string, number>();
    for (const w of history.weighIns) byDay.set(w.day, w.weightKg);
    const values = [...byDay.values()];
    const steps = values.slice(1).map((v, i) => v - values[i]);
    expect(steps.filter((s) => s > 0).length).toBeGreaterThan(10);
    expect(steps.filter((s) => s < 0).length).toBeGreaterThan(10);
  });

  it('sparse has exactly one recorded Day in the last 7; empty has none; both keep the older history', () => {
    const realistic = recordedDays(generateSeedHistory('realistic', REF));
    const sparse = recordedDays(generateSeedHistory('sparse', REF));
    const empty = recordedDays(generateSeedHistory('empty', REF));
    expect(lastWeek(sparse)).toHaveLength(1);
    expect(lastWeek(empty)).toHaveLength(0);
    const older = (days: string[]) => days.filter((d) => d < addDays(REF, -6));
    expect(older(sparse)).toEqual(older(realistic));
    expect(older(empty)).toEqual(older(realistic));
  });

  it('gives every Weigh-in a unique, valid v4 ID', () => {
    const ids = generateSeedHistory('realistic', REF).weighIns.map((w) => w.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => isUuid(id) && uuidVersion(id) === 4)).toBe(true);
  });
});

describe('seed database', () => {
  it('seeds through the real v1 → v2 migration: legacy Days become inferred, unit unknown', async () => {
    const db = await createTestDb({ schemaVersion: 0 });
    await initSeedDatabase(db, { scenario: 'realistic', seed: 2, referenceDay: REF });

    const days = await listDaysBetween(db, null, null);
    const history = generateSeedHistory('realistic', REF);
    expect(days.map((d) => d.day).sort()).toEqual(recordedDays(history));
    const migrated = days.flatMap((d) => d.weighIns).filter((w) => w.measuredAtSource === 'inferred');
    expect(migrated).toHaveLength(LEGACY_DAYS);
    expect(migrated.every((w) => w.entryUnit === null && uuidVersion(w.id) === 5)).toBe(true);
    expect((await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBe(2);
  });

  it('opening a complete seed database again changes nothing', async () => {
    const db = await createTestDb({ schemaVersion: 0 });
    const opts = { scenario: 'sparse' as const, seed: 1, referenceDay: REF };
    await initSeedDatabase(db, opts);
    const before = await db.getAllAsync('SELECT id, weight_kg FROM weigh_ins ORDER BY id');
    await initSeedDatabase(db, opts);
    expect(await db.getAllAsync('SELECT id, weight_kg FROM weigh_ins ORDER BY id')).toEqual(before);
  });

  it('an interrupted seed rolls back completely, so it is never treated as complete', async () => {
    const db = await createTestDb({ schemaVersion: 0 });
    let writes = 0;
    const realRun = db.runAsync.bind(db);
    db.runAsync = (async (...args: Parameters<typeof db.runAsync>) => {
      writes += 1;
      if (writes === 40) throw new Error('killed midway');
      return realRun(...args);
    }) as typeof db.runAsync;

    await expect(initSeedDatabase(db, { scenario: 'realistic', seed: 2, referenceDay: REF })).rejects.toThrow(
      'killed midway',
    );
    expect((await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version).toBe(0);
    expect(await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table'")).toEqual([]);
  });

  it('refuses to open a seed database that lacks the completion marker', async () => {
    const db = await createTestDb(); // a migrated database with no seed_meta
    await expect(initSeedDatabase(db, { scenario: 'empty', seed: 1, referenceDay: REF })).rejects.toThrow(
      /incomplete/,
    );
  });
});

describe('safeguards', () => {
  it('never accepts myform.db or any non-seed name', () => {
    expect(() => assertSeedDatabaseName('myform.db')).toThrow();
    expect(() => assertSeedDatabaseName('myform-seed-other.db')).toThrow();
    expect(() => assertSeedDatabaseName('../myform.db')).toThrow();
    for (const s of SEED_SCENARIOS)
      expect(assertSeedDatabaseName(seedDatabaseName(s))).toBe(`myform-seed-${s}.db`);
  });

  it('only turns on in a development build of My Form Dev with a known mode', () => {
    const dev = { isDev: true, bundleId: 'com.mkhanyisig.gymbuddyv2.dev' };
    expect(readSeedMode({ ...dev, mode: 'realistic' })).toMatchObject({
      kind: 'seed',
      scenario: 'realistic',
    });
    expect(readSeedMode({ ...dev, mode: 'delete' })).toEqual({ kind: 'delete' });
    expect(readSeedMode({ ...dev, mode: 'myform' })).toEqual({ kind: 'off' });
    expect(readSeedMode({ ...dev, mode: undefined })).toEqual({ kind: 'off' });
    expect(readSeedMode({ isDev: true, bundleId: 'com.mkhanyisig.gymbuddyv2', mode: 'realistic' })).toEqual({
      kind: 'off',
    });
    expect(readSeedMode({ isDev: false, bundleId: dev.bundleId, mode: 'realistic' })).toEqual({
      kind: 'off',
    });
    expect(readSeedMode({ ...dev, mode: 'sparse', reset: '1', seed: '9', date: '2026-12-01' })).toEqual({
      kind: 'seed',
      scenario: 'sparse',
      reset: true,
      seed: 9,
      referenceDay: '2026-12-01',
    });
  });
});

import { MIGRATIONS, SCHEMA_VERSION, migrateDbIfNeeded, runMigrations } from '@/db/database';
import { createTestDb, type TestDb } from '@/db/testing/nodeSqliteDb';
import { createWeighInsMigration, legacyWeighInId, LEGACY_WEIGH_IN_NAMESPACE } from '@/db/weighInsMigration';
import { expoSha1, uuidVersion, type Sha1 } from '@/lib/uuid';

/**
 * Each test starts from a v1 database (legacy `weight_entries` only), seeds it, then
 * migrates. Failure tests inject a SHA-1 through `runMigrations`, which is exactly what
 * `migrateDbIfNeeded` runs with the app's list.
 */

const LB = 0.45359237;

// Legacy v1 rows. IDs 1 and 14 are the spec's fixture vectors (#36).
const LEGACY = [
  // A morning weigh-in.
  {
    id: 1,
    date: '2026-10-02',
    weightKg: 182 * LB,
    createdAt: '2026-10-02T11:42:07.512Z',
    updatedAt: '2026-10-02T11:42:07.512Z',
  },
  // Logged at 00:00 local (04:00Z), then replaced later that day: updated_at ≠ created_at.
  {
    id: 3,
    date: '2026-10-03',
    weightKg: 81.64662,
    createdAt: '2026-10-03T04:00:00.000Z',
    updatedAt: '2026-10-03T12:15:30.250Z',
  },
  // 23:30 local on Nov 26 is already Nov 27 in UTC: the Day must stay Nov 26.
  {
    id: 14,
    date: '2026-11-26',
    weightKg: 80.9,
    createdAt: '2026-11-27T04:30:00.001Z',
    updatedAt: '2026-11-27T04:30:00.001Z',
  },
];

async function seedLegacy(db: TestDb) {
  for (const row of LEGACY) {
    await db.runAsync(
      'INSERT INTO weight_entries (id, date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      [row.id, row.date, row.weightKg, row.createdAt, row.updatedAt],
    );
  }
}

/** A database at schema v1, as on a device before this update. */
const v1Db = () => createTestDb({ schemaVersion: 1 });

const migrateToV2 = (db: TestDb, sha1: Sha1 = expoSha1) =>
  runMigrations(db, [MIGRATIONS[0], createWeighInsMigration({ sha1 })]);

const userVersion = async (db: TestDb) =>
  (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version;

const weighInsTableExists = async (db: TestDb) =>
  (await db.getFirstAsync("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'weigh_ins'")) !==
  null;

const legacyRows = (db: TestDb) => db.getAllAsync('SELECT * FROM weight_entries ORDER BY id');

/** A SHA-1 that works for `okCalls` calls, then throws (the first call is the self-test). */
function failingAfter(okCalls: number): Sha1 {
  let calls = 0;
  return async (data) => {
    calls += 1;
    if (calls > okCalls) throw new Error('simulated failure mid-copy');
    return expoSha1(data);
  };
}

describe('legacy Weigh-in IDs (known vectors, #36)', () => {
  it('uses the frozen My Form namespace', () => {
    expect(LEGACY_WEIGH_IN_NAMESPACE).toBe('2c726130-7f99-4374-aeeb-3d680180ea58');
  });

  it.each([
    [1, '2026-10-02T11:42:07.512Z', 'cac46e4a-6b21-54a6-ab25-37adcc80c756'],
    [2, '2026-10-03T03:58:00.000Z', '8fceda88-d3ce-592a-b36e-a966e2f19b44'],
    [14, '2026-11-27T04:30:00.001Z', '671883f7-cef9-57cf-91e9-e723dc1a87c6'],
  ])('legacy row %i created %s → %s', async (id, createdAt, expected) => {
    const uuid = await legacyWeighInId(id, createdAt);
    expect(uuid).toBe(expected);
    expect(uuidVersion(uuid)).toBe(5);
  });
});

describe('migration v2', () => {
  it('is registered: the app migrates a v1 database to v2 on launch', async () => {
    const db = await v1Db();
    await seedLegacy(db);
    expect(await weighInsTableExists(db)).toBe(false);

    await migrateDbIfNeeded(db);

    expect(SCHEMA_VERSION).toBe(2);
    expect(await userVersion(db)).toBe(2);
    expect(await db.getAllAsync('SELECT id FROM weigh_ins')).toHaveLength(LEGACY.length);
  });

  it('copies every legacy row exactly once, with deterministic IDs and both timestamps', async () => {
    const db = await v1Db();
    await seedLegacy(db);
    const before = await legacyRows(db);

    await migrateToV2(db);

    expect(await userVersion(db)).toBe(2);
    const rows = await db.getAllAsync<Record<string, unknown>>('SELECT * FROM weigh_ins ORDER BY created_at');
    expect(rows).toEqual(
      await Promise.all(
        LEGACY.map(async (row) => ({
          id: await legacyWeighInId(row.id, row.createdAt),
          day: row.date,
          weight_kg: row.weightKg,
          measured_at: row.updatedAt, // best available: when the current value was entered
          measured_at_source: 'inferred',
          entry_unit: null,
          created_at: row.createdAt,
          updated_at: row.updatedAt,
        })),
      ),
    );
    expect(rows[0].id).toBe('cac46e4a-6b21-54a6-ab25-37adcc80c756');
    expect(rows[2].id).toBe('671883f7-cef9-57cf-91e9-e723dc1a87c6');
    expect(rows[2].day).toBe('2026-11-26');
    expect(await legacyRows(db)).toEqual(before); // the old table is untouched
  });

  it('is a no-op when run again', async () => {
    const db = await v1Db();
    await seedLegacy(db);
    await migrateToV2(db);
    const after = await db.getAllAsync('SELECT * FROM weigh_ins ORDER BY id');

    await migrateToV2(db);

    expect(await userVersion(db)).toBe(2);
    expect(await db.getAllAsync('SELECT * FROM weigh_ins ORDER BY id')).toEqual(after);
  });

  it('migrates an empty history', async () => {
    const db = await v1Db();
    await migrateToV2(db);
    expect(await userVersion(db)).toBe(2);
    expect(await db.getAllAsync('SELECT * FROM weigh_ins')).toEqual([]);
  });

  describe('failure', () => {
    async function expectNothingChanged(db: TestDb, before: unknown) {
      expect(await userVersion(db)).toBe(1); // PRAGMA user_version preserved (decision 14)
      expect(await weighInsTableExists(db)).toBe(false); // inserted rows and table rolled back
      expect(await legacyRows(db)).toEqual(before);
    }

    it('rolls back inserted rows and keeps user_version when copying fails partway', async () => {
      const db = await v1Db();
      await seedLegacy(db);
      const before = await legacyRows(db);

      // Self-test + two rows succeed; the third row's ID fails after two inserts.
      await expect(migrateToV2(db, failingAfter(3))).rejects.toThrow('simulated failure mid-copy');

      await expectNothingChanged(db, before);
    });

    it('aborts before any write when the UUIDv5 self-test fails', async () => {
      const db = await v1Db();
      await seedLegacy(db);
      const before = await legacyRows(db);
      const brokenSha1: Sha1 = async () => new Uint8Array(20);

      await expect(migrateToV2(db, brokenSha1)).rejects.toThrow('UUIDv5 self-test failed');

      await expectNothingChanged(db, before);
    });

    it('fails loudly, rather than skipping a row, if two rows get the same ID', async () => {
      const db = await v1Db();
      await seedLegacy(db);
      const before = await legacyRows(db);
      let calls = 0;
      const collidingSha1: Sha1 = async (data) => {
        calls += 1;
        return calls === 1 ? expoSha1(data) : new Uint8Array(20).fill(7); // every row: same hash
      };

      await expect(migrateToV2(db, collidingSha1)).rejects.toThrow(/UNIQUE|PRIMARY KEY/);

      await expectNothingChanged(db, before);
    });

    it('succeeds after a failed attempt, as on the next launch', async () => {
      const db = await v1Db();
      await seedLegacy(db);
      await expect(migrateToV2(db, failingAfter(2))).rejects.toThrow();

      await migrateToV2(db);

      expect(await userVersion(db)).toBe(2);
      expect(await db.getAllAsync('SELECT id FROM weigh_ins')).toHaveLength(LEGACY.length);
    });
  });
});

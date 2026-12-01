import type { Migration } from '@/db/database';
import { expoSha1, uuidV5, type Sha1 } from '@/lib/uuid';

/**
 * Migration v2 (#25, spec #36): copies every `weight_entries` row into a new
 * `weigh_ins` table, which allows several Weigh-ins per Day.
 *
 * NOT REGISTERED YET. It isn't in `MIGRATIONS` (src/db/database.ts), so the app never
 * runs it. PR 2 registers it together with switching every screen to `weigh_ins`, so
 * nothing can write to the old table after the copy. Activation on the owner's real
 * install also waits for the release backup gate (#36, decision 11).
 *
 * `runMigrations` runs this and the `user_version` bump in one transaction: any throw
 * below rolls back the new table, every copied row and the version bump.
 *
 * Frozen once shipped: the namespace, the name format and the copy rules decide the
 * IDs. Changing them would give installs that migrate later different IDs.
 */

/** My Form's namespace for legacy Weigh-in IDs. Never change it. */
export const LEGACY_WEIGH_IN_NAMESPACE = '2c726130-7f99-4374-aeeb-3d680180ea58';

/** The UUIDv5 name for a legacy row: both parts are immutable in `weight_entries`. */
export const legacyWeighInName = (id: number, createdAt: string): string =>
  `weight_entries/v1:${id}:${createdAt}`;

/** The deterministic ID of a migrated legacy row: identical on every install. */
export const legacyWeighInId = (id: number, createdAt: string, sha1: Sha1 = expoSha1): Promise<string> =>
  uuidV5(LEGACY_WEIGH_IN_NAMESPACE, legacyWeighInName(id, createdAt), sha1);

/** RFC 9562's published UUIDv5 example (DNS namespace, "www.example.com"). */
export const RFC_9562_V5_EXAMPLE = {
  namespace: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  name: 'www.example.com',
  expected: '2ed6657d-e927-568b-95e1-2665a8aea6a2',
} as const;

/**
 * Proves the runtime SHA-1 produces correct UUIDv5s (#36, decision 13). Jest only
 * tests a Node stand-in, so this runs on the device, before anything is written.
 */
export async function assertUuidV5SelfTest(sha1: Sha1 = expoSha1): Promise<void> {
  const { namespace, name, expected } = RFC_9562_V5_EXAMPLE;
  const actual = await uuidV5(namespace, name, sha1);
  if (actual !== expected) {
    throw new Error(`UUIDv5 self-test failed (got ${actual}); migration v2 was not started`);
  }
}

type LegacyRow = { id: number; date: string; weight_kg: number; created_at: string; updated_at: string };

type CopiedRow = {
  id: string;
  day: string;
  weight_kg: number;
  measured_at: string;
  measured_at_source: string;
  entry_unit: string | null;
  created_at: string;
  updated_at: string;
};

/** Builds migration v2. `sha1` is injectable so tests can force failures partway. */
export function createWeighInsMigration({ sha1 = expoSha1 }: { sha1?: Sha1 } = {}): Migration {
  return async (db) => {
    // 1. Check the hashing before touching anything.
    await assertUuidV5SelfTest(sha1);

    // 2. The new table. Plain CREATE TABLE (no IF NOT EXISTS): an existing table here
    //    would mean something unexpected, so fail loudly and roll back.
    await db.execAsync(`
      CREATE TABLE weigh_ins (
        id TEXT PRIMARY KEY NOT NULL,
        day TEXT NOT NULL,
        weight_kg REAL NOT NULL CHECK (weight_kg > 0),
        measured_at TEXT NOT NULL,
        measured_at_source TEXT NOT NULL CHECK (measured_at_source IN ('recorded', 'inferred')),
        entry_unit TEXT CHECK (entry_unit IN ('kg', 'lb')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX weigh_ins_day_measured_at ON weigh_ins (day, measured_at);
    `);

    // 3. Copy each legacy row. measured_at is the best available time (when the current
    //    value was entered), marked 'inferred'; the unit was never recorded, so NULL.
    const legacy = await db.getAllAsync<LegacyRow>(
      'SELECT id, date, weight_kg, created_at, updated_at FROM weight_entries ORDER BY id',
    );
    const expected = new Map<string, LegacyRow>();
    for (const row of legacy) {
      const id = await legacyWeighInId(row.id, row.created_at, sha1);
      expected.set(id, row);
      // Plain INSERT: a duplicate ID would throw (and roll back) rather than be skipped.
      await db.runAsync(
        `INSERT INTO weigh_ins
           (id, day, weight_kg, measured_at, measured_at_source, entry_unit, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'inferred', NULL, ?, ?)`,
        [id, row.date, row.weight_kg, row.updated_at, row.created_at, row.updated_at],
      );
    }

    // 4. Verify inside the same transaction: same count, and every legacy row present
    //    with identical values. Errors name row IDs only, never weights.
    const copied = await db.getAllAsync<CopiedRow>(
      `SELECT id, day, weight_kg, measured_at, measured_at_source, entry_unit, created_at, updated_at
       FROM weigh_ins`,
    );
    if (copied.length !== legacy.length) {
      throw new Error(
        `Migration v2 verification failed: ${legacy.length} legacy rows, ${copied.length} copied`,
      );
    }
    for (const row of copied) {
      const source = expected.get(row.id);
      const matches =
        source !== undefined &&
        row.day === source.date &&
        row.weight_kg === source.weight_kg &&
        row.created_at === source.created_at &&
        row.updated_at === source.updated_at &&
        row.measured_at === source.updated_at &&
        row.measured_at_source === 'inferred' &&
        row.entry_unit === null;
      if (!matches) {
        throw new Error(
          `Migration v2 verification failed for weight entry ${source ? source.id : `(unknown id ${row.id})`}`,
        );
      }
    }
  };
}

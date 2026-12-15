/**
 * TEMPORARY TEST DATA for My Form Dev (branch test/weight-progress-seed-data).
 * Never merged. Opens a separate seed database per scenario, so the real `myform.db`
 * is never opened, seeded, reset or deleted in seed mode.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { DATABASE_NAME, MIGRATIONS, migrateDbIfNeeded } from '@/db/database';
import { todayKey } from '@/lib/weight';

import { DEFAULT_SEED, generateSeedHistory, SEED_SCENARIOS, type SeedScenario } from './seedWeightHistory';

export type SeedMode =
  | { kind: 'off' }
  | { kind: 'seed'; scenario: SeedScenario; reset: boolean; seed: number; referenceDay: string | null }
  | { kind: 'delete' };

const SEED_NAME = /^myform-seed-(realistic|sparse|empty)\.db$/;

/** The seed database file for a scenario, e.g. `myform-seed-sparse.db`. */
export const seedDatabaseName = (scenario: SeedScenario): string => `myform-seed-${scenario}.db`;

/**
 * Every seed open, reset and delete goes through this. It refuses anything that isn't a
 * seed database name, and the real database by name, so `myform.db` can't be targeted.
 */
export function assertSeedDatabaseName(name: string): string {
  if (name === DATABASE_NAME || !SEED_NAME.test(name)) {
    throw new Error(`Refusing to use "${name}" as a seed database`);
  }
  return name;
}

type Env = {
  isDev: boolean;
  bundleId: string | undefined;
  mode?: string;
  reset?: string;
  seed?: string;
  date?: string;
};

/**
 * Reads the Metro flags. Seed mode needs a development build of My Form Dev (bundle ID
 * ending in `.dev`); anywhere else the flags are ignored and the app opens `myform.db`.
 *
 *   EXPO_PUBLIC_SEED_DB=realistic | sparse | empty | delete
 *   EXPO_PUBLIC_SEED_RESET=1            regenerate the scenario on this launch
 *   EXPO_PUBLIC_SEED=<integer>          generator seed (default 2)
 *   EXPO_PUBLIC_SEED_DATE=YYYY-MM-DD    reference "today" (default: the real today)
 */
export function readSeedMode(env: Env): SeedMode {
  if (!env.isDev || !env.bundleId?.endsWith('.dev') || !env.mode) return { kind: 'off' };
  if (env.mode === 'delete') return { kind: 'delete' };
  if (!(SEED_SCENARIOS as readonly string[]).includes(env.mode)) return { kind: 'off' };
  const seed = Number.parseInt(env.seed ?? '', 10);
  return {
    kind: 'seed',
    scenario: env.mode as SeedScenario,
    reset: env.reset === '1',
    seed: Number.isFinite(seed) ? seed : DEFAULT_SEED,
    referenceDay: env.date && /^\d{4}-\d{2}-\d{2}$/.test(env.date) ? env.date : null,
  };
}

const COMPLETE = 'complete';

/**
 * `onInit` for a seed database. A brand-new file (schema version 0) is seeded in ONE
 * transaction: the real migration v1, the legacy rows, the real migration v2 (which
 * copies them as inferred Weigh-ins), the new Weigh-ins, the schema version and a
 * completion marker. If anything fails or the app is killed midway, SQLite rolls it all
 * back (including `user_version`), so the file is never left half-seeded and treated as
 * complete. An existing file must carry the marker; otherwise opening it fails loudly.
 */
export async function initSeedDatabase(
  db: SQLiteDatabase,
  { scenario, seed, referenceDay }: { scenario: SeedScenario; seed: number; referenceDay: string | null },
): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if ((row?.user_version ?? 0) === 0) {
    const history = generateSeedHistory(scenario, referenceDay ?? todayKey(), seed);
    await db.withTransactionAsync(async () => {
      await MIGRATIONS[0](db);
      for (const entry of history.legacy) {
        await db.runAsync(
          'INSERT INTO weight_entries (date, weight_kg, created_at, updated_at) VALUES (?, ?, ?, ?)',
          [entry.day, entry.weightKg, entry.createdAt, entry.updatedAt],
        );
      }
      await MIGRATIONS[1](db);
      for (const w of history.weighIns) {
        await db.runAsync(
          `INSERT INTO weigh_ins
             (id, day, weight_kg, measured_at, measured_at_source, entry_unit, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'recorded', ?, ?, ?)`,
          [w.id, w.day, w.weightKg, w.measuredAt, w.entryUnit, w.measuredAt, w.measuredAt],
        );
      }
      await db.execAsync(`
        CREATE TABLE seed_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
        PRAGMA user_version = 2;
      `);
      await db.runAsync('INSERT INTO seed_meta (key, value) VALUES (?, ?), (?, ?), (?, ?), (?, ?)', [
        COMPLETE,
        '1',
        'scenario',
        scenario,
        'seed',
        String(seed),
        'reference_day',
        history.referenceDay,
      ]);
    });
  } else {
    const marker = await db
      .getFirstAsync<{ value: string }>("SELECT value FROM seed_meta WHERE key = 'complete'")
      .catch(() => null);
    if (marker?.value !== '1') {
      throw new Error(
        'This seed database is incomplete. Restart Metro with EXPO_PUBLIC_SEED_RESET=1 to regenerate it.',
      );
    }
  }
  // Later schema versions (none yet) apply exactly as they would to real data.
  await migrateDbIfNeeded(db);
}

/** The reference Day and seed a seed database was built with, for the Home marker. */
export async function readSeedMeta(db: SQLiteDatabase): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM seed_meta');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

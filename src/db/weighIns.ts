import type { SQLiteDatabase } from 'expo-sqlite';

import { isDayKey, isValidWeightKg, todayKey } from '@/lib/weight';
import { groupIntoDays, type DailyWeight, type EntryUnit, type WeighIn } from '@/lib/weighIns';
import { isUuid, newUuid } from '@/lib/uuid';

/**
 * All SQL for the `weigh_ins` table (migration v2, src/db/weighInsMigration.ts).
 * The database is the first argument (from `useSQLiteContext()` in the app),
 * inputs are validated before any SQL, and errors are thrown, never swallowed.
 */

/** The subset of expo-sqlite's database this module uses. */
export type WeighInDb = Pick<SQLiteDatabase, 'getAllAsync' | 'getFirstAsync' | 'runAsync'>;

export type WeighInErrorCode =
  'invalid-weight' | 'invalid-unit' | 'invalid-id' | 'invalid-limit' | 'invalid-day' | 'not-found';

/** A rejected input or missing row. Database failures are thrown as SQLite's own errors. */
export class WeighInError extends Error {
  readonly code: WeighInErrorCode;

  constructor(code: WeighInErrorCode, message: string) {
    super(message);
    this.name = 'WeighInError';
    this.code = code;
  }
}

type Row = {
  id: string;
  day: string;
  weight_kg: number;
  measured_at: string;
  measured_at_source: WeighIn['measuredAtSource'];
  entry_unit: EntryUnit | null;
  created_at: string;
  updated_at: string;
};

const COLUMNS = 'id, day, weight_kg, measured_at, measured_at_source, entry_unit, created_at, updated_at';

const toWeighIn = (row: Row): WeighIn => ({
  id: row.id,
  day: row.day,
  weightKg: row.weight_kg,
  measuredAt: row.measured_at,
  measuredAtSource: row.measured_at_source,
  entryUnit: row.entry_unit,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

function assertWeight(weightKg: number) {
  if (!isValidWeightKg(weightKg)) {
    throw new WeighInError('invalid-weight', `Weight must be a positive number of kg, got ${weightKg}`);
  }
}

function assertId(id: string) {
  if (!isUuid(id)) throw new WeighInError('invalid-id', `Not a valid Weigh-in id: "${id}"`);
}

/**
 * Logs a Weigh-in taken now (#36 decision 12: the save time is the measurement time;
 * no backdating). `now` exists for tests; the app never passes it. The Day is the
 * local day at that moment and is never recomputed.
 */
export async function addWeighIn(
  db: WeighInDb,
  { weightKg, entryUnit }: { weightKg: number; entryUnit: EntryUnit },
  now: Date = new Date(),
): Promise<WeighIn> {
  assertWeight(weightKg);
  if (entryUnit !== 'kg' && entryUnit !== 'lb') {
    throw new WeighInError('invalid-unit', `Entry unit must be "kg" or "lb", got "${entryUnit}"`);
  }
  const at = now.toISOString();
  const row = await db.getFirstAsync<Row>(
    `INSERT INTO weigh_ins (${COLUMNS}) VALUES (?, ?, ?, ?, 'recorded', ?, ?, ?) RETURNING ${COLUMNS}`,
    [newUuid(), todayKey(now), weightKg, at, entryUnit, at, at],
  );
  if (!row) throw new Error('Saving the Weigh-in returned no row');
  return toWeighIn(row);
}

/**
 * Corrects a Weigh-in's weight (#36 decision 2: weight-only edits). Keeps its Day,
 * measured time and created_at; refreshes updated_at.
 */
export async function updateWeighInWeight(db: WeighInDb, id: string, weightKg: number): Promise<WeighIn> {
  assertId(id);
  assertWeight(weightKg);
  const row = await db.getFirstAsync<Row>(
    `UPDATE weigh_ins SET weight_kg = ?, updated_at = ? WHERE id = ? RETURNING ${COLUMNS}`,
    [weightKg, new Date().toISOString(), id],
  );
  if (!row) throw new WeighInError('not-found', `No Weigh-in with id ${id}`);
  return toWeighIn(row);
}

/** Deletes a Weigh-in. Throws if it doesn't exist, so a stale screen can't fail silently. */
export async function removeWeighIn(db: WeighInDb, id: string): Promise<void> {
  assertId(id);
  const result = await db.runAsync('DELETE FROM weigh_ins WHERE id = ?', [id]);
  if (result.changes === 0) throw new WeighInError('not-found', `No Weigh-in with id ${id}`);
}

/**
 * The `dayLimit` most recent recorded Days, newest first, each with its Daily average
 * and Weigh-ins. Limits Days, not rows, so a Day with several Weigh-ins never pushes
 * older Days out early (#36 decision 9). One query: the subquery picks the Days, the
 * outer query fetches all their Weigh-ins (served by the (day, measured_at) index).
 */
export async function listRecentDays(db: WeighInDb, dayLimit: number): Promise<DailyWeight[]> {
  if (!Number.isInteger(dayLimit) || dayLimit <= 0) {
    throw new WeighInError('invalid-limit', `Day limit must be a positive integer, got ${dayLimit}`);
  }
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM weigh_ins
     WHERE day IN (SELECT DISTINCT day FROM weigh_ins ORDER BY day DESC LIMIT ?)
     ORDER BY day DESC, measured_at ASC, id ASC`,
    [dayLimit],
  );
  return groupIntoDays(rows.map(toWeighIn));
}

/**
 * Every recorded Day from `fromDay` to `toDay` (both included), newest first, each with
 * its Daily average and Weigh-ins. A null bound is open, so `(null, null)` returns all
 * history. Read-only; averages come from `groupIntoDays`, never from SQL (#40).
 *
 * Bounded ranges pass today as `toDay`, so a Day later than today (logged before
 * travelling west) stays out of them; All passes no bounds and includes it (#40 D10).
 */
export async function listDaysBetween(
  db: WeighInDb,
  fromDay: string | null,
  toDay: string | null,
): Promise<DailyWeight[]> {
  for (const bound of [fromDay, toDay]) {
    if (bound !== null && !isDayKey(bound)) {
      throw new WeighInError('invalid-day', `Not a valid Day key: "${bound}"`);
    }
  }
  if (fromDay !== null && toDay !== null && fromDay > toDay) {
    throw new WeighInError('invalid-day', `Range starts after it ends: ${fromDay} > ${toDay}`);
  }
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM weigh_ins
     WHERE (? IS NULL OR day >= ?) AND (? IS NULL OR day <= ?)
     ORDER BY day DESC, measured_at ASC, id ASC`,
    [fromDay, fromDay, toDay, toDay],
  );
  return groupIntoDays(rows.map(toWeighIn));
}

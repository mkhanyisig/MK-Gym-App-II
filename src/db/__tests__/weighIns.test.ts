import { migrateDbIfNeeded } from '@/db/database';
import { createTestDb, type TestDb } from '@/db/testing/nodeSqliteDb';
import {
  addWeighIn,
  listDaysBetween,
  listRecentDays,
  removeWeighIn,
  updateWeighInWeight,
  WeighInError,
} from '@/db/weighIns';
import { uuidVersion } from '@/lib/uuid';

// The test run's time zone is America/New_York (jest.globalSetup.js).
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);

describe('weigh_ins repository', () => {
  let db: TestDb;
  beforeEach(async () => {
    db = await createTestDb();
  });

  describe('addWeighIn', () => {
    it('records a Weigh-in at the save time, with a random v4 ID', async () => {
      const saved = await addWeighIn(db, { weightKg: 80.5, entryUnit: 'kg' }, at(26, 7, 15));

      expect(uuidVersion(saved.id)).toBe(4);
      expect(saved).toMatchObject({
        day: '2026-11-26',
        weightKg: 80.5,
        measuredAt: '2026-11-26T12:15:00.000Z',
        measuredAtSource: 'recorded',
        entryUnit: 'kg',
      });
      expect(saved.createdAt).toBe(saved.measuredAt);
    });

    it('keeps the local Day late in the evening, when the UTC day has already changed', async () => {
      const saved = await addWeighIn(db, { weightKg: 80, entryUnit: 'lb' }, at(26, 23, 30));
      expect(saved.measuredAt).toBe('2026-11-27T04:30:00.000Z');
      expect(saved.day).toBe('2026-11-26');
    });

    it('always adds: several Weigh-ins on one Day are all kept', async () => {
      await addWeighIn(db, { weightKg: 80.1, entryUnit: 'kg' }, at(26, 7));
      await addWeighIn(db, { weightKg: 80.2, entryUnit: 'kg' }, at(26, 13));
      await addWeighIn(db, { weightKg: 80.4, entryUnit: 'kg' }, at(26, 20));

      const [today] = await listRecentDays(db, 30);
      expect(today.count).toBe(3);
      expect(today.averageKg).toBeCloseTo((80.1 + 80.2 + 80.4) / 3, 12);
      expect(today.weighIns.map((w) => w.weightKg)).toEqual([80.1, 80.2, 80.4]);
    });

    it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('rejects weight %p', async (weightKg) => {
      await expect(addWeighIn(db, { weightKg, entryUnit: 'kg' })).rejects.toMatchObject({
        code: 'invalid-weight',
      });
    });

    it('rejects an unknown entry unit', async () => {
      await expect(
        addWeighIn(db, { weightKg: 80, entryUnit: 'stone' as unknown as 'kg' }),
      ).rejects.toMatchObject({ code: 'invalid-unit' });
    });
  });

  describe('updateWeighInWeight', () => {
    it('changes only the weight and updated_at; the Daily average follows', async () => {
      const first = await addWeighIn(db, { weightKg: 80, entryUnit: 'kg' }, at(26, 7));
      await addWeighIn(db, { weightKg: 82, entryUnit: 'kg' }, at(26, 20));

      const updated = await updateWeighInWeight(db, first.id, 81);

      expect(updated).toMatchObject({
        id: first.id,
        day: first.day,
        weightKg: 81,
        measuredAt: first.measuredAt,
        createdAt: first.createdAt,
      });
      expect(updated.updatedAt >= first.updatedAt).toBe(true);
      const [today] = await listRecentDays(db, 30);
      expect(today.averageKg).toBe(81.5);
    });

    it('throws not-found for a missing Weigh-in', async () => {
      await expect(updateWeighInWeight(db, '00000000-0000-4000-8000-000000000000', 80)).rejects.toMatchObject(
        { code: 'not-found' },
      );
    });

    it('rejects an invalid ID or weight before touching the database', async () => {
      await expect(updateWeighInWeight(db, 'nope', 80)).rejects.toBeInstanceOf(WeighInError);
      const saved = await addWeighIn(db, { weightKg: 80, entryUnit: 'kg' });
      await expect(updateWeighInWeight(db, saved.id, 0)).rejects.toMatchObject({ code: 'invalid-weight' });
    });
  });

  describe('removeWeighIn', () => {
    it("recalculates the Day, and deleting a Day's last Weigh-in leaves it unrecorded", async () => {
      const a = await addWeighIn(db, { weightKg: 80, entryUnit: 'kg' }, at(26, 7));
      const b = await addWeighIn(db, { weightKg: 82, entryUnit: 'kg' }, at(26, 20));
      await addWeighIn(db, { weightKg: 83, entryUnit: 'kg' }, at(20, 7));

      await removeWeighIn(db, a.id);
      expect((await listRecentDays(db, 30))[0]).toMatchObject({ day: '2026-11-26', averageKg: 82, count: 1 });

      await removeWeighIn(db, b.id);
      expect((await listRecentDays(db, 30)).map((d) => d.day)).toEqual(['2026-11-20']);
    });

    it('throws not-found when the Weigh-in is already gone', async () => {
      const saved = await addWeighIn(db, { weightKg: 80, entryUnit: 'kg' });
      await removeWeighIn(db, saved.id);
      await expect(removeWeighIn(db, saved.id)).rejects.toMatchObject({ code: 'not-found' });
    });
  });

  describe('listRecentDays', () => {
    it('limits by Days, not rows, newest Day first', async () => {
      for (const day of [20, 24, 26]) {
        for (const hour of [7, 12, 20])
          await addWeighIn(db, { weightKg: 80 + hour / 100, entryUnit: 'kg' }, at(day, hour));
      }

      const days = await listRecentDays(db, 2);

      expect(days.map((d) => d.day)).toEqual(['2026-11-26', '2026-11-24']);
      expect(days.map((d) => d.count)).toEqual([3, 3]); // a row limit of 2 would have cut a Day short
    });

    it('returns only recorded Days: gaps are never filled', async () => {
      await addWeighIn(db, { weightKg: 80, entryUnit: 'kg' }, at(20, 7));
      await addWeighIn(db, { weightKg: 81, entryUnit: 'kg' }, at(26, 7));
      expect((await listRecentDays(db, 30)).map((d) => d.day)).toEqual(['2026-11-26', '2026-11-20']);
    });

    it('returns nothing for an empty table and rejects a bad limit', async () => {
      expect(await listRecentDays(db, 30)).toEqual([]);
      await expect(listRecentDays(db, 0)).rejects.toMatchObject({ code: 'invalid-limit' });
    });

    it('includes migrated Weigh-ins, marked inferred, alongside new ones', async () => {
      const legacyDb = await createTestDb({ schemaVersion: 1 });
      await legacyDb.runAsync(
        "INSERT INTO weight_entries (date, weight_kg, created_at, updated_at) VALUES ('2026-11-26', 80, '2026-11-26T12:00:00.000Z', '2026-11-26T12:00:00.000Z')",
      );
      await migrateDbIfNeeded(legacyDb);
      await addWeighIn(legacyDb, { weightKg: 82, entryUnit: 'kg' }, at(26, 20));

      const [day] = await listRecentDays(legacyDb, 30);
      expect(day.averageKg).toBe(81);
      expect(day.weighIns.map((w) => w.measuredAtSource)).toEqual(['inferred', 'recorded']);
      expect(day.weighIns[0].entryUnit).toBeNull();
    });
  });

  describe('listDaysBetween', () => {
    beforeEach(async () => {
      // Nov 20 (one), Nov 24 (three), Nov 26 (one), Nov 28 (one, "after today" below).
      await addWeighIn(db, { weightKg: 81, entryUnit: 'kg' }, at(20, 7));
      await addWeighIn(db, { weightKg: 80.1, entryUnit: 'kg' }, at(24, 7));
      await addWeighIn(db, { weightKg: 80.2, entryUnit: 'kg' }, at(24, 13));
      await addWeighIn(db, { weightKg: 80.4, entryUnit: 'kg' }, at(24, 20));
      await addWeighIn(db, { weightKg: 79.9, entryUnit: 'kg' }, at(26, 7));
      await addWeighIn(db, { weightKg: 79.5, entryUnit: 'kg' }, at(28, 7));
    });

    it('includes both boundary Days and excludes a Day after the upper bound', async () => {
      const days = await listDaysBetween(db, '2026-11-20', '2026-11-26');
      expect(days.map((d) => d.day)).toEqual(['2026-11-26', '2026-11-24', '2026-11-20']);
    });

    it('returns every Day, including a future-dated one, for (null, null)', async () => {
      const days = await listDaysBetween(db, null, null);
      expect(days.map((d) => d.day)).toEqual(['2026-11-28', '2026-11-26', '2026-11-24', '2026-11-20']);
    });

    it('groups several Weigh-ins into one Day with its Daily average', async () => {
      const [day] = await listDaysBetween(db, '2026-11-24', '2026-11-24');
      expect(day.count).toBe(3);
      expect(day.averageKg).toBeCloseTo((80.1 + 80.2 + 80.4) / 3, 12);
    });

    it('matches listRecentDays when the range covers the same Days', async () => {
      expect(await listDaysBetween(db, null, null)).toEqual(await listRecentDays(db, 30));
    });

    it.each([
      ['2026-11-31', null],
      [null, '26-11-2026'],
      ['2026-11-26', '2026-11-20'],
    ])('rejects bounds %p to %p with invalid-day', async (fromDay, toDay) => {
      await expect(listDaysBetween(db, fromDay, toDay)).rejects.toMatchObject({ code: 'invalid-day' });
    });
  });

  it('the schema rejects a non-positive weight even if validation is bypassed', async () => {
    await expect(
      db.runAsync(
        "INSERT INTO weigh_ins VALUES ('00000000-0000-4000-8000-000000000001', '2026-11-26', 0, 'x', 'recorded', 'kg', 'x', 'x')",
      ),
    ).rejects.toThrow(/CHECK/);
  });
});

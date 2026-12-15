import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import * as repo from '@/db/weighIns';
import { useWeighIns } from '@/hooks/useWeighIns';
import { todayKey } from '@/lib/weight';
import type { DailyWeight } from '@/lib/weighIns';
import { rangeBounds, type ProgressRange } from '@/lib/weightProgress';

export type ProgressState = {
  /** Every recorded Day in the range, newest first (from `listDaysBetween`). */
  days: DailyWeight[];
  loading: boolean;
  /** At least one read has succeeded. */
  loaded: boolean;
  /** The last read failure; cleared by the next successful read. */
  error: Error | null;
};

type Request = { db: repo.WeighInDb; range: ProgressRange; today: string; revision: unknown };

const initialState: ProgressState = { days: [], loading: false, loaded: false, error: null };

/**
 * The chart's own read of `weigh_ins`, separate from the shared store (which keeps only
 * the 30 most recent Days, #36 decision 9). A factory, like `createWeightStore`, so tests
 * can drive it without React.
 *
 * `load` runs one query per distinct request: the same database, range, today and
 * revision twice is a no-op, so re-renders and repeated effects never query again (#40).
 */
export function createProgressLoader() {
  let state = initialState;
  const listeners = new Set<() => void>();
  let last: Request | null = null;
  // Only the latest request may update state, so a slow, stale read can't win.
  let seq = 0;

  function setState(patch: Partial<ProgressState>) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  function run(request: Request): Promise<void> {
    last = request;
    const current = ++seq;
    setState({ loading: true });
    const { fromDay, toDay } = rangeBounds(request.range, request.today);
    return repo.listDaysBetween(request.db, fromDay, toDay).then(
      (days) => {
        if (current === seq) setState({ days, loading: false, loaded: true, error: null });
      },
      (error: unknown) => {
        // Keep the last good Days; a transient failure shouldn't blank the chart.
        if (current === seq) {
          setState({ loading: false, error: error instanceof Error ? error : new Error(String(error)) });
        }
      },
    );
  }

  const same = (a: Request | null, b: Request) =>
    a !== null && a.db === b.db && a.range === b.range && a.today === b.today && a.revision === b.revision;

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
    /** Queries the range unless this exact request was the last one. Never rejects. */
    load: (request: Request): Promise<void> => (same(last, request) ? Promise.resolve() : run(request)),
    /** Runs the last request again ("Try again"). */
    retry: (): Promise<void> => (last ? run(last) : Promise.resolve()),
    /** Ignores any read still in flight and forgets the last request (on unmount). */
    cancel() {
      seq += 1;
      last = null;
    },
  };
}

export type ProgressLoader = ReturnType<typeof createProgressLoader>;

/**
 * The recorded Days for the Weight Progress chart, refreshed exactly when they can change:
 * - the range changes;
 * - a Weigh-in write completes (the shared store replaces its `days` after every
 *   successful re-read, and that reference is the revision);
 * - today's Day key changes, checked when Form regains focus or the app returns to the
 *   foreground while Form is focused (so the window moves past midnight).
 * Regaining focus on the same day with no write runs no query.
 */
export function useWeightProgress(range: ProgressRange) {
  const db = useSQLiteContext();
  const weighIns = useWeighIns();
  const [loader] = useState(createProgressLoader);
  const [today, setToday] = useState(() => todayKey());
  const state = useSyncExternalStore(loader.subscribe, loader.getSnapshot, loader.getSnapshot);

  // Wait for the shared store's first read, so mounting doesn't query twice.
  const ready = weighIns.loaded || weighIns.error !== null;
  const revision = weighIns.days;

  useEffect(() => {
    if (ready) void loader.load({ db, range, today, revision });
  }, [loader, ready, db, range, today, revision]);

  useEffect(() => () => loader.cancel(), [loader]);

  // Setting the same string doesn't re-render, so a same-day check costs nothing.
  const checkToday = useCallback(() => setToday(todayKey()), []);

  useFocusEffect(
    useCallback(() => {
      checkToday();
      const subscription = AppState.addEventListener('change', (status) => {
        if (status === 'active') checkToday();
      });
      return () => subscription.remove();
    }, [checkToday]),
  );

  return {
    days: state.days,
    today,
    // Loading until the first read finishes or fails.
    loading: state.loading || (!state.loaded && !state.error),
    loaded: state.loaded,
    error: state.error,
    retry: loader.retry,
  };
}

/**
 * TEMPORARY TEST DATA for My Form Dev (branch test/weight-progress-seed-data).
 * Runs reset and delete BEFORE any connection to a seed file is opened in this JS
 * runtime: SQLiteProvider isn't mounted until the file is gone. expo-sqlite refuses to
 * delete a database that is still open, and that error is shown, never swallowed.
 */
import { deleteDatabaseAsync } from 'expo-sqlite';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { spacing, useAppTheme } from '@/theme';

import { assertSeedDatabaseName, seedDatabaseName } from './seedDatabase';
import { SEED_SCENARIOS } from './seedWeightHistory';

// Once per JS runtime, so a re-render never deletes again. A full reload runs it again.
let resetDone = false;

async function deleteIfPresent(name: string) {
  try {
    await deleteDatabaseAsync(assertSeedDatabaseName(name));
  } catch (error) {
    // A missing file is fine; anything else (e.g. still open) is a real problem.
    if (!/not exist|no such|not found/i.test(String(error))) throw error;
  }
}

/** Deletes one seed file (reset), then renders the app on a freshly seeded copy. */
export function SeedReset({ name, children }: { name: string; children: ReactNode }) {
  const [state, setState] = useState<'working' | 'ready' | Error>(resetDone ? 'ready' : 'working');
  useEffect(() => {
    if (resetDone) return;
    deleteIfPresent(name).then(
      () => {
        resetDone = true;
        setState('ready');
      },
      (error: unknown) => setState(error instanceof Error ? error : new Error(String(error))),
    );
  }, [name]);
  if (state === 'ready') return children;
  return <SeedMessage text={state === 'working' ? `Resetting ${name}…` : `Reset failed: ${state.message}`} />;
}

/** Deletes every seed file and stops there; the real database is never opened. */
export function SeedDelete() {
  const [text, setText] = useState('Deleting the seed databases…');
  useEffect(() => {
    Promise.all(SEED_SCENARIOS.map((s) => deleteIfPresent(seedDatabaseName(s)))).then(
      () =>
        setText('Seed databases deleted. myform.db was not touched. Restart Metro with `npm run start:dev`.'),
      (error: unknown) => setText(`Delete failed: ${String(error)}`),
    );
  }, []);
  return <SeedMessage text={text} />;
}

function SeedMessage({ text }: { text: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <AppText variant="label" tone="muted">
        Seed data · My Form Dev
      </AppText>
      <AppText>{text}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing.lg, gap: spacing.md },
});

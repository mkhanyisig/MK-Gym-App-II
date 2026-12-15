/**
 * TEMPORARY TEST DATA for My Form Dev (branch test/weight-progress-seed-data).
 * The seed mode for this launch, read once from the Metro flags. Metro inlines
 * `process.env.EXPO_PUBLIC_*` at bundle time, so changing a flag needs a Metro restart.
 */
import Constants from 'expo-constants';

import { readSeedMode } from './seedDatabase';

export const SEED_MODE = readSeedMode({
  isDev: __DEV__,
  bundleId: Constants.expoConfig?.ios?.bundleIdentifier,
  mode: process.env.EXPO_PUBLIC_SEED_DB,
  reset: process.env.EXPO_PUBLIC_SEED_RESET,
  seed: process.env.EXPO_PUBLIC_SEED,
  date: process.env.EXPO_PUBLIC_SEED_DATE,
});

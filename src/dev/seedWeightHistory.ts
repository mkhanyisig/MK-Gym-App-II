/**
 * TEMPORARY TEST DATA for My Form Dev (branch test/weight-progress-seed-data).
 * Never merged. Builds synthetic, deterministic weight history for testing the Weight
 * Progress chart: the same seed and reference date always give the same rows.
 */
import { addDays, dayNumber } from '@/lib/weightProgress';

export type SeedScenario = 'realistic' | 'sparse' | 'empty';
export const SEED_SCENARIOS: readonly SeedScenario[] = ['realistic', 'sparse', 'empty'];

export const DEFAULT_SEED = 2;
export const HISTORY_DAYS = 120;
/** Weights stay inside this band (kg), matching the owner's usual range. */
export const MIN_KG = 113;
export const MAX_KG = 118;
/** The oldest recorded Days go into the legacy one-per-Day table and get migrated. */
export const LEGACY_DAYS = 8;

export type SeedWeighIn = {
  id: string;
  day: string;
  weightKg: number;
  measuredAt: string;
  entryUnit: 'kg' | 'lb';
};
export type SeedLegacyEntry = { day: string; weightKg: number; createdAt: string; updatedAt: string };
export type SeedHistory = {
  scenario: SeedScenario;
  seed: number;
  referenceDay: string;
  /** Rows for the old `weight_entries` table (one per Day), copied by the real migration v2. */
  legacy: SeedLegacyEntry[];
  /** Rows inserted straight into `weigh_ins` (source 'recorded'). */
  weighIns: SeedWeighIn[];
};

/** Mulberry32: a tiny, well-known deterministic PRNG returning [0, 1). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A valid version-4 UUID built from the PRNG, so IDs are stable for a given seed. */
function seededUuid(rng: () => number): string {
  const bytes = Array.from({ length: 16 }, () => Math.floor(rng() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC variant
  const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Roughly normal noise in [-1, 1]: the mean of three uniforms, centred. */
const noise = (rng: () => number) => (rng() + rng() + rng()) / 1.5 - 1;

/** A local time on a Day as a UTC ISO instant, like the app stores `measured_at`. */
function localInstant(day: string, minutes: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60).toISOString();
}

/** 1–4 sorted measurement times (minutes after midnight) between 06:00 and 22:30. */
function measurementTimes(rng: () => number): number[] {
  const r = rng();
  const count = r < 0.35 ? 1 : r < 0.65 ? 2 : r < 0.87 ? 3 : 4;
  const times: number[] = [];
  while (times.length < count) {
    const t = 360 + Math.floor(rng() * (1350 - 360));
    if (times.every((u) => Math.abs(u - t) >= 45)) times.push(t);
  }
  return times.sort((a, b) => a - b);
}

/**
 * The underlying daily level over the history: drifting phases (gain, loss, plateau)
 * pulled back toward the middle of the band, daily noise and occasional one-Day spikes.
 */
function dailyLevels(rng: () => number, days: number): number[] {
  const levels: number[] = [];
  let level = 115 + rng() * 1.5;
  let drift = 0;
  let phaseLeft = 0;
  for (let i = 0; i < days; i += 1) {
    if (phaseLeft <= 0) {
      const kind = rng();
      drift = kind < 0.33 ? -(0.06 + rng() * 0.1) : kind < 0.66 ? 0.06 + rng() * 0.1 : 0; // loss, gain, plateau
      phaseLeft = 7 + Math.floor(rng() * 14);
    }
    phaseLeft -= 1;
    level += drift + 0.02 * (115.5 - level) + noise(rng) * 0.22;
    level = clamp(level, MIN_KG + 0.6, MAX_KG - 0.8);
    const spike = rng() < 0.05 ? 0.7 + rng() * 0.7 : 0;
    levels.push(level + noise(rng) * 0.3 + spike);
  }
  return levels;
}

/** Which Days are recorded: random skips plus a few runs of 2–4 missing Days in a row. */
function recordedMask(rng: () => number, days: number): boolean[] {
  const mask = Array.from({ length: days }, () => rng() >= 0.15);
  // Consecutive gaps, kept clear of the last 10 Days (the scenarios shape those).
  for (let g = 0; g < 4; g += 1) {
    const length = 2 + Math.floor(rng() * 3);
    const start = 10 + Math.floor(rng() * (days - 30));
    for (let i = start; i < start + length; i += 1) mask[i] = false;
  }
  mask[0] = true; // the history starts on its first Day
  return mask;
}

/**
 * Generates one scenario. `referenceDay` ('YYYY-MM-DD') is the last calendar Day of the
 * history ("today" when seeded). All scenarios share the same older history:
 * - realistic: at least 6 of the last 7 Days recorded;
 * - sparse: exactly one recorded Day in the last 7 (three Days ago, with two Weigh-ins);
 * - empty: no recorded Days in the last 7.
 */
export function generateSeedHistory(
  scenario: SeedScenario,
  referenceDay: string,
  seed: number = DEFAULT_SEED,
): SeedHistory {
  const rng = createRng(seed);
  const levels = dailyLevels(rng, HISTORY_DAYS);
  const mask = recordedMask(rng, HISTORY_DAYS);
  const firstDay = addDays(referenceDay, -(HISTORY_DAYS - 1));
  const recentStart = HISTORY_DAYS - 7;

  // The last 7 Days depend on the scenario; one PRNG stream keeps everything reproducible.
  const recentSkip = recentStart + 1 + Math.floor(rng() * 6);
  for (let i = recentStart; i < HISTORY_DAYS; i += 1) {
    if (scenario === 'realistic') mask[i] = i !== recentSkip;
    if (scenario === 'empty') mask[i] = false;
    if (scenario === 'sparse') mask[i] = i === HISTORY_DAYS - 4;
  }

  const legacy: SeedLegacyEntry[] = [];
  const weighIns: SeedWeighIn[] = [];
  for (let i = 0; i < HISTORY_DAYS; i += 1) {
    // Draw for every Day, recorded or not, so the scenarios share identical older data.
    const times = measurementTimes(rng);
    const offsets = times.map((t) => ((t - 360) / 990) * 0.6 + noise(rng) * 0.15); // later in the Day reads heavier
    const ids = times.map(() => seededUuid(rng));
    const lbDay = rng() < 0.15;
    if (!mask[i]) continue;

    const day = addDays(firstDay, i);
    if (legacy.length < LEGACY_DAYS) {
      // Legacy table: one weight per Day; some were replaced later the same Day.
      const createdAt = localInstant(day, times[0]);
      const updatedAt =
        legacy.length % 3 === 1 ? localInstant(day, Math.min(1380, times[0] + 95)) : createdAt;
      legacy.push({ day, weightKg: clamp(levels[i] + offsets[0], MIN_KG, MAX_KG), createdAt, updatedAt });
      continue;
    }
    const count = scenario === 'sparse' && i === HISTORY_DAYS - 4 ? Math.max(2, times.length) : times.length;
    for (let k = 0; k < count; k += 1) {
      const minutes = times[k] ?? Math.min(1350, times[times.length - 1] + 120);
      weighIns.push({
        id: ids[k] ?? seededUuid(createRng(seed + i * 31 + k)),
        day,
        weightKg: clamp(levels[i] + (offsets[k] ?? 0.3), MIN_KG, MAX_KG),
        measuredAt: localInstant(day, minutes),
        entryUnit: lbDay ? 'lb' : 'kg',
      });
    }
  }
  return { scenario, seed, referenceDay, legacy, weighIns };
}

/** The recorded Day keys of a history, oldest first (legacy and new). */
export const recordedDays = (history: SeedHistory): string[] =>
  [...new Set([...history.legacy.map((l) => l.day), ...history.weighIns.map((w) => w.day)])].sort(
    (a, b) => dayNumber(a) - dayNumber(b),
  );

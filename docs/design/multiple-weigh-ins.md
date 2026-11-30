# Multiple Weigh-ins per Day (#25)

_Idea note: proposes moving #25 up the backlog. Decisions are still open; nothing here is implemented._

## Why

Body weight moves through the day, for example after meals, so one Weigh-in per Day gives a noisy picture. Logging several Weigh-ins and summarizing them per Day gives a steadier number to track progress.

## The idea

- Log any number of Weigh-ins on the same Day. Each keeps its weight (kg, full precision) and the time it was taken.
- Show one headline value per Day (see open decision 1), and keep every individual Weigh-in.
- Group Weigh-ins by Day on the Weight screen, with the ability to edit or delete each one.
- Days without Weigh-ins stay gaps, never filled in.

## Proposed order

Build #25 next, before workouts (#18) and backup (#28):

- The first backup format (#28) can describe multiple Weigh-ins from the start, so it needs no early upgrade step.
- #25 takes the next database migration (v2), and workouts follow it.
- It changes existing code and is small, so it's a good first run of Decision → Spec → implementation → device checks.

## Open decisions (owner)

1. **Headline value:**
   - **A.** Daily average.
   - **B.** First Weigh-in of the Day.
   - **C.** Average now, with an optional "morning" tag later.

   Averages mix fasted and after-meal readings, so they depend on when you weigh.

2. **Editing a Weigh-in's time:** allow it, or limit edits to weight only (delete and re-add to fix a time).
3. **Home label:** show "avg of N" when a Day has two or more Weigh-ins.
4. **Table name:** `weigh_ins` (glossary term) instead of `weight_measurements`.
5. **IDs:** UUIDs (as for workout tables) or integers.
6. **Old `weight_entries` table:** keep it read-only for now, and drop it in a later migration once the copy is verified.

Next: the owner answers these, then a Spec for #25 is reviewed before any implementation.

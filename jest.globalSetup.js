// Runs once before the test workers start, so every worker inherits this time
// zone. Pinning it makes date tests deterministic on any machine (CI runs in
// UTC). Los Angeles is west of UTC, which exercises local-vs-UTC day bugs.
module.exports = () => {
  process.env.TZ = 'America/Los_Angeles';
};

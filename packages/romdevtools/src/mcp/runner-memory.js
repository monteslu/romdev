// Prefer an idle session to an active call, and a background call to
// a playtest window. Within a tier, reclaim the largest worker first.
export function memoryVictims(samples, perWorker, budget) {
  let total = 0;
  const candidates = [], victims = [];
  for (const s of samples) {
    if (s.mb == null) continue;
    const limit = Math.min(perWorker, s.limit ?? perWorker);
    if (s.mb > limit) {
      const setting = limit < perWorker ? "ROMDEV_PLUGIN_MAX_RSS_MB" : "ROMDEV_RUNNER_MAX_RSS_MB";
      victims.push({ runner: s.runner, reason: `exceeded ${setting} (${s.mb} MiB resident, limit ${limit} MiB)` });
      continue;
    }
    total += s.mb;
    candidates.push(s);
  }
  if (total <= budget) return victims;
  const priority = s => s.windowOpen ? 2 : s.busy ? 1 : 0;
  candidates.sort((a, b) => priority(a) - priority(b) || b.mb - a.mb);
  for (const s of candidates) {
    if (total <= budget) break;
    victims.push({ runner: s.runner, reason: `was selected to reduce combined worker RSS (${total} MiB exceeds ROMDEV_RUNNERS_MAX_RSS_MB=${budget}, this worker ${s.mb} MiB)` });
    total -= s.mb;
  }
  return victims;
}

/* ==========================================================================
   Steam download snapshot reconciliation
   - Keeps a per-app cache of the last real progress values.
   - A paused download is a definitive Steam state, so it is always surfaced
     immediately as "Paused" (never as an indefinite "Syncing with Steam").
   - Active downloads reuse cached counters while Steam's live Overview catches
     up; after a short grace window the snapshot is marked "stale" instead of
     keeping the UI in a permanent syncing state.
   ========================================================================== */

const ACTIVE_STATUSES = new Set(['Downloading', 'Updating', 'Paused']);
const PROGRESS_KEYS = ['bytesDownloaded', 'bytesTotal', 'downloadPercent', 'installPercent', 'percent'];
const DEFAULT_ACTIVE_GRACE_MS = 8000;

function isFiniteNumber(value) {
  return value !== null && value !== undefined && Number.isFinite(Number(value));
}

/**
 * Fills missing/blank progress fields from the cached snapshot without ever
 * overwriting a value that the current Steam snapshot supplied.
 */
function applyCachedProgress(state, cached) {
  const next = { ...(state || {}) };
  if (!cached) return next;
  for (const key of PROGRESS_KEYS) {
    if (!isFiniteNumber(next[key]) && isFiniteNumber(cached[key])) {
      next[key] = cached[key];
    }
  }
  return next;
}

function rememberSteamProgress(states, cache, timestamp) {
  const seen = new Set();

  for (const [appId, state] of Object.entries(states || {})) {
    if (!state) continue;
    const key = String(appId);
    seen.add(key);

    if (!ACTIVE_STATUSES.has(state.status)) {
      cache.delete(key);
      continue;
    }

    const prev = cache.get(key) || {};
    const next = { status: state.status, progressAt: prev.progressAt || 0 };
    let hasProgressNow = false;

    for (const field of PROGRESS_KEYS) {
      if (isFiniteNumber(state[field])) {
        next[field] = Number(state[field]);
        if (field === 'bytesTotal' && Number(state[field]) > 0) hasProgressNow = true;
      } else if (prev[field] !== undefined) {
        next[field] = prev[field];
      }
    }

    // Paused/Complete are authoritative even when Steam omits byte counters.
    if (hasProgressNow || state.status === 'Paused') {
      next.progressAt = timestamp;
    }

    cache.set(key, next);
  }

  for (const key of [...cache.keys()]) {
    if (!seen.has(key)) cache.delete(key);
  }
}

/**
 * Normalizes a raw download snapshot so the renderer never shows an indefinite
 * "Syncing with Steam" state for a paused download.
 *
 * @param {Record<string, object>} states Snapshot produced from Steam manifests / CDP.
 * @param {Map<string, object>} cache Per-app last-known progress cache.
 * @param {{timestamp?: number, source?: string, unavailable?: boolean, activeGraceMs?: number}} options
 */
function reconcileSteamSnapshot(states, cache, options = {}) {
  if (!states || typeof states !== 'object') return states;
  if (!(cache instanceof Map)) return states;

  const timestamp = isFiniteNumber(options.timestamp) ? Number(options.timestamp) : Date.now();
  const activeGraceMs = isFiniteNumber(options.activeGraceMs)
    ? Number(options.activeGraceMs)
    : DEFAULT_ACTIVE_GRACE_MS;
  const source = options.source || 'steam';
  const unavailable = Boolean(options.unavailable);

  for (const [appId, raw] of Object.entries(states)) {
    if (!raw || !ACTIVE_STATUSES.has(raw.status)) continue;

    const key = String(appId);
    const cached = cache.get(key) || null;
    const merged = applyCachedProgress(raw, cached);

    if (raw.status === 'Paused') {
      states[appId] = {
        ...merged,
        status: 'Paused',
        downloadRateMbps: 0,
        diskRateMbps: 0,
        syncSource: `${source}-paused`,
        syncStatus: 'live',
        syncedAt: timestamp
      };
      continue;
    }

    const hasProgress = isFiniteNumber(merged.bytesTotal) && Number(merged.bytesTotal) > 0;
    const progressAt = Number(cached?.progressAt) || 0;
    const withinGrace = progressAt > 0 && (timestamp - progressAt) <= activeGraceMs;

    states[appId] = {
      ...merged,
      syncSource: source,
      syncStatus: unavailable ? 'stale' : (hasProgress ? 'live' : (withinGrace ? 'syncing' : 'stale')),
      syncedAt: timestamp
    };
  }

  rememberSteamProgress(states, cache, timestamp);
  return states;
}

module.exports = {
  ACTIVE_STATUSES,
  PROGRESS_KEYS,
  applyCachedProgress,
  reconcileSteamSnapshot
};

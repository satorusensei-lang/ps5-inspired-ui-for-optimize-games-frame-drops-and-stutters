/* ==========================================================================
   Per-Game Boost Profile & Session Tracking Service
   Stores per-title boost overrides ('auto' | 'max' | 'quiet' | 'off') and
   tracks active session metadata for the PS5-style post-session summary.
   ========================================================================== */

const STORAGE_KEY = 'myraa_per_game_boost_profiles';

export const BOOST_MODES = ['auto', 'max', 'quiet', 'off'];

export const BOOST_MODE_LABELS = {
  auto: 'Auto (Recommended)',
  max: 'Max Performance',
  quiet: 'Quiet / Cool',
  off: 'Bypass Boost'
};

export const BOOST_MODE_DESCRIPTIONS = {
  auto: 'Uses your System Performance Boost settings and hardware safety plan.',
  max: 'Prioritizes frame-time stability, power plan, and background RAM trim.',
  quiet: 'Keeps background apps open and avoids aggressive power/clock shifts.',
  off: 'Launches this title directly without applying Windows Game Boost.'
};

let activeSessionMeta = null;

function readProfileMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeProfileMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function getGameProfileKey(item) {
  if (!item) return '';
  return String(item.id || item.appId || item.title || '').trim();
}

export function getPerGameBoostMode(item) {
  const key = getGameProfileKey(item);
  if (!key) return 'auto';
  const map = readProfileMap();
  const mode = map[key];
  return BOOST_MODES.includes(mode) ? mode : 'auto';
}

export function setPerGameBoostMode(item, mode) {
  const key = getGameProfileKey(item);
  if (!key) return 'auto';
  const next = BOOST_MODES.includes(mode) ? mode : 'auto';
  const map = readProfileMap();
  if (next === 'auto') {
    delete map[key];
  } else {
    map[key] = next;
  }
  writeProfileMap(map);
  return next;
}

export function cyclePerGameBoostMode(item) {
  const current = getPerGameBoostMode(item);
  const idx = BOOST_MODES.indexOf(current);
  const next = BOOST_MODES[(idx + 1) % BOOST_MODES.length];
  return setPerGameBoostMode(item, next);
}

export function beginGameSessionTracking(item, boostMode) {
  activeSessionMeta = {
    key: getGameProfileKey(item),
    title: item?.title || 'Game',
    startedAt: Date.now(),
    boostMode: BOOST_MODES.includes(boostMode) ? boostMode : 'auto'
  };
}

export function consumeGameSessionSummary() {
  const session = activeSessionMeta;
  activeSessionMeta = null;
  if (!session) return null;
  const elapsedMs = Math.max(0, Date.now() - session.startedAt);
  const totalMins = Math.floor(elapsedMs / 60000);
  let durationLabel = '< 1m';
  if (totalMins >= 60) {
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    durationLabel = mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  } else if (totalMins >= 1) {
    durationLabel = `${totalMins}m`;
  }
  return {
    ...session,
    elapsedMs,
    durationLabel,
    boostLabel: BOOST_MODE_LABELS[session.boostMode] || BOOST_MODE_LABELS.auto
  };
}

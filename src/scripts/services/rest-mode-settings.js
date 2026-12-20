/* ==========================================================================
   MYRAA Rest Mode timing settings
   - Shared by Settings UI, the Rest Mode screen, and the idle watcher.
   - Values are stored with the other system settings in localStorage.
   ========================================================================== */

export const REST_SETTINGS_STORAGE_KEY = 'ps5_system_settings_v3';

export const AUTO_REST_OPTIONS = ['15 Seconds', '20 Seconds', '25 Seconds', '30 Seconds', '35 Seconds', 'Off'];
export const REST_ARTWORK_INTERVAL_OPTIONS = ['5 Seconds', '10 Seconds', '15 Seconds', '20 Seconds'];

export const DEFAULT_AUTO_REST = '15 Seconds';
export const DEFAULT_REST_ARTWORK_INTERVAL = '10 Seconds';

const AUTO_REST_SECONDS = [15, 20, 25, 30, 35];
const ARTWORK_INTERVAL_SECONDS = [5, 10, 15, 20];

function readSavedSettings() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(REST_SETTINGS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

function readSeconds(label) {
  const match = /^(\d+)\s*Seconds?$/i.exec(String(label || '').trim());
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Delay before Auto Rest Mode, in milliseconds. Returns 0 when Auto Rest is Off.
 * Any missing or unknown value falls back to the 15 second default.
 */
export function getAutoRestDelayMs(settings) {
  const data = settings && typeof settings === 'object' ? settings : readSavedSettings();
  const value = data.autoRestMode;
  if (value === 'Off' || value === false) return 0;
  const seconds = readSeconds(value);
  return AUTO_REST_SECONDS.includes(seconds) ? seconds * 1000 : 15000;
}

/**
 * Delay between Rest Mode artwork and logo changes, in milliseconds.
 * Any missing or unknown value falls back to the 10 second default.
 */
export function getRestArtworkIntervalMs(settings) {
  const data = settings && typeof settings === 'object' ? settings : readSavedSettings();
  const seconds = readSeconds(data.restArtworkInterval);
  return ARTWORK_INTERVAL_SECONDS.includes(seconds) ? seconds * 1000 : 10000;
}

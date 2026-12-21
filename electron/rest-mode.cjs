const fs = require('fs');
const path = require('path');
const os = require('os');
const util = require('util');
const child_process = require('child_process');

const execFileAsync = util.promisify(child_process.execFile);

// Windows built-in "Power saver" plan. Some systems hide it from `powercfg /list`,
// so we also try the known GUID directly and duplicate it when needed.
const POWER_SCHEME_POWER_SAVER = 'a1841308-3541-4fab-bc81-f71556f20b4a';
const GUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const JOURNAL_FILE = 'rest_mode_journal.json';
const SCHEME_CACHE_FILE = 'rest_mode_scheme.json';
const BELOW_NORMAL_PRIORITY = os.constants?.priority?.PRIORITY_BELOW_NORMAL ?? 10;
const NORMAL_PRIORITY = os.constants?.priority?.PRIORITY_NORMAL ?? 0;

/**
 * Power control for MYRAA Rest Mode.
 * - On enter: switch Windows to the Power saver plan, lower this process priority,
 *   mute the window audio. Saves what changed to a small journal file.
 * - On exit: restore the previous plan, priority and audio.
 * - On quit/crash: restore the saved plan so the PC never stays on Power saver.
 */
function createRestModeController({ getUserDataDir, getMainWindow }) {
  let active = false;
  let state = null;

  function resolveBaseDir() {
    let base = '';
    try {
      base = typeof getUserDataDir === 'function' ? getUserDataDir() : '';
    } catch (e) {}
    if (!base) {
      base = process.env.APPDATA ? path.join(process.env.APPDATA, 'MYRAA') : path.join(os.homedir(), '.myraa');
    }
    return base;
  }

  function getJournalPath() {
    return path.join(resolveBaseDir(), JOURNAL_FILE);
  }

  function getSchemeCachePath() {
    return path.join(resolveBaseDir(), SCHEME_CACHE_FILE);
  }

  function readCachedPowerSaverGuid() {
    try {
      const parsed = JSON.parse(fs.readFileSync(getSchemeCachePath(), 'utf8'));
      const guid = String(parsed?.powerSaverGuid || '').trim().toLowerCase();
      return GUID_RE.test(guid) ? guid : '';
    } catch (e) {
      return '';
    }
  }

  function writeCachedPowerSaverGuid(guid) {
    try {
      const file = getSchemeCachePath();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ powerSaverGuid: String(guid).toLowerCase() }), 'utf8');
    } catch (e) {}
  }

  function writeJournal(data) {
    try {
      const file = getJournalPath();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data || {}), 'utf8');
    } catch (e) {}
  }

  function readJournal() {
    try {
      const raw = fs.readFileSync(getJournalPath(), 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function clearJournal() {
    try {
      fs.unlinkSync(getJournalPath());
    } catch (e) {}
  }

  async function getActiveSchemeGuid() {
    if (process.platform !== 'win32') return '';
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/getactivescheme'], { windowsHide: true, timeout: 4000 });
      const m = String(stdout || '').match(GUID_RE);
      return m ? m[0].toLowerCase() : '';
    } catch (e) {
      return '';
    }
  }

  async function listPowerSchemes() {
    if (process.platform !== 'win32') return [];
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/list'], { windowsHide: true, timeout: 4000 });
      const schemes = [];
      const lineRe = /Power Scheme GUID:\s*([0-9a-f-]{36})\s*\(([^)]+)\)/ig;
      let match;
      while ((match = lineRe.exec(String(stdout || '')))) {
        schemes.push({ guid: match[1].toLowerCase(), name: String(match[2] || '').trim() });
      }
      return schemes;
    } catch (e) {
      return [];
    }
  }

  async function setPowerScheme(guid) {
    if (process.platform !== 'win32') return false;
    if (!guid || !/^[0-9a-f-]{36}$/i.test(String(guid))) return false;
    try {
      await execFileAsync('powercfg.exe', ['/setactive', String(guid)], { windowsHide: true, timeout: 4000 });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function schemeExists(guid) {
    if (process.platform !== 'win32') return false;
    if (!guid || !/^[0-9a-f-]{36}$/i.test(String(guid))) return false;
    try {
      await execFileAsync('powercfg.exe', ['/query', String(guid)], { windowsHide: true, timeout: 4000 });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function findPowerSaverGuid() {
    const schemes = await listPowerSchemes();
    const found = schemes.find(s => s.guid === POWER_SCHEME_POWER_SAVER || /power\s*saver/i.test(s.name));
    if (found) return found.guid;

    // Many OEM laptops hide the built-in Power saver plan from `/list`, yet still
    // let `/setactive` use it directly without creating duplicate schemes.
    if (await schemeExists(POWER_SCHEME_POWER_SAVER)) {
      return POWER_SCHEME_POWER_SAVER;
    }

    // Reuse a previously duplicated scheme GUID if one was saved on this PC.
    const cachedGuid = readCachedPowerSaverGuid();
    if (cachedGuid && (await schemeExists(cachedGuid))) {
      return cachedGuid;
    }

    // Last resort: duplicate the built-in Power saver scheme once and cache it.
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/duplicatescheme', POWER_SCHEME_POWER_SAVER], { windowsHide: true, timeout: 4000 });
      const m = String(stdout || '').match(GUID_RE);
      if (m) {
        const dupGuid = m[0].toLowerCase();
        writeCachedPowerSaverGuid(dupGuid);
        return dupGuid;
      }
    } catch (e) {}
    return '';
  }

  function lowerPriority() {
    try {
      const previous = os.getPriority(0);
      os.setPriority(0, BELOW_NORMAL_PRIORITY);
      return previous;
    } catch (e) {
      return null;
    }
  }

  function restorePriority(previous) {
    try {
      const target = Number.isFinite(previous) ? previous : NORMAL_PRIORITY;
      os.setPriority(0, target);
    } catch (e) {}
  }

  function setAudioMuted(muted) {
    try {
      const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
      if (win && !win.isDestroyed() && win.webContents) {
        win.webContents.setAudioMuted(Boolean(muted));
      }
    } catch (e) {}
  }

  async function enter() {
    if (active) {
      return { success: true, alreadyActive: true, powerPlanChanged: Boolean(state?.powerPlanChanged) };
    }
    active = true;
    state = {
      enteredAt: Date.now(),
      previousPowerSchemeGuid: '',
      appliedPowerSchemeGuid: '',
      powerPlanChanged: false,
      previousPriority: null
    };

    setAudioMuted(true);
    state.previousPriority = lowerPriority();

    if (process.platform === 'win32') {
      try {
        const currentGuid = await getActiveSchemeGuid();
        const saverGuid = await findPowerSaverGuid();
        if (saverGuid && currentGuid && saverGuid !== currentGuid) {
          const applied = await setPowerScheme(saverGuid);
          if (applied) {
            state.previousPowerSchemeGuid = currentGuid;
            state.appliedPowerSchemeGuid = saverGuid;
            state.powerPlanChanged = true;
          }
        }
      } catch (e) {}
    }

    writeJournal(state);
    return {
      success: true,
      powerPlanChanged: state.powerPlanChanged,
      appliedPowerSchemeGuid: state.appliedPowerSchemeGuid,
      previousPowerSchemeGuid: state.previousPowerSchemeGuid
    };
  }

  async function exit() {
    const s = state || readJournal() || null;
    active = false;
    state = null;

    let powerPlanRestored = false;
    if (s) {
      if (process.platform === 'win32' && s.powerPlanChanged && s.previousPowerSchemeGuid) {
        powerPlanRestored = await setPowerScheme(s.previousPowerSchemeGuid);
      }
      restorePriority(s.previousPriority);
    }

    setAudioMuted(false);
    clearJournal();
    return { success: true, powerPlanRestored: Boolean(powerPlanRestored) };
  }

  // Synchronous restore for `will-quit` (async powercfg would not finish before exit).
  function restoreOnQuitSync() {
    const s = state || readJournal() || null;
    active = false;
    state = null;
    if (!s) {
      setAudioMuted(false);
      return;
    }
    if (process.platform === 'win32' && s.powerPlanChanged && s.previousPowerSchemeGuid) {
      try {
        child_process.execFileSync('powercfg.exe', ['/setactive', String(s.previousPowerSchemeGuid)], {
          windowsHide: true,
          timeout: 4000
        });
      } catch (e) {}
    }
    restorePriority(s.previousPriority);
    clearJournal();
  }

  // Restore any plan left behind by a crash or force-close while in Rest Mode.
  async function recoverOnStartup() {
    const s = readJournal();
    if (!s) return false;
    let restored = false;
    if (process.platform === 'win32' && s.powerPlanChanged && s.previousPowerSchemeGuid) {
      restored = await setPowerScheme(s.previousPowerSchemeGuid);
    }
    clearJournal();
    return restored;
  }

  return {
    enter,
    exit,
    restoreOnQuitSync,
    recoverOnStartup,
    isActive: () => active
  };
}

module.exports = { createRestModeController, POWER_SCHEME_POWER_SAVER };

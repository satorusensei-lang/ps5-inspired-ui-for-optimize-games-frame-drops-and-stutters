/* ==========================================================================
   Shared Windows query helpers for hardware detection and telemetry.

   These helpers are intentionally read-only or narrowly scoped. They are used
   by `hardware-profile.cjs`, `vendor-telemetry.cjs`, and the performance audit
   CLI. The existing Game Boost engine keeps its own journaling helpers.
   ========================================================================== */

const child_process = require('child_process');
const util = require('util');

const execFileAsync = util.promisify(child_process.execFile);

function isWindows() {
  return process.platform === 'win32';
}

/**
 * Runs an inline PowerShell script and parses its stdout as JSON.
 * Returns null when the script produces no output.
 */
async function runPowerShellJson(script, options = {}) {
  if (!isWindows()) return null;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : 8000;
  const fullScript = `$ProgressPreference = 'SilentlyContinue'\n${script}`;
  // Multi-line scripts (here-strings, hashtable literals) break when piped to
  // `-Command -`, because PowerShell executes stdin line by line. EncodedCommand
  // transports the script as one unit without writing a temporary .ps1 file.
  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');

  return new Promise((resolve, reject) => {
    let settled = false;
    let out = '';
    let err = '';
    let proc = null;

    try {
      proc = child_process.spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
      );
    } catch (e) {
      reject(e);
      return;
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { proc.kill(); } catch {}
      reject(new Error('PowerShell command timed out'));
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      if (out.length < 2 * 1024 * 1024) out += chunk.toString('utf8');
    });
    proc.stderr.on('data', (chunk) => {
      if (err.length < 128 * 1024) err += chunk.toString('utf8');
    });
    proc.on('error', (spawnErr) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(spawnErr);
    });
    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const text = out.trim();
      if (!text) {
        if (code !== 0 && err.trim()) reject(new Error(err.trim()));
        else resolve(null);
        return;
      }

      try {
        resolve(JSON.parse(text));
      } catch (parseErr) {
        if (code !== 0) {
          reject(new Error(err.trim() || `PowerShell exited with code ${code}`));
        } else {
          reject(new Error(`Invalid JSON from PowerShell: ${text.slice(0, 240)}`));
        }
      }
    });
  });
}

/**
 * Reads a single registry value through reg.exe. Returns type and raw string.
 */
async function queryRegValue(keyPath, valueName, options = {}) {
  if (!isWindows() || !keyPath || !valueName) {
    return { found: false, type: null, value: null };
  }
  const timeout = Number.isFinite(options.timeoutMs) ? Number(options.timeoutMs) : 3000;
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', keyPath, '/v', valueName],
      { windowsHide: true, timeout }
    );
    const lines = String(stdout || '').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*(\S+)\s+(REG_\w+)\s*(.*)$/);
      if (!match) continue;
      if (match[1].toLowerCase() !== String(valueName).toLowerCase()) continue;
      return { found: true, type: match[2], value: match[3].trim() };
    }
  } catch (e) {}
  return { found: false, type: null, value: null };
}

async function queryRegDword(keyPath, valueName, options = {}) {
  const res = await queryRegValue(keyPath, valueName, options);
  if (!res.found) return null;
  if (res.type === 'REG_DWORD') {
    const parsed = parseInt(res.value, 16);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (res.type === 'REG_QWORD') {
    const parsed = Number(res.value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function queryRegQword(keyPath, valueName, options = {}) {
  const res = await queryRegValue(keyPath, valueName, options);
  if (!res.found) return null;
  const text = String(res.value || '').trim();
  if (!text) return null;
  const parsed = text.toLowerCase().startsWith('0x') ? Number.parseInt(text, 16) : Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

async function queryRegString(keyPath, valueName, options = {}) {
  const res = await queryRegValue(keyPath, valueName, options);
  return res.found ? res.value : null;
}

async function getActivePowerScheme() {
  if (!isWindows()) return { guid: '', name: '' };
  try {
    const { stdout } = await execFileAsync(
      'powercfg.exe',
      ['/getactivescheme'],
      { windowsHide: true, timeout: 3000 }
    );
    const match = String(stdout || '').match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*\(([^)]+)\)/i
    );
    if (match) {
      return { guid: match[1].toLowerCase(), name: match[2].trim() };
    }
  } catch (e) {}
  return { guid: '', name: '' };
}

/**
 * Reads the active processor power subgroup once and reports which known
 * settings the current plan/driver actually exposes. This prevents the
 * scheduler from applying a setting the machine does not support.
 */
async function getProcessorPowerCapabilities(activeSchemeGuid) {
  const supported = {
    coreParking: false,
    coreParking1: false,
    perfBoostMode: false,
    perfBoostPolicy: false,
    perfEpp: false,
    sysCoolPol: false
  };
  if (!isWindows() || !activeSchemeGuid) return supported;

  try {
    const { stdout } = await execFileAsync(
      'powercfg.exe',
      ['/query', activeSchemeGuid, '54533251-82be-4824-96c1-47b60b740d00'],
      { windowsHide: true, timeout: 4000 }
    );
    const text = String(stdout || '').toLowerCase();
    supported.coreParking = text.includes('0cc5b647-c1df-4637-891a-dec35c318583');
    supported.coreParking1 = text.includes('0cc5b647-c1df-4637-891a-dec35c318584');
    supported.perfBoostMode = text.includes('be337238-0d82-4146-a960-4f3749d470c7');
    supported.perfBoostPolicy = text.includes('45bcc044-d885-43e2-8605-ee0ec6e96b59');
    supported.perfEpp = text.includes('36687f9e-e3a5-4dbf-b1dc-15eb381c6863');
    supported.sysCoolPol = text.includes('94d3a615-a899-4ac5-ae2b-e4d8f634367f');
  } catch (e) {}
  return supported;
}

function parseCsvLine(line) {
  const result = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(String(value).replace(/[^\d.+-]/g, ''));
  return Number.isFinite(num) ? num : null;
}

module.exports = {
  execFileAsync,
  isWindows,
  runPowerShellJson,
  queryRegValue,
  queryRegDword,
  queryRegQword,
  queryRegString,
  getActivePowerScheme,
  getProcessorPowerCapabilities,
  parseCsvLine,
  toFiniteNumber
};

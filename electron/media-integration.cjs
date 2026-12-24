/* ==========================================================================
   MYRAA Media Integration Service (main process)
   - Auto-detects installed Chromium browsers & native Windows media apps
   - Launches media apps & deep-links with real HWND window tracking
   - Reads live Windows SMTC Now Playing state & sends playback controls
   ========================================================================== */

const fs = require('fs');
const path = require('path');
const child_process = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(child_process.execFile);

let cachedDiscovery = null;
let cachedDiscoveryAt = 0;
const DISCOVERY_TTL_MS = 5 * 60 * 1000;

let activeMediaSession = null;

// ---------------------------------------------------------------------------
// Media app controller bridge
// External media windows (browser --app= windows, Spotify, VLC, etc.) do not
// read gamepads. MYRAA translates controller input into real keyboard/mouse
// events for the tracked media window through one persistent PowerShell agent.
// ---------------------------------------------------------------------------
const INPUT_AGENT_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class MyraaInputAgent {
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  public struct POINT { public int X; public int Y; }
  public static int ForegroundPid() { uint pid = 0; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return (int)pid; }
  public static void Key(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); }
  public static void Combo(byte mod, byte vk) { keybd_event(mod, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 0, UIntPtr.Zero); keybd_event(vk, 0, 2, UIntPtr.Zero); keybd_event(mod, 0, 2, UIntPtr.Zero); }
  public static void Move(int dx, int dy) { POINT p; if (GetCursorPos(out p)) SetCursorPos(p.X + dx, p.Y + dy); }
  public static void Click() { mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero); mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero); }
  public static void DoubleClick() { Click(); System.Threading.Thread.Sleep(60); Click(); }
}
'@ -ErrorAction SilentlyContinue
[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $parts = $line.Trim().Split(' ')
  if ($parts.Length -lt 2) { continue }
  $head = $parts[0].Split('|')
  $target = [IntPtr]::new([Int64]$head[0])
  if ([MyraaInputAgent]::GetForegroundWindow() -ne $target) {
    if ($head.Length -lt 2 -or -not $head[1]) { continue }
    $fgPid = [MyraaInputAgent]::ForegroundPid()
    if ($fgPid -le 0) { continue }
    $fgProc = (Get-Process -Id $fgPid -ErrorAction SilentlyContinue).ProcessName
    if (-not $fgProc) { continue }
    $allowed = $head[1].ToLowerInvariant().Split(',')
    if ($allowed -notcontains $fgProc.ToLowerInvariant()) { continue }
  }
  try {
    switch ($parts[1]) {
      'K' { [MyraaInputAgent]::Key([byte][int]$parts[2]) }
      'KS' { [MyraaInputAgent]::Combo(0x10, [byte][int]$parts[2]) }
      'KA' { [MyraaInputAgent]::Combo(0x12, [byte][int]$parts[2]) }
      'M' { [MyraaInputAgent]::Move([int]$parts[2], [int]$parts[3]) }
      'C' { [MyraaInputAgent]::Click() }
      'D' { [MyraaInputAgent]::DoubleClick() }
    }
  } catch {}
}
`;

let inputAgent = null;
let inputAgentIdleTimer = null;

function stopInputAgent() {
  if (inputAgentIdleTimer) {
    clearTimeout(inputAgentIdleTimer);
    inputAgentIdleTimer = null;
  }
  if (inputAgent) {
    const child = inputAgent;
    inputAgent = null;
    try { child.stdin.write('\n'); } catch (e) {}
    try { child.stdin.end(); } catch (e) {}
    try { child.kill(); } catch (e) {}
  }
}

function touchInputAgentIdle() {
  if (inputAgentIdleTimer) clearTimeout(inputAgentIdleTimer);
  inputAgentIdleTimer = setTimeout(() => stopInputAgent(), 120000);
  if (inputAgentIdleTimer.unref) inputAgentIdleTimer.unref();
}

function ensureInputAgent() {
  if (process.platform !== 'win32') return null;
  touchInputAgentIdle();
  if (inputAgent && inputAgent.exitCode === null && !inputAgent.killed) return inputAgent;
  try {
    const encoded = Buffer.from(INPUT_AGENT_SCRIPT, 'utf16le').toString('base64');
    const child = child_process.spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
      { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true }
    );
    child.on('error', () => { if (inputAgent === child) inputAgent = null; });
    child.on('exit', () => { if (inputAgent === child) inputAgent = null; });
    child.stdin.on('error', () => {});
    inputAgent = child;
    return child;
  } catch (e) {
    return null;
  }
}

function sendInputCommand(cmd, args = []) {
  if (!activeMediaSession) return { success: false };
  const hwnd = Number(activeMediaSession.hwnd || 0);
  const processNames = Array.isArray(activeMediaSession.processNames)
    ? activeMediaSession.processNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (!hwnd && processNames.length === 0) return { success: false };
  const agent = ensureInputAgent();
  if (!agent || !agent.stdin || agent.stdin.destroyed) return { success: false };
  try {
    // Format: <hwnd>|<process names> <command> [args]
    agent.stdin.write(`${hwnd}|${processNames.join(',')} ${cmd}${args.length ? ' ' + args.join(' ') : ''}\n`);
    return { success: true };
  } catch (e) {
    return { success: false };
  }
}

const MEDIA_KEY_VK = {
  tab: 0x09,
  enter: 0x0D,
  escape: 0x1B,
  space: 0x20,
  backspace: 0x08,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  playpause: 0xB3,
  next: 0xB0,
  prev: 0xB1
};

async function resolveSessionHwnd() {
  if (!activeMediaSession) return 0;
  let hwnd = Number(activeMediaSession.hwnd || 0);
  if (!hwnd && activeMediaSession.titleHint && Array.isArray(activeMediaSession.processNames)) {
    const found = await findWindowByTitleOrProcess(activeMediaSession.titleHint, activeMediaSession.processNames);
    if (found?.Hwnd) {
      hwnd = Number(found.Hwnd);
      activeMediaSession.hwnd = hwnd;
      activeMediaSession.pid = Number(found.Id || activeMediaSession.pid || 0);
    }
  }
  return hwnd;
}

// Discord Desktop uses its own open flow (discord:open), so the main process
// registers its window here to give it the same controller bridge as other
// media apps.
function setDiscordSession({ hwnd = 0, pid = 0 } = {}) {
  activeMediaSession = {
    id: 'discord',
    title: 'Discord',
    titleHint: 'Discord',
    processNames: ['discord', 'discordptb', 'discordcanary'],
    pid: Number(pid || 0),
    hwnd: Number(hwnd || 0),
    startedAt: Date.now()
  };
  ensureInputAgent();
  return { success: true, hwnd: Number(hwnd || 0) };
}

async function handleMediaInput(payload = {}) {
  if (process.platform !== 'win32' || !activeMediaSession) return { success: false };
  const processNames = Array.isArray(activeMediaSession.processNames)
    ? activeMediaSession.processNames.filter(Boolean)
    : [];
  // Sessions that list their process names still work with a missing or stale
  // window handle: the input agent then accepts the foreground window that
  // belongs to that process (for example Discord after its slow first start).
  const hwnd = processNames.length > 0
    ? Number(activeMediaSession.hwnd || 0)
    : await resolveSessionHwnd();
  if (!hwnd && processNames.length === 0) return { success: false };
  const type = String(payload?.type || '');
  if (type === 'key') {
    const key = String(payload?.key || '').toLowerCase();
    if (key === 'backtab') return sendInputCommand('KS', [MEDIA_KEY_VK.tab]);
    if (key === 'back') return sendInputCommand('KA', [0x25]);
    const vk = MEDIA_KEY_VK[key];
    if (!vk) return { success: false };
    return sendInputCommand('K', [vk]);
  }
  if (type === 'pointer-move') {
    const dx = Math.max(-240, Math.min(240, Math.round(Number(payload?.dx) || 0)));
    const dy = Math.max(-240, Math.min(240, Math.round(Number(payload?.dy) || 0)));
    if (!dx && !dy) return { success: true };
    return sendInputCommand('M', [dx, dy]);
  }
  if (type === 'click') {
    return sendInputCommand(payload?.double ? 'D' : 'C');
  }
  return { success: false };
}

function getBrowserCandidates() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  return [
    {
      id: 'brave',
      name: 'Brave',
      paths: [
        path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
        local ? path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : ''
      ]
    },
    {
      id: 'msedge',
      name: 'Microsoft Edge',
      paths: [
        path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        local ? path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : ''
      ]
    },
    {
      id: 'chrome',
      name: 'Google Chrome',
      paths: [
        path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
      ]
    },
    {
      id: 'opera',
      name: 'Opera',
      paths: [
        local ? path.join(local, 'Programs', 'Opera', 'opera.exe') : '',
        local ? path.join(local, 'Programs', 'Opera GX', 'opera.exe') : '',
        path.join(pf, 'Opera', 'opera.exe')
      ]
    },
    {
      id: 'vivaldi',
      name: 'Vivaldi',
      paths: [
        local ? path.join(local, 'Vivaldi', 'Application', 'vivaldi.exe') : '',
        path.join(pf, 'Vivaldi', 'Application', 'vivaldi.exe')
      ]
    }
  ];
}

function getNativeAppPaths() {
  const pf = process.env.ProgramFiles || 'C:\\Program Files';
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const local = process.env.LOCALAPPDATA || '';
  const roaming = process.env.APPDATA || '';
  return {
    spotify: [
      roaming ? path.join(roaming, 'Spotify', 'Spotify.exe') : '',
      local ? path.join(local, 'Spotify', 'Spotify.exe') : '',
      path.join(pf, 'Spotify', 'Spotify.exe')
    ],
    discord: [
      local ? path.join(local, 'Discord', 'Update.exe') : '',
      local ? path.join(local, 'DiscordPTB', 'Update.exe') : '',
      local ? path.join(local, 'DiscordCanary', 'Update.exe') : ''
    ],
    vlc: [
      path.join(pf, 'VideoLAN', 'VLC', 'vlc.exe'),
      path.join(pf86, 'VideoLAN', 'VLC', 'vlc.exe')
    ],
    plex: [
      path.join(pf, 'Plex', 'Plex', 'Plex.exe'),
      local ? path.join(local, 'Plex', 'Plex.exe') : ''
    ]
  };
}

function firstExistingPath(candidates) {
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

async function detectStartApps() {
  if (process.platform !== 'win32') return new Map();
  const map = new Map();
  try {
    const ps = 'Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress';
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 4000, maxBuffer: 2 * 1024 * 1024 }
    );
    const raw = String(stdout || '').trim();
    if (!raw) return map;
    const list = JSON.parse(raw);
    const items = Array.isArray(list) ? list : [list];
    for (const item of items) {
      const name = String(item?.Name || '').trim().toLowerCase();
      const appId = String(item?.AppID || '').trim();
      if (name && appId) map.set(name, appId);
    }
  } catch (e) {}
  return map;
}

function findStartAppId(startApps, patterns) {
  for (const [name, appId] of startApps.entries()) {
    if (patterns.some((re) => re.test(name))) {
      return appId;
    }
  }
  return '';
}

async function discoverInstalledMedia(forceRefresh = false, { includeUwp = true } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedDiscovery && now - cachedDiscoveryAt < DISCOVERY_TTL_MS) {
    return cachedDiscovery;
  }

  const browsers = [];
  for (const b of getBrowserCandidates()) {
    const execPath = firstExistingPath(b.paths);
    if (execPath) {
      browsers.push({ id: b.id, name: b.name, execPath });
    }
  }

  const nativePaths = getNativeAppPaths();
  const startApps = includeUwp ? await detectStartApps() : new Map();

  const apps = {
    youtube: {
      installed: browsers.length > 0,
      native: false,
      mode: browsers.length > 0 ? 'web-app' : 'browser',
      browser: browsers[0]?.name || 'Default Browser'
    },
    'youtube-music': {
      installed: browsers.length > 0,
      native: false,
      mode: browsers.length > 0 ? 'web-app' : 'browser',
      browser: browsers[0]?.name || 'Default Browser'
    },
    spotify: (() => {
      const exe = firstExistingPath(nativePaths.spotify);
      const uwp = findStartAppId(startApps, [/^spotify(\s+music)?$/i]);
      return {
        installed: Boolean(exe || uwp || browsers.length > 0),
        native: Boolean(exe || uwp),
        execPath: exe,
        uwpAppId: uwp,
        mode: exe ? 'native-exe' : (uwp ? 'uwp' : (browsers.length > 0 ? 'web-app' : 'browser'))
      };
    })(),
    discord: (() => {
      const exe = firstExistingPath(nativePaths.discord);
      return {
        installed: Boolean(exe || browsers.length > 0),
        native: Boolean(exe),
        execPath: exe,
        mode: exe ? 'native-desktop' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })(),
    netflix: (() => {
      const uwp = findStartAppId(startApps, [/^netflix$/i]);
      return {
        installed: Boolean(uwp || browsers.length > 0),
        native: Boolean(uwp),
        uwpAppId: uwp,
        mode: uwp ? 'uwp' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })(),
    twitch: (() => {
      const uwp = findStartAppId(startApps, [/^twitch$/i]);
      return {
        installed: Boolean(uwp || browsers.length > 0),
        native: Boolean(uwp),
        uwpAppId: uwp,
        mode: uwp ? 'uwp' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })(),
    appletv: (() => {
      const uwp = findStartAppId(startApps, [/^apple\s*tv$/i, /^apple\s*music$/i]);
      return {
        installed: Boolean(uwp || browsers.length > 0),
        native: Boolean(uwp),
        uwpAppId: uwp,
        mode: uwp ? 'uwp' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })(),
    crunchyroll: (() => {
      const uwp = findStartAppId(startApps, [/^crunchyroll$/i]);
      return {
        installed: Boolean(uwp || browsers.length > 0),
        native: Boolean(uwp),
        uwpAppId: uwp,
        mode: uwp ? 'uwp' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })(),
    vlc: (() => {
      const exe = firstExistingPath(nativePaths.vlc);
      return {
        installed: Boolean(exe),
        native: Boolean(exe),
        execPath: exe,
        mode: exe ? 'native-exe' : 'unavailable'
      };
    })(),
    plex: (() => {
      const exe = firstExistingPath(nativePaths.plex);
      return {
        installed: Boolean(exe || browsers.length > 0),
        native: Boolean(exe),
        execPath: exe,
        mode: exe ? 'native-exe' : (browsers.length > 0 ? 'web-app' : 'browser')
      };
    })()
  };

  if (includeUwp) {
    cachedDiscovery = { browsers, apps, discoveredAt: now };
    cachedDiscoveryAt = now;
  }
  return { browsers, apps, discoveredAt: now };
}

async function findWindowByTitleOrProcess(titleNeedle, processNames = []) {
  if (process.platform !== 'win32') return null;
  const safeNeedle = String(titleNeedle || '').replace(/'/g, "''");
  const procsLiteral = processNames.map((n) => `'${String(n).replace(/'/g, "''")}'`).join(',');
  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class MyraaWinEnum {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static List<object[]> ListVisible() {
    var list = new List<object[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      int len = GetWindowText(h, sb, 512);
      if (len <= 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(h, out pid);
      list.Add(new object[] { h.ToInt64(), (int)pid, sb.ToString() });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
'@ -ErrorAction SilentlyContinue
$needle = '${safeNeedle}'
$names = @(${procsLiteral})
$procMap = @{}
foreach ($p in (Get-Process -ErrorAction SilentlyContinue)) { $procMap[$p.Id] = $p.ProcessName.ToLowerInvariant() }
$best = $null
foreach ($row in [MyraaWinEnum]::ListVisible()) {
  $hwnd = [Int64]$row[0]
  $winPid = [Int32]$row[1]
  $title = [string]$row[2]
  if ($title -eq 'MYRAA') { continue }
  $pName = $procMap[$winPid]
  if (-not $pName) { continue }
  $procMatch = ($names.Count -gt 0 -and $names -contains $pName)
  $titleMatch = ($needle -and $title -like "*$needle*")
  if ($procMatch -or $titleMatch) {
    # Prefer standalone --app= windows (no " - Brave" / " - Google Chrome" / " - Microsoft Edge" suffix)
    $isAppWin = $title -notmatch '\\s-\\s(Brave|Google Chrome|Microsoft Edge|Opera|Vivaldi)$'
    $isExact = ($needle -and ($title -eq $needle -or $title -like "$needle*"))
    $score = 0
    if ($isExact) { $score += 100 }
    if ($isAppWin) { $score += 50 }
    if ($titleMatch) { $score += 20 }
    if (-not $best -or $score -gt $best.Score) {
      $best = [PSCustomObject]@{ Id = $winPid; ProcessName = $pName; MainWindowTitle = $title; Hwnd = $hwnd; Score = $score }
    }
  }
}
if ($best) { $best | ConvertTo-Json -Compress }
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 3500 }
    );
    const raw = String(stdout || '').trim();
    if (!raw || !raw.startsWith('{')) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function focusMediaWindow() {
  if (process.platform !== 'win32' || !activeMediaSession) return { success: false };
  const processNames = Array.isArray(activeMediaSession.processNames)
    ? activeMediaSession.processNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const fg = await getForegroundWindowInfo();
  if (fg && fg.hwnd && processNames.includes(fg.processName || '')) {
    // The app window is already in front: refresh the stored handle to it.
    activeMediaSession.hwnd = fg.hwnd;
    return { success: true, hwnd: fg.hwnd };
  }
  let hwnd = Number(activeMediaSession.hwnd || 0);
  if (!hwnd) {
    const found = await findWindowByTitleOrProcess(activeMediaSession.titleHint, activeMediaSession.processNames);
    if (found?.Hwnd) {
      hwnd = Number(found.Hwnd);
      activeMediaSession.hwnd = hwnd;
      activeMediaSession.pid = Number(found.Id || activeMediaSession.pid || 0);
    }
  }
  if (!hwnd) return { success: false };
  const ps = [
    'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd); [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);\' -Name MediaFocus -Namespace MyraaMedia -ErrorAction SilentlyContinue;',
    `$h = [IntPtr]::new(${hwnd});`,
    'if ([MyraaMedia.MediaFocus]::IsIconic($h)) { [void][MyraaMedia.MediaFocus]::ShowWindow($h, 9) };',
    'if ([MyraaMedia.MediaFocus]::GetForegroundWindow() -ne $h) { [void][MyraaMedia.MediaFocus]::AllowSetForegroundWindow(-1); [void][MyraaMedia.MediaFocus]::ShowWindow($h, 5); [void][MyraaMedia.MediaFocus]::SetForegroundWindow($h) }; "OK"'
  ].join(' ');
  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      windowsHide: true,
      timeout: 3000
    });
    return { success: true, hwnd };
  } catch {
    return { success: false };
  }
}

// Foreground window handle and process name, used to close or refocus the real
// app window (the tracked handle can be a short-lived splash window, e.g. Discord).
async function getForegroundWindowInfo() {
  if (process.platform !== 'win32') return null;
  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class MyraaFgWin {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  public static long Handle() { return GetForegroundWindow().ToInt64(); }
  public static int Pid() { uint p = 0; GetWindowThreadProcessId(GetForegroundWindow(), out p); return (int)p; }
}
'@ -ErrorAction SilentlyContinue
$h = [MyraaFgWin]::Handle()
$p = [MyraaFgWin]::Pid()
$n = (Get-Process -Id $p -ErrorAction SilentlyContinue).ProcessName
if ($n) { "$h|$($n.ToLowerInvariant())" }
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 3000 }
    );
    const m = /^(\d+)\|(.+)$/.exec(String(stdout || '').trim());
    if (!m) return null;
    return { hwnd: Number(m[1]), processName: m[2].trim().toLowerCase() };
  } catch (e) {
    return null;
  }
}

async function closeMediaWindow() {
  if (process.platform !== 'win32' || !activeMediaSession) return { success: true };
  const processNames = Array.isArray(activeMediaSession.processNames)
    ? activeMediaSession.processNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
    : [];
  let hwnd = Number(activeMediaSession.hwnd || 0);
  const fg = await getForegroundWindowInfo();
  const fgMatchesApp = Boolean(fg && fg.hwnd && (fg.hwnd === hwnd || (processNames.length > 0 && processNames.includes(fg.processName))));
  if (fgMatchesApp) {
    // Close the window that is actually in front (Discord's main window, not its
    // splash window that the focus wait tracked while Discord was starting).
    hwnd = fg.hwnd;
  } else if (!hwnd) {
    const found = await findWindowByTitleOrProcess(activeMediaSession.titleHint, processNames);
    if (found?.Hwnd) hwnd = Number(found.Hwnd);
  }
  const pid = Number(activeMediaSession.pid || 0);
  activeMediaSession = null;
  stopInputAgent();

  if (hwnd) {
    // Send WM_CLOSE (0x0010) to only the tracked media window instead of killing the entire browser
    const ps = [
      'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);\' -Name MediaClose -Namespace MyraaMedia -ErrorAction SilentlyContinue;',
      `[void][MyraaMedia.MediaClose]::PostMessage([IntPtr]::new(${hwnd}), 0x0010, [IntPtr]::Zero, [IntPtr]::Zero); "CLOSED"`
    ].join(' ');
    try {
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
        windowsHide: true,
        timeout: 3000
      });
      return { success: true, method: 'wm_close' };
    } catch {}
  }

  if (pid > 0) {
    try {
      process.kill(pid);
      return { success: true, method: 'pid' };
    } catch {}
  }
  return { success: false };
}

async function attachAndFocusMediaWindow({ id, titleHint, processNames = [], timeoutMs = 4500 } = {}) {
  if (process.platform !== 'win32') return null;
  const safeNeedle = String(titleHint || '').replace(/'/g, "''");
  const procsLiteral = processNames.map((n) => `'${String(n).replace(/'/g, "''")}'`).join(',');
  const maxLoops = Math.max(5, Math.ceil(timeoutMs / 150));
  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class MyraaWinWatch {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static List<object[]> ListVisible() {
    var list = new List<object[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      int len = GetWindowText(h, sb, 512);
      if (len <= 0) return true;
      uint pid = 0;
      GetWindowThreadProcessId(h, out pid);
      list.Add(new object[] { h.ToInt64(), (int)pid, sb.ToString() });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
'@ -ErrorAction SilentlyContinue
$needle = '${safeNeedle}'
$names = @(${procsLiteral})
for ($i = 0; $i -lt ${maxLoops}; $i++) {
  $procMap = @{}
  foreach ($p in (Get-Process -ErrorAction SilentlyContinue)) { $procMap[$p.Id] = $p.ProcessName.ToLowerInvariant() }
  $best = $null
  foreach ($row in [MyraaWinWatch]::ListVisible()) {
    $hwnd = [Int64]$row[0]
    $winPid = [Int32]$row[1]
    $title = [string]$row[2]
    if ($title -eq 'MYRAA') { continue }
    $pName = $procMap[$winPid]
    if (-not $pName) { continue }
    $procMatch = ($names.Count -gt 0 -and $names -contains $pName)
    $titleMatch = ($needle -and $title -like "*$needle*")
    if ($procMatch -or $titleMatch) {
      $isAppWin = $title -notmatch '\\s-\\s(Brave|Google Chrome|Microsoft Edge|Opera|Vivaldi)$'
      $isExact = ($needle -and ($title -eq $needle -or $title -like "$needle*"))
      $score = 0
      if ($isExact) { $score += 100 }
      if ($isAppWin) { $score += 50 }
      if ($titleMatch) { $score += 20 }
      if (-not $best -or $score -gt $best.Score) {
        $best = [PSCustomObject]@{ Id = $winPid; ProcessName = $pName; MainWindowTitle = $title; Hwnd = $hwnd; Score = $score }
      }
    }
  }
  if ($best -and ($best.Score -ge 50 -or $i -ge 6)) {
    $h = [IntPtr]::new([Int64]$best.Hwnd)
    if ([MyraaWinWatch]::IsIconic($h)) { [void][MyraaWinWatch]::ShowWindow($h, 9) }
    if ([MyraaWinWatch]::GetForegroundWindow() -ne $h) {
      [void][MyraaWinWatch]::AllowSetForegroundWindow(-1)
      [void][MyraaWinWatch]::ShowWindow($h, 5)
      [void][MyraaWinWatch]::SetForegroundWindow($h)
    }
    $best | ConvertTo-Json -Compress
    exit 0
  }
  Start-Sleep -Milliseconds 150
}
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: timeoutMs + 2500 }
    );
    const raw = String(stdout || '').trim();
    if (!raw || !raw.startsWith('{')) return null;
    const found = JSON.parse(raw);
    if (found?.Hwnd && activeMediaSession?.id === id) {
      activeMediaSession.hwnd = Number(found.Hwnd);
      activeMediaSession.pid = Number(found.Id || activeMediaSession.pid || 0);
    }
    return found;
  } catch {
    return null;
  }
}

async function launchMediaTarget({ id, url, title, preferNative = true } = {}, { shell, mainWindow } = {}) {
  const needsUwpCheck = preferNative && ['netflix', 'twitch', 'appletv', 'crunchyroll', 'spotify'].includes(id);
  const discovery = await discoverInstalledMedia(false, { includeUwp: needsUwpCheck });
  const appMeta = discovery.apps[id] || {};
  const targetUrl = String(url || '').trim();
  const cleanTitle = String(title || id || 'Media').trim();

  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setAlwaysOnTop(false);
      if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);
    } catch (e) {}
  }

  // Warm up the controller input agent while the media window opens.
  ensureInputAgent();

  // 1. Native executable (e.g. Spotify.exe, vlc.exe, Plex.exe)
  if (preferNative && appMeta.execPath && fs.existsSync(appMeta.execPath)) {
    const exeBase = path.basename(appMeta.execPath, '.exe').toLowerCase();
    // Discord and other Squirrel apps expose Update.exe as their install
    // marker. Running it without arguments does not open the app, so ask it to
    // start the real executable instead.
    const squirrelTarget = exeBase === 'update'
      ? `${path.basename(path.dirname(appMeta.execPath))}.exe`
      : '';
    const spawnArgs = squirrelTarget ? ['--processStart', squirrelTarget] : [];
    const child = child_process.spawn(appMeta.execPath, spawnArgs, {
      cwd: path.dirname(appMeta.execPath),
      detached: true,
      stdio: 'ignore',
      windowsHide: false
    });
    child.unref();
    const processNames = squirrelTarget
      ? [path.basename(squirrelTarget, '.exe').toLowerCase()]
      : [exeBase];
    activeMediaSession = {
      id,
      title: cleanTitle,
      titleHint: cleanTitle,
      processNames,
      pid: child.pid,
      hwnd: 0,
      startedAt: Date.now()
    };
    attachAndFocusMediaWindow({ id, titleHint: cleanTitle, processNames, timeoutMs: 4000 }).catch(() => {});
    return { success: true, method: 'native-exe', pid: child.pid, browser: null };
  }

  // 2. Microsoft Store / UWP app (e.g. Netflix, Apple TV/Music, Spotify UWP)
  if (preferNative && appMeta.uwpAppId && shell) {
    await shell.openExternal(`shell:AppsFolder\\${appMeta.uwpAppId}`);
    activeMediaSession = {
      id,
      title: cleanTitle,
      titleHint: cleanTitle,
      processNames: [],
      pid: 0,
      hwnd: 0,
      startedAt: Date.now()
    };
    attachAndFocusMediaWindow({ id, titleHint: cleanTitle, processNames: [], timeoutMs: 5000 }).catch(() => {});
    return { success: true, method: 'uwp', uwpAppId: appMeta.uwpAppId };
  }

  // 3. Dedicated frameless Chromium --app= window using any detected browser
  if (targetUrl && discovery.browsers.length > 0) {
    const browser = discovery.browsers[0];
    const child = child_process.spawn(browser.execPath, ['--new-window', `--app=${targetUrl}`], {
      cwd: path.dirname(browser.execPath),
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    const browserProc = path.basename(browser.execPath, '.exe').toLowerCase();
    activeMediaSession = {
      id,
      title: cleanTitle,
      titleHint: cleanTitle,
      processNames: [browserProc],
      pid: child.pid,
      hwnd: 0,
      startedAt: Date.now()
    };
    attachAndFocusMediaWindow({ id, titleHint: cleanTitle, processNames: [], timeoutMs: 4500 }).catch(() => {});
    return { success: true, method: 'web-app', browser: browser.name, pid: child.pid };
  }

  // 4. Default browser fallback
  if (targetUrl && shell) {
    await shell.openExternal(targetUrl);
    return { success: true, method: 'external-browser' };
  }

  return { success: false, error: 'No launchable media target or browser found.' };
}

async function getNowPlaying() {
  if (process.platform !== 'win32') {
    return { available: false, playing: false, title: '', artist: '', album: '', sourceApp: '' };
  }
  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($WinRtTask, $ResultType) {
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { '{"available":false}'; exit 0 }
$session = $mgr.GetCurrentSession()
if (-not $session) { '{"available":false}'; exit 0 }
$pb = $session.GetPlaybackInfo()
$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$statusStr = [string]$pb.PlaybackStatus
$out = @{
  available = $true
  playing = ($statusStr -eq 'Playing')
  status = $statusStr
  title = [string]$props.Title
  artist = [string]$props.Artist
  album = [string]$props.AlbumTitle
  sourceApp = [string]$session.SourceAppUserModelId
}
$out | ConvertTo-Json -Compress
`;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps],
      { windowsHide: true, timeout: 3500 }
    );
    const raw = String(stdout || '').trim();
    if (!raw || !raw.startsWith('{')) return { available: false, playing: false };
    return JSON.parse(raw);
  } catch {
    return { available: false, playing: false };
  }
}

async function sendMediaControl(action = 'playpause') {
  if (process.platform !== 'win32') return { success: false };
  const normalized = String(action || 'playpause').toLowerCase();
  const vkMap = {
    playpause: 0xB3, // VK_MEDIA_PLAY_PAUSE
    next: 0xB0,      // VK_MEDIA_NEXT_TRACK
    previous: 0xB1,  // VK_MEDIA_PREV_TRACK
    prev: 0xB1
  };
  const vk = vkMap[normalized] || 0xB3;
  const ps = [
    'Add-Type -MemberDefinition \'[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);\' -Name MediaKeys -Namespace MyraaMedia -ErrorAction SilentlyContinue;',
    `[MyraaMedia.MediaKeys]::keybd_event(${vk}, 0, 0, [UIntPtr]::Zero);`,
    `[MyraaMedia.MediaKeys]::keybd_event(${vk}, 0, 2, [UIntPtr]::Zero); "OK"`
  ].join(' ');
  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      windowsHide: true,
      timeout: 2500
    });
    return { success: true, action: normalized };
  } catch (err) {
    return { success: false, error: err?.message || 'Media control failed' };
  }
}

function getActiveMediaSession() {
  return activeMediaSession;
}

module.exports = {
  discoverInstalledMedia,
  launchMediaTarget,
  focusMediaWindow,
  closeMediaWindow,
  getNowPlaying,
  sendMediaControl,
  handleMediaInput,
  setDiscordSession,
  getActiveMediaSession
};

const fs = require('fs');
const path = require('path');
const os = require('os');
const child_process = require('child_process');
const util = require('util');
const { ensureTimerResolutionBinary } = require('./win-utils.cjs');

const execAsync = util.promisify(child_process.exec);
const execFileAsync = util.promisify(child_process.execFile);

const POWER_SCHEME_HIGH_PERFORMANCE = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const POWER_SCHEME_ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';
const SUB_PROCESSOR_GUID = '54533251-82be-4824-96c1-47b60b740d00';
const CPMINCORES_GUID = '0cc5b647-c1df-4637-891a-dec35c318583';
const PERFBOOSTMODE_GUID = 'be337238-0d82-4146-a960-4f3749d470c7';

// Game DVR / background capture adds frame-time spikes; disabled only while boost is active.
const GAME_DVR_TWEAKS = [
  { key: 'HKCU\\System\\GameConfigStore', name: 'GameDVR_Enabled', value: 0 },
  { key: 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR', name: 'AppCaptureEnabled', value: 0 }
];

// Make sure Windows Game Mode auto-activates for the launched title.
const GAME_MODE_EXTRA_TWEAKS = [
  { key: 'HKCU\\Software\\Microsoft\\GameBar', name: 'AutoGameModeEnabled', value: 1 }
];

// MMCSS + network throttling: gives games a larger share of CPU scheduling and stops
// Windows from throttling multimedia network packets. Best-effort (HKLM may need admin).
const MMCSS_SYSTEM_PROFILE_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Multimedia\\SystemProfile';
const MMCSS_TWEAKS = [
  { key: MMCSS_SYSTEM_PROFILE_KEY, name: 'SystemResponsiveness', type: 'dword', value: 10 },
  { key: MMCSS_SYSTEM_PROFILE_KEY, name: 'NetworkThrottlingIndex', type: 'dword', value: 4294967295 },
  { key: `${MMCSS_SYSTEM_PROFILE_KEY}\\Tasks\\Games`, name: 'GPU Priority', type: 'dword', value: 8 },
  { key: `${MMCSS_SYSTEM_PROFILE_KEY}\\Tasks\\Games`, name: 'Priority', type: 'dword', value: 6 },
  { key: `${MMCSS_SYSTEM_PROFILE_KEY}\\Tasks\\Games`, name: 'Scheduling Category', type: 'string', value: 'High' },
  { key: `${MMCSS_SYSTEM_PROFILE_KEY}\\Tasks\\Games`, name: 'SFIO Priority', type: 'string', value: 'High' }
];

// Per-exe AppCompat layer that disables Windows fullscreen "optimizations" (the DWM
// composition path), a common source of micro-stutter and added input latency.
const APPCOMPAT_LAYERS_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers';
const FSO_APPCOMPAT_FLAG = 'DISABLEDXMAXIMIZEDWINDOWEDMODE';

// HKLM scheduler / power-throttling values. These need elevation, are journaled,
// and are restored when the boost ends. `Win32PrioritySeparation=26` gives the
// foreground game short fixed quanta; `PowerThrottlingOff=1` stops Windows from
// demoting game threads to EcoQoS on hybrid Intel / AMD Ryzen systems.
const PRIORITY_CONTROL_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\PriorityControl';
const POWER_THROTTLING_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Power\\PowerThrottling';
const KERNEL_SCHEDULING_TWEAKS = [
  { key: PRIORITY_CONTROL_KEY, name: 'Win32PrioritySeparation', value: 26 },
  { key: POWER_THROTTLING_KEY, name: 'PowerThrottlingOff', value: 1 }
];

// Processor performance boost policy (0-100). When the active plan exposes it,
// 100 lets every P-core / CCD boost to its highest allowed clock under load.
const PERFBOOSTPOL_GUID = '45bcc044-d885-43e2-8605-ee0ec6e96b59';

// Energy Performance Preference (0 = maximum performance, 100 = max efficiency)
// and the laptop/desktop system cooling policy (0 = passive, 1 = active). Both
// are only written when the resolved hardware plan says the active power plan
// exposes them, and both are journaled/restored with the rest of the boost.
const PERFEPP_GUID = '36687f9e-e3a5-4dbf-b1dc-15eb381c6863';
const SYSCOOLPOL_GUID = '94d3a615-a899-4ac5-ae2b-e4d8f634367f';
const HAGS_REG_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers';
const HIGH_PRIORITY_VALUE = os.constants?.priority?.PRIORITY_HIGH ?? -14;

// Nagle-style packet coalescing adds avoidable online-game latency. Applied per
// active IPv4 adapter (HKLM, journaled, best-effort when elevated).
const TCPIP_INTERFACES_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip\\Parameters\\Interfaces';
const NETWORK_LATENCY_TWEAKS = [
  { name: 'TcpAckFrequency', value: 1 },
  { name: 'TCPNoDelay', value: 1 },
  { name: 'TcpDelAckTicks', value: 0 }
];

// Never close critical Windows services, drivers (NVIDIA/AMD/Intel), OEM fan controllers, anti-cheat, audio, or host/IDE tools
const PROTECTED_PROCESSES = new Set([
  'system', 'idle', 'registry', 'smss', 'csrss', 'wininit', 'services', 'lsass',
  'svchost', 'fontdrvhost', 'winlogon', 'dwm', 'explorer', 'taskhostw', 'sihost',
  'ctfmon', 'conhost', 'runtimebroker', 'audiodg', 'spoolsv', 'searchindexer',
  'searchhost', 'startmenuexperiencehost', 'shellexperiencehost', 'lockapp',
  'textinputhost', 'securityhealthservice', 'securityhealthsystray', 'msmpeng',
  'nissrv', 'smartscreen', 'taskmgr', 'dllhost', 'backgroundtaskhost', 'wmiprvse',
  'nvcontainer', 'nvdisplay.container', 'nvidia share', 'nvidia web helper',
  'nvidia app', 'nvidia overlay', 'nvtelemetrycontainer',
  'amddvr', 'radeonsoftware', 'amdrsserv', 'amdfendrsr', 'atieclxx', 'atiesrxx', 'cncmd', 'amdryzenmaster',
  'igfxem', 'igfxtray', 'igfxcuiservice', 'igfxext', 'intelgraphicssoftware', 'arccontrol',
  'armourycrate', 'acpowernotification', 'ghelper', 'vantage', 'predatorsense', 'nitrosense', 'omencommandcenter',
  'realtek', 'rtkauduservice64', 'nahimicservice', 'dolbydax2api',
  'vgc', 'vgtray', 'easyanticheat', 'easyanticheat_eos', 'beservice', 'battleye',
  'electron', 'node', 'vite', 'code', 'antigravity', 'language_server_windows_x64',
  'powershell', 'pwsh', 'cmd', 'windowsterminal', 'openconsole', 'git', 'python'
]);

// Only throttle genuinely non-game OS background tasks (never throttle Steam/Xbox/Epic helpers used by overlays & sign-in)
const HELPER_THROTTLE_TARGETS = {
  backgroundtaskhost: os.constants?.priority?.PRIORITY_LOW ?? 19,
  searchindexer: os.constants?.priority?.PRIORITY_LOW ?? 19,
  compattelrunner: os.constants?.priority?.PRIORITY_LOW ?? 19,
  msedgeupdate: os.constants?.priority?.PRIORITY_LOW ?? 19,
  googleupdate: os.constants?.priority?.PRIORITY_LOW ?? 19,
  onedrivestandaloneupdater: os.constants?.priority?.PRIORITY_LOW ?? 19,
  adobearm: os.constants?.priority?.PRIORITY_LOW ?? 19,
  jusched: os.constants?.priority?.PRIORITY_LOW ?? 19
};

// Storefront runtimes indexed so we protect whichever store owns the launched game
const STORE_RUNTIME_PROCESSES = {
  steam: ['steam', 'steamservice', 'steamwebhelper', 'gameoverlayui'],
  xbox: ['xboxpcapp', 'xboxapp', 'gamingservices', 'gamingservicesnet', 'xboxid'],
  riot: ['riotclientservices', 'riotclientux', 'riotclientuxrender', 'vgc', 'vgtray'],
  epic: ['epicgameslauncher', 'epicwebhelper', 'eosoverlayrenderer-win64-shipping', 'eosoverlayrenderer-win32-shipping'],
  ubisoft: ['upc', 'ubisoftconnect', 'ubisoftgamelauncher'],
  ea: ['eadesktop', 'ealauncher', 'eabackgroundservice']
};

const BROWSER_EXE_SET = new Set(['chrome', 'msedge', 'brave', 'opera', 'opera_gx', 'firefox', 'vivaldi', 'arc']);

// User-space unused apps & Windows bloat candidates organized cleanly by category
const BOOST_APP_CATALOG = {
  browsers: [
    { exe: 'chrome', label: 'Google Chrome' },
    { exe: 'msedge', label: 'Microsoft Edge' },
    { exe: 'brave', label: 'Brave Browser' },
    { exe: 'opera', label: 'Opera' },
    { exe: 'opera_gx', label: 'Opera GX' },
    { exe: 'firefox', label: 'Mozilla Firefox' },
    { exe: 'vivaldi', label: 'Vivaldi' },
    { exe: 'arc', label: 'Arc Browser' }
  ],
  chatMedia: [
    { exe: 'discord', label: 'Discord' },
    { exe: 'spotify', label: 'Spotify' },
    { exe: 'telegram', label: 'Telegram' },
    { exe: 'whatsapp', label: 'WhatsApp' },
    { exe: 'whatsapp.root', label: 'WhatsApp' },
    { exe: 'chatgpt', label: 'ChatGPT' },
    { exe: 'slack', label: 'Slack' },
    { exe: 'teams', label: 'Microsoft Teams' },
    { exe: 'ms-teams', label: 'Microsoft Teams' },
    { exe: 'zoom', label: 'Zoom' },
    { exe: 'skype', label: 'Skype' }
  ],
  unusedLaunchers: [
    { exe: 'epicgameslauncher', label: 'Epic Games Launcher' },
    { exe: 'epicwebhelper', label: 'Epic Web Helper' },
    { exe: 'upc', label: 'Ubisoft Connect' },
    { exe: 'ubisoftconnect', label: 'Ubisoft Connect' },
    { exe: 'eadesktop', label: 'EA App' },
    { exe: 'ealauncher', label: 'EA Launcher' },
    { exe: 'eabackgroundservice', label: 'EA Background Service' },
    { exe: 'gog_galaxy', label: 'GOG Galaxy' },
    { exe: 'galaxyclient', label: 'GOG Galaxy Client' },
    { exe: 'battlenet', label: 'Battle.net' },
    { exe: 'riotclientservices', label: 'Riot Client' },
    { exe: 'riotclientux', label: 'Riot Client UX' }
  ],
  windowsApps: [
    { exe: 'widgets', label: 'Windows Widgets' },
    { exe: 'widgetservice', label: 'Windows Widget Service' },
    { exe: 'onedrive', label: 'Microsoft OneDrive' },
    { exe: 'phoneexperiencehost', label: 'Phone Link' },
    { exe: 'yourphone', label: 'Phone Link' },
    { exe: 'copilot', label: 'Microsoft Copilot' },
    { exe: 'clipchamp', label: 'Clipchamp' },
    { exe: 'microsoft.photos', label: 'Microsoft Photos' },
    { exe: 'video.ui', label: 'Media Player' },
    { exe: 'calculatorapp', label: 'Calculator' },
    { exe: 'cortana', label: 'Cortana' },
    { exe: 'skypeapp', label: 'Windows Skype' },
    { exe: 'gamebarpresencewriter', label: 'Xbox Game Bar Presence Writer' },
    { exe: 'acrotray', label: 'Adobe Acrobat Tray' },
    { exe: 'ccxprocess', label: 'Adobe Creative Cloud Helper' },
    { exe: 'creative cloud', label: 'Adobe Creative Cloud' },
    { exe: 'qbittorrent', label: 'qBittorrent' },
    { exe: 'utorrent', label: 'uTorrent' },
    { exe: 'idm', label: 'Internet Download Manager' },
    { exe: 'wallpaper32', label: 'Wallpaper Engine (32-bit)' },
    { exe: 'wallpaper64', label: 'Wallpaper Engine (64-bit)' },
    { exe: 'lively', label: 'Lively Wallpaper' }
  ]
};

// Bloat/background helpers that should never be auto-restarted on game exit
const NON_RESTORABLE_HELPERS = new Set([
  'widgets', 'widgetservice', 'phoneexperiencehost', 'yourphone', 'copilot',
  'cortana', 'gamebarpresencewriter', 'epicwebhelper', 'riotclientux',
  'eabackgroundservice', 'ccxprocess', 'acrotray', 'calculatorapp',
  'microsoft.photos', 'video.ui', 'skypeapp', 'clipchamp'
]);

function parseTasklistCsvPids(csvText, exeNameSet) {
  const pids = [];
  if (!csvText || !exeNameSet || exeNameSet.size === 0) return pids;
  for (const line of String(csvText).split(/\r?\n/)) {
    if (!line) continue;
    const cols = line.split('","');
    if (cols.length < 2) continue;
    const img = cols[0].replace(/^"/, '').trim().toLowerCase().replace(/\.exe$/i, '');
    if (!exeNameSet.has(img)) continue;
    const pid = Number(cols[1].replace(/"/g, '').trim());
    if (Number.isFinite(pid) && pid > 0) pids.push({ pid, name: img });
  }
  return pids;
}

/**
 * Creates the cross-PC Windows Game Boost manager instance without heavy runtime
 * C# compilation or working-set page-faulting so frame pacing stays smooth.
 */
function createGameBoostManager(getUserDataDir) {
  let activeBoostState = {
    active: false,
    startedAt: 0,
    gameTitle: '',
    previousPowerSchemeGuid: '',
    appliedPowerSchemeGuid: '',
    powerSchemeName: '',
    previousCoreParkingAc: null,
    coreParkingDisabled: false,
    previousCoreParking1Ac: null,
    coreParking1Disabled: false,
    previousAutoGameMode: undefined,
    gameModeForced: false,
    previousOverlayGuid: '',
    overlaySwitched: false,
    previousToastSetting: undefined,
    toastsSuppressed: false,
    previousPerfBoostMode: null,
    perfBoostModeSet: false,
    previousPerfBoostPolicy: null,
    perfBoostPolicySet: false,
    previousPerfEpp: null,
    perfEppSet: false,
    previousSysCoolPol: null,
    sysCoolPolSet: false,
    gpuPreferenceTweaks: [],
    gameDvrTweaks: [],
    gameModeExtraTweaks: [],
    mmcssTweaks: [],
    kernelSchedulingTweaks: [],
    networkLatencyTweaks: [],
    fsoExes: [],
    ramTrimmed: false,
    trimmedMb: 0,
    closedApps: [],
    freedMb: 0,
    prioritizedPids: [],
    highPriorityPids: [],
    ioPrioritizedPids: [],
    affinityPids: [],
    affinityOptIn: '',
    affinityMask: '',
    highPriorityOptIn: false,
    timerResolutionPid: 0,
    nvidiaPowerLimitApplied: false,
    previousNvidiaPowerLimit: null,
    throttledHelperPids: [],
    gpuConfiguredExes: [],
    hardwareProfile: null,
    hardwarePlan: null
  };

  let inFlightEnablePromise = null;
  let cachedHardwareProfile = null;
  let cachedPowerSchemes = null;
  let powerSchemesCachedAt = 0;
  let timerResolutionProc = null;
  const knownGpuConfiguredExes = new Set();
  const gamePriorityExtraPids = new Set();
  const pendingFsoEntries = [];
  const pendingGpuPreferenceEntries = [];
  let mmcssWriteDenied = false;
  let systemTweaksWriteDenied = false;
  let networkTweaksWriteDenied = false;

  function getJournalPath() {
    return path.join(getUserDataDir(), 'game_boost_journal.json');
  }

  function writeJournal(state) {
    try {
      const p = getJournalPath();
      const dir = path.dirname(p);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(p, JSON.stringify(state, null, 2), 'utf8');
    } catch (e) {}
  }

  function clearJournal() {
    try {
      const p = getJournalPath();
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (e) {}
  }

  function inferGameStore(gameInfo = {}) {
    const store = String(gameInfo.store || '').toLowerCase();
    if (store) return store;
    const uri = String(gameInfo.launchUri || gameInfo.uri || '').toLowerCase();
    if (uri.startsWith('steam://') || /^\d+$/.test(String(gameInfo.appId || ''))) return 'steam';
    if (uri.startsWith('msxbox://') || uri.startsWith('xbox://') || String(gameInfo.id || '').startsWith('xbox_')) return 'xbox';
    if (uri.includes('epicgames') || String(gameInfo.id || '').startsWith('epic_')) return 'epic';
    if (uri.startsWith('uplay://') || String(gameInfo.id || '').startsWith('ubisoft_')) return 'ubisoft';
    if (String(gameInfo.id || '') === 'pc_valorant' || String(gameInfo.execPath || '').toLowerCase().includes('riot')) return 'riot';
    return '';
  }

  function collectActiveGameInfo(options = {}) {
    const activeStore = inferGameStore(options.gameInfo || options);
    const activeGameExes = new Set();
    const candidateExePaths = new Set();

    const addPath = (rawPath) => {
      if (!rawPath || typeof rawPath !== 'string') return;
      const clean = rawPath.trim();
      if (!clean || !clean.toLowerCase().endsWith('.exe')) return;
      activeGameExes.add(path.basename(clean).toLowerCase().replace(/\.exe$/i, ''));
      try {
        if (fs.existsSync(clean)) candidateExePaths.add(path.normalize(clean));
      } catch (e) {}
    };

    addPath(options.gameInfo?.execPath);
    if (Array.isArray(options.gameInfo?.candidateExePaths)) {
      options.gameInfo.candidateExePaths.forEach(addPath);
    }
    if (Array.isArray(options.candidateExePaths)) {
      options.candidateExePaths.forEach(addPath);
    }
    if (Array.isArray(options.targetExes)) {
      options.targetExes.forEach(e => {
        activeGameExes.add(String(e || '').toLowerCase().replace(/\.exe$/i, ''));
      });
    }

    return {
      activeStore,
      activeGameExes,
      candidateExePaths: [...candidateExePaths]
    };
  }

  function buildTargetCloseList(options = {}) {
    const closeBrowsers = options.boostCloseBrowsers !== false;
    const closeChatMedia = options.boostCloseChatMedia !== false;
    const closeUnusedLaunchers = options.boostCloseUnusedLaunchers !== false;
    const closeWindowsApps = options.boostCloseWindowsApps !== false;
    const protectActiveMedia = options.boostProtectActiveMedia !== false;
    const userExcluded = new Set(
      (Array.isArray(options.boostExcludedApps) ? options.boostExcludedApps : [])
        .map(s => String(s || '').toLowerCase().replace(/\.exe$/i, ''))
    );

    const { activeStore, activeGameExes } = collectActiveGameInfo(options);
    const activeStoreProtected = new Set(STORE_RUNTIME_PROCESSES[activeStore] || []);
    const mediaProtected = new Set(
      protectActiveMedia ? ['spotify', 'discord', 'discordptb', 'discordcanary', 'applemusic', 'vlc'] : []
    );
    const candidates = [];
    const seenExe = new Set();

    const addGroup = (groupKey, items) => {
      for (const item of items) {
        const exe = item.exe.toLowerCase();
        if (seenExe.has(exe)) continue;
        if (PROTECTED_PROCESSES.has(exe)) continue;
        if (activeStoreProtected.has(exe)) continue;
        if (activeGameExes.has(exe)) continue;
        if (mediaProtected.has(exe)) continue;
        if (userExcluded.has(exe)) continue;
        seenExe.add(exe);
        candidates.push({ ...item, exe, category: groupKey });
      }
    };

    if (closeBrowsers) addGroup('browsers', BOOST_APP_CATALOG.browsers);
    if (closeChatMedia) addGroup('chatMedia', BOOST_APP_CATALOG.chatMedia);
    if (closeUnusedLaunchers) addGroup('unusedLaunchers', BOOST_APP_CATALOG.unusedLaunchers);
    if (closeWindowsApps) addGroup('windowsApps', BOOST_APP_CATALOG.windowsApps);

    return candidates;
  }

  async function detectHardwareProfile(forceRefresh = false) {
    if (cachedHardwareProfile && !forceRefresh) return cachedHardwareProfile;
    const cpus = os.cpus() || [];
    const cpuModel = String(cpus[0]?.model || 'Unknown CPU').trim();
    const cpuLow = cpuModel.toLowerCase();
    const cpuVendor = (cpuLow.includes('amd') || cpuLow.includes('ryzen'))
      ? 'amd'
      : (cpuLow.includes('intel') ? 'intel' : 'other');

    const gpuAdapters = [];
    const gpuVendors = new Set();
    if (process.platform === 'win32') {
      try {
        const { stdout } = await execFileAsync(
          'reg.exe',
          ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}', '/s', '/v', 'DriverDesc'],
          { windowsHide: true, timeout: 2500 }
        );
        for (const line of String(stdout || '').split(/\r?\n/)) {
          const m = line.match(/DriverDesc\s+REG_SZ\s+(.+)/i);
          if (!m) continue;
          const desc = m[1].trim();
          const dLow = desc.toLowerCase();
          if (dLow.includes('virtual') || dLow.includes('basic display')) continue;
          gpuAdapters.push(desc);
          if (dLow.includes('nvidia') || dLow.includes('geforce') || dLow.includes('rtx') || dLow.includes('gtx')) gpuVendors.add('nvidia');
          if (dLow.includes('amd') || dLow.includes('radeon')) gpuVendors.add('amd');
          if (dLow.includes('intel')) gpuVendors.add('intel');
        }
      } catch (e) {}
    }

    const isRyzen = cpuVendor === 'amd' && /ryzen|threadripper|epyc/i.test(cpuModel);
    const isRyzenX3D = isRyzen && /x3d|3d\s*v-?cache/i.test(cpuModel);
    const isIntelHybrid = cpuVendor === 'intel' && (/core.*ultra|i[3579]-1[2-9]\d{2}|1[2-9]th gen/i.test(cpuModel) || cpus.length >= 12);
    const hasNvidia = gpuVendors.has('nvidia');
    const hasAmdGpu = gpuVendors.has('amd');
    const hasIntelGpu = gpuVendors.has('intel');
    const discreteGpuVendor = hasNvidia ? 'nvidia' : (hasAmdGpu ? 'amd' : (hasIntelGpu ? 'intel' : 'other'));
    const isHybridGpu = gpuAdapters.length >= 2 || (hasIntelGpu && (hasNvidia || hasAmdGpu)) || (hasAmdGpu && hasNvidia);
    const hasDiscreteGpu = /nvidia|geforce|rtx|gtx|radeon\s+(?:rx|pro)|arc\s*[ab]\d|arc\(tm\)/i.test(gpuAdapters.join(' '));
    const primaryGpuAdapter = gpuAdapters.find(a => /nvidia|geforce|rtx|gtx|radeon\s+(?:rx|pro)|arc\s*[ab]\d|arc\(tm\)/i.test(a))
      || gpuAdapters[0]
      || '';

    cachedHardwareProfile = {
      cpuVendor,
      cpuModel,
      logicalCores: cpus.length || 0,
      isRyzen,
      isRyzenX3D,
      isIntelHybrid,
      gpuVendors: [...gpuVendors],
      gpuAdapters,
      discreteGpuVendor,
      isHybridGpu,
      hasDiscreteGpu,
      primaryGpuAdapter
    };
    return cachedHardwareProfile;
  }

  async function listPowerSchemes(useCache = false) {
    if (useCache && cachedPowerSchemes && Date.now() - powerSchemesCachedAt < 15000) {
      return cachedPowerSchemes;
    }
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/list'], { windowsHide: true, timeout: 3000 });
      const schemes = [];
      const lineRegex = /Power Scheme GUID:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*\(([^)]+)\)\s*(\*)?/ig;
      let match;
      while ((match = lineRegex.exec(stdout)) !== null) {
        schemes.push({
          guid: match[1].toLowerCase(),
          name: match[2].trim(),
          isActive: Boolean(match[3])
        });
      }
      cachedPowerSchemes = schemes;
      powerSchemesCachedAt = Date.now();
      return schemes;
    } catch (e) {
      return cachedPowerSchemes || [];
    }
  }

  async function warmupSystemProfile() {
    if (process.platform !== 'win32') return null;
    const [hw, schemes] = await Promise.all([
      detectHardwareProfile(false),
      listPowerSchemes(false)
    ]);
    return { hardwareProfile: hw, schemeCount: schemes.length };
  }

  async function getActivePowerSchemeInfo() {
    const schemes = await listPowerSchemes(true);
    const active = schemes.find(s => s.isActive);
    if (active) return active;
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/getactivescheme'], { windowsHide: true, timeout: 3000 });
      const m = stdout.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*\(([^)]+)\)?/i);
      if (m) return { guid: m[1].toLowerCase(), name: (m[2] || '').trim(), isActive: true };
    } catch (e) {}
    return { guid: '', name: '', isActive: true };
  }

  async function setPowerSchemeGuid(guid) {
    if (!guid || !/^[0-9a-f-]{36}$/i.test(guid)) return false;
    try {
      await execFileAsync('powercfg.exe', ['/setactive', guid], { windowsHide: true, timeout: 3000 });
      cachedPowerSchemes = null;
      return true;
    } catch (e) {
      return false;
    }
  }

  function pickBestBoostScheme(schemes, hwProfile = null) {
    if (!Array.isArray(schemes) || schemes.length === 0) return null;
    const isAmdCpu = hwProfile?.cpuVendor === 'amd';
    return (
      schemes.find(s => s.guid === POWER_SCHEME_ULTIMATE) ||
      schemes.find(s => /\bturbo\b/i.test(s.name)) ||
      (isAmdCpu ? schemes.find(s => /ryzen.*high\s*performance/i.test(s.name)) : null) ||
      schemes.find(s => s.guid === POWER_SCHEME_HIGH_PERFORMANCE) ||
      schemes.find(s => /(high performance|ultimate|bitsum|\bperformance\b)/i.test(s.name) && !/(balanced|silent|saver)/i.test(s.name)) ||
      (isAmdCpu ? schemes.find(s => /ryzen.*balanced/i.test(s.name)) : null) ||
      null
    );
  }

const CPMINCORES1_GUID = '0cc5b647-c1df-4637-891a-dec35c318584';
const BEST_PERFORMANCE_OVERLAY_GUID = 'ded574b5-45a0-4f42-8737-46345c09c238';

  async function getCoreParkingAcIndex(guid, settingGuid = CPMINCORES_GUID) {
    if (!guid || !/^[0-9a-f-]{36}$/i.test(guid)) return null;
    try {
      const { stdout } = await execFileAsync('powercfg.exe', ['/query', guid, SUB_PROCESSOR_GUID, settingGuid], {
        windowsHide: true,
        timeout: 3000
      });
      const m = stdout.match(/Current AC Power Setting Index:\s*0x([0-9a-f]+)/i);
      return m ? parseInt(m[1], 16) : null;
    } catch (e) {
      return null;
    }
  }

  async function setCoreParkingAcIndex(guid, percent, settingGuid = CPMINCORES_GUID) {
    if (!guid || !/^[0-9a-f-]{36}$/i.test(guid) || !Number.isFinite(Number(percent))) return false;
    try {
      const pctArg = String(Math.max(0, Math.min(100, Math.round(percent))));
      await execFileAsync('powercfg.exe', ['/setacvalueindex', guid, SUB_PROCESSOR_GUID, settingGuid, pctArg], {
        windowsHide: true,
        timeout: 3000
      });
      await execFileAsync('powercfg.exe', ['/setactive', guid], { windowsHide: true, timeout: 3000 });
      return true;
    } catch (e) {
      return false;
    }
  }

  // Energy Performance Preference: 0 = maximum performance. Only called when the
  // resolved plan confirms the active power plan exposes PERFEPP.
  async function applyPerfEpp(planGuid) {
    const prev = await getCoreParkingAcIndex(planGuid, PERFEPP_GUID);
    if (prev === null || prev === 0) return null;
    return (await setCoreParkingAcIndex(planGuid, 0, PERFEPP_GUID)) ? prev : null;
  }

  // System cooling policy: 1 = active (fan ramps before clocks drop). Laptop-only.
  async function applySysCoolPol(planGuid) {
    const prev = await getCoreParkingAcIndex(planGuid, SYSCOOLPOL_GUID);
    if (prev === null || prev === 1) return null;
    return (await setCoreParkingAcIndex(planGuid, 1, SYSCOOLPOL_GUID)) ? prev : null;
  }

  /**
   * Persistent HAGS toggle (user opt-in). Unlike the per-session tweaks this is
   * not reverted on game exit: HwSchMode only takes effect after a reboot.
   */
  async function setHagsEnabled(enabled) {
    if (process.platform !== 'win32') return { success: false, error: 'Windows only', requiresReboot: false };
    const previous = await queryRegDword(HAGS_REG_KEY, 'HwSchMode');
    const applied = enabled ? 2 : 1;
    const ok = await setRegDword(HAGS_REG_KEY, 'HwSchMode', applied);
    return {
      success: ok,
      previous,
      applied,
      requiresReboot: ok,
      requiresElevation: !ok
    };
  }

  /**
   * Raises the system timer resolution (timeBeginPeriod(1)) from a small helper
   * process for the duration of the boost. Windows timer resolution is global,
   * so the helper does not need to inject into the game process.
   */
  async function startTimerResolutionHelper() {
    if (process.platform !== 'win32' || timerResolutionProc) {
      return timerResolutionProc?.pid || 0;
    }
    try {
      const binDir = path.join(getUserDataDir(), 'bin');
      const nativeExe = await ensureTimerResolutionBinary(binDir);
      if (nativeExe) {
        const proc = child_process.spawn(
          nativeExe,
          [String(process.pid)],
          { windowsHide: true, stdio: 'ignore' }
        );
        proc.on('exit', () => { if (timerResolutionProc === proc) timerResolutionProc = null; });
        proc.on('error', () => { if (timerResolutionProc === proc) timerResolutionProc = null; });
        timerResolutionProc = proc;
        return proc.pid || 0;
      }
    } catch (e) {}
    const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      $src = @'
using System;
using System.Runtime.InteropServices;
public static class MyraaTimerResolution {
  [DllImport("winmm.dll")] public static extern uint timeBeginPeriod(uint period);
  [DllImport("winmm.dll")] public static extern uint timeEndPeriod(uint period);
}
'@
      Add-Type -TypeDefinition $src -ErrorAction SilentlyContinue | Out-Null
      if (-not ('MyraaTimerResolution' -as [type])) { return }
      [MyraaTimerResolution]::timeBeginPeriod(1) | Out-Null
      try { while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 5 } } finally { [MyraaTimerResolution]::timeEndPeriod(1) | Out-Null }
    `;
    try {
      const proc = child_process.spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] }
      );
      proc.on('exit', () => { if (timerResolutionProc === proc) timerResolutionProc = null; });
      proc.on('error', () => { if (timerResolutionProc === proc) timerResolutionProc = null; });
      try { proc.stdin.end(script); } catch (e) {}
      timerResolutionProc = proc;
      return proc.pid || 0;
    } catch (e) {
      return 0;
    }
  }

  function stopTimerResolutionHelper(pid = 0) {
    if (timerResolutionProc) {
      try { timerResolutionProc.kill(); } catch (e) {}
      timerResolutionProc = null;
    }
    const target = Number(pid);
    if (Number.isFinite(target) && target > 0) {
      try {
        child_process.execFile('taskkill.exe', ['/PID', String(target), '/T', '/F'], { windowsHide: true }, () => {});
      } catch (e) {}
    }
  }

  /**
   * Applies a logical-CPU affinity mask to running game PIDs and returns the
   * previous masks so they can be restored when the boost ends.
   */
  async function applyGameProcessAffinity(pids = [], maskHex = '') {
    const cleanMask = String(maskHex || '').replace(/^0x/i, '').replace(/[^0-9a-f]/gi, '');
    if (process.platform !== 'win32' || !cleanMask || !/^[0-9a-f]+$/i.test(cleanMask)) return [];
    const targets = [...new Set(
      (Array.isArray(pids) ? pids : [])
        .map(p => Number(p))
        .filter(p => Number.isFinite(p) && p > 0)
    )];
    if (targets.length === 0) return [];
    const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      $mask = [int64]0x${cleanMask}
      $done = @()
      foreach ($targetPid in @(${targets.join(',')})) {
        try {
          $proc = Get-Process -Id ([int]$targetPid) -ErrorAction Stop
          $prev = [int64]$proc.ProcessorAffinity
          if ($prev -ne $mask) {
            $proc.ProcessorAffinity = [IntPtr]$mask
            $done += [PSCustomObject]@{ pid = [int]$targetPid; prev = ('{0:X}' -f $prev) }
          }
        } catch {}
      }
      if ($done.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($done) -Compress }
    `;
    try {
      const res = await runPowershellJson(script);
      const rows = Array.isArray(res) ? res : (res ? [res] : []);
      return rows
        .map(row => ({ pid: Number(row.pid), prevMask: String(row.prev || '') }))
        .filter(row => Number.isFinite(row.pid) && row.pid > 0);
    } catch (e) {
      return [];
    }
  }

  async function restoreProcessAffinity(entries = []) {
    if (process.platform !== 'win32' || !Array.isArray(entries) || entries.length === 0) return;
    for (const entry of entries) {
      if (!entry || !entry.pid || !entry.prevMask) continue;
      await applyGameProcessAffinity([entry.pid], entry.prevMask).catch(() => {});
    }
  }

  /**
   * Opt-in desktop NVIDIA power-limit raise. The resolved plan blocks this on
   * laptops and on battery, so it only runs on desktop NVIDIA cards on AC.
   */
  async function applyNvidiaPowerLimit() {
    if (process.platform !== 'win32') return null;
    try {
      const { stdout } = await execFileAsync(
        'nvidia-smi.exe',
        ['--query-gpu=power.limit,power.default_limit', '--format=csv,noheader,nounits'],
        { windowsHide: true, timeout: 6000 }
      );
      const first = String(stdout || '').split(/\r?\n/).map(l => l.trim()).find(Boolean);
      if (!first) return null;
      const [current, target] = first.split(',').map(v => Number(v.trim()));
      if (!Number.isFinite(current) || !Number.isFinite(target)) return null;
      if (target <= current + 0.5) return { applied: false, previous: current };
      await execFileAsync('nvidia-smi.exe', ['-pl', String(Math.round(target))], {
        windowsHide: true,
        timeout: 10000
      });
      return { applied: true, previous: current, appliedLimit: target };
    } catch (e) {
      return null;
    }
  }

  async function restoreNvidiaPowerLimit(previousLimit) {
    const watts = Number(previousLimit);
    if (process.platform !== 'win32' || !Number.isFinite(watts) || watts <= 0) return false;
    try {
      await execFileAsync('nvidia-smi.exe', ['-pl', String(Math.round(watts))], {
        windowsHide: true,
        timeout: 10000
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function switchPowerOverlayScheme(targetGuid) {
    if (process.platform !== 'win32' || !targetGuid || !/^[0-9a-f-]{36}$/i.test(targetGuid)) {
      return { switched: false, previousGuid: '' };
    }
    try {
      const script = `
        $sig = '[DllImport("powrprof.dll")] public static extern uint PowerGetActualOverlayScheme(out Guid g); [DllImport("powrprof.dll")] public static extern uint PowerSetActiveOverlayScheme(Guid g);'
        $t = Add-Type -MemberDefinition $sig -Name 'PowrOverlayHelper' -Namespace 'Win32' -PassThru -ErrorAction SilentlyContinue
        if (-not $t) { $t = [Win32.PowrOverlayHelper] }
        $prev = [Guid]::Empty
        $rc1 = $t::PowerGetActualOverlayScheme([ref]$prev)
        $target = [Guid]::Parse('${targetGuid}')
        $rc2 = 1
        if ($rc1 -eq 0 -and $prev -ne $target) {
          $rc2 = $t::PowerSetActiveOverlayScheme($target)
        }
        [PSCustomObject]@{ rcGet = $rc1; prev = $prev.ToString(); rcSet = $rc2 } | ConvertTo-Json -Compress
      `;
      const res = await runPowershellJson(script);
      if (res && res.rcGet === 0 && res.prev && res.rcSet === 0 && res.prev.toLowerCase() !== targetGuid.toLowerCase()) {
        return { switched: true, previousGuid: res.prev.toLowerCase() };
      }
      return { switched: false, previousGuid: res?.prev ? String(res.prev).toLowerCase() : '' };
    } catch (e) {
      return { switched: false, previousGuid: '' };
    }
  }

  async function queryRegDword(keyPath, valueName) {
    try {
      const { stdout } = await execFileAsync('reg.exe', ['query', keyPath, '/v', valueName], { windowsHide: true, timeout: 2000 });
      const m = stdout.match(/REG_DWORD\s+0x([0-9a-f]+)/i);
      return m ? parseInt(m[1], 16) : null;
    } catch (e) {
      return null;
    }
  }

  async function setRegDword(keyPath, valueName, value) {
    try {
      await execFileAsync('reg.exe', ['add', keyPath, '/v', valueName, '/t', 'REG_DWORD', '/d', String(Number(value)), '/f'], {
        windowsHide: true,
        timeout: 2500
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function deleteRegValue(keyPath, valueName) {
    try {
      await execFileAsync('reg.exe', ['delete', keyPath, '/v', valueName, '/f'], { windowsHide: true, timeout: 2500 });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function queryRegString(keyPath, valueName) {
    try {
      const { stdout } = await execFileAsync('reg.exe', ['query', keyPath, '/v', valueName], { windowsHide: true, timeout: 2000 });
      const m = stdout.match(/REG_(?:EXPAND_)?SZ\s+(.*)/i);
      return m ? { found: true, value: m[1].trim() } : { found: false, value: '' };
    } catch (e) {
      return { found: false, value: '' };
    }
  }

  async function setRegString(keyPath, valueName, value) {
    try {
      await execFileAsync('reg.exe', ['add', keyPath, '/v', valueName, '/t', 'REG_SZ', '/d', String(value), '/f'], {
        windowsHide: true,
        timeout: 2500
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  async function restoreRegValue(entry) {
    if (!entry || !entry.key || !entry.name) return false;
    if (entry.prev === null || entry.prev === undefined) {
      return deleteRegValue(entry.key, entry.name);
    }
    return entry.type === 'string'
      ? setRegString(entry.key, entry.name, entry.prev)
      : setRegDword(entry.key, entry.name, entry.prev);
  }

  async function restoreRegistryTweaks(entries = []) {
    for (const entry of entries) {
      await restoreRegValue(entry).catch(() => {});
    }
  }

  async function getGraphicsHealthStatus(activeSchemeOverride = null) {
    const hw = await detectHardwareProfile(false);
    if (process.platform !== 'win32') {
      return {
        hagsState: 'unknown',
        hagsEnabled: false,
        gameModeEnabled: true,
        powerPlanName: '',
        hardwareProfile: hw,
        freeRamMb: Math.round(os.freemem() / 1048576),
        totalRamMb: Math.round(os.totalmem() / 1048576)
      };
    }

    const [hwSchVal, gameModeVal, schemeInfo] = await Promise.all([
      queryRegDword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode'),
      queryRegDword('HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode'),
      activeSchemeOverride ? Promise.resolve(activeSchemeOverride) : getActivePowerSchemeInfo()
    ]);

    const hagsState = hwSchVal === 2 ? 'enabled' : (hwSchVal === 1 ? 'disabled' : 'default');
    return {
      hagsState,
      hagsEnabled: hwSchVal === 2,
      gameModeEnabled: gameModeVal !== 0,
      powerPlanName: schemeInfo?.name || '',
      powerSchemeGuid: schemeInfo?.guid || '',
      hardwareProfile: hw,
      freeRamMb: Math.round(os.freemem() / 1048576),
      totalRamMb: Math.round(os.totalmem() / 1048576)
    };
  }

  async function runPowershellJson(script) {
    const fullScript = `$ProgressPreference = 'SilentlyContinue'\n${script}`;
    const stdout = await new Promise((resolve, reject) => {
      const proc = child_process.spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', '-'],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
      );
      let out = '';
      let err = '';
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { proc.kill(); } catch {}
        reject(new Error('PowerShell command timed out'));
      }, 8000);

      proc.stdout.on('data', (chunk) => {
        if (out.length < 1024 * 1024) out += chunk.toString('utf8');
      });
      proc.stderr.on('data', (chunk) => {
        if (err.length < 64 * 1024) err += chunk.toString('utf8');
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
        if (code !== 0 && !out.trim()) {
          reject(new Error(err.trim() || `PowerShell exited with code ${code}`));
        } else {
          resolve(out);
        }
      });
      proc.stdin.end(fullScript);
    });
    const trimmed = String(stdout || '').trim();
    if (!trimmed) return null;
    try {
      return JSON.parse(trimmed);
    } catch (e) {
      const idxObj = trimmed.lastIndexOf('{');
      const idxArr = trimmed.lastIndexOf('[');
      const start = Math.max(idxObj, idxArr);
      if (start >= 0) {
        return JSON.parse(trimmed.slice(start));
      }
      throw e;
    }
  }

  async function restoreToastNotifications(previousToastSetting) {
    const toastKey = 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings';
    if (previousToastSetting === null) {
      await deleteRegValue(toastKey, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED');
      return true;
    }
    if (previousToastSetting === 0 || previousToastSetting === 1) {
      return setRegDword(toastKey, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED', previousToastSetting);
    }
    return false;
  }

  async function restoreAutoGameMode(previousAutoGameMode) {
    const gameBarKey = 'HKCU\\Software\\Microsoft\\GameBar';
    if (previousAutoGameMode === null) {
      await deleteRegValue(gameBarKey, 'AllowAutoGameMode');
      return true;
    }
    if (previousAutoGameMode === 0 || previousAutoGameMode === 1) {
      return setRegDword(gameBarKey, 'AllowAutoGameMode', previousAutoGameMode);
    }
    return false;
  }

  async function restoreSystemAntiStutterState(state = {}) {
    let restoredPower = false;
    const prevGuid = state.previousPowerSchemeGuid || '';
    const appliedGuid = state.appliedPowerSchemeGuid || '';

    if (state.coreParkingDisabled && state.previousCoreParkingAc !== null && Number.isFinite(state.previousCoreParkingAc)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousCoreParkingAc, CPMINCORES_GUID).catch(() => {});
      }
    }

    if (state.coreParking1Disabled && state.previousCoreParking1Ac !== null && Number.isFinite(state.previousCoreParking1Ac)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousCoreParking1Ac, CPMINCORES1_GUID).catch(() => {});
      }
    }

    if (state.overlaySwitched && state.previousOverlayGuid) {
      await switchPowerOverlayScheme(state.previousOverlayGuid).catch(() => {});
    }

    if (state.perfBoostModeSet && state.previousPerfBoostMode !== null && Number.isFinite(state.previousPerfBoostMode)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousPerfBoostMode, PERFBOOSTMODE_GUID).catch(() => {});
      }
    }

    if (state.perfBoostPolicySet && state.previousPerfBoostPolicy !== null && Number.isFinite(state.previousPerfBoostPolicy)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousPerfBoostPolicy, PERFBOOSTPOL_GUID).catch(() => {});
      }
    }

    if (state.perfEppSet && state.previousPerfEpp !== null && Number.isFinite(state.previousPerfEpp)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousPerfEpp, PERFEPP_GUID).catch(() => {});
      }
    }

    if (state.sysCoolPolSet && state.previousSysCoolPol !== null && Number.isFinite(state.previousSysCoolPol)) {
      const targetPlan = appliedGuid || prevGuid;
      if (targetPlan) {
        await setCoreParkingAcIndex(targetPlan, state.previousSysCoolPol, SYSCOOLPOL_GUID).catch(() => {});
      }
    }

    if (prevGuid && prevGuid !== appliedGuid) {
      restoredPower = await setPowerSchemeGuid(prevGuid);
    }

    if (state.gameModeForced) {
      await restoreAutoGameMode(state.previousAutoGameMode).catch(() => {});
    }

    if (state.toastsSuppressed) {
      await restoreToastNotifications(state.previousToastSetting).catch(() => {});
    }

    await restoreRegistryTweaks(state.gameDvrTweaks);
    await restoreRegistryTweaks(state.gameModeExtraTweaks);
    await restoreRegistryTweaks(state.mmcssTweaks);
    await restoreRegistryTweaks(state.kernelSchedulingTweaks);
    await restoreRegistryTweaks(state.networkLatencyTweaks);
    await restoreRegistryTweaks(state.fsoExes);
    await restoreRegistryTweaks(state.gpuPreferenceTweaks);

    stopTimerResolutionHelper(state.timerResolutionPid);
    await restoreProcessAffinity(state.affinityPids);
    if (state.nvidiaPowerLimitApplied) {
      await restoreNvidiaPowerLimit(state.previousNvidiaPowerLimit).catch(() => {});
    }

    const normalVal = os.constants?.priority?.PRIORITY_NORMAL ?? 0;
    for (const p of state.prioritizedPids || []) {
      try { os.setPriority(p, normalVal); } catch (e) {}
    }
    for (const p of state.highPriorityPids || []) {
      try { os.setPriority(p, normalVal); } catch (e) {}
    }

    for (const entry of state.throttledHelperPids || []) {
      if (!entry || !entry.pid) continue;
      try {
        os.setPriority(entry.pid, Number.isFinite(entry.prev) ? entry.prev : normalVal);
      } catch (e) {}
    }

    return restoredPower;
  }

  async function getRunningBoostCandidates(options = {}) {
    const hw = await detectHardwareProfile(false);
    if (process.platform !== 'win32') {
      return {
        candidates: [],
        totalRamMb: 0,
        powerSchemeGuid: '',
        powerSchemeName: '',
        active: activeBoostState.active,
        hardwareProfile: hw,
        graphicsHealth: await getGraphicsHealthStatus()
      };
    }

    const targetList = buildTargetCloseList(options);
    const targetMap = new Map(targetList.map(t => [t.exe, t]));
    const names = [...targetMap.keys()];
    const schemes = await listPowerSchemes(true);
    const schemeInfo = schemes.find(s => s.isActive) || await getActivePowerSchemeInfo();

    if (names.length === 0) {
      const graphicsHealth = await getGraphicsHealthStatus(schemeInfo);
      return {
        candidates: [],
        totalRamMb: 0,
        powerSchemeGuid: schemeInfo.guid,
        powerSchemeName: schemeInfo.name,
        active: activeBoostState.active,
        closedApps: activeBoostState.closedApps,
        freedMb: activeBoostState.freedMb,
        hardwareProfile: hw,
        graphicsHealth
      };
    }

    const psNames = names.map(n => `'${n.replace(/'/g, "''")}'`).join(',');
    const psScript = `
      $ErrorActionPreference = 'SilentlyContinue'
      $targets = @(${psNames})
      $sess = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
      $procs = Get-Process | Where-Object { $_.SessionId -eq $sess -and $targets -contains $_.ProcessName.ToLower() }
      $grouped = $procs | Group-Object { $_.ProcessName.ToLower() } | ForEach-Object {
        $mem = [math]::Round((($_.Group | Measure-Object WorkingSet64 -Sum).Sum) / 1MB, 1)
        $first = $_.Group | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if (-not $first) { $first = $_.Group | Select-Object -First 1 }
        $exePath = ''
        try { $exePath = $first.MainModule.FileName } catch {}
        [PSCustomObject]@{
          exe = $_.Name
          count = $_.Count
          ramMb = $mem
          exePath = $exePath
        }
      }
      if (-not $grouped) { '[]' } else { ConvertTo-Json -InputObject @($grouped) -Compress }
    `;

    try {
      const [rows, graphicsHealth] = await Promise.all([
        runPowershellJson(psScript).catch(() => []),
        getGraphicsHealthStatus(schemeInfo)
      ]);
      const items = (Array.isArray(rows) ? rows : []).map(r => {
        const meta = targetMap.get(String(r.exe || '').toLowerCase()) || {};
        return {
          exe: String(r.exe || '').toLowerCase(),
          label: meta.label || r.exe,
          category: meta.category || 'other',
          count: Number(r.count || 1),
          ramMb: Number(r.ramMb || 0),
          exePath: r.exePath || ''
        };
      }).sort((a, b) => b.ramMb - a.ramMb);

      const totalRamMb = Math.round(items.reduce((acc, it) => acc + it.ramMb, 0) * 10) / 10;
      return {
        candidates: items,
        totalRamMb,
        powerSchemeGuid: schemeInfo.guid,
        powerSchemeName: schemeInfo.name,
        active: activeBoostState.active,
        closedApps: activeBoostState.closedApps,
        freedMb: activeBoostState.freedMb,
        hardwareProfile: hw,
        graphicsHealth
      };
    } catch (e) {
      return {
        candidates: [],
        totalRamMb: 0,
        powerSchemeGuid: schemeInfo.guid,
        powerSchemeName: schemeInfo.name,
        active: activeBoostState.active,
        hardwareProfile: hw,
        graphicsHealth: await getGraphicsHealthStatus(schemeInfo)
      };
    }
  }

  /**
   * Registers game executables under Windows DirectX High Performance GPU preference (GpuPreference=2;),
   * assigning discrete NVIDIA / AMD Radeon / Intel Arc GPU over integrated graphics.
   */
  async function applyHighPerfGpuPreferences(exePaths = [], options = {}) {
    if (process.platform !== 'win32' || !Array.isArray(exePaths) || exePaths.length === 0) return [];
    const validPaths = [...new Set(
      exePaths
        .map(p => String(p || '').trim())
        .filter(p => p && p.toLowerCase().endsWith('.exe') && !knownGpuConfiguredExes.has(path.normalize(p)) && fs.existsSync(p))
        .map(p => path.normalize(p))
    )];
    if (validPaths.length === 0) return [];

    const regPath = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
    const configured = [];
    const journaled = [];
    for (const fullExe of validPaths) {
      try {
        const existing = await queryRegString(regPath, fullExe);
        const tokens = (existing.found ? existing.value : '')
          .split(';')
          .map(t => t.trim())
          .filter(Boolean);
        const hasPreferredGpu = tokens.some(t => /^GpuPreference=2$/i.test(t));
        const hasSwapEffect = tokens.some(t => /^SwapEffectUpgradeEnable=1$/i.test(t));
        const needGpuPreference = !hasPreferredGpu;
        const needSwapEffect = options.includeSwapEffect === true && !hasSwapEffect;
        if (!needGpuPreference && !needSwapEffect) {
          knownGpuConfiguredExes.add(fullExe);
          continue;
        }
        // Keep unrelated per-exe DirectX tokens and only replace the ones we own.
        const preserved = tokens.filter(t => {
          if (/^GpuPreference=/i.test(t)) return false;
          if (needSwapEffect && /^SwapEffectUpgradeEnable=/i.test(t)) return false;
          return true;
        });
        if (options.includeSwapEffect === true) preserved.push('SwapEffectUpgradeEnable=1');
        const nextValue = ['GpuPreference=2', ...preserved].join(';') + ';';
        await execFileAsync(
          'reg.exe',
          ['add', regPath, '/v', fullExe, '/t', 'REG_SZ', '/d', nextValue, '/f'],
          { windowsHide: true, timeout: 2000 }
        );
        knownGpuConfiguredExes.add(fullExe);
        configured.push(fullExe);
        journaled.push({
          key: regPath,
          name: fullExe,
          type: 'string',
          value: nextValue,
          prev: existing.found ? existing.value : null
        });
      } catch (e) {}
    }
    if (journaled.length > 0) {
      for (const entry of journaled) {
        if (!pendingGpuPreferenceEntries.some(p => String(p.name).toLowerCase() === String(entry.name).toLowerCase())) {
          pendingGpuPreferenceEntries.push(entry);
        }
      }
      if (options.journal !== false && activeBoostState.active) {
        activeBoostState.gpuPreferenceTweaks = [...(activeBoostState.gpuPreferenceTweaks || []), ...journaled];
        writeJournal(activeBoostState);
      }
    }
    return configured;
  }

  /**
   * Disables Windows Game DVR / background capture while a game is running and
   * journals the previous values so `disableGameBoost` can restore them.
   */
  async function applyGameDvrOff() {
    if (process.platform !== 'win32') return [];
    const applied = [];
    for (const tweak of GAME_DVR_TWEAKS) {
      const prev = await queryRegDword(tweak.key, tweak.name);
      if (prev === tweak.value) continue;
      if (await setRegDword(tweak.key, tweak.name, tweak.value)) {
        applied.push({ key: tweak.key, name: tweak.name, type: 'dword', value: tweak.value, prev });
      }
    }
    return applied;
  }

  /**
   * Forces the Windows Game Mode auto-activation toggle on for the launched title.
   */
  async function applyGameModeExtras() {
    if (process.platform !== 'win32') return [];
    const applied = [];
    for (const tweak of GAME_MODE_EXTRA_TWEAKS) {
      const prev = await queryRegDword(tweak.key, tweak.name);
      if (prev === tweak.value) continue;
      if (await setRegDword(tweak.key, tweak.name, tweak.value)) {
        applied.push({ key: tweak.key, name: tweak.name, type: 'dword', value: tweak.value, prev });
      }
    }
    return applied;
  }

  /**
   * Applies the reversible MMCSS "Games" task profile and removes network throttling.
   * HKLM writes simply fail (and are skipped) when MYRAA is not elevated.
   */
  async function applyMmcssTweaks() {
    if (process.platform !== 'win32' || mmcssWriteDenied) return [];
    const applied = [];
    for (const tweak of MMCSS_TWEAKS) {
      let prev = null;
      if (tweak.type === 'string') {
        const existing = await queryRegString(tweak.key, tweak.name);
        prev = existing.found ? existing.value : null;
        if (prev !== null && prev.toLowerCase() === String(tweak.value).toLowerCase()) continue;
      } else {
        prev = await queryRegDword(tweak.key, tweak.name);
        if (prev === tweak.value) continue;
      }
      const ok = tweak.type === 'string'
        ? await setRegString(tweak.key, tweak.name, tweak.value)
        : await setRegDword(tweak.key, tweak.name, tweak.value);
      if (ok) {
        applied.push({ key: tweak.key, name: tweak.name, type: tweak.type, value: tweak.value, prev });
      } else {
        // HKLM writes need elevation; don't retry every launch on a non-elevated app.
        mmcssWriteDenied = true;
        break;
      }
    }
    return applied;
  }

  /**
   * Applies reversible system scheduler / power-throttling values. HKLM writes
   * require elevation; a standard-user MYRAA skips them cleanly (and remembers
   * the denial so subsequent launches don't retry).
   */
  async function applyKernelSchedulingTweaks() {
    if (process.platform !== 'win32' || systemTweaksWriteDenied) return [];
    const applied = [];
    for (const tweak of KERNEL_SCHEDULING_TWEAKS) {
      const prev = await queryRegDword(tweak.key, tweak.name);
      if (prev === tweak.value) continue;
      const ok = await setRegDword(tweak.key, tweak.name, tweak.value);
      if (ok) {
        applied.push({ key: tweak.key, name: tweak.name, type: 'dword', value: tweak.value, prev });
      } else {
        systemTweaksWriteDenied = true;
        break;
      }
    }
    return applied;
  }

  /**
   * Disables Nagle-style packet coalescing on every active IPv4 adapter while the
   * boost is active. Each value is journaled and restored on exit. Best-effort:
   * HKLM writes are skipped when MYRAA is not elevated.
   */
  async function applyNetworkLatencyTweaks() {
    if (process.platform !== 'win32' || networkTweaksWriteDenied) return [];
    let interfaceKeys = [];
    try {
      const { stdout } = await execFileAsync('reg.exe', ['query', TCPIP_INTERFACES_KEY], {
        windowsHide: true,
        timeout: 2500
      });
      interfaceKeys = String(stdout || '')
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => /\\Interfaces\\\{[0-9a-f-]{36}\}$/i.test(line));
    } catch (e) {
      return [];
    }
    if (interfaceKeys.length === 0) return [];

    const applied = [];
    for (const key of interfaceKeys) {
      let hasAssignedIpv4 = false;
      try {
        const { stdout } = await execFileAsync('reg.exe', ['query', key], { windowsHide: true, timeout: 2000 });
        const ipLine = String(stdout || '')
          .split(/\r?\n/)
          .find(line => /^\s*(?:DhcpIPAddress|IPAddress)\s+REG_/i.test(line));
        const ipMatch = ipLine && ipLine.match(/(?:\d{1,3}\.){3}\d{1,3}/);
        const ip = ipMatch ? ipMatch[0] : '';
        hasAssignedIpv4 = Boolean(ip) && !/^(?:0\.0\.0\.0|127\.)/.test(ip);
      } catch (e) {}
      if (!hasAssignedIpv4) continue;

      for (const tweak of NETWORK_LATENCY_TWEAKS) {
        const prev = await queryRegDword(key, tweak.name);
        if (prev === tweak.value) continue;
        const ok = await setRegDword(key, tweak.name, tweak.value);
        if (ok) {
          applied.push({ key, name: tweak.name, type: 'dword', value: tweak.value, prev });
        } else {
          networkTweaksWriteDenied = true;
          return applied;
        }
      }
    }
    return applied;
  }

  /**
   * Adds the DISABLEDXMAXIMIZEDWINDOWEDMODE AppCompat layer for a game executable.
   * Pass `{ journal: false }` while `runEnableGameBoostInternal` is still collecting
   * results; the final state is journaled once at the end of activation.
   */
  async function applyFullscreenOptimizationsOff(exePaths = [], options = {}) {
    if (process.platform !== 'win32' || !Array.isArray(exePaths) || exePaths.length === 0) return [];
    const validPaths = [...new Set(
      exePaths
        .map(p => String(p || '').trim())
        .filter(p => p && p.toLowerCase().endsWith('.exe') && fs.existsSync(p))
        .map(p => path.normalize(p))
    )];
    const applied = [];
    for (const fullExe of validPaths) {
      try {
        const existing = await queryRegString(APPCOMPAT_LAYERS_KEY, fullExe);
        const tokens = (existing.found ? existing.value : '')
          .split(/\s+/)
          .filter(t => t && t !== '~');
        if (tokens.some(t => t.toUpperCase() === FSO_APPCOMPAT_FLAG)) continue;
        const nextValue = `~ ${[...tokens, FSO_APPCOMPAT_FLAG].join(' ')}`;
        if (await setRegString(APPCOMPAT_LAYERS_KEY, fullExe, nextValue)) {
          applied.push({
            key: APPCOMPAT_LAYERS_KEY,
            name: fullExe,
            type: 'string',
            value: nextValue,
            prev: existing.found ? existing.value : null
          });
        }
      } catch (e) {}
    }
    if (applied.length > 0) {
      for (const entry of applied) {
        if (!pendingFsoEntries.some(p => String(p.name).toLowerCase() === String(entry.name).toLowerCase())) {
          pendingFsoEntries.push(entry);
        }
      }
    }
    if (applied.length > 0 && options.journal !== false && activeBoostState.active) {
      activeBoostState.fsoExes = [...(activeBoostState.fsoExes || []), ...applied];
      writeJournal(activeBoostState);
    }
    return applied;
  }

  /**
   * Purges the Windows standby list and trims working sets of throttled background
   * helpers only (never the running game, whose pages would immediately fault back in).
   */
  async function trimStandbyListAndWorkingSets(helperNames = [], { minFreeBytesForStandbyPurge = 2.5 * 1024 * 1024 * 1024 } = {}) {
    if (process.platform !== 'win32') return { purged: false, trimmed: 0, freedMb: 0 };
    const allowStandbyPurge = os.freemem() < minFreeBytesForStandbyPurge;
    const names = [...new Set(
      (Array.isArray(helperNames) ? helperNames : [])
        .map(n => String(n || '').trim().toLowerCase().replace(/\.exe$/i, ''))
        .filter(Boolean)
    )];
    const psNames = names.map(n => `'${n.replace(/'/g, "''")}'`).join(',');
    const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      $sig = @'
using System;
using System.Runtime.InteropServices;
public static class MyraaMemTrim {
  [DllImport("ntdll.dll")] public static extern uint NtSetSystemInformation(int infoClass, IntPtr info, int length);
  [DllImport("psapi.dll", SetLastError=true)] public static extern bool EmptyWorkingSet(IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
      Add-Type -TypeDefinition $sig -ErrorAction SilentlyContinue | Out-Null
      $freeBefore = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory
      $purged = $false
      if (${allowStandbyPurge ? '$true' : '$false'}) {
        try {
          $cmd = [System.Runtime.InteropServices.Marshal]::AllocHGlobal(4)
          [System.Runtime.InteropServices.Marshal]::WriteInt32($cmd, 4)
          $purged = ([MyraaMemTrim]::NtSetSystemInformation(80, $cmd, 4) -eq 0)
          [System.Runtime.InteropServices.Marshal]::FreeHGlobal($cmd)
        } catch {}
      }
      $trimmed = 0
      $targets = @(${psNames})
      if ($targets.Count -gt 0) {
        foreach ($p in (Get-Process | Where-Object { $targets -contains $_.ProcessName.ToLower() })) {
          try {
            $h = [MyraaMemTrim]::OpenProcess(0x0500, $false, $p.Id)
            if ($h -ne [IntPtr]::Zero) {
              if ([MyraaMemTrim]::EmptyWorkingSet($h)) { $trimmed++ }
              [MyraaMemTrim]::CloseHandle($h) | Out-Null
            }
          } catch {}
        }
      }
      $freeAfter = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory
      [PSCustomObject]@{ purged = $purged; trimmed = $trimmed; freedMb = [math]::Round(($freeAfter - $freeBefore) / 1024, 1) } | ConvertTo-Json -Compress
    `;
    try {
      const res = await runPowershellJson(script);
      return {
        purged: Boolean(res?.purged),
        trimmed: Number(res?.trimmed || 0),
        freedMb: Number(res?.freedMb || 0)
      };
    } catch (e) {
      return { purged: false, trimmed: 0, freedMb: 0 };
    }
  }

  /**
   * Disables power throttling (EcoQoS) for running game PIDs and raises their I/O
   * priority. The I/O raise needs elevation (SeIncreaseBasePriorityPrivilege) and is
   * silently skipped otherwise; EcoQoS disabling works for a standard user.
   */
  async function applyGameProcessPriorityExtras(pids = []) {
    if (process.platform !== 'win32') return [];
    const targets = [...new Set(
      (Array.isArray(pids) ? pids : [])
        .map(p => Number(p))
        .filter(p => Number.isFinite(p) && p > 0 && !gamePriorityExtraPids.has(p))
    )];
    if (targets.length === 0) return [];
    const pidList = targets.join(',');
    const script = `
      $ErrorActionPreference = 'SilentlyContinue'
      $sig = @'
using System;
using System.Runtime.InteropServices;
public static class MyraaProcBoost {
  [DllImport("ntdll.dll")] public static extern int NtSetInformationProcess(IntPtr process, int infoClass, ref int info, int length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetProcessInformation(IntPtr process, int infoClass, IntPtr info, int length);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
}
'@
      Add-Type -TypeDefinition $sig -ErrorAction SilentlyContinue | Out-Null
      $done = @()
      foreach ($targetPid in @(${pidList})) {
        try {
          $h = [MyraaProcBoost]::OpenProcess(0x0600, $false, [int]$targetPid)
          if ($h -eq [IntPtr]::Zero) { continue }
          $ioPriority = 3
          $ioOk = ([MyraaProcBoost]::NtSetInformationProcess($h, 33, [ref]$ioPriority, 4) -eq 0)
          $state = [System.Runtime.InteropServices.Marshal]::AllocHGlobal(12)
          [System.Runtime.InteropServices.Marshal]::WriteInt32($state, 0, 1)
          [System.Runtime.InteropServices.Marshal]::WriteInt32($state, 4, 1)
          [System.Runtime.InteropServices.Marshal]::WriteInt32($state, 8, 0)
          $powerOk = [MyraaProcBoost]::SetProcessInformation($h, 4, $state, 12)
          [System.Runtime.InteropServices.Marshal]::FreeHGlobal($state)
          [MyraaProcBoost]::CloseHandle($h) | Out-Null
          if ($ioOk -or $powerOk) { $done += [int]$targetPid }
        } catch {}
      }
      if ($done.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($done) -Compress }
    `;
    try {
      const res = await runPowershellJson(script);
      const okPids = (Array.isArray(res) ? res : []).map(Number).filter(Number.isFinite);
      for (const p of okPids) gamePriorityExtraPids.add(p);
      return okPids;
    } catch (e) {
      return [];
    }
  }

  async function runEnableGameBoostInternal(options = {}) {
    if (process.platform !== 'win32') {
      return { success: true, active: false, closedApps: [], freedMb: 0, note: 'Boost is Windows-only.' };
    }

    const dryRun = Boolean(options.dryRun);
    const shouldCloseApps = options.boostAutoCloseApps !== false;
    const hardwareProfile = options.hardwareProfile || null;
    const plan = options.hardwarePlan || null;
    const planSafeIds = new Set((plan?.safe || []).map(a => a && a.id).filter(Boolean));
    const planOptInIds = new Set((plan?.optIn || []).map(a => a && a.id).filter(Boolean));
    const planBlockedIds = new Set((plan?.blocked || []).map(a => a && a.id).filter(Boolean));
    // Without a resolved plan we keep the legacy behaviour; with one, an action
    // must be explicitly allowed (safe or opt-in) before it is attempted.
    const planAllows = (id) => !plan || planSafeIds.has(id) || planOptInIds.has(id);
    const userOptIns = new Set(Array.isArray(options.hardwareOptIns) ? options.hardwareOptIns : []);
    const optInEnabled = (id) => userOptIns.has(id) && planOptInIds.has(id) && !planBlockedIds.has(id);
    const onBattery = Boolean(hardwareProfile?.platform?.onBattery);
    const antiCheat = Array.isArray(plan?.game?.antiCheat)
      ? plan.game.antiCheat
      : (Array.isArray(options.gameHints?.antiCheat) ? options.gameHints.antiCheat : []);
    const shouldBoostPower = options.boostHighPerformancePower !== false && !onBattery && planAllows('power-plan');
    const antiStutterEnabled = options.boostAntiStutter !== false;
    const shouldThrottleHelpers = antiStutterEnabled && options.boostThrottleHelpers !== false && planAllows('helper-throttle');
    const shouldForceGpu = options.boostForceHighPerfGpu !== false && planAllows('gpu-preference');
    const shouldTrimRam = options.boostTrimRam !== false && planAllows('standby-trim');
    const shouldSuppressPopups = antiStutterEnabled && options.boostSuppressPopups !== false;
    const gameTitle = options.gameInfo?.title || options.title || 'Active Game';
    const { candidateExePaths } = collectActiveGameInfo(options);
    const hwProfile = await detectHardwareProfile(false);

    const result = {
      success: true,
      active: !dryRun,
      dryRun,
      gameTitle,
      hardwareProfile: hwProfile,
      hardwarePlan: plan ? {
        onBattery,
        antiCheat,
        safe: [...planSafeIds],
        optInsApplied: [...userOptIns].filter(optInEnabled),
        blocked: [...planBlockedIds]
      } : null,
      closedApps: [],
      freedMb: 0,
      powerSwitched: false,
      previousPowerSchemeGuid: activeBoostState.previousPowerSchemeGuid || '',
      appliedPowerSchemeGuid: '',
      powerSchemeName: '',
      previousCoreParkingAc: null,
      coreParkingDisabled: false,
      previousCoreParking1Ac: null,
      coreParking1Disabled: false,
      previousAutoGameMode: undefined,
      gameModeForced: false,
      previousOverlayGuid: '',
      overlaySwitched: false,
      previousToastSetting: undefined,
      toastsSuppressed: false,
      throttledHelperPids: [],
      throttledHelperCount: 0,
      gpuConfiguredExes: [],
      previousPerfBoostMode: null,
      perfBoostModeSet: false,
      previousPerfBoostPolicy: null,
      perfBoostPolicySet: false,
      previousPerfEpp: null,
      perfEppSet: false,
      previousSysCoolPol: null,
      sysCoolPolSet: false,
      gpuPreferenceTweaks: [],
      highPriorityOptIn: false,
      affinityOptIn: '',
      affinityMask: '',
      affinityPids: [],
      timerResolutionPid: 0,
      nvidiaPowerLimitApplied: false,
      previousNvidiaPowerLimit: null,
      gameDvrTweaks: [],
      gameModeExtraTweaks: [],
      mmcssTweaks: [],
      kernelSchedulingTweaks: [],
      networkLatencyTweaks: [],
      fsoExes: [],
      ramTrimmed: false,
      trimmedMb: 0,
      ioPrioritizedPids: []
    };

    if (!dryRun) gamePriorityExtraPids.clear();

    const fastTasks = [];

    if (shouldBoostPower) {
      fastTasks.push((async () => {
        const schemes = await listPowerSchemes(true);
        const activeScheme = schemes.find(s => s.isActive) || await getActivePowerSchemeInfo();
        const currentScheme = activeBoostState.previousPowerSchemeGuid || activeScheme.guid;
        const targetScheme = pickBestBoostScheme(schemes, hwProfile);
        result.previousPowerSchemeGuid = currentScheme;
        result.powerSchemeName = targetScheme?.name || activeScheme.name || '';

        if (targetScheme && targetScheme.guid && targetScheme.guid !== currentScheme) {
          if (!dryRun) {
            const ok = await setPowerSchemeGuid(targetScheme.guid);
            if (ok) {
              result.powerSwitched = true;
              result.appliedPowerSchemeGuid = targetScheme.guid;
            }
          } else {
            result.appliedPowerSchemeGuid = targetScheme.guid;
          }
        } else {
          result.appliedPowerSchemeGuid = currentScheme;
        }

        // On Modern Standby AMD Ryzen / Intel laptops that only expose Balanced, switch Windows Power Mode Overlay to Best Performance
        if (!dryRun && !result.powerSwitched) {
          const overlayRes = await switchPowerOverlayScheme(BEST_PERFORMANCE_OVERLAY_GUID).catch(() => null);
          if (overlayRes?.switched) {
            result.overlaySwitched = true;
            result.previousOverlayGuid = activeBoostState.overlaySwitched
              ? activeBoostState.previousOverlayGuid
              : overlayRes.previousGuid;
          }
        }

        if (antiStutterEnabled && !dryRun && result.appliedPowerSchemeGuid) {
          if (planAllows('core-unpark')) {
            const prevAc = await getCoreParkingAcIndex(result.appliedPowerSchemeGuid, CPMINCORES_GUID);
            if (prevAc !== null && prevAc < 100) {
              const unparked = await setCoreParkingAcIndex(result.appliedPowerSchemeGuid, 100, CPMINCORES_GUID);
              if (unparked) {
                result.previousCoreParkingAc = prevAc;
                result.coreParkingDisabled = true;
              }
            }
            // Also unpark Class 1 / heterogeneous cores on Intel Hybrid (P+E) and AMD Ryzen systems when exposed by plan
            if (hwProfile?.isIntelHybrid || hwProfile?.isRyzen) {
              const prevAc1 = await getCoreParkingAcIndex(result.appliedPowerSchemeGuid, CPMINCORES1_GUID);
              if (prevAc1 !== null && prevAc1 < 100) {
                const unparked1 = await setCoreParkingAcIndex(result.appliedPowerSchemeGuid, 100, CPMINCORES1_GUID);
                if (unparked1) {
                  result.previousCoreParking1Ac = prevAc1;
                  result.coreParking1Disabled = true;
                }
              }
            }
          }

          // Processor performance boost mode → Aggressive when the resolved plan
          // confirms the active power plan exposes it (1 = Windows default).
          if (planAllows('perf-boost')) {
            const prevBoostMode = await getCoreParkingAcIndex(result.appliedPowerSchemeGuid, PERFBOOSTMODE_GUID);
            if (prevBoostMode !== null && prevBoostMode < 2) {
              const boostModeSet = await setCoreParkingAcIndex(result.appliedPowerSchemeGuid, 2, PERFBOOSTMODE_GUID);
              if (boostModeSet) {
                result.previousPerfBoostMode = prevBoostMode;
                result.perfBoostModeSet = true;
              }
            }

            // Processor performance boost policy → 100 when this plan/driver exposes it
            // (Intel Speed Shift / AMD CPPC preferred-core boost ceiling).
            const prevBoostPolicy = await getCoreParkingAcIndex(result.appliedPowerSchemeGuid, PERFBOOSTPOL_GUID);
            if (prevBoostPolicy !== null && prevBoostPolicy < 100) {
              const policySet = await setCoreParkingAcIndex(result.appliedPowerSchemeGuid, 100, PERFBOOSTPOL_GUID);
              if (policySet) {
                result.previousPerfBoostPolicy = prevBoostPolicy;
                result.perfBoostPolicySet = true;
              }
            }
          }

          // Energy Performance Preference (0 = maximum performance).
          if (planAllows('perf-epp')) {
            const prevEpp = await applyPerfEpp(result.appliedPowerSchemeGuid);
            if (prevEpp !== null) {
              result.previousPerfEpp = prevEpp;
              result.perfEppSet = true;
            }
          }

          // Laptop thermal governor: prefer fan ramp over clock throttling on AC.
          if (planAllows('active-cooling')) {
            const prevCool = await applySysCoolPol(result.appliedPowerSchemeGuid);
            if (prevCool !== null) {
              result.previousSysCoolPol = prevCool;
              result.sysCoolPolSet = true;
            }
          }
        }
      })());
    }

    // On battery we intentionally skip power-plan/clock switching, but the
    // laptop thermal governor (fan ramp before downclock) is still safe and
    // useful, so apply it against the active scheme without changing plans.
    if (!dryRun && !shouldBoostPower && antiStutterEnabled && planAllows('active-cooling')) {
      fastTasks.push((async () => {
        const activeScheme = await getActivePowerSchemeInfo().catch(() => null);
        if (!activeScheme?.guid) return;
        const prevCool = await applySysCoolPol(activeScheme.guid);
        if (prevCool !== null) {
          result.previousSysCoolPol = prevCool;
          result.sysCoolPolSet = true;
        }
      })());
    }

    // Ensure Windows Game Mode is active (critical for AMD Ryzen CCD/V-Cache & Intel Thread Director P-core scheduling)
    if (!dryRun && antiStutterEnabled && planAllows('game-mode')) {
      fastTasks.push((async () => {
        const gameBarKey = 'HKCU\\Software\\Microsoft\\GameBar';
        const prevGm = activeBoostState.gameModeForced
          ? activeBoostState.previousAutoGameMode
          : await queryRegDword(gameBarKey, 'AllowAutoGameMode');
        if (prevGm !== 1) {
          const ok = await setRegDword(gameBarKey, 'AllowAutoGameMode', 1);
          if (ok) {
            result.previousAutoGameMode = prevGm;
            result.gameModeForced = true;
          }
        }
      })());
    }

    if (!dryRun && shouldSuppressPopups) {
      fastTasks.push((async () => {
        const toastKey = 'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings';
        const prevToast = activeBoostState.toastsSuppressed
          ? activeBoostState.previousToastSetting
          : await queryRegDword(toastKey, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED');
        const ok = await setRegDword(toastKey, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED', 0);
        if (ok) {
          result.previousToastSetting = prevToast;
          result.toastsSuppressed = true;
        }
      })());
    }

    if (!dryRun && shouldForceGpu && candidateExePaths.length > 0) {
      fastTasks.push((async () => {
        result.gpuConfiguredExes = await applyHighPerfGpuPreferences(candidateExePaths, {
          includeSwapEffect: planAllows('swap-effect-upgrade')
        });
      })());
    }

    if (!dryRun && antiStutterEnabled) {
      if (planAllows('game-dvr-off')) {
        fastTasks.push((async () => {
          result.gameDvrTweaks = await applyGameDvrOff();
        })());
      }
      if (planAllows('game-mode')) {
        fastTasks.push((async () => {
          result.gameModeExtraTweaks = await applyGameModeExtras();
        })());
      }
      if (planAllows('mmcss')) {
        fastTasks.push((async () => {
          result.mmcssTweaks = await applyMmcssTweaks();
        })());
      }
      if (planAllows('win32-priority') || planAllows('power-throttling-off')) {
        fastTasks.push((async () => {
          result.kernelSchedulingTweaks = await applyKernelSchedulingTweaks();
        })());
      }
      if (planAllows('network-latency')) {
        fastTasks.push((async () => {
          result.networkLatencyTweaks = await applyNetworkLatencyTweaks();
        })());
      }
    }

    if (!dryRun && candidateExePaths.length > 0 && planAllows('fso-off')) {
      fastTasks.push((async () => {
        result.fsoExes = await applyFullscreenOptimizationsOff(candidateExePaths, { journal: false });
      })());
    }

    // Close genuinely unused background apps via native PS (NO Add-Type C# compile, NO EmptyWorkingSet page faults)
    const targetList = shouldCloseApps ? buildTargetCloseList(options) : [];
    const targetMap = new Map(targetList.map(t => [t.exe, t]));
    const closeNames = [...targetMap.keys()];
    const browserNames = closeNames.filter(n => BROWSER_EXE_SET.has(n));

    if (closeNames.length > 0) {
      const psCloseNames = closeNames.map(n => `'${n.replace(/'/g, "''")}'`).join(',');
      const psBrowserNames = browserNames.map(n => `'${n.replace(/'/g, "''")}'`).join(',');

      const psScript = `
        $ErrorActionPreference = 'SilentlyContinue'
        $closeTargets = @(${psCloseNames})
        $browserTargets = @(${psBrowserNames})
        $dry = ${dryRun ? '$true' : '$false'}
        $sess = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
        $closeProcs = @(Get-Process | Where-Object { $_.SessionId -eq $sess -and $closeTargets -contains $_.ProcessName.ToLower() })
        $report = @()
        if ($closeProcs.Count -gt 0) {
          $hasBrowserWindow = $false
          if (-not $dry) {
            foreach ($p in $closeProcs) {
              try {
                if ($p.MainWindowHandle -ne 0) {
                  $null = $p.CloseMainWindow()
                  if ($browserTargets -contains $p.ProcessName.ToLower()) { $hasBrowserWindow = $true }
                }
              } catch {}
            }
            Start-Sleep -Milliseconds $(if ($hasBrowserWindow) { 260 } else { 100 })
          }
          foreach ($grp in ($closeProcs | Group-Object { $_.ProcessName.ToLower() })) {
            $exeKey = $grp.Name
            $ramMb = [math]::Round((($grp.Group | Measure-Object WorkingSet64 -Sum).Sum) / 1MB, 1)
            $exePath = ''
            foreach ($p in $grp.Group) {
              if (-not $exePath) { try { $exePath = $p.MainModule.FileName } catch {} }
            }
            $closedCount = 0
            if (-not $dry) {
              foreach ($p in $grp.Group) {
                try {
                  if (-not $p.HasExited) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
                  $closedCount++
                } catch {}
              }
            } else {
              $closedCount = $grp.Count
            }
            if ($closedCount -gt 0) {
              $report += [PSCustomObject]@{ exe = $exeKey; count = $closedCount; ramMb = $ramMb; exePath = $exePath }
            }
          }
        }
        if ($report.Count -eq 0) { '[]' } else { ConvertTo-Json -InputObject @($report) -Compress }
      `;

      fastTasks.push((async () => {
        try {
          const rows = await runPowershellJson(psScript).catch(() => []);
          const items = (Array.isArray(rows) ? rows : []).map(r => {
            const key = String(r.exe || '').toLowerCase();
            const meta = targetMap.get(key) || {};
            return {
              exe: key,
              label: meta.label || r.exe,
              category: meta.category || 'other',
              count: Number(r.count || 1),
              ramMb: Number(r.ramMb || 0),
              exePath: r.exePath || '',
              restorable: Boolean(r.exePath && !NON_RESTORABLE_HELPERS.has(key) && (meta.category === 'chatMedia' || meta.category === 'browsers'))
            };
          });
          result.closedApps = items;
          result.freedMb = Math.round(items.reduce((sum, x) => sum + x.ramMb, 0) * 10) / 10;
        } catch (e) {}
      })());
    }

    // Native tasklist + Node os.setPriority for pure background OS indexers (zero PowerShell compile overhead)
    if (!dryRun && shouldThrottleHelpers) {
      fastTasks.push((async () => {
        try {
          const helperSet = new Set(Object.keys(HELPER_THROTTLE_TARGETS));
          const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 2500 });
          const matched = parseTasklistCsvPids(stdout, helperSet);
          for (const h of matched) {
            const targetPrio = HELPER_THROTTLE_TARGETS[h.name];
            if (!Number.isFinite(targetPrio)) continue;
            try {
              const prevPrio = os.getPriority(h.pid);
              if (prevPrio < targetPrio) {
                os.setPriority(h.pid, targetPrio);
                result.throttledHelperPids.push({ pid: h.pid, name: h.name, prev: prevPrio });
              }
            } catch (e) {}
          }
          result.throttledHelperCount = result.throttledHelperPids.length;
        } catch (e) {}
      })());
    }

    await Promise.all(fastTasks);

    // --- Opt-in hardware plan actions (explicit user consent) ---------------
    // Each is journaled so disableGameBoost/recoverLeftoverBoostOnStartup undo it.
    if (!dryRun) {
      const topology = hwProfile?.cpu?.topology || {};

      if (optInEnabled('high-priority')) {
        result.highPriorityOptIn = true;
      }

      const affinityChoice = ['pcore-affinity', 'x3d-ccd-affinity', 'ccd0-affinity']
        .find(id => optInEnabled(id));
      if (affinityChoice) {
        const mask = affinityChoice === 'pcore-affinity'
          ? topology.pCoreMask
          : affinityChoice === 'x3d-ccd-affinity'
            ? topology.x3dMask
            : topology.ccds?.[0]?.mask;
        result.affinityOptIn = affinityChoice;
        result.affinityMask = mask || '';
        const pid = Number(options.pid || options.gamePid || 0);
        if (mask && Number.isFinite(pid) && pid > 0) {
          result.affinityPids = await applyGameProcessAffinity([pid], mask);
        }
      }

      if (optInEnabled('timer-resolution')) {
        result.timerResolutionPid = await startTimerResolutionHelper();
      }

      if (optInEnabled('nvidia-power-limit')) {
        const nv = await applyNvidiaPowerLimit();
        if (nv?.applied) {
          result.nvidiaPowerLimitApplied = true;
          result.previousNvidiaPowerLimit = nv.previous;
        }
      }
    }

    // Merge any per-exe tweaks applied by the launch watcher while activation was
    // still in flight, so every applied change is journaled and restorable.
    if (pendingFsoEntries.length > 0) {
      const merged = [...(result.fsoExes || [])];
      for (const entry of pendingFsoEntries) {
        if (!merged.some(p => String(p.name).toLowerCase() === String(entry.name).toLowerCase())) {
          merged.push(entry);
        }
      }
      result.fsoExes = merged;
      pendingFsoEntries.length = 0;
    }

    if (pendingGpuPreferenceEntries.length > 0) {
      const merged = [...(result.gpuPreferenceTweaks || [])];
      for (const entry of pendingGpuPreferenceEntries) {
        if (!merged.some(p => String(p.name).toLowerCase() === String(entry.name).toLowerCase())) {
          merged.push(entry);
        }
      }
      result.gpuPreferenceTweaks = merged;
      pendingGpuPreferenceEntries.length = 0;
    }

    if (!dryRun) {
      activeBoostState = {
        active: true,
        startedAt: Date.now(),
        gameTitle,
        hardwareProfile: hardwareProfile || hwProfile,
        hardwarePlan: plan,
        previousPowerSchemeGuid: result.previousPowerSchemeGuid,
        appliedPowerSchemeGuid: result.appliedPowerSchemeGuid,
        powerSchemeName: result.powerSchemeName,
        previousCoreParkingAc: result.previousCoreParkingAc,
        coreParkingDisabled: result.coreParkingDisabled,
        previousCoreParking1Ac: result.previousCoreParking1Ac,
        coreParking1Disabled: result.coreParking1Disabled,
        previousPerfBoostMode: result.previousPerfBoostMode,
        perfBoostModeSet: result.perfBoostModeSet,
        previousPerfBoostPolicy: result.previousPerfBoostPolicy,
        perfBoostPolicySet: result.perfBoostPolicySet,
        previousPerfEpp: result.previousPerfEpp,
        perfEppSet: result.perfEppSet,
        previousSysCoolPol: result.previousSysCoolPol,
        sysCoolPolSet: result.sysCoolPolSet,
        previousAutoGameMode: result.previousAutoGameMode,
        gameModeForced: result.gameModeForced,
        previousOverlayGuid: result.previousOverlayGuid,
        overlaySwitched: result.overlaySwitched,
        previousToastSetting: result.previousToastSetting,
        toastsSuppressed: result.toastsSuppressed,
        gameDvrTweaks: result.gameDvrTweaks,
        gameModeExtraTweaks: result.gameModeExtraTweaks,
        mmcssTweaks: result.mmcssTweaks,
        kernelSchedulingTweaks: result.kernelSchedulingTweaks,
        networkLatencyTweaks: result.networkLatencyTweaks,
        fsoExes: result.fsoExes,
        gpuPreferenceTweaks: result.gpuPreferenceTweaks || [],
        ramTrimmed: result.ramTrimmed,
        trimmedMb: result.trimmedMb,
        closedApps: result.closedApps,
        freedMb: result.freedMb,
        prioritizedPids: [],
        highPriorityPids: [],
        highPriorityOptIn: result.highPriorityOptIn,
        affinityPids: result.affinityPids,
        affinityOptIn: result.affinityOptIn,
        affinityMask: result.affinityMask,
        timerResolutionPid: result.timerResolutionPid,
        nvidiaPowerLimitApplied: result.nvidiaPowerLimitApplied,
        previousNvidiaPowerLimit: result.previousNvidiaPowerLimit,
        ioPrioritizedPids: [],
        throttledHelperPids: result.throttledHelperPids,
        gpuConfiguredExes: result.gpuConfiguredExes
      };
      writeJournal(activeBoostState);
    }

    // Real standby-list purge + background working-set trim (boostTrimRam).
    // Runs after the boost is journaled and never delays game-process priority.
    if (!dryRun && shouldTrimRam) {
      const trimStartedAt = activeBoostState.startedAt;
      trimStandbyListAndWorkingSets(Object.keys(HELPER_THROTTLE_TARGETS))
        .then((trim) => {
          if (activeBoostState.active && activeBoostState.startedAt === trimStartedAt) {
            activeBoostState.ramTrimmed = Boolean(trim.purged || trim.trimmed > 0);
            activeBoostState.trimmedMb = Math.max(0, Number(trim.freedMb) || 0);
            writeJournal(activeBoostState);
          }
        })
        .catch(() => {});
      result.ramTrimScheduled = true;
    }

    return result;
  }

  async function enableGameBoost(options = {}) {
    if (options?.dryRun) {
      return runEnableGameBoostInternal(options);
    }
    if (inFlightEnablePromise) {
      return inFlightEnablePromise;
    }
    inFlightEnablePromise = runEnableGameBoostInternal(options).finally(() => {
      inFlightEnablePromise = null;
    });
    return inFlightEnablePromise;
  }

  /**
   * Elevates running game PIDs to ABOVE_NORMAL CPU priority using pure native Node + tasklist.exe
   * (zero PowerShell/Add-Type spikes; avoids PRIORITY_HIGH starvation of DWM, audio, and input).
   */
  async function boostGameProcessPriority({ pid = null, targetExes = [] } = {}) {
    if (inFlightEnablePromise) {
      await inFlightEnablePromise.catch(() => {});
    }
    if (process.platform !== 'win32' || !activeBoostState.active) {
      return { updated: 0, pids: [] };
    }

    const pidSet = new Set();
    if (pid && !isNaN(Number(pid))) {
      pidSet.add(Number(pid));
    }

    const cleanNames = new Set(
      (Array.isArray(targetExes) ? targetExes : [])
        .map(e => String(e || '').trim().toLowerCase().replace(/\.exe$/i, ''))
        .filter(Boolean)
    );
    if (cleanNames.size > 0) {
      try {
        const { stdout } = await execFileAsync('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 2500 });
        for (const row of parseTasklistCsvPids(stdout, cleanNames)) {
          pidSet.add(row.pid);
        }
      } catch (e) {}
    }

    let updated = 0;
    const newlyPrioritized = [];
    const highPriority = Boolean(activeBoostState.highPriorityOptIn);
    const priorityVal = highPriority
      ? HIGH_PRIORITY_VALUE
      : (os.constants?.priority?.PRIORITY_ABOVE_NORMAL ?? -7);
    for (const p of pidSet) {
      if (!p || activeBoostState.prioritizedPids.includes(p)) continue;
      try {
        os.setPriority(p, priorityVal);
        activeBoostState.prioritizedPids.push(p);
        if (highPriority) activeBoostState.highPriorityPids.push(p);
        newlyPrioritized.push(p);
        updated++;
      } catch (e) {}
    }

    // Apply the opted-in CPU affinity mask to PIDs that appeared after activation.
    if (activeBoostState.affinityOptIn && activeBoostState.affinityMask && newlyPrioritized.length > 0) {
      const already = new Set((activeBoostState.affinityPids || []).map(e => e.pid));
      const fresh = newlyPrioritized.filter(p => !already.has(p));
      if (fresh.length > 0) {
        const applied = await applyGameProcessAffinity(fresh, activeBoostState.affinityMask);
        if (applied.length > 0 && activeBoostState.active) {
          activeBoostState.affinityPids = [...(activeBoostState.affinityPids || []), ...applied];
          writeJournal(activeBoostState);
        }
      }
    }

    const ioPrioritized = await applyGameProcessPriorityExtras(newlyPrioritized);
    if (ioPrioritized.length > 0 && activeBoostState.active) {
      activeBoostState.ioPrioritizedPids = [
        ...new Set([...(activeBoostState.ioPrioritizedPids || []), ...ioPrioritized])
      ];
      writeJournal(activeBoostState);
    }

    return { updated, pids: [...pidSet], ioPrioritized };
  }

  async function disableGameBoost(options = {}) {
    if (inFlightEnablePromise) {
      await inFlightEnablePromise.catch(() => {});
    }
    if (process.platform !== 'win32') return { success: true, restoredPower: false, restoredApps: [] };

    let journal = null;
    try {
      const jp = getJournalPath();
      if (fs.existsSync(jp)) {
        journal = JSON.parse(fs.readFileSync(jp, 'utf8'));
      }
    } catch (e) {}

    const stateToRestore = {
      previousPowerSchemeGuid: activeBoostState.previousPowerSchemeGuid || journal?.previousPowerSchemeGuid || '',
      appliedPowerSchemeGuid: activeBoostState.appliedPowerSchemeGuid || journal?.appliedPowerSchemeGuid || '',
      previousCoreParkingAc: activeBoostState.previousCoreParkingAc ?? journal?.previousCoreParkingAc ?? null,
      coreParkingDisabled: Boolean(activeBoostState.coreParkingDisabled ?? journal?.coreParkingDisabled),
      previousCoreParking1Ac: activeBoostState.previousCoreParking1Ac ?? journal?.previousCoreParking1Ac ?? null,
      coreParking1Disabled: Boolean(activeBoostState.coreParking1Disabled ?? journal?.coreParking1Disabled),
      previousPerfBoostMode: activeBoostState.perfBoostModeSet
        ? activeBoostState.previousPerfBoostMode
        : (journal?.perfBoostModeSet ? journal?.previousPerfBoostMode : null),
      perfBoostModeSet: Boolean(activeBoostState.perfBoostModeSet ?? journal?.perfBoostModeSet),
      previousPerfBoostPolicy: activeBoostState.perfBoostPolicySet
        ? activeBoostState.previousPerfBoostPolicy
        : (journal?.perfBoostPolicySet ? journal?.previousPerfBoostPolicy : null),
      perfBoostPolicySet: Boolean(activeBoostState.perfBoostPolicySet ?? journal?.perfBoostPolicySet),
      previousPerfEpp: activeBoostState.perfEppSet
        ? activeBoostState.previousPerfEpp
        : (journal?.perfEppSet ? journal?.previousPerfEpp : null),
      perfEppSet: Boolean(activeBoostState.perfEppSet ?? journal?.perfEppSet),
      previousSysCoolPol: activeBoostState.sysCoolPolSet
        ? activeBoostState.previousSysCoolPol
        : (journal?.sysCoolPolSet ? journal?.previousSysCoolPol : null),
      sysCoolPolSet: Boolean(activeBoostState.sysCoolPolSet ?? journal?.sysCoolPolSet),
      previousAutoGameMode: activeBoostState.gameModeForced
        ? activeBoostState.previousAutoGameMode
        : journal?.previousAutoGameMode,
      gameModeForced: Boolean(activeBoostState.gameModeForced ?? journal?.gameModeForced),
      previousOverlayGuid: activeBoostState.previousOverlayGuid || journal?.previousOverlayGuid || '',
      overlaySwitched: Boolean(activeBoostState.overlaySwitched ?? journal?.overlaySwitched),
      previousToastSetting: activeBoostState.toastsSuppressed
        ? activeBoostState.previousToastSetting
        : journal?.previousToastSetting,
      toastsSuppressed: Boolean(activeBoostState.toastsSuppressed ?? journal?.toastsSuppressed),
      gameDvrTweaks: activeBoostState.gameDvrTweaks?.length ? activeBoostState.gameDvrTweaks : (journal?.gameDvrTweaks || []),
      gameModeExtraTweaks: activeBoostState.gameModeExtraTweaks?.length ? activeBoostState.gameModeExtraTweaks : (journal?.gameModeExtraTweaks || []),
      mmcssTweaks: activeBoostState.mmcssTweaks?.length ? activeBoostState.mmcssTweaks : (journal?.mmcssTweaks || []),
      kernelSchedulingTweaks: activeBoostState.kernelSchedulingTweaks?.length
        ? activeBoostState.kernelSchedulingTweaks
        : (journal?.kernelSchedulingTweaks || []),
      networkLatencyTweaks: activeBoostState.networkLatencyTweaks?.length
        ? activeBoostState.networkLatencyTweaks
        : (journal?.networkLatencyTweaks || []),
      fsoExes: activeBoostState.fsoExes?.length ? activeBoostState.fsoExes : (journal?.fsoExes || []),
      gpuPreferenceTweaks: activeBoostState.gpuPreferenceTweaks?.length
        ? activeBoostState.gpuPreferenceTweaks
        : (journal?.gpuPreferenceTweaks || []),
      prioritizedPids: activeBoostState.prioritizedPids || [],
      highPriorityPids: activeBoostState.highPriorityPids || [],
      affinityPids: activeBoostState.affinityPids?.length ? activeBoostState.affinityPids : (journal?.affinityPids || []),
      timerResolutionPid: activeBoostState.timerResolutionPid || journal?.timerResolutionPid || 0,
      nvidiaPowerLimitApplied: Boolean(activeBoostState.nvidiaPowerLimitApplied ?? journal?.nvidiaPowerLimitApplied),
      previousNvidiaPowerLimit: activeBoostState.previousNvidiaPowerLimit ?? journal?.previousNvidiaPowerLimit ?? null,
      throttledHelperPids: activeBoostState.throttledHelperPids || []
    };

    const closedApps = activeBoostState.closedApps?.length ? activeBoostState.closedApps : (journal?.closedApps || []);
    const restoredPower = await restoreSystemAntiStutterState(stateToRestore);

    const restoredApps = [];
    if (options.restoreClosedApps === true && Array.isArray(closedApps)) {
      for (const appEntry of closedApps) {
        if (!appEntry?.restorable || !appEntry.exePath || !fs.existsSync(appEntry.exePath)) continue;
        try {
          const proc = child_process.spawn(appEntry.exePath, [], {
            cwd: path.dirname(appEntry.exePath),
            detached: true,
            stdio: 'ignore'
          });
          proc.unref();
          restoredApps.push(appEntry.label || appEntry.exe);
        } catch (e) {}
      }
    }

    activeBoostState = {
      active: false,
      startedAt: 0,
      gameTitle: '',
      previousPowerSchemeGuid: '',
      appliedPowerSchemeGuid: '',
      powerSchemeName: '',
      previousCoreParkingAc: null,
      coreParkingDisabled: false,
      previousCoreParking1Ac: null,
      coreParking1Disabled: false,
      previousPerfBoostMode: null,
      perfBoostModeSet: false,
      previousPerfBoostPolicy: null,
      perfBoostPolicySet: false,
      previousPerfEpp: null,
      perfEppSet: false,
      previousSysCoolPol: null,
      sysCoolPolSet: false,
      previousAutoGameMode: undefined,
      gameModeForced: false,
      previousOverlayGuid: '',
      overlaySwitched: false,
      previousToastSetting: undefined,
      toastsSuppressed: false,
      gameDvrTweaks: [],
      gameModeExtraTweaks: [],
      mmcssTweaks: [],
      kernelSchedulingTweaks: [],
      networkLatencyTweaks: [],
      fsoExes: [],
      gpuPreferenceTweaks: [],
      ramTrimmed: false,
      trimmedMb: 0,
      closedApps: [],
      freedMb: 0,
      prioritizedPids: [],
      highPriorityPids: [],
      affinityPids: [],
      affinityOptIn: '',
      affinityMask: '',
      highPriorityOptIn: false,
      timerResolutionPid: 0,
      nvidiaPowerLimitApplied: false,
      previousNvidiaPowerLimit: null,
      ioPrioritizedPids: [],
      throttledHelperPids: [],
      gpuConfiguredExes: [],
      hardwareProfile: cachedHardwareProfile
    };
    gamePriorityExtraPids.clear();
    knownGpuConfiguredExes.clear();
    clearJournal();

    return {
      success: true,
      active: false,
      restoredPower,
      restoredApps
    };
  }

  async function recoverLeftoverBoostOnStartup() {
    try {
      const jp = getJournalPath();
      if (!fs.existsSync(jp)) return false;
      const journal = JSON.parse(fs.readFileSync(jp, 'utf8'));
      await restoreSystemAntiStutterState(journal || {});
      clearJournal();
      return true;
    } catch (e) {
      clearJournal();
      return false;
    }
  }

  function getCurrentState() {
    return { ...activeBoostState };
  }

  function isActivatingOrActive() {
    return Boolean(activeBoostState.active || inFlightEnablePromise);
  }

  return {
    warmupSystemProfile,
    detectHardwareProfile,
    getRunningBoostCandidates,
    getGraphicsHealthStatus,
    enableGameBoost,
    disableGameBoost,
    boostGameProcessPriority,
    applyHighPerfGpuPreferences,
    applyFullscreenOptimizationsOff,
    setHagsEnabled,
    trimStandbyListAndWorkingSets,
    recoverLeftoverBoostOnStartup,
    getCurrentState,
    isActivatingOrActive,
    BOOST_APP_CATALOG,
    PROTECTED_PROCESSES
  };
}

module.exports = {
  createGameBoostManager,
  BOOST_APP_CATALOG,
  PROTECTED_PROCESSES
};

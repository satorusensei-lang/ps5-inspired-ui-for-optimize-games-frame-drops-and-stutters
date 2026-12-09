'use strict';

/**
 * Read-only hardware inventory + capability graph.
 *
 * Nothing in this module changes system state. It only reads Windows WMI/CIM,
 * the registry, powercfg and the documented GetLogicalProcessorInformationEx
 * topology API (via a tiny read-only P/Invoke). The result is consumed by
 * perf-profiles.cjs to resolve a safe, hardware-class-aware performance plan.
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const child_process = require('child_process');
const util = require('util');

const { getProcessorPowerCapabilities } = require('./win-utils.cjs');

const execFileAsync = util.promisify(child_process.execFile);

const PROFILE_SCHEMA_VERSION = 1;
const CACHE_TTL_MS = 60 * 1000;
const GPU_CLASS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';

let cachedProfile = null;
let cachedProfileAt = 0;

const PS_EXE = 'powershell.exe';

function isWindows() {
  return process.platform === 'win32';
}

function toInt(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toBool(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

/**
 * Runs a PowerShell snippet and parses the JSON it prints.
 * The snippet must end by emitting exactly one JSON value.
 */
async function runPsJson(script, timeout = 15000) {
  if (!isWindows()) return null;
  try {
    const { stdout } = await execFileAsync(
      PS_EXE,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout, maxBuffer: 12 * 1024 * 1024 }
    );
    const text = String(stdout || '').trim();
    if (!text) return null;
    const start = text.search(/[[{]/);
    if (start < 0) return null;
    try {
      return JSON.parse(text.slice(start));
    } catch (e) {
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        try { return JSON.parse(lines[i]); } catch (err) { /* keep trying */ }
      }
      return null;
    }
  } catch (e) {
    return null;
  }
}

async function queryRegValue(key, name) {
  if (!isWindows()) return { found: false, type: '', value: '' };
  try {
    const { stdout } = await execFileAsync('reg.exe', ['query', key, '/v', name], {
      windowsHide: true,
      timeout: 2500
    });
    const wanted = String(name).toLowerCase();
    for (const raw of String(stdout || '').split(/\r?\n/)) {
      const m = raw.match(/^\s+(.+?)\s+(REG_[A-Z_]+)\s+(.*)$/);
      if (!m) continue;
      if (m[1].trim().toLowerCase() !== wanted) continue;
      return { found: true, type: m[2], value: m[3].trim() };
    }
  } catch (e) { /* value missing */ }
  return { found: false, type: '', value: '' };
}

async function queryRegDword(key, name) {
  const res = await queryRegValue(key, name);
  if (!res.found) return null;
  if (res.type === 'REG_DWORD') {
    // reg.exe prints DWORDs as 0x1, not decimal.
    const hex = res.value.match(/0x([0-9a-f]+)/i);
    return hex ? parseInt(hex[1], 16) : parseInt(res.value, 10);
  }
  const parsed = parseInt(res.value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePowerCfgLine(text) {
  const m = String(text || '').match(
    /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s*\(([^)]+)\)/i
  );
  return m ? { guid: m[1].toLowerCase(), name: m[2].trim() } : null;
}

async function getActivePowerScheme() {
  if (!isWindows()) return null;
  try {
    const { stdout } = await execFileAsync('powercfg.exe', ['/getactivescheme'], {
      windowsHide: true,
      timeout: 3000
    });
    return parsePowerCfgLine(stdout);
  } catch (e) {
    return null;
  }
}

async function listPowerSchemeCount() {
  if (!isWindows()) return 0;
  try {
    const { stdout } = await execFileAsync('powercfg.exe', ['/list'], {
      windowsHide: true,
      timeout: 3000
    });
    return (String(stdout || '').match(/Power Scheme GUID:/gi) || []).length;
  } catch (e) {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// System / CPU / OS / battery
// ---------------------------------------------------------------------------

const SYSTEM_PS = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1',
  '$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1',
  '$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1',
  '$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1',
  '$bat = Get-CimInstance -Namespace root\\wmi -ClassName BatteryStatus | Select-Object -First 1',
  '$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
  '$obj = [pscustomobject]@{',
  '  manufacturer=$cs.Manufacturer; model=$cs.Model; pcSystemType=$cs.PCSystemType;',
  '  totalPhysicalMemory=$cs.TotalPhysicalMemory;',
  '  cpuName=$cpu.Name; cpuManufacturer=$cpu.Manufacturer; cpuFamily=$cpu.Family;',
  '  cpuCores=$cpu.NumberOfCores; cpuLogical=$cpu.NumberOfLogicalProcessors;',
  '  cpuMaxClock=$cpu.MaxClockSpeed; cpuCurrentClock=$cpu.CurrentClockSpeed;',
  '  cpuL3=$cpu.L3CacheSize; cpuSocket=$cpu.SocketDesignation; cpuVirtualization=$cpu.VirtualizationFirmwareEnabled;',
  '  osCaption=$os.Caption; osVersion=$os.Version; osBuild=$os.BuildNumber; osArch=$os.OSArchitecture;',
  '  batteryPresent=[bool]$bat; powerOnline=if ($bat) { [bool]$bat.PowerOnline } else { $true };',
  '  biosVersion=$bios.SMBIOSBIOSVersion; isAdmin=$admin',
  '}',
  'ConvertTo-Json -InputObject $obj -Depth 5 -Compress'
].join('\n');

async function collectSystemInfo() {
  const raw = (await runPsJson(SYSTEM_PS, 15000)) || {};
  const cpus = os.cpus() || [];
  const logicalCores = toInt(raw.cpuLogical, cpus.length || 0) || 0;
  const physicalCores = toInt(raw.cpuCores, null);
  const osBuild = toInt(raw.osBuild, null);
  const cpuModel = String(raw.cpuName || cpus[0]?.model || 'Unknown CPU').trim();
  const cpuLow = cpuModel.toLowerCase();
  const vendor = cpuLow.includes('amd') || cpuLow.includes('ryzen') || cpuLow.includes('threadripper')
    ? 'amd'
    : (cpuLow.includes('intel') ? 'intel' : 'other');

  const isLaptop = toInt(raw.pcSystemType, 0) === 2
    || Boolean(raw.batteryPresent)
    || /laptop|notebook|mobile/i.test(String(raw.model || ''));

  return {
    manufacturer: String(raw.manufacturer || '').trim(),
    model: String(raw.model || '').trim(),
    pcSystemType: toInt(raw.pcSystemType, 0),
    osCaption: String(raw.osCaption || '').trim(),
    osVersion: String(raw.osVersion || '').trim(),
    osBuild,
    osArch: String(raw.osArch || '').trim(),
    biosVersion: String(raw.biosVersion || '').trim(),
    isElevated: Boolean(raw.isAdmin),
    isLaptop,
    onBattery: isLaptop ? raw.powerOnline === false : false,
    batteryPresent: Boolean(raw.batteryPresent),
    cpu: {
      vendor,
      model: cpuModel,
      family: toInt(raw.cpuFamily, null),
      socket: String(raw.cpuSocket || '').trim(),
      physicalCores,
      logicalCores,
      smt: Boolean(physicalCores && logicalCores && logicalCores > physicalCores),
      baseClockMhz: toInt(raw.cpuMaxClock, null),
      currentClockMhz: toInt(raw.cpuCurrentClock, null),
      l3CacheMb: toInt(raw.cpuL3, null) ? Math.round(toInt(raw.cpuL3, 0) / 1024) : null,
      virtualizationFirmware: toBool(raw.cpuVirtualization)
    }
  };
}

// ---------------------------------------------------------------------------
// CPU topology: P/E cores (Intel hybrid) and CCD/L3 groups (AMD)
// ---------------------------------------------------------------------------

const TOPOLOGY_PS = [
  "$ErrorActionPreference='Stop'",
  "$src = @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  'using System.Text;',
  'public static class MyraaCpuTopo {',
  '  [DllImport("kernel32.dll", SetLastError=true)]',
  '  static extern bool GetLogicalProcessorInformationEx(int relationship, IntPtr buffer, ref int length);',
  '  public static string Get() {',
  '    int len = 0;',
  '    GetLogicalProcessorInformationEx(0, IntPtr.Zero, ref len);',
  '    if (len <= 0) return "{\\"cores\\":[],\\"caches\\":[]}";',
  '    IntPtr buf = Marshal.AllocHGlobal(len);',
  '    try {',
  '      if (!GetLogicalProcessorInformationEx(0, buf, ref len)) return "{\\"cores\\":[],\\"caches\\":[]}";',
  '      StringBuilder cores = new StringBuilder("[");',
  '      StringBuilder caches = new StringBuilder("[");',
  '      int off = 0; bool firstCore = true; bool firstCache = true;',
  '      while (off + 8 <= len) {',
  '        IntPtr p = IntPtr.Add(buf, off);',
  '        int rel = Marshal.ReadInt32(p, 0);',
  '        int size = Marshal.ReadInt32(p, 4);',
  '        if (size < 8 || off + size > len) break;',
  '        if (rel == 0) {',
  '          byte eff = Marshal.ReadByte(p, 9);',
  '          int gc = (int)(ushort)Marshal.ReadInt16(p, 30);',
  '          long mask = Marshal.ReadInt64(p, 32);',
  '          int group = (int)(ushort)Marshal.ReadInt16(p, 40);',
  '          if (!firstCore) cores.Append(",");',
  '          cores.Append("{\\"efficiencyClass\\":" + eff + ",\\"mask\\":\\"" + mask.ToString("X") + "\\",\\"group\\":" + group + ",\\"groupCount\\":" + gc + "}");',
  '          firstCore = false;',
  '        } else if (rel == 2) {',
  '          byte level = Marshal.ReadByte(p, 8);',
  '          uint cacheSize = (uint)Marshal.ReadInt32(p, 12);',
  '          uint type = (uint)Marshal.ReadInt32(p, 16);',
  '          long mask = Marshal.ReadInt64(p, 48);',
  '          if (!firstCache) caches.Append(",");',
  '          caches.Append("{\\"level\\":" + level + ",\\"sizeBytes\\":" + cacheSize + ",\\"type\\":" + type + ",\\"mask\\":\\"" + mask.ToString("X") + "\\"}");',
  '          firstCache = false;',
  '        }',
  '        off += size;',
  '      }',
  '      cores.Append("]"); caches.Append("]");',
  '      return "{\\"cores\\":" + cores + ",\\"caches\\":" + caches + "}";',
  '    } finally { Marshal.FreeHGlobal(buf); }',
  '  }',
  '}',
  "'@",
  'Add-Type -TypeDefinition $src -Language CSharp',
  '[MyraaCpuTopo]::Get()'
].join('\n');

function maskToBigInt(hex) {
  try {
    const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
    return clean ? BigInt('0x' + clean) : 0n;
  } catch (e) {
    return 0n;
  }
}

function maskHex(hex) {
  const value = maskToBigInt(hex);
  return value > 0n ? '0x' + value.toString(16) : '0x0';
}

function countBits(value) {
  let n = value;
  let count = 0;
  while (n > 0n) {
    if (n & 1n) count += 1;
    n >>= 1n;
  }
  return count;
}

function mergeMasks(entries) {
  let merged = 0n;
  for (const entry of entries) merged |= maskToBigInt(entry.mask);
  return merged;
}

function analyzeCpuTopology(raw, cpu) {
  const fallback = {
    source: 'unavailable',
    hybrid: false,
    pCoreMask: null,
    eCoreMask: null,
    pCoreCount: null,
    eCoreCount: null,
    performanceClass: null,
    ccds: [],
    ccdCount: null,
    x3d: false,
    x3dMask: null,
    multiCcd: false
  };
  if (!raw || !Array.isArray(raw.cores) || raw.cores.length === 0) {
    // Heuristic fallback when the P/Invoke path is blocked.
    const model = String(cpu?.model || '').toLowerCase();
    const hybridGuess = cpu?.vendor === 'intel'
      && (/core\s*ultra|i[3579]-1[2-9]\d{2}|1[2-9]th\s*gen/i.test(model) || (cpu?.logicalCores || 0) >= 16);
    const x3dGuess = cpu?.vendor === 'amd' && /x3d|3d\s*v-?cache/i.test(model);
    return {
      ...fallback,
      hybrid: hybridGuess,
      x3d: x3dGuess,
      note: 'Topology API unavailable; values are model-name heuristics only.'
    };
  }

  const classes = [...new Set(raw.cores.map((c) => toInt(c.efficiencyClass, 0)))]
    .sort((a, b) => a - b);
  const hybrid = classes.length > 1;
  const performanceClass = hybrid ? classes[classes.length - 1] : classes[0] ?? null;

  const pEntries = hybrid ? raw.cores.filter((c) => toInt(c.efficiencyClass, 0) === performanceClass) : [];
  const eEntries = hybrid ? raw.cores.filter((c) => toInt(c.efficiencyClass, 0) !== performanceClass) : [];
  const pMask = hybrid ? mergeMasks(pEntries) : null;
  const eMask = hybrid ? mergeMasks(eEntries) : null;

  const l3 = (Array.isArray(raw.caches) ? raw.caches : [])
    .filter((c) => toInt(c.level, 0) === 3 && toInt(c.type, -1) === 0)
    .map((c) => ({ mask: maskHex(c.mask), sizeBytes: toInt(c.sizeBytes, 0) }));

  const ccdMap = new Map();
  for (const cache of l3) {
    const existing = ccdMap.get(cache.mask);
    if (!existing || cache.sizeBytes > existing.sizeBytes) ccdMap.set(cache.mask, cache);
  }
  const ccds = [...ccdMap.values()].sort((a, b) => b.sizeBytes - a.sizeBytes);
  const largest = ccds[0];
  const smallest = ccds[ccds.length - 1];
  const x3d = Boolean(
    cpu?.vendor === 'amd'
    && ccds.length >= 2
    && largest
    && smallest
    && largest.sizeBytes >= smallest.sizeBytes * 1.5
  );

  return {
    source: 'GetLogicalProcessorInformationEx',
    hybrid,
    pCoreMask: pMask === null ? null : '0x' + pMask.toString(16),
    eCoreMask: eMask === null ? null : '0x' + eMask.toString(16),
    // One RelationProcessorCore record == one physical core; masks are logical CPUs.
    pCoreCount: hybrid ? pEntries.length : null,
    eCoreCount: hybrid ? eEntries.length : null,
    pCoreLogical: pMask === null ? null : countBits(pMask),
    eCoreLogical: eMask === null ? null : countBits(eMask),
    performanceClass,
    ccds,
    ccdCount: ccds.length || null,
    x3d,
    x3dMask: x3d ? largest.mask : null,
    multiCcd: ccds.length > 1
  };
}

async function collectCpuTopology(cpu) {
  const raw = await runPsJson(TOPOLOGY_PS, 20000);
  return analyzeCpuTopology(raw, cpu);
}

// ---------------------------------------------------------------------------
// GPU
// ---------------------------------------------------------------------------

const GPU_PS = [
  "$ErrorActionPreference='SilentlyContinue'",
  `$classKey='HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'`,
  '$vram=@{}',
  'Get-ChildItem $classKey | ForEach-Object {',
  '  $desc=(Get-ItemProperty $_.PSPath -Name DriverDesc).DriverDesc',
  '  if ($desc) { $qw=(Get-ItemProperty $_.PSPath -Name "HardwareInformation.qwMemorySize")."HardwareInformation.qwMemorySize"; if ($qw) { $vram[$desc]=[int64]$qw } }',
  '}',
  '$arr=@(Get-CimInstance Win32_VideoController | ForEach-Object {',
  '  $name=$_.Name; $mem=$_.AdapterRAM',
  '  if ($vram.ContainsKey($name)) { $mem=$vram[$name] }',
  '  [pscustomobject]@{',
  '    name=$name; vendor=$_.AdapterCompatibility; vramBytes=[int64]$mem;',
  '    driverVersion=$_.DriverVersion; driverDate=$_.DriverDate; pnpId=$_.PNPDeviceID;',
  '    refreshRate=$_.CurrentRefreshRate; width=$_.CurrentHorizontalResolution; height=$_.CurrentVerticalResolution;',
  '    status=$_.Status; videoProcessor=$_.VideoProcessor',
  '  }',
  '})',
  'ConvertTo-Json -InputObject $arr -Depth 4 -Compress'
].join('\n');

function classifyGpu(name, vendor) {
  const text = `${name || ''} ${vendor || ''}`.toLowerCase();
  if (/microsoft basic|remote display|virtual|parsec|spacedesk/.test(text)) {
    return { kind: 'virtual', discrete: false, integrated: false };
  }
  const nvidia = /nvidia|geforce|rtx|gtx|quadro/.test(text);
  const intelDiscrete = /arc\s*[ab]\d|arc\(tm\)|arc\s*pro/.test(text);
  const amdDiscrete = /radeon\s*(rx|pro|vii)|firepro|instinct/.test(text);
  const integrated = /intel.*(uhd|iris|hd graphics|xe graphics)|radeon.*(graphics|vega\s*\d|680m|780m|760m|740m|660m|610m)|apu/i.test(text)
    && !intelDiscrete
    && !amdDiscrete;
  const discrete = nvidia || intelDiscrete || amdDiscrete || (!integrated && /radeon/.test(text) && !/graphics/i.test(text));
  // Word boundaries matter: "Corporation" contains "ati", "AMD" must be a token.
  let gpuVendor = 'other';
  if (nvidia) gpuVendor = 'nvidia';
  else if (/\bamd\b|radeon|\bati\b|advanced micro devices/.test(text)) gpuVendor = 'amd';
  else if (/\bintel\b/.test(text)) gpuVendor = 'intel';
  return {
    vendor: gpuVendor,
    kind: discrete ? 'discrete' : (integrated ? 'integrated' : 'unknown'),
    discrete: Boolean(discrete),
    integrated: Boolean(integrated)
  };
}

async function collectGpuInfo() {
  const raw = await runPsJson(GPU_PS, 15000);
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  const adapters = list.map((g) => {
    const cls = classifyGpu(g.name, g.vendor);
    return {
      name: String(g.name || '').trim(),
      vendorName: String(g.vendor || '').trim(),
      vendor: cls.vendor,
      kind: cls.kind,
      discrete: cls.discrete,
      integrated: cls.integrated,
      vramMb: toInt(g.vramBytes, 0) ? Math.round(toInt(g.vramBytes, 0) / 1048576) : null,
      driverVersion: String(g.driverVersion || '').trim(),
      driverDate: String(g.driverDate || '').trim(),
      pnpId: String(g.pnpId || '').trim(),
      refreshRateHz: toInt(g.refreshRate, null),
      resolution: (g.width && g.height) ? `${g.width}x${g.height}` : null,
      status: String(g.status || '').trim()
    };
  }).filter((a) => a.name && a.kind !== 'virtual');

  const discrete = adapters.filter((a) => a.discrete);
  const integrated = adapters.filter((a) => a.integrated);
  const primary = discrete[0] || adapters[0] || null;
  const display = adapters.find((a) => a.refreshRateHz) || null;

  return {
    adapters,
    primary,
    primaryVendor: primary?.vendor || 'other',
    hasDiscreteGpu: discrete.length > 0,
    hasIntegratedGpu: integrated.length > 0,
    isHybridGpu: discrete.length > 0 && integrated.length > 0,
    discreteVendors: [...new Set(discrete.map((a) => a.vendor))],
    display: {
      refreshRateHz: display?.refreshRateHz || null,
      resolution: display?.resolution || null,
      vrr: 'unknown'
    }
  };
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

const MEMORY_PS = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$arr=@(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {',
  '  [pscustomobject]@{',
  '    capacityBytes=[int64]$_.Capacity; speed=$_.Speed; configuredClockSpeed=$_.ConfiguredClockSpeed;',
  '    manufacturer=$_.Manufacturer; partNumber=$_.PartNumber; deviceLocator=$_.DeviceLocator;',
  '    smbiosMemoryType=$_.SMBIOSMemoryType; formFactor=$_.FormFactor',
  '  }',
  '})',
  'ConvertTo-Json -InputObject $arr -Depth 4 -Compress'
].join('\n');

function memoryTypeName(code) {
  const map = {
    20: 'DDR', 21: 'DDR2', 22: 'DDR2 FB-DIMM', 24: 'DDR3', 26: 'DDR4', 27: 'LPDDR', 28: 'LPDDR2',
    29: 'LPDDR3', 30: 'LPDDR4', 34: 'DDR5', 35: 'LPDDR5'
  };
  return map[toInt(code, 0)] || 'unknown';
}

async function collectMemoryInfo() {
  const raw = await runPsJson(MEMORY_PS, 15000);
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  const modules = list.map((m) => ({
    capacityMb: toInt(m.capacityBytes, 0) ? Math.round(toInt(m.capacityBytes, 0) / 1048576) : null,
    speedMhz: toInt(m.speed, null),
    configuredMhz: toInt(m.configuredClockSpeed, null),
    manufacturer: String(m.manufacturer || '').trim(),
    partNumber: String(m.partNumber || '').trim(),
    slot: String(m.deviceLocator || '').trim(),
    type: memoryTypeName(m.smbiosMemoryType)
  })).filter((m) => m.capacityMb);

  const ratedSpeeds = modules.map((m) => m.speedMhz).filter((v) => v && v > 0);
  const configuredSpeeds = modules.map((m) => m.configuredMhz).filter((v) => v && v > 0);
  const ratedSpeedMhz = ratedSpeeds.length ? Math.max(...ratedSpeeds) : null;
  const configuredSpeedMhz = configuredSpeeds.length ? Math.max(...configuredSpeeds) : null;
  const totalMb = Math.round(os.totalmem() / 1048576);

  return {
    totalMb,
    freeMb: Math.round(os.freemem() / 1048576),
    moduleCount: modules.length,
    channels: modules.length >= 2 ? (modules.length >= 4 ? 'quad-or-more' : 'dual') : (modules.length === 1 ? 'single' : 'unknown'),
    ratedSpeedMhz,
    configuredSpeedMhz,
    belowRatedSpeed: Boolean(ratedSpeedMhz && configuredSpeedMhz && configuredSpeedMhz < ratedSpeedMhz * 0.95),
    modules
  };
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const STORAGE_PS = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$phys=@(Get-CimInstance -Namespace "root\\Microsoft\\Windows\\Storage" -ClassName MSFT_PhysicalDisk | ForEach-Object {',
  '  [pscustomobject]@{ friendlyName=$_.FriendlyName; mediaType=$_.MediaType; busType=$_.BusType; sizeBytes=[int64]$_.Size; health=$_.HealthStatus; spindleSpeed=$_.SpindleSpeed }',
  '})',
  '$vols=@(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {',
  '  [pscustomobject]@{ deviceId=$_.DeviceID; sizeBytes=[int64]$_.Size; freeBytes=[int64]$_.FreeSpace; fs=$_.FileSystem; label=$_.VolumeName }',
  '})',
  'ConvertTo-Json -InputObject ([pscustomobject]@{ physical=$phys; volumes=$vols }) -Depth 5 -Compress'
].join('\n');

function mediaTypeName(code) {
  const n = toInt(code, 0);
  if (n === 3) return 'hdd';
  if (n === 4) return 'ssd';
  if (n === 5) return 'scm';
  return 'unspecified';
}

function busTypeName(code) {
  const map = { 3: 'ata', 7: 'usb', 8: 'raid', 10: 'sas', 11: 'sata', 17: 'nvme', 18: 'scsi' };
  return map[toInt(code, 0)] || 'unknown';
}

async function collectStorageInfo() {
  const raw = (await runPsJson(STORAGE_PS, 15000)) || {};
  const physical = (Array.isArray(raw.physical) ? raw.physical : []).map((d) => ({
    name: String(d.friendlyName || '').trim(),
    mediaType: mediaTypeName(d.mediaType),
    busType: busTypeName(d.busType),
    sizeGb: toInt(d.sizeBytes, 0) ? Math.round(toInt(d.sizeBytes, 0) / 1073741824) : null,
    health: toInt(d.health, null),
    rpm: toInt(d.spindleSpeed, null)
  }));
  const volumes = (Array.isArray(raw.volumes) ? raw.volumes : []).map((v) => ({
    drive: String(v.deviceId || '').trim(),
    label: String(v.label || '').trim(),
    fs: String(v.fs || '').trim(),
    sizeGb: toInt(v.sizeBytes, 0) ? Math.round(toInt(v.sizeBytes, 0) / 1073741824) : null,
    freeGb: toInt(v.freeBytes, 0) ? Math.round(toInt(v.freeBytes, 0) / 1073741824) : null
  })).filter((v) => v.drive);

  const systemDrive = (process.env.SystemDrive || 'C:').toUpperCase();
  const systemVolume = volumes.find((v) => v.drive.toUpperCase() === systemDrive) || null;
  const hasHdd = physical.some((d) => d.mediaType === 'hdd');
  const hasNvme = physical.some((d) => d.busType === 'nvme');

  return {
    physical,
    volumes,
    systemDrive,
    systemVolume,
    hasHdd,
    hasNvme,
    fastestMedia: hasNvme ? 'nvme' : (physical.some((d) => d.mediaType === 'ssd') ? 'ssd' : (hasHdd ? 'hdd' : 'unknown')),
    systemFreeGb: systemVolume?.freeGb ?? null,
    lowDiskSpace: Boolean(systemVolume?.freeGb != null && systemVolume.freeGb < 15)
  };
}

// ---------------------------------------------------------------------------
// Platform / capability graph
// ---------------------------------------------------------------------------

async function collectPlatformInfo(system, gpu) {
  const [hagsMode, gameModeAllow, gameModeAuto, vbsEnabled, hvciEnabled, powerScheme, schemeCount] =
    await Promise.all([
      queryRegDword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\GraphicsDrivers', 'HwSchMode'),
      queryRegDword('HKCU\\Software\\Microsoft\\GameBar', 'AllowAutoGameMode'),
      queryRegDword('HKCU\\Software\\Microsoft\\GameBar', 'AutoGameModeEnabled'),
      queryRegDword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard', 'EnableVirtualizationBasedSecurity'),
      queryRegDword('HKLM\\SYSTEM\\CurrentControlSet\\Control\\DeviceGuard\\Scenarios\\HypervisorEnforcedCodeIntegrity', 'Enabled'),
      getActivePowerScheme(),
      listPowerSchemeCount()
    ]);

  const osBuild = system.osBuild || 0;
  const powerCapabilities = powerScheme?.guid
    ? await getProcessorPowerCapabilities(powerScheme.guid)
    : { coreParking: false, coreParking1: false, perfBoostMode: false, perfBoostPolicy: false, perfEpp: false, sysCoolPol: false };

  return {
    isWindows: isWindows(),
    isElevated: system.isElevated,
    isLaptop: system.isLaptop,
    onBattery: system.onBattery,
    osBuild,
    osCaption: system.osCaption,
    osVersion: system.osVersion,
    hagsMode,
    hagsState: hagsMode === 2 ? 'enabled' : (hagsMode === 1 ? 'disabled' : 'default'),
    hagsEnabled: hagsMode === 2,
    gameModeConfigured: gameModeAllow !== null || gameModeAuto !== null,
    // Windows enables Game Mode by default; only an explicit 0 means off.
    gameModeEnabled: gameModeAllow !== 0 && gameModeAuto !== 0,
    vbsEnabled: vbsEnabled === 1,
    hvciEnabled: hvciEnabled === 1,
    activePowerScheme: powerScheme,
    powerSchemeCount: schemeCount,
    powerCapabilities,
    display: gpu.display,
    capabilities: {
      canReadWmi: Boolean(system.manufacturer || system.model),
      canReadCpuTopology: true,
      supportsHags: osBuild >= 19041,
      supportsWindowedOptimizations: osBuild >= 22000,
      supportsTimerResolution: true,
      supportsGpuPreference: isWindows(),
      supportsSwapEffectUpgrade: osBuild >= 22000,
      supportsCoreParking: Boolean(powerCapabilities.coreParking || powerCapabilities.coreParking1),
      supportsPerfBoost: Boolean(powerCapabilities.perfBoostMode),
      supportsPerfEpp: Boolean(powerCapabilities.perfEpp),
      supportsSysCoolPol: Boolean(powerCapabilities.sysCoolPol),
      requiresElevationForKernelTweaks: true,
      hasDiscreteGpu: gpu.hasDiscreteGpu,
      isHybridGpu: gpu.isHybridGpu
    }
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

async function collectHardwareProfile({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedProfile && Date.now() - cachedProfileAt < CACHE_TTL_MS) {
    return cachedProfile;
  }

  const system = await collectSystemInfo();
  const [topology, gpu, memory, storage] = await Promise.all([
    collectCpuTopology(system.cpu),
    collectGpuInfo(),
    collectMemoryInfo(),
    collectStorageInfo()
  ]);
  const platform = await collectPlatformInfo(system, gpu);

  const cpuClass = classifyCpuClass(system.cpu, topology, gpu);
  const gpuClass = classifyGpuClass(gpu, platform);
  const memoryClass = memory.totalMb < 12000 ? 'low' : (memory.totalMb < 24000 ? 'standard' : 'ample');
  const storageClass = storage.fastestMedia;

  cachedProfile = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    collectedAt: new Date().toISOString(),
    platform,
    cpu: {
      ...system.cpu,
      topology,
      class: cpuClass
    },
    gpu: {
      ...gpu,
      class: gpuClass
    },
    memory: {
      ...memory,
      class: memoryClass
    },
    storage: {
      ...storage,
      class: storageClass
    },
    system: {
      manufacturer: system.manufacturer,
      model: system.model,
      biosVersion: system.biosVersion
    },
    hardwareClass: {
      cpu: cpuClass,
      gpu: gpuClass,
      memory: memoryClass,
      storage: storageClass,
      platform: system.isLaptop ? (system.onBattery ? 'laptop-battery' : 'laptop-ac') : 'desktop'
    }
  };
  cachedProfileAt = Date.now();
  return cachedProfile;
}

function classifyCpuClass(cpu, topology, gpu = null) {
  const vendor = cpu.vendor;
  if (vendor === 'amd') {
    if (/threadripper|epyc/i.test(cpu.model)) return 'amd-hedt';
    if (topology.x3d) return 'amd-x3d';
    if (gpu && !gpu.hasDiscreteGpu && gpu.hasIntegratedGpu) return 'amd-apu';
    if (topology.multiCcd) return 'amd-multi-ccd';
    if (/ryzen/i.test(cpu.model)) return 'amd-ryzen-single-ccd';
    return 'amd-apu';
  }
  if (vendor === 'intel') {
    if (/core\s*ultra/i.test(cpu.model)) return topology.hybrid ? 'intel-core-ultra-hybrid' : 'intel-core-ultra';
    if (topology.hybrid) return 'intel-hybrid';
    return 'intel-standard';
  }
  return 'unknown';
}

function classifyGpuClass(gpu, platform) {
  if (!gpu.primary) return 'none';
  const vendor = gpu.primary.vendor;
  const isLaptop = platform.isLaptop;
  if (vendor === 'nvidia') return isLaptop ? 'nvidia-laptop' : 'nvidia-desktop';
  if (vendor === 'amd') {
    if (!gpu.hasDiscreteGpu) return 'amd-apu';
    return isLaptop ? 'amd-laptop' : 'amd-desktop';
  }
  if (vendor === 'intel') {
    if (!gpu.hasDiscreteGpu) return 'intel-igpu';
    return isLaptop ? 'intel-arc-laptop' : 'intel-arc-desktop';
  }
  return 'unknown';
}

function clearHardwareProfileCache() {
  cachedProfile = null;
  cachedProfileAt = 0;
}

/**
 * Best-effort, read-only engine/anti-cheat hints for a game executable.
 * Used by the plan resolver; never launches or modifies anything.
 */
function detectGameHints(exePath) {
  const hints = {
    exePath: exePath || '',
    directory: '',
    engine: 'unknown',
    apiHints: [],
    antiCheat: [],
    launcher: null
  };
  if (!exePath) return hints;

  let dir = '';
  try {
    dir = path.dirname(exePath);
  } catch (e) {
    return hints;
  }
  hints.directory = dir;
  if (!fs.existsSync(dir)) return hints;

  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return hints;
  }
  const names = entries.map((e) => e.name);
  const lower = names.map((n) => n.toLowerCase());
  const has = (needle) => lower.some((n) => n.includes(needle));

  if (has('unityplayer.dll') || has('gamemanager.dll')) hints.engine = 'unity';
  else if (has('unrealengine') || has('ue4game') || has('ue5game')) hints.engine = 'unreal';
  if (hints.engine === 'unknown' && /(?:^|[-_ ])shipping\.exe$|win64-shipping/i.test(path.basename(exePath))) {
    hints.engine = 'unreal';
  }

  if (has('d3d12.dll') || has('d3d12core.dll')) hints.apiHints.push('dx12');
  if (has('d3d11.dll')) hints.apiHints.push('dx11');
  if (has('vulkan-1.dll')) hints.apiHints.push('vulkan');
  if (has('nvngx_dlss.dll')) hints.apiHints.push('dlss');
  if (has('amd_fidelityfx')) hints.apiHints.push('fsr');

  if (has('easyanticheat')) hints.antiCheat.push('easy-anticheat');
  if (has('battleye')) hints.antiCheat.push('battleye');
  if (has('vgk.sys') || has('vanguard')) hints.antiCheat.push('vanguard');
  if (has('denuvo')) hints.antiCheat.push('denuvo');

  const launcherName = names.find((n) => /^(steam_api64|steam_api|galaxy64|eossdk-win64-shipping|epicgameslauncher)\.dll$/i.test(n));
  if (launcherName) hints.launcher = launcherName.toLowerCase();

  return hints;
}

module.exports = {
  collectHardwareProfile,
  clearHardwareProfileCache,
  classifyCpuClass,
  classifyGpuClass,
  analyzeCpuTopology,
  detectGameHints,
  PROFILE_SCHEMA_VERSION
};

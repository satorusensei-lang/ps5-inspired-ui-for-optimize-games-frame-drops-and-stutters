/* ==========================================================================
   vendor-telemetry.cjs
   Read-only performance telemetry used by the hardware audit.

   Sources:
     - Windows CIM performance classes (vendor neutral)
     - NVIDIA NVML via `nvidia-smi` (read-only query, no clock/power writes)
     - Windows event log (WHEA / bugchecks)

   Every probe fails soft. Telemetry is diagnostic only and never drives an
   automatic change; the scheduler consumes it as advisory signals.
   ========================================================================== */

const {
  isWindows,
  runPowerShellJson,
  execFileAsync,
  toFiniteNumber
} = require('./win-utils.cjs');

const TELEMETRY_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'SilentlyContinue'

$cpuPerf = @()
try {
  $cpuPerf = @(Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation |
    Where-Object { $_.Name -eq '_Total' } |
    Select-Object Name, PercentProcessorPerformance, PercentProcessorUtility, PercentProcessorTime, ProcessorFrequency, PercentPrivilegedTime)
} catch {}

$thermal = @()
try {
  $thermal = @(Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation |
    Select-Object Name, Temperature, HighPrecisionTemperature, ThrottleReasons)
} catch {}

$mem = $null
try {
  $mem = Get-CimInstance Win32_PerfFormattedData_PerfOS_Memory |
    Select-Object AvailableMBytes, PagesPerSec, PageFaultsPerSec, CommittedBytes, CommitLimit
} catch {}

$disk = $null
try {
  $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk |
    Where-Object { $_.Name -eq '_Total' } |
    Select-Object PercentDiskTime, AvgDiskQueueLength, DiskReadsPerSec, DiskWritesPerSec
} catch {}

$gpuEngines = @()
try {
  $gpuEngines = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine |
    Where-Object { $_.UtilizationPercentage -gt 0 } |
    Sort-Object UtilizationPercentage -Descending |
    Select-Object -First 24 Name, UtilizationPercentage)
} catch {}

$gpuMemory = @()
try {
  $gpuMemory = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory |
    Select-Object Name, DedicatedUsage, SharedUsage, TotalCommitted)
} catch {}

$whea = @()
try {
  $since = (Get-Date).AddHours(-24)
  $whea = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-WHEA-Logger'; StartTime = $since } -ErrorAction SilentlyContinue |
    Select-Object -First 20 Id, LevelDisplayName, TimeCreated, ProviderName)
} catch {}

$bugchecks = @()
try {
  $since7 = (Get-Date).AddDays(-7)
  $bugchecks = @(Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 1001; StartTime = $since7 } -ErrorAction SilentlyContinue |
    Select-Object -First 10 Id, TimeCreated, ProviderName)
} catch {}

[ordered]@{
  cpu = @($cpuPerf)
  thermal = @($thermal)
  memory = $mem
  disk = $disk
  gpuEngines = @($gpuEngines)
  gpuMemory = @($gpuMemory)
  whea = @($whea)
  bugchecks = @($bugchecks)
} | ConvertTo-Json -Depth 5 -Compress
`;

const NVIDIA_QUERY_FIELDS = [
  'name',
  'driver_version',
  'temperature.gpu',
  'utilization.gpu',
  'utilization.memory',
  'memory.total',
  'memory.used',
  'power.draw',
  'power.limit',
  'clocks.current.graphics',
  'clocks.current.memory',
  'pstate'
].join(',');

function cleanNumber(value) {
  const num = toFiniteNumber(String(value ?? '').replace(/\[[^\]]*\]/g, ''));
  return num === null || Number.isNaN(num) ? null : num;
}

function parseNvidiaSmi(stdout) {
  const line = String(stdout || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .find(Boolean);
  if (!line) return null;
  const parts = line.split(',').map(p => p.trim());
  if (parts.length < 12) return null;

  return {
    name: parts[0],
    driverVersion: parts[1],
    temperatureC: cleanNumber(parts[2]),
    utilizationGpu: cleanNumber(parts[3]),
    utilizationMemory: cleanNumber(parts[4]),
    memoryTotalMb: cleanNumber(parts[5]),
    memoryUsedMb: cleanNumber(parts[6]),
    powerDrawW: cleanNumber(parts[7]),
    powerLimitW: cleanNumber(parts[8]),
    graphicsClockMhz: cleanNumber(parts[9]),
    memoryClockMhz: cleanNumber(parts[10]),
    pstate: parts[11] || null,
    readOnly: true
  };
}

async function getNvidiaTelemetry(hardware) {
  if (!isWindows()) return null;
  const adapters = Array.isArray(hardware?.gpu?.adapters)
    ? hardware.gpu.adapters
    : (Array.isArray(hardware?.gpus) ? hardware.gpus : []);
  const hasNvidia = adapters.some(g => g?.vendor === 'nvidia' && g?.kind !== 'virtual' && !g?.isVirtual);
  if (!hasNvidia) return null;

  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi.exe',
      [`--query-gpu=${NVIDIA_QUERY_FIELDS}`, '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 4000, maxBuffer: 64 * 1024 }
    );
    return parseNvidiaSmi(stdout);
  } catch (e) {
    return null;
  }
}

function parseThermal(rawThermal) {
  const zones = [];
  for (const zone of Array.isArray(rawThermal) ? rawThermal : []) {
    const raw = Number(zone?.Temperature);
    if (!Number.isFinite(raw) || raw < 2000 || raw > 5000) continue;
    zones.push({
      name: zone?.Name || '',
      temperatureC: Math.round((raw / 10 - 273.15) * 10) / 10,
      throttleReasons: Number(zone?.ThrottleReasons) || 0
    });
  }
  const maxTempC = zones.length ? Math.max(...zones.map(z => z.temperatureC)) : null;
  const throttledZones = zones.filter(z => z.throttleReasons > 0);
  return { zones, maxTempC, throttledZones: throttledZones.length };
}

function parseGpuCounters(rawEngines, rawMemory) {
  const engines = [];
  const totalsByType = {};

  for (const entry of Array.isArray(rawEngines) ? rawEngines : []) {
    const name = String(entry?.Name || '');
    const utilization = Number(entry?.UtilizationPercentage) || 0;
    const typeMatch = name.match(/engtype_([a-z0-9]+)/i);
    const type = typeMatch ? typeMatch[1].toLowerCase() : 'unknown';
    engines.push({ name, type, utilization });
    totalsByType[type] = Math.min(100, (totalsByType[type] || 0) + utilization);
  }

  const maxUtilization = engines.length ? Math.max(...engines.map(e => e.utilization)) : 0;
  const adapterMemory = (Array.isArray(rawMemory) ? rawMemory : []).map(m => ({
    name: m?.Name || '',
    dedicatedUsageBytes: Number(m?.DedicatedUsage) || null,
    sharedUsageBytes: Number(m?.SharedUsage) || null,
    totalCommittedBytes: Number(m?.TotalCommitted) || null
  }));

  const dedicatedUsageBytes = adapterMemory
    .map(m => m.dedicatedUsageBytes || 0)
    .reduce((max, v) => Math.max(max, v), 0) || null;

  return { engines, totalsByType, maxUtilization, adapterMemory, dedicatedUsageBytes };
}

function buildWarnings({ thermal, memory, whea, bugchecks, gpuWindows, nvidia }) {
  const warnings = [];
  if (thermal.maxTempC !== null && thermal.maxTempC >= 95) {
    warnings.push({
      id: 'thermal.high',
      severity: 'warning',
      message: `A thermal zone reached ${thermal.maxTempC} C. Sustained temperatures near the limit cause clock drops and stutter.`
    });
  }
  if (thermal.throttledZones > 0) {
    warnings.push({
      id: 'thermal.throttle',
      severity: 'warning',
      message: 'Windows reports an active thermal throttle reason on at least one zone.'
    });
  }
  if (whea.length > 0) {
    warnings.push({
      id: 'whea.errors',
      severity: 'warning',
      message: `${whea.length} WHEA hardware error event(s) in the last 24 hours. Investigate cooling, RAM, or a failing component.`
    });
  }
  if (bugchecks.length > 0) {
    warnings.push({
      id: 'bugcheck.recent',
      severity: 'info',
      message: `${bugchecks.length} unexpected shutdown/bugcheck event(s) in the last 7 days.`
    });
  }
  if (Number(memory.availableMBytes) > 0 && Number(memory.availableMBytes) < 1024) {
    warnings.push({
      id: 'memory.low',
      severity: 'warning',
      message: 'Less than 1 GB of physical memory is available. Background load is likely to cause page-file stutter.'
    });
  }
  if (nvidia?.temperatureC !== null && nvidia?.temperatureC >= 88) {
    warnings.push({
      id: 'gpu.thermal.high',
      severity: 'warning',
      message: `NVIDIA GPU is at ${nvidia.temperatureC} C. Check laptop cooling or desktop airflow.`
    });
  }
  if (nvidia?.powerLimitW && nvidia?.powerDrawW && nvidia.powerDrawW >= nvidia.powerLimitW * 0.98) {
    warnings.push({
      id: 'gpu.power.limit',
      severity: 'info',
      message: 'The GPU is drawing at its power limit. Performance may be limited by the board power target, not scheduling.'
    });
  }
  if (gpuWindows.maxUtilization >= 98) {
    warnings.push({
      id: 'gpu.utilization.saturated',
      severity: 'info',
      message: 'The GPU was at ~100% utilization during sampling, so the title is GPU-bound at that moment.'
    });
  }
  return warnings;
}

async function getVendorTelemetry(hardware) {
  const empty = {
    collectedAt: new Date().toISOString(),
    available: false,
    cpu: {
      percentPerformance: null,
      percentUtility: null,
      percentProcessorTime: null,
      frequencyMhz: null
    },
    thermal: { zones: [], maxTempC: null, throttledZones: 0 },
    memory: {
      availableMBytes: null,
      pagesPerSec: null,
      pageFaultsPerSec: null,
      committedBytes: null,
      commitLimit: null
    },
    disk: {
      percentDiskTime: null,
      avgDiskQueueLength: null,
      diskReadsPerSec: null,
      diskWritesPerSec: null
    },
    gpu: {
      windows: { engines: [], totalsByType: {}, maxUtilization: 0, adapterMemory: [], dedicatedUsageBytes: null },
      nvidia: null
    },
    events: { whea: [], bugchecks: [] },
    warnings: []
  };

  if (!isWindows()) return empty;

  const [raw, nvidia] = await Promise.all([
    runPowerShellJson(TELEMETRY_SCRIPT, { timeoutMs: 15000 }).catch(() => null),
    getNvidiaTelemetry(hardware).catch(() => null)
  ]);

  if (!raw && !nvidia) return empty;

  const cpuEntry = Array.isArray(raw?.cpu) ? raw.cpu[0] : raw?.cpu;
  const thermal = parseThermal(raw?.thermal);
  const gpuWindows = parseGpuCounters(raw?.gpuEngines, raw?.gpuMemory);
  const memory = raw?.memory || {};
  const disk = raw?.disk || {};
  const whea = Array.isArray(raw?.whea) ? raw.whea : [];
  const bugchecks = Array.isArray(raw?.bugchecks) ? raw.bugchecks : [];

  const telemetry = {
    collectedAt: new Date().toISOString(),
    available: Boolean(raw || nvidia),
    cpu: {
      percentPerformance: cleanNumber(cpuEntry?.PercentProcessorPerformance),
      percentUtility: cleanNumber(cpuEntry?.PercentProcessorUtility),
      percentProcessorTime: cleanNumber(cpuEntry?.PercentProcessorTime),
      frequencyMhz: cleanNumber(cpuEntry?.ProcessorFrequency)
    },
    thermal,
    memory: {
      availableMBytes: cleanNumber(memory?.AvailableMBytes),
      pagesPerSec: cleanNumber(memory?.PagesPerSec),
      pageFaultsPerSec: cleanNumber(memory?.PageFaultsPerSec),
      committedBytes: cleanNumber(memory?.CommittedBytes),
      commitLimit: cleanNumber(memory?.CommitLimit)
    },
    disk: {
      percentDiskTime: cleanNumber(disk?.PercentDiskTime),
      avgDiskQueueLength: cleanNumber(disk?.AvgDiskQueueLength),
      diskReadsPerSec: cleanNumber(disk?.DiskReadsPerSec),
      diskWritesPerSec: cleanNumber(disk?.DiskWritesPerSec)
    },
    gpu: {
      windows: gpuWindows,
      nvidia
    },
    events: {
      whea: whea.map(e => ({
        id: e?.Id ?? null,
        level: e?.LevelDisplayName || '',
        time: e?.TimeCreated || null
      })),
      bugchecks: bugchecks.map(e => ({
        id: e?.Id ?? null,
        time: e?.TimeCreated || null
      }))
    }
  };

  telemetry.warnings = buildWarnings({
    thermal: telemetry.thermal,
    memory: telemetry.memory,
    whea: telemetry.events.whea,
    bugchecks: telemetry.events.bugchecks,
    gpuWindows: telemetry.gpu.windows,
    nvidia
  });

  return telemetry;
}

module.exports = {
  getVendorTelemetry,
  parseNvidiaSmi,
  parseGpuCounters
};

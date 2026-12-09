'use strict';

/**
 * Hardware-class-aware performance profile resolver.
 *
 * This module is pure: it takes the read-only hardware profile produced by
 * hardware-profile.cjs and returns a plan. It never touches the system.
 *
 * The plan is split into three tiers:
 *   safe     - reversible, low-risk, applied automatically by the boost engine
 *   optIn    - higher impact, explicit user consent, some need elevation/reboot
 *   guidance - things only the user or the GPU vendor driver should change
 */

const PLAN_SCHEMA_VERSION = 1;

function action(id, area, label, detail, rationale, extra = {}) {
  return {
    id,
    area,
    label,
    detail,
    rationale,
    reversible: extra.reversible !== false,
    requiresElevation: Boolean(extra.requiresElevation),
    requiresReboot: Boolean(extra.requiresReboot),
    risk: extra.risk || 'low'
  };
}

function blockedAction(id, area, label, reason) {
  return { id, area, label, reason };
}

function resolvePerformancePlan(hardware, options = {}) {
  const hw = hardware || {};
  const cpu = hw.cpu || {};
  const gpu = hw.gpu || {};
  const mem = hw.memory || {};
  const storage = hw.storage || {};
  const platform = hw.platform || {};
  const topology = cpu.topology || {};
  const cpuClass = hw.hardwareClass?.cpu || cpu.class || 'unknown';
  const gpuClass = hw.hardwareClass?.gpu || gpu.class || 'unknown';
  const isLaptop = Boolean(platform.isLaptop);
  const onBattery = Boolean(platform.onBattery);
  const elevated = Boolean(platform.isElevated);
  const osBuild = Number(platform.osBuild || 0);
  const win11 = osBuild >= 22000;

  const safe = [];
  const optIn = [];
  const guidance = [];
  const warnings = [];
  const blocked = [];
  const capabilities = platform.capabilities || {};
  const hasDiscreteGpu = Boolean(gpu.hasDiscreteGpu);
  const gameHints = options.gameHints || null;
  const antiCheat = Array.isArray(gameHints?.antiCheat) ? gameHints.antiCheat : [];
  const antiCheatPresent = antiCheat.length > 0;

  // --- Power & CPU scheduling ---------------------------------------------
  safe.push(action(
    'power-plan',
    'power',
    onBattery ? 'Balanced power plan while on battery' : 'High Performance / Ultimate power plan',
    onBattery
      ? 'Keep the balanced plan; do not force maximum clocks on battery.'
      : 'Switch to the highest available built-in performance plan for the game session.',
    'Prevents downclocking during load without changing firmware limits.',
    { requiresElevation: false }
  ));

  if (!onBattery) {
    if (capabilities.supportsCoreParking !== false) {
      safe.push(action(
        'core-unpark',
        'power',
        'Unpark CPU cores',
        'Set CPMINCORES / CPMINCORES1 to 100% for the active plan.',
        'Parked cores cause wake-up latency spikes on short frame bursts.',
        { requiresElevation: true }
      ));
    } else {
      blocked.push(blockedAction('core-unpark', 'power', 'Unpark CPU cores', 'The active power plan/driver does not expose the core parking setting.'));
    }

    if (capabilities.supportsPerfEpp !== false) {
      safe.push(action(
        'perf-epp',
        'power',
        'Energy Performance Preference = maximum performance',
        'Set PERFEPP to 0 for the active plan.',
        'Lets the CPU ramp to its highest P-state immediately instead of drifting.',
        { requiresElevation: true }
      ));
    } else {
      blocked.push(blockedAction('perf-epp', 'power', 'Energy Performance Preference', 'The active power plan/driver does not expose PERFEPP.'));
    }

    if (!isLaptop) {
      if (capabilities.supportsPerfBoost !== false) {
        safe.push(action(
          'perf-boost',
          'power',
          'Aggressive boost mode + 100% boost policy',
          'Set PERFBOOSTMODE and PERFBOOSTPOL for the active plan.',
          'Removes boost-hysteresis stalls on desktop CPUs with headroom.',
          { requiresElevation: true }
        ));
      } else {
        blocked.push(blockedAction('perf-boost', 'power', 'Aggressive boost mode', 'The active power plan/driver does not expose processor boost mode.'));
      }
    }
  }

  if (isLaptop) {
    if (capabilities.supportsSysCoolPol !== false) {
      safe.push(action(
        'active-cooling',
        'thermal',
        'System cooling policy = Active',
        'Prefer fan ramp over clock throttling while plugged in.',
        'Thermal throttling is a common laptop stutter source; active cooling prevents it.',
        { requiresElevation: true }
      ));
    } else {
      blocked.push(blockedAction('active-cooling', 'thermal', 'System cooling policy', 'The active power plan/driver does not expose the cooling policy setting.'));
    }
  }

  safe.push(action(
    'win32-priority',
    'scheduler',
    'Win32PrioritySeparation = 26',
    'Favor the foreground game thread quantum.',
    'Improves foreground responsiveness without starving audio/DWM.',
    { requiresElevation: true }
  ));
  safe.push(action(
    'power-throttling-off',
    'scheduler',
    'Disable Power Throttling for the session',
    'Set PowerThrottlingOff = 1.',
    'Stops Windows from downclocking background game threads.',
    { requiresElevation: true }
  ));
  safe.push(action(
    'game-priority',
    'scheduler',
    'Game process = ABOVE_NORMAL + EcoQoS off + I/O priority',
    'Elevate the running game PID only.',
    'ABOVE_NORMAL protects audio/input while removing CPU contention.',
    { requiresElevation: true }
  ));

  // --- Windows gaming features --------------------------------------------
  safe.push(action(
    'game-mode',
    'windows',
    'Enable Windows Game Mode',
    'AllowAutoGameMode + AutoGameModeEnabled = 1.',
    'Prioritizes the game and suppresses background work.',
    {}
  ));
  safe.push(action(
    'game-dvr-off',
    'windows',
    'Disable Game DVR background capture',
    'GameDVR_Enabled + AppCaptureEnabled = 0 for the session.',
    'Background capture adds frame-time spikes and disk I/O.',
    {}
  ));
  safe.push(action(
    'fso-off',
    'windows',
    'Disable fullscreen optimizations for the game exe',
    'Per-exe compatibility flag.',
    'Avoids the extra composition path for exclusive-fullscreen titles.',
    {}
  ));
  if (hasDiscreteGpu) {
    safe.push(action(
      'gpu-preference',
      'gpu',
      'Force the discrete GPU for the game exe',
      'Per-exe UserGpuPreferences GpuPreference=2, preserving existing tokens.',
      'Hybrid systems otherwise may run the game on the integrated GPU.',
      {}
    ));
  } else {
    blocked.push(blockedAction('gpu-preference', 'gpu', 'Force the discrete GPU', 'No discrete GPU was detected.'));
  }

  if (win11) {
    safe.push(action(
      'swap-effect-upgrade',
      'gpu',
      'Enable Optimizations for windowed games',
      'Add SwapEffectUpgradeEnable=1 to the per-exe GPU preference tokens.',
      'Reduces borderless/windowed latency and some composition stutter on Windows 11.',
      {}
    ));
  }

  // --- Memory / background ------------------------------------------------
  safe.push(action(
    'helper-throttle',
    'memory',
    'Throttle known background helpers',
    'Lower priority/EcoQoS for indexers, updaters and store helpers; never kill anti-cheat, drivers or audio.',
    'Cuts disk/CPU contention without breaking services.',
    {}
  ));
  safe.push(action(
    'standby-trim',
    'memory',
    'Trim standby list + helper working sets',
    'Purge standby memory and trim only helper processes at boost start and on a slow interval.',
    'Reduces page-in stalls on 8-16 GB systems. Never trims the game process.',
    { requiresElevation: true }
  ));

  // --- Network ------------------------------------------------------------
  safe.push(action(
    'network-latency',
    'network',
    'Lower network latency for active adapters',
    'Disable Nagle (TcpAckFrequency/TCPNoDelay) and raise NetworkThrottlingIndex.',
    'Helps online games and store downloads; no effect on offline titles.',
    { requiresElevation: true }
  ));
  safe.push(action(
    'mmcss',
    'scheduler',
    'MMCSS SystemResponsiveness = 10',
    'Reserve less CPU for background multimedia tasks.',
    'Reduces audio-thread preemption spikes during gameplay.',
    { requiresElevation: true }
  ));

  // --- Opt-in -------------------------------------------------------------
  if (capabilities.supportsHags && hasDiscreteGpu) {
    optIn.push(action(
      'hags',
      'gpu',
      platform.hagsEnabled ? 'Hardware-accelerated GPU scheduling (already on)' : 'Enable Hardware-accelerated GPU scheduling',
      'Set HwSchMode = 2 and reboot.',
      'Can reduce submission latency on modern NVIDIA/AMD/Intel GPUs; helps some titles, neutral on others.',
      { requiresElevation: true, requiresReboot: true, risk: 'medium' }
    ));
  } else if (!hasDiscreteGpu) {
    blocked.push(blockedAction('hags', 'gpu', 'Hardware-accelerated GPU scheduling', 'No discrete GPU was detected.'));
  } else {
    blocked.push(blockedAction('hags', 'gpu', 'Hardware-accelerated GPU scheduling', 'This Windows build does not expose HAGS control.'));
  }

  if (capabilities.supportsTimerResolution !== false) {
    optIn.push(action(
      'timer-resolution',
      'scheduler',
      '1 ms timer resolution while a game runs',
      'Use timeBeginPeriod(1) only during gameplay, restore on exit.',
      'Reduces scheduler wake-up jitter for frame pacing; small power cost.',
      { risk: 'medium' }
    ));
  } else {
    blocked.push(blockedAction('timer-resolution', 'scheduler', '1 ms timer resolution', 'Timer resolution control is unavailable.'));
  }

  if (topology.hybrid) {
    if (antiCheatPresent) {
      blocked.push(blockedAction('pcore-affinity', 'scheduler', 'Pin the game to P-cores', `Blocked for anti-cheat titles (${antiCheat.join(', ')}).`));
    } else {
      optIn.push(action(
        'pcore-affinity',
        'scheduler',
        'Pin the game to P-cores',
        `P-core mask ${topology.pCoreMask || 'detected'}; leave Thread Director in charge by default.`,
        'Can help latency-sensitive titles, but hurts games that use E-cores for background work.',
        { risk: 'medium' }
      ));
    }
  }

  if (topology.x3d) {
    if (antiCheatPresent) {
      blocked.push(blockedAction('x3d-ccd-affinity', 'scheduler', 'Pin the game to the 3D V-Cache CCD', `Blocked for anti-cheat titles (${antiCheat.join(', ')}).`));
    } else {
      optIn.push(action(
        'x3d-ccd-affinity',
        'scheduler',
        'Pin the game to the 3D V-Cache CCD',
        `V-Cache mask ${topology.x3dMask || 'detected'}; default scheduler stays on.`,
        'Large gains in cache-sensitive games, losses in games that need both CCDs.',
        { risk: 'medium' }
      ));
    }
  } else if (topology.multiCcd) {
    if (antiCheatPresent) {
      blocked.push(blockedAction('ccd0-affinity', 'scheduler', 'Pin the game to CCD0', `Blocked for anti-cheat titles (${antiCheat.join(', ')}).`));
    } else {
      optIn.push(action(
        'ccd0-affinity',
        'scheduler',
        'Pin the game to CCD0',
        'Single-CCD affinity; default scheduler stays on.',
        'Reduces cross-CCD latency in some games; can reduce total available cores.',
        { risk: 'medium' }
      ));
    }
  }

  if (gpuClass === 'nvidia-desktop' && !isLaptop && !onBattery) {
    optIn.push(action(
      'nvidia-power-limit',
      'gpu',
      'Raise the NVIDIA power limit (desktop only)',
      'Use nvidia-smi -pl within the card firmware maximum, then restore on exit.',
      'Sustains boost clocks under long loads; no effect if already power-limited by thermals.',
      { requiresElevation: true, risk: 'high' }
    ));
  } else if (gpuClass.startsWith('nvidia')) {
    blocked.push(blockedAction('nvidia-power-limit', 'gpu', 'Raise the NVIDIA power limit', 'Only available on desktop NVIDIA GPUs on AC power.'));
  }

  if (antiCheatPresent) {
    blocked.push(blockedAction('high-priority', 'scheduler', 'Game process = HIGH priority', `Blocked for anti-cheat titles (${antiCheat.join(', ')}).`));
  } else {
    optIn.push(action(
      'high-priority',
      'scheduler',
      'Game process = HIGH priority',
      'Only for selected single-player titles.',
      'Can improve frame pacing but may starve audio/input on low-core CPUs.',
      { risk: 'high' }
    ));
  }

  // --- Guidance -----------------------------------------------------------
  if (gpuClass.startsWith('nvidia')) {
    guidance.push({
      vendor: 'nvidia',
      topic: 'Driver profile',
      text: 'NVIDIA Control Panel: Power management = Prefer maximum performance, Low Latency Mode = On (not Ultra unless CPU-bound), Shader Cache Size = 10 GB, Texture filtering = High performance. Do not edit nvdrsdb directly.'
    });
  }
  if (gpuClass.startsWith('amd')) {
    guidance.push({
      vendor: 'amd',
      topic: 'Adrenalin',
      text: 'AMD Software: Radeon Anti-Lag = On, Radeon Chill = Off, Image Sharpening = Off for competitive titles, keep the driver shader cache enabled. Do not disable ULPS for daily use.'
    });
  }
  if (gpuClass.startsWith('intel')) {
    guidance.push({
      vendor: 'intel',
      topic: 'Arc / Xe',
      text: 'Intel Arc benefits from Resizable BAR; enable it in BIOS if the board supports it. Keep the driver current and use the Windows high-performance GPU preference for the game exe.'
    });
  }
  if (mem.belowRatedSpeed) {
    guidance.push({
      vendor: 'platform',
      topic: 'Memory',
      text: `RAM is running at ${mem.configuredSpeedMhz || '?'} MT/s but rated for ${mem.ratedSpeedMhz || '?'} MT/s. Enable XMP/EXPO in BIOS; this is one of the most common hidden stutter causes on Ryzen and Intel.`
    });
  }
  if (storage.hasHdd) {
    guidance.push({
      vendor: 'platform',
      topic: 'Storage',
      text: 'A mechanical drive is present. Install the game and its shader cache on NVMe/SATA SSD; HDD asset streaming cannot be fixed by any launcher tweak.'
    });
  }
  if (mem.totalMb && mem.totalMb < 12000) {
    guidance.push({
      vendor: 'platform',
      topic: 'Memory pressure',
      text: '8 GB systems should keep the page file on a fast SSD and close browsers before playing. Consider a RAM upgrade for modern titles.'
    });
  }
  if (platform.vbsEnabled || platform.hvciEnabled) {
    guidance.push({
      vendor: 'platform',
      topic: 'Virtualization-based security',
      text: 'VBS/HVCI is enabled. It is a real (small) CPU cost, but disabling it lowers security. Keep it on unless you accept the risk.'
    });
  }
  if (gpu.isHybridGpu) {
    guidance.push({
      vendor: 'platform',
      topic: 'Hybrid graphics',
      text: 'Hybrid GPU detected. Confirm the game runs on the discrete GPU (Windows Graphics settings + vendor panel); iGPU rendering is a frequent laptop stutter cause.'
    });
  }
  const displayHz = Number(gpu.display?.refreshRateHz || hw.display?.refreshRateHz || 0);
  if (displayHz >= 100) {
    guidance.push({
      vendor: 'platform',
      topic: 'Display refresh',
      text: `Display is running at ${displayHz} Hz. Keep VSync on in-game or cap frames slightly below ${displayHz} for the most consistent frame pacing; do not force an uncapped frame rate on a laptop GPU.`
    });
  } else if (displayHz > 0 && displayHz <= 60) {
    guidance.push({
      vendor: 'platform',
      topic: 'Display refresh',
      text: 'Display reports 60 Hz. If the panel or monitor supports a higher refresh rate, enable it in Windows > Display > Advanced display; the launcher cannot raise a panel beyond its reported mode.'
    });
  }
  guidance.push({
    vendor: 'platform',
    topic: 'Shader compilation',
    text: 'First-run shader compilation and traversal stutter are engine-side (especially UE4/UE5 DX12). Pre-compile shaders in-game, then measure a second run.'
  });

  const driverDate = gpu.primary?.driverDate ? Date.parse(gpu.primary.driverDate) : NaN;
  if (Number.isFinite(driverDate) && Date.now() - driverDate > 365 * 24 * 60 * 60 * 1000) {
    guidance.push({
      vendor: gpu.primary?.vendor || 'platform',
      topic: 'GPU driver',
      text: `The installed GPU driver is dated ${gpu.primary.driverDate}. Update to the current vendor driver before judging frame-time changes; old drivers are a common stutter source.`
    });
  }

  if (antiCheatPresent) {
    guidance.push({
      vendor: 'platform',
      topic: 'Anti-cheat',
      text: `This executable appears to use ${antiCheat.join(', ')}. MYRAA blocks HIGH priority and CPU-affinity opt-ins for anti-cheat titles because some clients treat process tampering as suspicious. Safe reversible power/GPU settings are still allowed.`
    });
  }
  if (gameHints?.engine && gameHints.engine !== 'unknown') {
    guidance.push({
      vendor: 'platform',
      topic: 'Game engine',
      text: `Detected engine: ${gameHints.engine}${gameHints.apiHints?.length ? ` (${gameHints.apiHints.join(', ')})` : ''}. Engine-side traversal and shader compilation improve with pre-compilation, not OS tweaks.`
    });
  }

  const telemetryWarnings = Array.isArray(options.telemetry?.warnings) ? options.telemetry.warnings : [];
  for (const item of telemetryWarnings) {
    if (item?.message) warnings.push(item.message);
  }

  // --- Warnings -----------------------------------------------------------
  if (!elevated) {
    warnings.push('MYRAA is running without elevation. Kernel-level tweaks (MMCSS, priority separation, network, standby trim) will be skipped until the optional elevated profile is applied.');
  }
  if (isLaptop && onBattery) {
    warnings.push('On battery: aggressive power/clock tweaks are intentionally disabled to protect battery life and stability.');
  }
  if (platform.hagsState !== 'enabled' && platform.capabilities?.supportsHags) {
    warnings.push(platform.hagsState === 'disabled'
      ? 'Hardware-accelerated GPU scheduling is explicitly disabled. It is opt-in because results vary by GPU and driver.'
      : 'Hardware-accelerated GPU scheduling is at its Windows default (registry unset). It is opt-in because results vary by GPU and driver.');
  }
  if (storage.lowDiskSpace) {
    warnings.push(`System drive has only ${storage.systemFreeGb} GB free. Low free space hurts page-file and shader-cache performance.`);
  }
  if (mem.belowRatedSpeed) {
    warnings.push('Memory is running below its rated speed (XMP/EXPO likely disabled).');
  }
  if (cpuClass === 'unknown' || gpuClass === 'unknown' || gpuClass === 'none') {
    warnings.push('Hardware could not be fully classified. The resolver falls back to the safe baseline only.');
  }
  if (antiCheatPresent) {
    warnings.push(`Anti-cheat detected (${antiCheat.join(', ')}): aggressive scheduler/affinity opt-ins are blocked for this title.`);
  }

  const plan = {
    schemaVersion: PLAN_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    hardwareClass: {
      cpu: cpuClass,
      gpu: gpuClass,
      memory: hw.hardwareClass?.memory || mem.class || 'unknown',
      storage: hw.hardwareClass?.storage || storage.class || 'unknown',
      platform: hw.hardwareClass?.platform || (isLaptop ? 'laptop' : 'desktop')
    },
    summary: buildSummary({ cpuClass, gpuClass, isLaptop, onBattery, elevated, topology, mem, storage, display: gpu.display || hw.display }),
    game: gameHints,
    safe,
    optIn,
    guidance,
    warnings,
    blocked,
    telemetry: options.telemetry
      ? {
          available: Boolean(options.telemetry.available),
          collectedAt: options.telemetry.collectedAt || null,
          cpu: options.telemetry.cpu || null,
          gpu: options.telemetry.gpu?.nvidia || null,
          thermal: options.telemetry.thermal || null,
          memory: options.telemetry.memory || null,
          disk: options.telemetry.disk || null,
          warningCount: telemetryWarnings.length
        }
      : null,
    measurement: {
      metrics: ['avg fps', '1% low', '0.1% low', 'frame-time p99', 'stutter count (>2x median frame time)'],
      minimumCaptureSeconds: 600,
      target: 'No OS-induced frame spike above 2x median frame time in a 10-minute capture; 1% low within ~10% of average.',
      honesty: 'Launcher-side tuning cannot remove shader-compilation, engine, driver, thermal or server stutter.'
    }
  };

  if (options.includeUnsafe === true) {
    plan.unsafeRequested = true;
  }
  return plan;
}

function buildSummary({ cpuClass, gpuClass, isLaptop, onBattery, elevated, topology, mem, storage, display }) {
  const parts = [];
  parts.push(`CPU class: ${cpuClass}`);
  if (topology?.hybrid) {
    parts.push(`hybrid topology (${topology.pCoreCount ?? '?'}P / ${topology.eCoreCount ?? '?'}E)`);
  }
  if (topology?.x3d) parts.push('3D V-Cache detected');
  else if (topology?.multiCcd) parts.push(`${topology.ccdCount || 'multi'} CCDs`);
  parts.push(`GPU class: ${gpuClass}`);
  parts.push(isLaptop ? (onBattery ? 'laptop on battery' : 'laptop on AC') : 'desktop');
  if (mem?.totalMb) parts.push(`${Math.round(mem.totalMb / 1024)} GB RAM`);
  if (storage?.fastestMedia) parts.push(`fastest storage: ${storage.fastestMedia}`);
  if (display?.refreshRateHz) parts.push(`display ${display.refreshRateHz} Hz`);
  parts.push(elevated ? 'elevated' : 'not elevated');
  return parts.join(' | ');
}

function buildAudit({ hardware = null, telemetry = null, plan = null, gameHints = null, options = {} } = {}) {
  const hw = hardware || {};
  const resolved = plan || resolvePerformancePlan(hw, { ...options, telemetry, gameHints });
  const findings = [];

  const addFinding = (id, severity, area, message) => findings.push({ id, severity, area, message });

  const cpu = hw.cpu || {};
  const gpu = hw.gpu || {};
  const memory = hw.memory || {};
  const storage = hw.storage || {};
  const platform = hw.platform || {};

  if (memory.belowRatedSpeed) {
    addFinding('ram.speed', 'warning', 'memory', `RAM runs at ${memory.configuredSpeedMhz ?? '?'} MT/s but is rated for ${memory.ratedSpeedMhz ?? '?'} MT/s (XMP/EXPO likely disabled).`);
  }
  if (memory.totalMb && memory.totalMb < 12000) {
    addFinding('ram.capacity', 'warning', 'memory', `Only ${Math.round(memory.totalMb / 1024)} GB of RAM detected; modern titles can exhaust it and page to disk.`);
  }
  if (storage.hasHdd) {
    addFinding('storage.hdd', 'warning', 'storage', 'A mechanical HDD is present. Install games and shader caches on NVMe/SATA SSD.');
  }
  if (storage.lowDiskSpace) {
    addFinding('storage.freeSpace', 'warning', 'storage', `System drive has only ${storage.systemFreeGb ?? '?'} GB free; low space hurts page file and shader cache.`);
  }
  const driverDate = gpu.primary?.driverDate ? Date.parse(gpu.primary.driverDate) : NaN;
  if (Number.isFinite(driverDate) && Date.now() - driverDate > 365 * 24 * 60 * 60 * 1000) {
    addFinding('gpu.driver', 'warning', 'gpu', `GPU driver date ${gpu.primary.driverDate} is over a year old.`);
  }
  if (platform.vbsEnabled || platform.hvciEnabled) {
    addFinding('platform.vbs', 'info', 'platform', 'VBS/HVCI is enabled. It costs a small amount of CPU performance but should stay on for security.');
  }
  if (platform.isLaptop && platform.onBattery) {
    addFinding('platform.battery', 'info', 'platform', 'Laptop is on battery; aggressive clock/power tweaks are intentionally disabled.');
  }
  if (!platform.isElevated) {
    addFinding('platform.elevation', 'info', 'platform', 'MYRAA is not elevated; kernel-level tweaks are skipped until the optional elevated profile is applied.');
  }
  if (cpu.topology?.hybrid) {
    addFinding('cpu.hybrid', 'info', 'cpu', `Hybrid CPU detected (${cpu.topology.pCoreCount ?? '?'} P-cores / ${cpu.topology.eCoreCount ?? '?'} E-cores); Thread Director stays in charge unless P-core affinity is opted in.`);
  }
  if (cpu.topology?.x3d) {
    addFinding('cpu.x3d', 'info', 'cpu', `3D V-Cache CCD detected (${cpu.topology.x3dMask || 'mask unknown'}).`);
  } else if (cpu.topology?.multiCcd) {
    addFinding('cpu.multiCcd', 'info', 'cpu', `${cpu.topology.ccdCount || 'Multi'}-CCD Ryzen CPU detected; CCD0 affinity is available as an opt-in.`);
  }
  if (gpu.isHybridGpu) {
    addFinding('gpu.hybrid', 'info', 'gpu', 'Hybrid graphics detected; confirm the game uses the discrete GPU.');
  }
  if (gameHints?.antiCheat?.length) {
    addFinding('game.antiCheat', 'info', 'game', `Anti-cheat detected: ${gameHints.antiCheat.join(', ')}. Aggressive scheduler/affinity options are blocked.`);
  }
  for (const item of Array.isArray(telemetry?.warnings) ? telemetry.warnings : []) {
    if (item?.message) addFinding(item.id || 'telemetry.warning', item.severity || 'info', 'telemetry', item.message);
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    mode: 'audit',
    readOnly: true,
    summary: resolved.summary,
    classification: resolved.hardwareClass,
    counts: {
      safe: resolved.safe.length,
      optIn: resolved.optIn.length,
      guidance: resolved.guidance.length,
      warnings: resolved.warnings.length,
      blocked: resolved.blocked.length,
      findings: findings.length
    },
    findings,
    plan: resolved,
    hardware: hw,
    telemetry,
    gameHints
  };
}

module.exports = {
  resolvePerformancePlan,
  buildAudit,
  PLAN_SCHEMA_VERSION
};

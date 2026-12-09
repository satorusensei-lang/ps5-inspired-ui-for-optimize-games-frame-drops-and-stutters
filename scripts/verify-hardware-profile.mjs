#!/usr/bin/env node
/**
 * Regression tests for the read-only hardware classifier and plan resolver.
 * No Windows APIs are touched: all inputs are synthetic.
 *
 * Usage: node scripts/verify-hardware-profile.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { analyzeCpuTopology, classifyCpuClass, classifyGpuClass, detectGameHints } = require('../electron/hardware-profile.cjs');
const { resolvePerformancePlan, buildAudit } = require('../electron/perf-profiles.cjs');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    console.error(err?.stack || err);
    process.exitCode = 1;
  }
}

// --- Synthetic topology inputs ---------------------------------------------
const intelHybridRaw = {
  cores: [
    ...Array.from({ length: 6 }, (_, i) => ({ efficiencyClass: 1, mask: (0x3n << (2n * BigInt(i))).toString(16), group: 0 })),
    ...Array.from({ length: 4 }, (_, i) => ({ efficiencyClass: 0, mask: (1n << BigInt(12 + i)).toString(16), group: 0 }))
  ],
  caches: [
    { level: 3, sizeBytes: 24 * 1048576, type: 0, mask: 'fff' }
  ]
};

const amdX3dRaw = {
  cores: Array.from({ length: 16 }, (_, i) => ({ efficiencyClass: 0, mask: (1n << BigInt(i)).toString(16), group: 0 })),
  caches: [
    { level: 3, sizeBytes: 32 * 1048576, type: 0, mask: 'ffff' },
    { level: 3, sizeBytes: 96 * 1048576, type: 0, mask: 'ffff0000' }
  ]
};

const amdDualCcdRaw = {
  cores: Array.from({ length: 16 }, (_, i) => ({ efficiencyClass: 0, mask: (1n << BigInt(i)).toString(16), group: 0 })),
  caches: [
    { level: 3, sizeBytes: 32 * 1048576, type: 0, mask: 'ff' },
    { level: 3, sizeBytes: 32 * 1048576, type: 0, mask: 'ff00' }
  ]
};

const intelCpu = { vendor: 'intel', model: '13th Gen Intel(R) Core(TM) i7-13620H', physicalCores: 10, logicalCores: 16 };
const amdX3dCpu = { vendor: 'amd', model: 'AMD Ryzen 7 7800X3D', physicalCores: 8, logicalCores: 16 };
const amdDualCpu = { vendor: 'amd', model: 'AMD Ryzen 9 7950X', physicalCores: 16, logicalCores: 32 };

// --- Topology ---------------------------------------------------------------
test('Intel hybrid: 6 P-cores, 4 E-cores, physical counts not thread counts', () => {
  const t = analyzeCpuTopology(intelHybridRaw, intelCpu);
  assert.equal(t.hybrid, true);
  assert.equal(t.pCoreCount, 6);
  assert.equal(t.eCoreCount, 4);
  assert.equal(t.pCoreLogical, 12);
  assert.equal(t.eCoreLogical, 4);
  assert.equal(t.pCoreMask, '0xfff');
  assert.equal(t.eCoreMask, '0xf000');
  assert.equal(t.x3d, false);
});

test('AMD X3D: detects larger V-Cache CCD', () => {
  const t = analyzeCpuTopology(amdX3dRaw, amdX3dCpu);
  assert.equal(t.hybrid, false);
  assert.equal(t.ccdCount, 2);
  assert.equal(t.multiCcd, true);
  assert.equal(t.x3d, true);
  assert.equal(t.x3dMask, '0xffff0000');
});

test('AMD dual CCD without X3D: multiCcd true, x3d false', () => {
  const t = analyzeCpuTopology(amdDualCcdRaw, amdDualCpu);
  assert.equal(t.ccdCount, 2);
  assert.equal(t.multiCcd, true);
  assert.equal(t.x3d, false);
});

test('Topology API unavailable: falls back to model heuristics', () => {
  const t = analyzeCpuTopology(null, intelCpu);
  assert.equal(t.source, 'unavailable');
  assert.equal(t.hybrid, true);
  assert.ok(t.note);
});

// --- Classification ---------------------------------------------------------
test('CPU classes', () => {
  assert.equal(classifyCpuClass(intelCpu, analyzeCpuTopology(intelHybridRaw, intelCpu)), 'intel-hybrid');
  assert.equal(classifyCpuClass(amdX3dCpu, analyzeCpuTopology(amdX3dRaw, amdX3dCpu)), 'amd-x3d');
  assert.equal(classifyCpuClass(amdDualCpu, analyzeCpuTopology(amdDualCcdRaw, amdDualCpu)), 'amd-multi-ccd');
});

test('GPU classes', () => {
  const desktop = { isLaptop: false };
  const laptop = { isLaptop: true };
  assert.equal(classifyGpuClass({ primary: { vendor: 'nvidia' }, hasDiscreteGpu: true }, desktop), 'nvidia-desktop');
  assert.equal(classifyGpuClass({ primary: { vendor: 'nvidia' }, hasDiscreteGpu: true }, laptop), 'nvidia-laptop');
  assert.equal(classifyGpuClass({ primary: { vendor: 'amd' }, hasDiscreteGpu: true }, desktop), 'amd-desktop');
  assert.equal(classifyGpuClass({ primary: { vendor: 'amd' }, hasDiscreteGpu: false }, laptop), 'amd-apu');
  assert.equal(classifyGpuClass({ primary: { vendor: 'intel' }, hasDiscreteGpu: true }, desktop), 'intel-arc-desktop');
  assert.equal(classifyGpuClass({ primary: { vendor: 'intel' }, hasDiscreteGpu: false }, laptop), 'intel-igpu');
});

// --- Plan resolver ----------------------------------------------------------
function baseHardware(overrides = {}) {
  return {
    cpu: {
      vendor: 'amd',
      model: 'AMD Ryzen 7 7800X3D',
      physicalCores: 8,
      logicalCores: 16,
      class: 'amd-x3d',
      topology: analyzeCpuTopology(amdX3dRaw, amdX3dCpu)
    },
    gpu: {
      class: 'nvidia-desktop',
      primary: { vendor: 'nvidia' },
      hasDiscreteGpu: true,
      isHybridGpu: false,
      display: { refreshRateHz: 240 }
    },
    memory: {
      totalMb: 32768,
      class: 'ample',
      ratedSpeedMhz: 6000,
      configuredSpeedMhz: 6000,
      belowRatedSpeed: false
    },
    storage: { class: 'nvme', fastestMedia: 'nvme', hasHdd: false, lowDiskSpace: false, systemFreeGb: 200 },
    platform: {
      isLaptop: false,
      onBattery: false,
      isElevated: true,
      osBuild: 26100,
      hagsState: 'enabled',
      hagsEnabled: true,
      vbsEnabled: false,
      hvciEnabled: false,
      gameModeEnabled: true,
      capabilities: { supportsHags: true }
    },
    hardwareClass: { cpu: 'amd-x3d', gpu: 'nvidia-desktop', memory: 'ample', storage: 'nvme', platform: 'desktop' },
    ...overrides
  };
}

test('Desktop X3D + NVIDIA: safe baseline, X3D and power-limit opt-ins', () => {
  const plan = resolvePerformancePlan(baseHardware());
  const safeIds = plan.safe.map((i) => i.id);
  assert.ok(safeIds.includes('power-plan'));
  assert.ok(safeIds.includes('perf-epp'));
  assert.ok(safeIds.includes('swap-effect-upgrade'));
  assert.ok(safeIds.includes('gpu-preference'));
  const optInIds = plan.optIn.map((i) => i.id);
  assert.ok(optInIds.includes('x3d-ccd-affinity'));
  assert.ok(optInIds.includes('nvidia-power-limit'));
  assert.ok(!optInIds.includes('pcore-affinity'));
  assert.ok(plan.guidance.some((g) => g.vendor === 'nvidia'));
  assert.equal(plan.warnings.length, 0);
});

test('Laptop on battery: no aggressive clock tweaks, active cooling kept', () => {
  const plan = resolvePerformancePlan(baseHardware({
    gpu: { class: 'nvidia-laptop', primary: { vendor: 'nvidia' }, hasDiscreteGpu: true, isHybridGpu: true, display: {} },
    platform: {
      isLaptop: true, onBattery: true, isElevated: false, osBuild: 22631,
      hagsState: 'default', hagsEnabled: false, vbsEnabled: false, hvciEnabled: false,
      gameModeEnabled: true, capabilities: { supportsHags: true }
    },
    hardwareClass: { cpu: 'amd-x3d', gpu: 'nvidia-laptop', memory: 'ample', storage: 'nvme', platform: 'laptop-battery' }
  }));
  const safeIds = plan.safe.map((i) => i.id);
  assert.ok(!safeIds.includes('perf-epp'));
  assert.ok(!safeIds.includes('perf-boost'));
  assert.ok(safeIds.includes('active-cooling'));
  assert.ok(plan.warnings.some((w) => /on battery/i.test(w)));
  assert.ok(plan.warnings.some((w) => /without elevation/i.test(w)));
});

test('Intel hybrid: P-core affinity opt-in uses physical mask', () => {
  const plan = resolvePerformancePlan(baseHardware({
    cpu: { vendor: 'intel', model: 'i7-13620H', physicalCores: 10, logicalCores: 16, class: 'intel-hybrid', topology: analyzeCpuTopology(intelHybridRaw, intelCpu) },
    gpu: { class: 'nvidia-laptop', primary: { vendor: 'nvidia' }, hasDiscreteGpu: true, isHybridGpu: true, display: {} },
    platform: {
      isLaptop: true, onBattery: false, isElevated: false, osBuild: 22631,
      hagsState: 'default', hagsEnabled: false, vbsEnabled: false, hvciEnabled: false,
      gameModeEnabled: true, capabilities: { supportsHags: true }
    },
    hardwareClass: { cpu: 'intel-hybrid', gpu: 'nvidia-laptop', memory: 'ample', storage: 'nvme', platform: 'laptop-ac' }
  }));
  const pcore = plan.optIn.find((i) => i.id === 'pcore-affinity');
  assert.ok(pcore);
  assert.match(pcore.detail, /0xfff/);
  assert.ok(!plan.optIn.some((i) => i.id === 'x3d-ccd-affinity'));
});

test('Unknown hardware: safe baseline only + explicit warnings', () => {
  const plan = resolvePerformancePlan({
    cpu: { vendor: 'other', model: 'Unknown CPU', class: 'unknown', topology: {} },
    gpu: { class: 'unknown', primary: { vendor: 'other' }, hasDiscreteGpu: false, isHybridGpu: false, display: {} },
    memory: { totalMb: 0, class: 'unknown' },
    storage: { class: 'unknown', fastestMedia: 'unknown', hasHdd: false, lowDiskSpace: false },
    platform: { isLaptop: false, onBattery: false, isElevated: false, osBuild: 0, hagsState: 'default', gameModeEnabled: true, capabilities: {} },
    hardwareClass: { cpu: 'unknown', gpu: 'unknown', memory: 'unknown', storage: 'unknown', platform: 'desktop' }
  });
  assert.ok(plan.safe.length > 0);
  assert.ok(plan.warnings.some((w) => /could not be fully classified/i.test(w)));
  assert.ok(plan.measurement.honesty.length > 0);
});

test('Low RAM + HDD + XMP off produce guidance, not automatic hardware changes', () => {
  const plan = resolvePerformancePlan(baseHardware({
    memory: { totalMb: 8192, class: 'low', ratedSpeedMhz: 3200, configuredSpeedMhz: 2133, belowRatedSpeed: true },
    storage: { class: 'hdd', fastestMedia: 'hdd', hasHdd: true, lowDiskSpace: true, systemFreeGb: 8 }
  }));
  assert.ok(plan.guidance.some((g) => g.topic === 'Memory'));
  assert.ok(plan.guidance.some((g) => g.topic === 'Storage'));
  assert.ok(plan.guidance.some((g) => g.topic === 'Memory pressure'));
  assert.ok(plan.warnings.some((w) => /below its rated speed/i.test(w)));
  assert.ok(plan.warnings.some((w) => /only 8 GB free/i.test(w)));
  assert.ok(!plan.safe.some((i) => /ram|storage/i.test(i.id)));
});

test('Capability gates block unsupported power and GPU settings', () => {
  const plan = resolvePerformancePlan(baseHardware({
    platform: {
      isLaptop: true, onBattery: false, isElevated: true, osBuild: 26100,
      hagsState: 'default', hagsEnabled: false, vbsEnabled: false, hvciEnabled: false,
      gameModeEnabled: true,
      capabilities: {
        supportsHags: false,
        supportsCoreParking: false,
        supportsPerfEpp: false,
        supportsPerfBoost: false,
        supportsSysCoolPol: false
      }
    }
  }));
  const activeIds = [...plan.safe, ...plan.optIn].map((i) => i.id);
  const blockedIds = plan.blocked.map((i) => i.id);
  assert.ok(!activeIds.includes('core-unpark'));
  assert.ok(!activeIds.includes('perf-epp'));
  assert.ok(!activeIds.includes('active-cooling'));
  assert.ok(!activeIds.includes('hags'));
  assert.ok(blockedIds.includes('core-unpark'));
  assert.ok(blockedIds.includes('perf-epp'));
  assert.ok(blockedIds.includes('active-cooling'));
  assert.ok(blockedIds.includes('hags'));
});

test('Anti-cheat title blocks HIGH priority and affinity opt-ins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'myraa-hw-'));
  try {
    fs.mkdirSync(path.join(dir, 'EasyAntiCheat'));
    fs.writeFileSync(path.join(dir, 'UnityPlayer.dll'), '');
    const exe = path.join(dir, 'Game.exe');
    fs.writeFileSync(exe, '');
    const gameHints = detectGameHints(exe);
    assert.equal(gameHints.engine, 'unity');
    assert.ok(gameHints.antiCheat.includes('easy-anticheat'));

    const plan = resolvePerformancePlan(baseHardware({
      cpu: {
        vendor: 'intel', model: 'i7-13620H', physicalCores: 10, logicalCores: 16,
        class: 'intel-hybrid', topology: analyzeCpuTopology(intelHybridRaw, intelCpu)
      }
    }), { gameHints });
    const optInIds = plan.optIn.map((i) => i.id);
    const blockedIds = plan.blocked.map((i) => i.id);
    assert.ok(!optInIds.includes('high-priority'));
    assert.ok(!optInIds.includes('pcore-affinity'));
    assert.ok(blockedIds.includes('high-priority'));
    assert.ok(blockedIds.includes('pcore-affinity'));
    assert.ok(plan.warnings.some((w) => /Anti-cheat detected/i.test(w)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Telemetry warnings surface in the plan and audit', () => {
  const telemetry = {
    available: true,
    collectedAt: new Date().toISOString(),
    cpu: { percentPerformance: 100 },
    gpu: { nvidia: null, windows: { engines: [], maxUtilization: 0 } },
    thermal: { zones: [], maxTempC: null, throttledZones: 0 },
    memory: { availableMBytes: 512 },
    disk: { percentDiskTime: 0, avgDiskQueueLength: 0 },
    events: { whea: [], bugchecks: [] },
    warnings: [{ id: 'memory.low', severity: 'warning', message: 'Less than 1 GB of physical memory is available.' }]
  };
  const plan = resolvePerformancePlan(baseHardware(), { telemetry });
  assert.ok(plan.warnings.some((w) => /Less than 1 GB/i.test(w)));
  assert.equal(plan.telemetry.available, true);
  assert.equal(plan.telemetry.warningCount, 1);

  const audit = buildAudit({
    hardware: baseHardware({
      memory: { totalMb: 8192, class: 'low', ratedSpeedMhz: 3200, configuredSpeedMhz: 2133, belowRatedSpeed: true },
      storage: { class: 'hdd', fastestMedia: 'hdd', hasHdd: true, lowDiskSpace: true, systemFreeGb: 8 }
    }),
    telemetry,
    gameHints: null
  });
  assert.equal(audit.mode, 'audit');
  assert.equal(audit.readOnly, true);
  assert.ok(audit.findings.some((f) => f.id === 'ram.speed'));
  assert.ok(audit.findings.some((f) => f.id === 'storage.hdd'));
  assert.ok(audit.findings.some((f) => f.id === 'memory.low'));
  assert.ok(audit.counts.safe > 0);
  assert.ok(audit.counts.blocked >= 0);
});

if (process.exitCode) {
  console.error(`\n${passed} checks passed, failures above.`);
} else {
  console.log(`\nAll ${passed} hardware-profile checks passed.`);
}

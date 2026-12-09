#!/usr/bin/env node
/**
 * Read-only hardware audit + resolved performance plan.
 *
 * Usage:
 *   node scripts/hardware-audit.mjs            # human-readable report
 *   node scripts/hardware-audit.mjs --json     # full JSON (hardware + plan)
 *   node scripts/hardware-audit.mjs --plan     # plan JSON only
 *
 * This never changes system state. It only reads hardware and prints what the
 * boost engine would do on this machine.
 */

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { collectHardwareProfile, detectGameHints } = require('../electron/hardware-profile.cjs');
const { resolvePerformancePlan, buildAudit } = require('../electron/perf-profiles.cjs');
const { getVendorTelemetry } = require('../electron/vendor-telemetry.cjs');

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const jsonMode = args.has('--json');
const planOnly = args.has('--plan');
const noTelemetry = args.has('--no-telemetry');
const gameArg = rawArgs.find((a) => a.startsWith('--game='))?.slice('--game='.length)
  || (rawArgs.includes('--game') ? rawArgs[rawArgs.indexOf('--game') + 1] : '')
  || '';

function line(label, value) {
  if (value === null || value === undefined || value === '') return;
  console.log(`  ${label.padEnd(22)} ${value}`);
}

function formatPlan(plan) {
  console.log('\n=== Resolved performance plan ===');
  console.log(plan.summary);

  console.log('\nSAFE (automatic, reversible)');
  for (const item of plan.safe) {
    const flags = [item.requiresElevation ? 'elevation' : '', item.requiresReboot ? 'reboot' : ''].filter(Boolean).join(', ');
    console.log(`  - [${item.area}] ${item.label}${flags ? ` (${flags})` : ''}`);
    console.log(`      ${item.detail}`);
  }

  console.log('\nOPT-IN (explicit consent)');
  for (const item of plan.optIn) {
    const flags = [item.risk ? `${item.risk} risk` : '', item.requiresElevation ? 'elevation' : '', item.requiresReboot ? 'reboot' : ''].filter(Boolean).join(', ');
    console.log(`  - [${item.area}] ${item.label}${flags ? ` (${flags})` : ''}`);
    console.log(`      ${item.detail}`);
  }

  if (plan.blocked?.length) {
    console.log('\nBLOCKED (capability / safety gate)');
    for (const item of plan.blocked) {
      console.log(`  - [${item.area}] ${item.label}: ${item.reason}`);
    }
  }

  if (plan.guidance.length) {
    console.log('\nGUIDANCE (vendor / user action)');
    for (const g of plan.guidance) {
      console.log(`  - [${g.vendor}/${g.topic}] ${g.text}`);
    }
  }

  if (plan.warnings.length) {
    console.log('\nWARNINGS');
    for (const w of plan.warnings) console.log(`  ! ${w}`);
  }

  console.log('\nMEASUREMENT');
  console.log(`  metrics: ${plan.measurement.metrics.join(', ')}`);
  console.log(`  capture: at least ${plan.measurement.minimumCaptureSeconds}s`);
  console.log(`  target:  ${plan.measurement.target}`);
  console.log(`  note:    ${plan.measurement.honesty}`);
}

function formatHardware(hw) {
  const { cpu, gpu, memory, storage, platform, system } = hw;
  console.log('=== Hardware ===');
  line('System', [system?.manufacturer, system?.model].filter(Boolean).join(' '));
  line('OS', `${platform.osCaption} (build ${platform.osBuild}, ${platform.osArch || 'x64'})`);
  line('Elevated', platform.isElevated ? 'yes' : 'no');
  line('Form factor', platform.isLaptop ? (platform.onBattery ? 'laptop (battery)' : 'laptop (AC)') : 'desktop');

  console.log('\nCPU');
  line('Model', cpu.model);
  line('Vendor / class', `${cpu.vendor} / ${cpu.class}`);
  line('Cores', `${cpu.physicalCores ?? '?'} physical / ${cpu.logicalCores} logical${cpu.smt ? ' (SMT)' : ''}`);
  line('Clocks', `${cpu.baseClockMhz ?? '?'} MHz base / ${cpu.currentClockMhz ?? '?'} MHz current`);
  line('L3 cache', cpu.l3CacheMb ? `${cpu.l3CacheMb} MB` : 'unknown');
  const t = cpu.topology || {};
  line('Topology source', t.source);
  if (t.hybrid) line('Hybrid', `${t.pCoreCount ?? '?'} P-cores (${t.pCoreLogical ?? '?'} threads, ${t.pCoreMask || ''}) / ${t.eCoreCount ?? '?'} E-cores (${t.eCoreLogical ?? '?'} threads, ${t.eCoreMask || ''})`);
  if (t.ccds?.length) {
    line('CCD / L3 groups', t.ccds.map((c) => `${c.mask} (${Math.round(c.sizeBytes / 1048576)} MB)`).join(', '));
    line('3D V-Cache', t.x3d ? `yes (${t.x3dMask})` : 'no');
  }

  console.log('\nGPU');
  if (!gpu.adapters.length) line('Adapter', 'not detected');
  for (const a of gpu.adapters) {
    line('Adapter', `${a.name} [${a.vendor}/${a.kind}]`);
    line('  VRAM / driver', `${a.vramMb ? `${a.vramMb} MB` : 'unknown'} / ${a.driverVersion || 'unknown'}`);
  }
  line('GPU class', gpu.class);
  line('Display', `${gpu.display?.resolution || '?'} @ ${gpu.display?.refreshRateHz || '?'} Hz`);
  line('HAGS', `${platform.hagsState}${platform.hagsMode != null ? ` (HwSchMode=${platform.hagsMode})` : ' (registry unset)'}`);

  console.log('\nMemory');
  line('Total / free', `${memory.totalMb} MB / ${memory.freeMb} MB`);
  line('Modules / channels', `${memory.moduleCount} / ${memory.channels}`);
  line('Speed', `configured ${memory.configuredSpeedMhz ?? '?'} MT/s / rated ${memory.ratedSpeedMhz ?? '?'} MT/s${memory.belowRatedSpeed ? '  <-- below rated' : ''}`);
  for (const m of memory.modules) {
    line(`  ${m.slot || 'slot'}`, `${m.capacityMb} MB ${m.type} ${m.manufacturer || ''} ${m.partNumber || ''}`.trim());
  }

  console.log('\nStorage');
  for (const d of storage.physical) {
    line('Disk', `${d.name} | ${d.mediaType}/${d.busType} | ${d.sizeGb ?? '?'} GB`);
  }
  for (const v of storage.volumes) {
    line(`Volume ${v.drive}`, `${v.freeGb ?? '?'} GB free of ${v.sizeGb ?? '?'} GB (${v.fs || '?'})`);
  }
  line('Fastest media', storage.fastestMedia);

  console.log('\nPower / platform');
  line('Active plan', platform.activePowerScheme ? `${platform.activePowerScheme.name} (${platform.activePowerScheme.guid})` : 'unknown');
  line('Game Mode', platform.gameModeEnabled ? (platform.gameModeConfigured ? 'on' : 'on (default)') : 'off');
  line('VBS / HVCI', `${platform.vbsEnabled ? 'on' : 'off'} / ${platform.hvciEnabled ? 'on' : 'off'}`);
}

function formatTelemetry(telemetry) {
  if (!telemetry) return;
  console.log('\n=== Live telemetry (read-only sample) ===');
  if (!telemetry.available) {
    line('Status', 'unavailable (CIM counters or nvidia-smi did not return data)');
    return;
  }
  const cpu = telemetry.cpu || {};
  line('CPU performance', `${cpu.percentPerformance ?? '?'}% (utility ${cpu.percentUtility ?? '?'}%, ${cpu.percentProcessorTime ?? '?'}% busy)`);
  line('CPU frequency', cpu.frequencyMhz ? `${cpu.frequencyMhz} MHz` : 'unknown');
  const thermal = telemetry.thermal || {};
  line('Thermal max', thermal.maxTempC != null ? `${thermal.maxTempC} C (${thermal.throttledZones} throttled zone(s))` : 'unknown');
  const mem = telemetry.memory || {};
  line('Available RAM', mem.availableMBytes != null ? `${mem.availableMBytes} MB` : 'unknown');
  const disk = telemetry.disk || {};
  line('Disk busy / queue', `${disk.percentDiskTime ?? '?'}% / ${disk.avgDiskQueueLength ?? '?'}`);
  const nv = telemetry.gpu?.nvidia;
  if (nv) {
    line('NVIDIA GPU', `${nv.name || 'GPU'} ${nv.temperatureC != null ? `${nv.temperatureC} C` : ''} ${nv.utilizationGpu != null ? `${nv.utilizationGpu}% util` : ''}`);
    line('NVIDIA clocks', `${nv.graphicsClockMhz ?? '?'} MHz core / ${nv.memoryClockMhz ?? '?'} MHz mem / P-state ${nv.pstate || '?'}`);
    line('NVIDIA power', nv.powerDrawW != null ? `${nv.powerDrawW} W${nv.powerLimitW != null ? ` of ${nv.powerLimitW} W` : ''}` : 'unknown');
  }
  const gpuWindows = telemetry.gpu?.windows;
  if (gpuWindows) {
    line('GPU engine peak', `${gpuWindows.maxUtilization ?? 0}% across ${gpuWindows.engines?.length || 0} engine counter(s)`);
  }
  line('WHEA / bugchecks', `${telemetry.events?.whea?.length || 0} / ${telemetry.events?.bugchecks?.length || 0}`);
  if (telemetry.warnings?.length) {
    console.log('\nTELEMETRY WARNINGS');
    for (const warning of telemetry.warnings) console.log(`  ! ${warning.message}`);
  }
}

async function main() {
  const hardware = await collectHardwareProfile({ forceRefresh: true });
  const gameHints = gameArg ? detectGameHints(gameArg) : null;
  const telemetry = noTelemetry ? null : await getVendorTelemetry(hardware);
  const plan = resolvePerformancePlan(hardware, { gameHints, telemetry });
  const audit = buildAudit({ hardware, telemetry, plan, gameHints });

  if (jsonMode) {
    console.log(JSON.stringify({ hardware, telemetry, gameHints, plan, audit }, null, 2));
    return;
  }
  if (planOnly) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  console.log('MYRAA hardware audit (read-only, no changes applied)\n');
  formatHardware(hardware);
  if (gameHints) {
    console.log('\n=== Game hints ===');
    line('Executable', gameHints.exePath);
    line('Engine', gameHints.engine);
    line('API hints', gameHints.apiHints.join(', ') || 'unknown');
    line('Anti-cheat', gameHints.antiCheat.join(', ') || 'none detected');
  }
  formatTelemetry(telemetry);
  formatPlan(plan);
  console.log(`\nAUDIT: ${audit.counts.findings} finding(s), ${audit.counts.safe} safe action(s), ${audit.counts.optIn} opt-in, ${audit.counts.blocked} blocked.`);
}

main().catch((err) => {
  console.error('[hardware-audit] failed:', err?.stack || err);
  process.exitCode = 1;
});

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const root = process.cwd();
const updateChecker = require(path.join(root, 'electron', 'update-checker.cjs'));
const storeStatsSync = require(path.join(root, 'electron', 'store-stats-sync.cjs'));

test('electron/preload.cjs IPC channels match electron/main.cjs handlers', () => {
  const mainSrc = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8');
  const preloadSrc = fs.readFileSync(path.join(root, 'electron', 'preload.cjs'), 'utf8');

  const mainHandles = new Set([...mainSrc.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
  const mainOns = new Set([...mainSrc.matchAll(/ipcMain\.on\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));
  const mainSends = new Set([...mainSrc.matchAll(/webContents\.send\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]));

  const preloadInvokes = [...preloadSrc.matchAll(/ipcRenderer\.invoke\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const preloadSends = [...preloadSrc.matchAll(/ipcRenderer\.send\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const preloadOns = [...preloadSrc.matchAll(/ipcRenderer\.on\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);

  assert.ok(preloadInvokes.length > 0, 'Expected preload.cjs to expose ipcRenderer.invoke channels');
  for (const ch of preloadInvokes) {
    assert.ok(mainHandles.has(ch), `Missing ipcMain.handle('${ch}') in electron/main.cjs`);
  }
  for (const ch of preloadSends) {
    assert.ok(mainOns.has(ch), `Missing ipcMain.on('${ch}') in electron/main.cjs`);
  }
  assert.ok(preloadOns.length > 0, 'Expected preload.cjs to expose ipcRenderer.on listeners');
  for (const ch of preloadOns) {
    assert.ok(mainSends.has(ch), `Missing webContents.send('${ch}') in electron/main.cjs`);
  }
});

test('dev middleware and main process avoid non-standard Set.addAll calls', () => {
  for (const relPath of ['vite.config.js', path.join('electron', 'main.cjs')]) {
    const src = fs.readFileSync(path.join(root, relPath), 'utf8');
    assert.equal(/\.addAll\s*\(/.test(src), false, `${relPath} must not call non-standard Set.prototype.addAll()`);
  }
});

test('NSIS installer bundles public MYRAA.cer only and targets LocalMachine\\TrustedPeople', () => {
  const cerPath = path.join(root, 'electron', 'certs', 'MYRAA.cer');
  assert.ok(fs.existsSync(cerPath), 'Expected electron/certs/MYRAA.cer to exist');

  const certsDirFiles = fs.readdirSync(path.join(root, 'electron', 'certs'));
  for (const file of certsDirFiles) {
    assert.ok(!/\.(pfx|p12|key|pem)$/i.test(file), `Private key material must not be committed: ${file}`);
  }

  const nsh = fs.readFileSync(path.join(root, 'electron', 'installer.nsh'), 'utf8');
  assert.ok(nsh.includes(updateChecker.PINNED_CERT_THUMBPRINT), 'installer.nsh must pin MYRAA cert thumbprint');
  assert.ok(nsh.includes('LocalMachine\\TrustedPeople'), 'installer.nsh must import into LocalMachine\\TrustedPeople');
  assert.ok(!nsh.includes('\\Root'), 'installer.nsh must never import self-signed cert into Root');
});

test('update-checker version comparison, URL safety, and SHA-256 verification work', () => {
  assert.equal(updateChecker.compareVersions('1.0.10', '1.0.9'), 1);
  assert.equal(updateChecker.compareVersions('1.0.9', '1.0.9'), 0);
  assert.equal(updateChecker.compareVersions('1.0.8', '1.0.9'), -1);

  assert.equal(updateChecker.isSafeGitHubUrl('https://github.com/org/repo/releases/download/v1/MYRAA.exe'), true);
  assert.equal(updateChecker.isSafeGitHubUrl('https://objects.githubusercontent.com/file.exe'), true);
  assert.equal(updateChecker.isSafeGitHubUrl('http://github.com/org/repo/file.exe'), false);
  assert.equal(updateChecker.isSafeGitHubUrl('https://example.com/MYRAA.exe'), false);

  const hashA = 'a'.repeat(64);
  const hashB = 'b'.repeat(64);
  const sums = updateChecker.parseSha256Sums(`${hashA} *MYRAA-PS5-Setup-1.0.10.exe\n${hashB}  SHA256SUMS.txt\n`);
  assert.equal(sums.get('myraa-ps5-setup-1.0.10.exe'), hashA);

  const tmpFile = path.join(os.tmpdir(), `myra-sha-test-${Date.now()}.bin`);
  const payload = Buffer.from('myra-verify-test');
  fs.writeFileSync(tmpFile, payload);
  try {
    const expected = crypto.createHash('sha256').update(payload).digest('hex');
    assert.equal(updateChecker.verifyFileSha256(tmpFile, expected).valid, true);
    assert.equal(updateChecker.verifyFileSha256(tmpFile, '0'.repeat(64)).valid, false);
  } finally {
    fs.unlinkSync(tmpFile);
  }

  const normalized = updateChecker.normalizeRelease(
    {
      tag_name: 'ps5',
      name: 'MYRAA 1.0.10',
      body: '## Changes\n- Added verification',
      published_at: '2026-12-11T00:00:00Z',
      assets: [
        { name: 'MYRAA-PS5-Setup-1.0.10.exe', browser_download_url: 'https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/download/ps5/MYRAA-PS5-Setup-1.0.10.exe' },
        { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/download/ps5/SHA256SUMS.txt' }
      ]
    },
    '1.0.9'
  );
  assert.equal(normalized.success, true);
  assert.equal(normalized.updateAvailable, true);
  assert.equal(normalized.downloadFileName, 'MYRAA-PS5-Setup-1.0.10.exe');
  assert.ok(normalized.checksumsUrl.endsWith('/SHA256SUMS.txt'));
});

test('store-stats-sync converts PC achievements into PS5 trophy tiers', () => {
  const full = storeStatsSync.convertAchievementsToPs5Trophies({
    unlocked: 20,
    total: 20,
    unlockedRarities: [2, 5, 15, 25, 30, ...Array(15).fill(60)],
    source: 'steam-api'
  });
  assert.equal(full.platinum, 1);
  assert.equal(full.gold, 2);
  assert.equal(full.silver, 3);
  assert.equal(full.bronze, 15);
  assert.equal(full.progressPercent, 100);

  const partial = storeStatsSync.convertAchievementsToPs5Trophies({ unlocked: 10, total: 40 });
  assert.equal(partial.platinum, 0);
  assert.equal(partial.gold + partial.silver + partial.bronze, 10);
  assert.equal(partial.progressPercent, 25);

  const xml = `
    <playerstats>
      <achievement closed="1"></achievement>
      <achievement closed="1"></achievement>
      <achievement closed="0"></achievement>
      <achievement closed="0"></achievement>
    </playerstats>
  `;
  const fromXml = storeStatsSync.parseSteamCommunityStatsXml(xml);
  assert.equal(fromXml.unlocked, 2);
  assert.equal(fromXml.total, 4);
  assert.equal(fromXml.progressPercent, 50);

  const fromXbox = storeStatsSync.extractXboxAchievementsFromStats([
    { name: 'MinutesPlayed', value: '125' },
    { name: 'AchievementsEarned', value: '8' },
    { name: 'TotalAchievements', value: '16' }
  ]);
  assert.equal(fromXbox.unlocked, 8);
  assert.equal(fromXbox.total, 16);
  assert.equal(fromXbox.gold + fromXbox.silver + fromXbox.bronze, 8);
  assert.equal(storeStatsSync.formatPlayTimeLabel(125), '2.1 hrs');
  assert.equal(storeStatsSync.formatPlayTimeLabel(45), '45 mins');
});

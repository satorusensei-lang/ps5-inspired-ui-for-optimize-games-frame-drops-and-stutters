import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import * as artworkService from '../src/scripts/services/artwork-service.js';
import * as artworkOverrides from '../src/scripts/data/official-artwork-overrides.js';
import * as catalogData from '../src/scripts/data/ps5-games-data.js';
import * as storeCatalogData from '../src/scripts/data/store-catalogs-data.js';
import { getOpticalDimensions } from '../src/scripts/components/ps5-logo-engine.js';

const require = createRequire(import.meta.url);
const root = process.cwd();
const updateChecker = require(path.join(root, 'electron', 'update-checker.cjs'));
const updateInstaller = require(path.join(root, 'electron', 'update-installer.cjs'));
const storeStatsSync = require(path.join(root, 'electron', 'store-stats-sync.cjs'));

function readImageDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') {
    const form = buf.slice(12, 16).toString();
    if (form === 'VP8X') {
      return {
        type: 'webp',
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
      };
    }
    if (form === 'VP8 ') {
      return { type: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (form === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { type: 'webp', width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset < buf.length) {
      if (buf[offset] !== 0xff) { offset++; continue; }
      const marker = buf[offset + 1];
      if (marker === 0xd8 || marker === 0xd9) { offset += 2; continue; }
      const len = buf.readUInt16BE(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: 'jpeg', width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) };
      }
      offset += 2 + len;
    }
  }
  const text = buf.slice(0, 600).toString('utf8');
  if (/<svg/i.test(text)) {
    const w = text.match(/width="([\d.]+)/i);
    const h = text.match(/height="([\d.]+)/i);
    if (w && h) return { type: 'svg', width: parseFloat(w[1]), height: parseFloat(h[1]) };
    const vb = text.match(/viewBox="([\d.\s-]+)"/i);
    if (vb) {
      const parts = vb[1].trim().split(/\s+/).map(Number);
      return { type: 'svg', width: parts[2], height: parts[3] };
    }
    return { type: 'svg', width: 0, height: 0 };
  }
  return null;
}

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
  assert.ok(nsh.includes('${andIfNot} ${isUpdated}'), 'installer.nsh must skip cert trust dialog during updates');
  assert.ok(nsh.includes('!macro customInit'), 'installer.nsh must lock $INSTDIR to existing install on upgrades');
  assert.ok(nsh.includes('$perUserInstallationFolder'), 'installer.nsh must preserve per-user install folder');

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.build?.nsis?.uninstallDisplayName, 'MYRAA', 'uninstallDisplayName should stay stable across updates');
});

test('update-installer builds clean NSIS upgrade args and valid Setup UI script', () => {
  const userArgs = updateInstaller.buildNsisUpdateArgs({
    installDir: 'C:\\Users\\Alice O\'Brien\\AppData\\Local\\Programs\\MYRAA\\',
    installScope: 'currentuser'
  });
  assert.deepEqual(userArgs, [
    '--updated',
    '/currentuser',
    '/S',
    "/D=C:\\Users\\Alice O'Brien\\AppData\\Local\\Programs\\MYRAA"
  ]);
  assert.equal(userArgs.includes('--force-run'), false, 'updater must control relaunch instead of --force-run');

  const adminArgs = updateInstaller.buildNsisUpdateArgs({
    installDir: 'C:\\Program Files\\MYRAA',
    installScope: 'allusers'
  });
  assert.deepEqual(adminArgs, ['--updated', '/allusers', '/S', '/D=C:\\Program Files\\MYRAA']);

  const script = updateInstaller.buildUpdateInstallerScript({
    installerPath: "C:\\Temp\\Alice O'Brien\\MYRAA-PS5-Setup-1.1.22.exe",
    relaunchExe: "C:\\Users\\Alice O'Brien\\AppData\\Local\\Programs\\MYRAA\\MYRAA.exe",
    installDir: "C:\\Users\\Alice O'Brien\\AppData\\Local\\Programs\\MYRAA",
    installScope: 'currentuser',
    parentPid: 12345,
    helperScriptPath: "C:\\Temp\\Alice O'Brien\\apply-update.ps1",
    logPath: "C:\\Temp\\Alice O'Brien\\update.log",
    version: '1.1.22',
    appName: 'MYRAA'
  });

  assert.ok(script.includes("O''Brien"), 'single quotes must be escaped for PowerShell single-quoted strings');
  assert.ok(script.includes('$form.Text = "$appName Setup"'), 'native Setup window title must match app name');
  assert.ok(script.includes('Installing, please wait...'), 'native Setup dialog must display installing status');
  assert.ok(script.includes('Remove-Item Env:ELECTRON_RUN_AS_NODE'), 'relaunch must clear ELECTRON_RUN_AS_NODE');
  assert.ok(script.includes('Remove-Item Env:NODE_OPTIONS'), 'relaunch must clear NODE_OPTIONS');
  assert.ok(script.includes('Show-UpdateFailure'), 'updater must surface failures instead of failing silently');
  assert.ok(script.includes('Write-UpdateLog'), 'updater must log progress and errors');
  assert.ok(script.includes('$code -ne 0'), 'updater must check NSIS installer exit code');

  const installerSrc = fs.readFileSync(path.join(root, 'electron', 'update-installer.cjs'), 'utf8');
  const installerCodeOnly = installerSrc.replace(/\/\/.*$/gm, '');
  assert.ok(
    installerCodeOnly.includes('detached: false'),
    'trampoline must spawn with detached: false so Windows PowerShell 5.1 does not silently exit without running -File'
  );
  assert.equal(
    /detached:\s*true/.test(installerCodeOnly),
    false,
    'update-installer.cjs must not pass detached: true to powershell.exe'
  );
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

  const detailedXml = `
    <playerstats>
      <achievement closed="1">
        <name><![CDATA[First Step]]></name>
        <apiname><![CDATA[ACH_FIRST]]></apiname>
      </achievement>
      <achievement closed="1">
        <name><![CDATA[Ultra Legend]]></name>
        <apiname><![CDATA[ACH_RARE]]></apiname>
      </achievement>
      <achievement closed="0">
        <name><![CDATA[Locked One]]></name>
        <apiname><![CDATA[ACH_LOCKED]]></apiname>
      </achievement>
    </playerstats>
  `;
  const rarities = new Map([['ACH_FIRST', 48.2], ['ACH_RARE', 1.34], ['ACH_LOCKED', 0.2]]);
  const fromDetailedXml = storeStatsSync.parseSteamCommunityStatsXml(detailedXml, rarities);
  assert.equal(fromDetailedXml.unlocked, 2);
  assert.equal(fromDetailedXml.total, 3);
  assert.deepEqual(fromDetailedXml.rarestAchievement, { name: 'Ultra Legend', percent: 1.3, apiname: 'ACH_RARE' });
  assert.equal(fromDetailedXml.gold, 1);
  assert.equal(fromDetailedXml.bronze, 1);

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

test('win-utils exposes native timer resolution and EcoQoS/trimming helpers safely', async () => {
  const winUtils = require('../electron/win-utils.cjs');
  assert.equal(typeof winUtils.ensureTimerResolutionBinary, 'function');
  assert.equal(typeof winUtils.ensureQosHelperBinary, 'function');
  assert.equal(typeof winUtils.applyProcessIdleQosAndTrim, 'function');
  assert.equal(await winUtils.applyProcessIdleQosAndTrim('', [], true), false);
  assert.equal(await winUtils.applyProcessIdleQosAndTrim('C:\\temp', [0, -1, 4], true), false);
});

test('artwork validator rejects generated wordmarks, square icons and unofficial fallbacks', () => {
  const generatedWordmark = artworkService.buildFallbackWordmarkLogo('Retro Classics');
  assert.equal(artworkService.isGeneratedWordmarkLogo(generatedWordmark), true);
  const wordmarkCheck = artworkService.validateArtworkUrl(generatedWordmark, 'logo');
  assert.equal(wordmarkCheck.valid, false);
  assert.ok(wordmarkCheck.issues.includes('generated-svg-wordmark'));
  assert.equal(artworkService.isOfficialGameLogo(generatedWordmark), false);

  const squareLogo = artworkService.validateArtworkUrl(
    'https://store-images.s-microsoft.com/image/apps.square',
    'logo',
    { width: 300, height: 300 }
  );
  assert.equal(squareLogo.valid, false);
  assert.ok(squareLogo.issues.includes('square-icon-logo'));
  assert.ok(squareLogo.issues.some(issue => issue.startsWith('logo-not-horizontal')));

  const nonOfficialHost = artworkService.validateArtworkUrl('https://upload.wikimedia.org/wikipedia/foo.png', 'tile');
  assert.equal(nonOfficialHost.valid, false);
  assert.ok(nonOfficialHost.issues.includes('non-official-host'));

  const officialSteamLogo = artworkService.validateArtworkUrl(
    'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/logo.png',
    'logo',
    { width: 600, height: 200 }
  );
  assert.equal(officialSteamLogo.valid, true);

  // Roblox's verified official SVG wordmark is explicitly allowlisted; generated/other SVGs are not.
  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/roblox/logo.svg', 'logo', { width: 1500, height: 400 }).valid,
    true
  );
  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/valorant/ps5_logo.svg', 'logo').valid,
    false
  );

  assert.equal(
    artworkService.validateArtworkUrl('/assets/cache/games/pc_steam_Sugar/logo.png', 'logo').valid,
    false
  );
  assert.equal(
    artworkService.validateArtworkUrl('/api/pc/asset?appId=Sugar&type=logo', 'logo').valid,
    false
  );

  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/gtav/tile.jpg', 'tile', { width: 300, height: 300 }).valid,
    false
  );
  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/gtav/hero.jpg', 'hero', { width: 800, height: 300 }).valid,
    false
  );
  const ultraWideHero = artworkService.validateArtworkUrl('/assets/games/rdr2/hero.jpg', 'hero', { width: 1920, height: 620 });
  assert.equal(ultraWideHero.valid, false);
  assert.ok(ultraWideHero.issues.some(issue => issue.startsWith('hero-ultrawide-banner')));
  const nonSquareCard = artworkService.validateArtworkUrl('/assets/games/gtav/tile.jpg', 'tile', { width: 600, height: 900 });
  assert.equal(nonSquareCard.valid, false);
  assert.ok(nonSquareCard.issues.some(issue => issue.startsWith('card-not-square')));
  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/gtav/tile.jpg', 'tile', { width: 600, height: 600 }).valid,
    true
  );
  assert.equal(
    artworkService.validateArtworkUrl('/assets/games/gtav/hero.jpg', 'hero', { width: 1920, height: 1080 }).valid,
    true
  );

  // Verified curated cards win over unversioned Steam cache paths; user uploads (?t=) stay.
  assert.equal(
    artworkService.resolveAssetUrl('/assets/cache/games/pc_steam_1593500/tile.jpg', '1593500', 'tile'),
    '/assets/games/gow/tile.jpg'
  );
  assert.equal(
    artworkService.resolveAssetUrl('/assets/cache/games/pc_steam_1174180/tile.jpg', '1174180', 'tile'),
    '/assets/games/rdr2/tile.jpg'
  );
  assert.equal(
    artworkService.resolveAssetUrl('/assets/cache/games/pc_steam_1593500/tile.jpg?t=99', '1593500', 'tile'),
    '/assets/cache/games/pc_steam_1593500/tile.jpg?t=99'
  );

  // The resolver must drop generated wordmarks and non-official remote images.
  assert.equal(artworkService.resolveAssetUrl(generatedWordmark, '', 'logo'), '');
  assert.equal(artworkService.resolveAssetUrl('https://example.com/unofficial.jpg', '', 'hero'), '');
  assert.equal(artworkService.isOfficialArtworkHost('https://cdn1.epicgames.com/item/art.jpg'), true);
  assert.equal(artworkService.isOfficialArtworkHost('https://example.com/art.jpg'), false);
});

test('curated official artwork covers legacy synced records without clobbering genuine user uploads', () => {
  assert.ok(artworkOverrides.CURATED_OFFICIAL_ARTWORK.length >= 15);
  for (const entry of artworkOverrides.CURATED_OFFICIAL_ARTWORK) {
    for (const [kind, rel] of Object.entries(entry.assets || {})) {
      assert.ok(rel.startsWith(`/assets/games/${entry.slug}/`), `${entry.slug} ${kind} must use its local slug folder`);
      const full = path.join(root, 'public', rel.replace(/^\//, ''));
      assert.ok(fs.existsSync(full), `Missing curated ${kind} asset: ${rel}`);
      const dims = readImageDimensions(full);
      assert.ok(dims && dims.width > 0 && dims.height > 0, `Unreadable curated ${kind} asset: ${rel}`);
      const check = artworkService.validateArtworkUrl(rel, kind, dims);
      assert.equal(check.valid, true, `${entry.slug} ${kind} rejected: ${check.issues.join(', ')} (${dims.width}x${dims.height})`);
    }
  }

  const sandrockWordmark = artworkService.buildFallbackWordmarkLogo('My Time at Sandrock Multiplayer');
  const legacyRecords = [
    {
      id: 'xbox_id_1746894998',
      title: 'Roblox',
      logoImg: 'https://store-images.s-microsoft.com/image/apps.square',
      tileIcon: 'https://store-images.s-microsoft.com/image/apps.tile',
      heroBg: 'https://store-images.s-microsoft.com/image/apps.hero',
      hasCustomArtwork: true,
      customArtwork: true
    },
    {
      id: 'xbox_id_1799950478',
      title: 'Aniimo',
      logoImg: 'https://store-images.s-microsoft.com/image/apps.logo',
      tileIcon: 'https://store-images.s-microsoft.com/image/apps.tile',
      heroBg: 'https://store-images.s-microsoft.com/image/apps.hero',
      hasCustomArtwork: true,
      customArtwork: true
    },
    {
      id: 'epic_47cc2a272ccf40d2b2bc651a1eefa9cc',
      title: 'My Time at Sandrock Multiplayer',
      logoImg: sandrockWordmark,
      tileIcon: 'https://cdn1.epicgames.com/item/sandrock-tile',
      heroBg: 'https://cdn1.epicgames.com/item/sandrock-hero',
      hasCustomArtwork: true,
      customArtwork: true,
      artworkAutoFetched: true
    },
    {
      id: 'xbox_id_1874517142',
      title: 'Retro Classics',
      logoImg: artworkService.buildFallbackWordmarkLogo('Retro Classics'),
      tileIcon: 'https://store-images.s-microsoft.com/image/apps.tile',
      heroBg: 'https://store-images.s-microsoft.com/image/apps.hero',
      hasCustomArtwork: true,
      customArtwork: true
    }
  ];
  artworkOverrides.applyCuratedArtworkOverrides(legacyRecords);
  assert.equal(legacyRecords[0].logoImg, '/assets/games/roblox/logo.svg');
  assert.equal(legacyRecords[0].tileIcon, '/assets/games/roblox/tile.jpg');
  assert.equal(legacyRecords[1].logoImg, '/assets/games/aniimo/logo.webp');
  assert.equal(legacyRecords[2].logoImg, '/assets/games/sandrockmultiplayer/logo.png');
  assert.equal(legacyRecords[3].logoImg, '/assets/games/retroclassics/logo.png');
  for (const record of legacyRecords) {
    assert.equal(artworkOverrides.isUserCustomArtwork(record), false);
    assert.equal(artworkService.validateGameArtwork(record).valid, true);
  }

  const genuineCustom = {
    id: 'xbox_id_1746894998',
    title: 'Roblox',
    logoImg: '/assets/cache/games/xbox_id_1746894998/logo.png?t=1',
    tileIcon: '/assets/cache/games/xbox_id_1746894998/tile.jpg?t=1',
    heroBg: '/assets/cache/games/xbox_id_1746894998/hero.jpg?t=1',
    hasCustomArtwork: true,
    customArtwork: true,
    artworkSource: 'User Custom'
  };
  const before = genuineCustom.logoImg;
  artworkOverrides.applyCuratedArtworkOverrides([genuineCustom]);
  assert.equal(genuineCustom.logoImg, before);
  assert.equal(artworkOverrides.isUserCustomArtwork(genuineCustom), true);
  assert.equal(artworkService.validateGameArtwork(genuineCustom).valid, true);
});

test('all catalog, store and sync-curated artwork resolves to verified official local assets', () => {
  const wukong = catalogData.REAL_PC_PRELOADED_GAMES.find(g => String(g.appId) === '2358720' || g.id === 'pc_steam_2358720');
  assert.ok(wukong, 'Expected Black Myth: Wukong in preloaded PC catalog');
  assert.equal(wukong.tileIcon, '/assets/games/wukong/tile.jpg');
  assert.equal(wukong.heroBg, '/assets/games/wukong/hero.jpg');
  assert.equal(wukong.logoImg, '/assets/games/wukong/logo.png');

  const valorant = catalogData.REAL_PC_PRELOADED_GAMES.find(g => g.id === 'pc_valorant' || g.appId === 'valorant');
  assert.ok(valorant, 'Expected VALORANT in preloaded PC catalog');
  assert.equal(valorant.logoImg, '/assets/games/valorant/ps5_logo.png');

  const staleRefs = ['ps5_logo.svg', 'ps5_tile.webp', 'ps5_hero.webp'];
  for (const rel of [
    'src/scripts/data/ps5-games-data.js',
    'src/scripts/components/carousel.js',
    'src/scripts/components/settings-manager.js',
    'src/scripts/data/pc-apps-data.js',
    'electron/main.cjs'
  ]) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const stale of staleRefs) {
      assert.equal(src.includes(stale), false, `${rel} still references stale asset ${stale}`);
    }
  }

  const lists = [
    ['INITIAL_PS5_GAMES', structuredClone(catalogData.INITIAL_PS5_GAMES)],
    ['REAL_PC_PRELOADED_GAMES', structuredClone(catalogData.REAL_PC_PRELOADED_GAMES)],
    ['EPIC_GAMES_CATALOG', structuredClone(storeCatalogData.EPIC_GAMES_CATALOG)],
    ['XBOX_GAME_PASS_CATALOG', structuredClone(storeCatalogData.XBOX_GAME_PASS_CATALOG)]
  ];
  let checkedGames = 0;
  for (const [listName, list] of lists) {
    if (Array.isArray(list)) artworkOverrides.applyCuratedArtworkOverrides(list);
    for (const game of list || []) {
      if (!game || game.isMedia || game.isStore || game.isExplore || game.isLibrary) continue;
      checkedGames += 1;
      for (const [kind, field] of [['logo', 'logoImg'], ['tile', 'tileIcon'], ['hero', 'heroBg']]) {
        const rel = game[field];
        assert.equal(typeof rel, 'string', `${listName} ${game.title} missing ${field}`);
        assert.ok(rel.startsWith('/assets/'), `${listName} ${game.title} ${field} must be a local official asset, got ${rel}`);
        const full = path.join(root, 'public', rel.replace(/^\//, ''));
        assert.ok(fs.existsSync(full), `${listName} ${game.title} ${field} missing file: ${rel}`);
        const dims = readImageDimensions(full);
        assert.ok(dims && dims.width > 0 && dims.height > 0, `${listName} ${game.title} ${field} unreadable: ${rel}`);
        const check = artworkService.validateArtworkUrl(rel, kind, dims);
        assert.equal(
          check.valid,
          true,
          `${listName} ${game.title} ${kind} rejected: ${check.issues.join(', ')} (${dims.width}x${dims.height}) ${rel}`
        );
      }
    }
  }
  assert.ok(checkedGames >= 60, `Expected full library coverage, checked ${checkedGames} games`);
});

test('PS5 optical logo sizing uses one uniform visual area across aspect ratios and carousel swaps settle cleanly', () => {
  const wide = getOpticalDimensions(4.5, 1080);
  const cinematic = getOpticalDimensions(2.5, 1080);
  const compact = getOpticalDimensions(1.1, 1080);
  const area = (d) => parseFloat(d.width) * parseFloat(d.height);
  // Every logo gets an explicit pixel size and keeps a similar visual footprint.
  for (const d of [wide, cinematic, compact]) {
    assert.ok(parseFloat(d.width) > 0 && parseFloat(d.height) > 0, 'Logo must get explicit width and height');
    assert.ok(parseFloat(d.width) <= parseFloat(d.maxWidth), 'Logo width must respect max width');
    assert.ok(parseFloat(d.height) <= parseFloat(d.maxHeight), 'Logo height must respect max height');
  }
  assert.ok(Math.abs(area(wide) - area(cinematic)) / area(wide) < 0.05, 'Wide and cinematic logos must share the same optical area');
  assert.ok(parseFloat(compact.height) > parseFloat(cinematic.height), 'Compact stacked logos must grow taller so they do not look tiny');
  assert.ok(parseFloat(getOpticalDimensions(4.5, 800).width) < parseFloat(wide.width), 'Smaller viewports must scale logos down');
  assert.ok(parseFloat(getOpticalDimensions(4.5, 700).width) < parseFloat(getOpticalDimensions(4.5, 800).width), 'Short viewports must scale logos down');

  const carouselSrc = fs.readFileSync(path.join(root, 'src', 'scripts', 'components', 'carousel.js'), 'utf8');
  assert.ok(carouselSrc.includes('keep the outgoing logo visible while gliding'), 'Carousel must keep outgoing logo stable during glide');
  assert.ok(/runHeavyUpdates\(\);\s*\},\s*110\)/.test(carouselSrc), 'Carousel hero updates must debounce rapid navigation');
  assert.ok(carouselSrc.includes('currentHeroRequestId === thisRequestId'), 'Stale logo swaps must be discarded');
  assert.ok(carouselSrc.includes('if (mySeq === heroLoadSeq)'), 'Stale hero wallpaper loads must be discarded');
});

test('every bundled game card is a square PS5-style card and every logo is a horizontal wordmark', () => {
  const gamesDir = path.join(root, 'public', 'assets', 'games');
  const dirs = fs.readdirSync(gamesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  let checkedCards = 0;
  let checkedLogos = 0;
  for (const dir of dirs) {
    const fullDir = path.join(gamesDir, dir);
    const files = fs.readdirSync(fullDir);
    const tileFiles = files.filter((f) => /^tile\.(jpe?g|png|webp)$/i.test(f));
    for (const file of tileFiles) {
      const dims = readImageDimensions(path.join(fullDir, file));
      assert.ok(dims && dims.width >= 500 && dims.height >= 500, `${dir}/${file} must be at least 500x500`);
      assert.ok(Math.abs(dims.width / dims.height - 1) <= 0.05, `${dir}/${file} must be square, got ${dims.width}x${dims.height}`);
      checkedCards += 1;
    }
    const logoFiles = files.filter((f) => /^logo\.(png|webp|jpe?g)$/i.test(f));
    for (const file of logoFiles) {
      const dims = readImageDimensions(path.join(fullDir, file));
      if (!dims || !dims.width || !dims.height) continue;
      assert.ok(dims.width >= 280 && dims.height >= 48, `${dir}/${file} logo must be large enough`);
      assert.ok(dims.width / dims.height >= 1.3, `${dir}/${file} logo must be a horizontal wordmark, got ${dims.width}x${dims.height}`);
      checkedLogos += 1;
    }
  }
  assert.ok(checkedCards >= 40, `expected to check bundled game cards, checked ${checkedCards}`);
  assert.ok(checkedLogos >= 30, `expected to check bundled game logos, checked ${checkedLogos}`);
});

test('Xbox sync only accepts horizontal wordmark logos and rejects square icon marks', () => {
  const xboxSync = require('../electron/xbox-sync.cjs');
  assert.equal(typeof xboxSync.pickXboxLogoArtworkUri, 'function');
  assert.equal(
    xboxSync.pickXboxLogoArtworkUri([
      { purpose: 'LOGO', uri: 'http://store-images.s-microsoft.com/image/square.png', width: 300, height: 300 }
    ]),
    ''
  );
  assert.equal(
    xboxSync.pickXboxLogoArtworkUri([
      { purpose: 'LOGO', uri: 'http://store-images.s-microsoft.com/image/tiny.png', width: 200, height: 80 }
    ]),
    ''
  );
  assert.equal(
    xboxSync.pickXboxLogoArtworkUri([
      { purpose: 'LOGO', uri: 'http://store-images.s-microsoft.com/image/square-big.png', width: 1200, height: 1200 },
      { purpose: 'LOGO', uri: 'http://store-images.s-microsoft.com/image/wide.png', width: 600, height: 200 }
    ]),
    'https://store-images.s-microsoft.com/image/wide.png'
  );
});

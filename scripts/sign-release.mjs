import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { readPackageVersion } from './bump-version.mjs';
import { prepareReleaseArtifacts } from './prepare-release-artifacts.mjs';

const DEFAULT_THUMBPRINT = '51AFB60A7529C109809FC4E08C9117B606ACC8E7';
const TIMESTAMP_URL = 'http://timestamp.digicert.com';

function findSignTool() {
  const candidates = [];

  try {
    const out = execFileSync('where.exe', ['signtool'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8'
    });
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed && fs.existsSync(trimmed)) candidates.push(trimmed);
    }
  } catch {}

  const kitsRoot = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  if (fs.existsSync(kitsRoot)) {
    for (const entry of fs.readdirSync(kitsRoot).sort().reverse()) {
      const candidate = path.join(kitsRoot, entry, 'x64', 'signtool.exe');
      if (fs.existsSync(candidate)) candidates.push(candidate);
    }
  }

  const localAppData = process.env.LOCALAPPDATA || '';
  const ebCache = path.join(localAppData, 'electron-builder', 'Cache');
  if (fs.existsSync(ebCache)) {
    const stack = [ebCache];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile() && entry.name.toLowerCase() === 'signtool.exe' && full.toLowerCase().includes(`${path.sep}x64${path.sep}`)) {
          candidates.push(full);
        }
      }
    }
  }

  return candidates[0] || null;
}

function hasPrivateSigningCert(thumbprint) {
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$c = Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { $_.Thumbprint -eq '${thumbprint}' -and $_.HasPrivateKey }; if ($c) { 'OK' }`
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }
    );
    return out.trim() === 'OK';
  } catch {
    return false;
  }
}

async function main() {
  const ifAvailable = process.argv.includes('--if-available');
  const thumbprint = (process.env.MYRAA_SIGN_THUMBPRINT || DEFAULT_THUMBPRINT).trim();

  if (process.platform !== 'win32') {
    if (ifAvailable) return;
    throw new Error('Windows code signing is only supported on win32.');
  }

  const signtool = findSignTool();
  if (!signtool) {
    if (ifAvailable) {
      console.log('signtool.exe not found; skipping local code signing.');
      return;
    }
    throw new Error('signtool.exe not found in PATH, Windows Kits, or electron-builder cache.');
  }

  if (!hasPrivateSigningCert(thumbprint)) {
    if (ifAvailable) {
      console.log(`Code-signing certificate ${thumbprint} not found in Cert:\\CurrentUser\\My; skipping local signing.`);
      return;
    }
    throw new Error(`Code-signing certificate ${thumbprint} with private key not found in Cert:\\CurrentUser\\My.`);
  }

  const cwd = process.cwd();
  const version = readPackageVersion(cwd);
  const releaseDir = path.join(cwd, 'release');
  const targets = [
    path.join(releaseDir, 'win-unpacked', 'MYRAA.exe'),
    path.join(releaseDir, 'win-unpacked', 'resources', 'elevate.exe'),
    path.join(releaseDir, `MYRAA-PS5-Setup-${version}.exe`)
  ].filter((p) => fs.existsSync(p));

  if (targets.length === 0) {
    throw new Error(`No signable release binaries found in ${releaseDir}. Run "npm run dist:win" first.`);
  }

  for (const target of targets) {
    console.log(`Signing ${target}...`);
    execFileSync(
      signtool,
      ['sign', '/sha1', thumbprint, '/s', 'My', '/fd', 'SHA256', '/tr', TIMESTAMP_URL, '/td', 'SHA256', target],
      { stdio: 'inherit' }
    );
    console.log(`Verifying ${target}...`);
    execFileSync(signtool, ['verify', '/pa', '/v', target], { stdio: 'inherit' });
  }

  // Rebuild portable ZIP from the signed win-unpacked directory so portable
  // users also receive signed MYRAA.exe and elevate.exe binaries.
  const unpackedDir = path.join(releaseDir, 'win-unpacked');
  const versionedZip = path.join(releaseDir, `MYRAA-${version}-win.zip`);
  if (fs.existsSync(unpackedDir)) {
    const tmpZip = `${versionedZip}.tmp`;
    if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
    console.log(`Repackaging signed portable archive: ${versionedZip}...`);
    const psCmd = [
      'Add-Type -AssemblyName System.IO.Compression.FileSystem',
      `$src = '${unpackedDir.replace(/'/g, "''")}'`,
      `$dst = '${tmpZip.replace(/'/g, "''")}'`,
      '[System.IO.Compression.ZipFile]::CreateFromDirectory($src, $dst, [System.IO.Compression.CompressionLevel]::Optimal, $false)'
    ].join('; ');
    execFileSync('powershell.exe', ['-NoProfile', '-Command', psCmd], { stdio: 'inherit' });
    if (fs.existsSync(versionedZip)) fs.unlinkSync(versionedZip);
    fs.renameSync(tmpZip, versionedZip);
  }

  const report = await prepareReleaseArtifacts({ cwd, version, requireSetup: false });
  console.log(`Updated ${report.sumsPath} after signing (${report.artifacts.length} artifacts).`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

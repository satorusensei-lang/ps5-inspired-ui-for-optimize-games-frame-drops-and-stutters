import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { readPackageVersion } from './bump-version.mjs';

const FORBIDDEN_PACKAGED_EXTS = new Set(['.ps1', '.bat', '.cmd', '.vbs', '.msc', '.scr']);

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function findMatchingFile(dir, matcher) {
  if (!fs.existsSync(dir)) return null;
  const matches = fs.readdirSync(dir)
    .filter((name) => matcher(name))
    .map((name) => path.join(dir, name))
    .filter((fullPath) => fs.statSync(fullPath).isFile())
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return matches[0] || null;
}

export async function verifyPackagedAsarClean(releaseDir) {
  const asarPath = path.join(releaseDir, 'win-unpacked', 'resources', 'app.asar');
  if (!fs.existsSync(asarPath)) {
    throw new Error(`Expected app.asar missing at ${asarPath}`);
  }
  const asarMod = await import('@electron/asar');
  const asar = asarMod.default || asarMod;
  const entries = asar.listPackage(asarPath);

  const unexpectedScripts = [];
  for (const entry of entries) {
    const lower = entry.toLowerCase();
    const ext = path.extname(lower);
    if (FORBIDDEN_PACKAGED_EXTS.has(ext)) {
      unexpectedScripts.push(entry);
    }
  }
  if (unexpectedScripts.length > 0) {
    throw new Error(`Unexpected script files inside app.asar: ${unexpectedScripts.join(', ')}`);
  }

  return {
    asarPath,
    entryCount: entries.length
  };
}

export async function prepareReleaseArtifacts({ cwd = process.cwd(), version = readPackageVersion(cwd), requireSetup = true } = {}) {
  const releaseDir = path.join(cwd, 'release');
  if (!fs.existsSync(releaseDir)) {
    throw new Error(`Release output directory not found at ${releaseDir}`);
  }

  const unpackedExe = path.join(releaseDir, 'win-unpacked', 'MYRAA.exe');
  if (!fs.existsSync(unpackedExe)) {
    throw new Error(`Expected application binary missing at ${unpackedExe}`);
  }

  const versionedSetup =
    findMatchingFile(releaseDir, (n) => {
      const lower = n.toLowerCase();
      return lower === `myraa-ps5-setup-${version}.exe` || lower === `myraa-setup-${version}.exe`;
    }) || path.join(releaseDir, `MYRAA-PS5-Setup-${version}.exe`);
  const canonicalSetup = path.join(releaseDir, 'MYRAA-Setup.exe');
  if (fs.existsSync(versionedSetup)) {
    fs.copyFileSync(versionedSetup, canonicalSetup);
  } else if (!fs.existsSync(canonicalSetup) && requireSetup) {
    throw new Error(`Expected NSIS setup missing at ${versionedSetup}`);
  }

  const zipCandidate =
    findMatchingFile(releaseDir, (n) => /^MYRAA-.*\.zip$/i.test(n) && n !== 'MYRAA-Portable.zip') ||
    findMatchingFile(releaseDir, (n) => n.toLowerCase() === 'myraaportable.zip');
  const portableZip = path.join(releaseDir, 'MYRAA-Portable.zip');
  if (zipCandidate && path.resolve(zipCandidate) !== path.resolve(portableZip)) {
    fs.copyFileSync(zipCandidate, portableZip);
  }

  const msixVersioned = findMatchingFile(releaseDir, (n) => /^MYRAA-MSIX.*\.msix$/i.test(n) && n !== 'MYRAA-MSIX.msix');
  const msixCanonical = path.join(releaseDir, 'MYRAA-MSIX.msix');
  if (msixVersioned && path.resolve(msixVersioned) !== path.resolve(msixCanonical)) {
    fs.copyFileSync(msixVersioned, msixCanonical);
  }

  const asarReport = await verifyPackagedAsarClean(releaseDir);

  const checksumTargets = [
    { label: path.basename(versionedSetup), path: versionedSetup },
    { label: 'MYRAA-Setup.exe', path: canonicalSetup },
    { label: 'MYRAA-Portable.zip', path: portableZip },
    { label: 'MYRAA-MSIX.msix', path: msixCanonical },
    { label: 'win-unpacked/MYRAA.exe', path: unpackedExe }
  ].filter((item) => fs.existsSync(item.path));

  const lines = [];
  for (const item of checksumTargets) {
    lines.push(`${sha256File(item.path)} *${item.label}`);
  }
  const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');
  fs.writeFileSync(sumsPath, `${lines.join('\n')}\n`, 'utf8');

  return {
    version,
    asarReport,
    sumsPath,
    artifacts: checksumTargets.map((item) => ({
      label: item.label,
      path: item.path,
      size: fs.statSync(item.path).size
    }))
  };
}

const isDirectRun = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectRun) {
  const requireSetup = !process.argv.includes('--allow-missing-setup');
  prepareReleaseArtifacts({ requireSetup })
    .then((report) => {
      console.log(`[Artifacts] Verified app.asar (${report.asarReport.entryCount} entries, zero forbidden script files).`);
      for (const a of report.artifacts) {
        console.log(`[Artifacts] ${a.label} (${(a.size / (1024 * 1024)).toFixed(2)} MB)`);
      }
      console.log(`[Artifacts] Generated ${path.relative(process.cwd(), report.sumsPath)}`);
    })
    .catch((err) => {
      console.error('[Artifacts] Failed:', err.message || err);
      process.exitCode = 1;
    });
}

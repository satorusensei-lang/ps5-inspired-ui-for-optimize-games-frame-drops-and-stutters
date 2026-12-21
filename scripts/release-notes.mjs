/* ==========================================================================
   Release notes generator
   - Keeps GitHub Release bodies useful for the in-app update notification.
   - Prefers a CHANGELOG.md section for the version being released.
   - Falls back to commit subjects since the previous release commit.
   ========================================================================== */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const DEFAULT_REPO_SLUG = 'satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters';
const PINNED_CERT_THUMBPRINT = '51AFB60A7529C109809FC4E08C9117B606ACC8E7';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

const RELEASE_NOISE_RE = /^(chore(\(release\))?:|release:|Merge\s|Revert\s+")/i;

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '');
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSectionByHeadingRe(lines, headingRe) {
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (headingRe.test(lines[i].trim())) {
      start = i + 1;
      break;
    }
  }
  if (start === -1) return '';

  const body = [];
  for (let i = start; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n').trim();
}

/**
 * Extract the body of the changelog entry for a version.
 * Supports `## [1.2.3] - date`, `## 1.2.3`, and `## v1.2.3`.
 * Falls back to `## [Unreleased]` and then the newest `## [...]` entry so
 * CI auto-bumped releases still display real feature notes.
 */
export function extractChangelogSection(markdown, version) {
  const text = String(markdown || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const normalized = normalizeVersion(version);

  if (normalized) {
    const exact = extractSectionByHeadingRe(
      lines,
      new RegExp(`^##\\s+\\[?v?${escapeRegExp(normalized)}\\]?(?:\\s|$)`, 'i')
    );
    if (exact) return exact;
  }

  const unreleased = extractSectionByHeadingRe(lines, /^##\s+\[?Unreleased\]?(?:\s|$)/i);
  if (unreleased) return unreleased;

  return extractSectionByHeadingRe(lines, /^##\s+\[?v?\d+\.\d+\.\d+\]?(?:\s|$)/i);
}

export function collectCommitSubjects(previousSha, repoRoot = DEFAULT_REPO_ROOT) {
  const range = String(previousSha || '').trim() ? `${String(previousSha).trim()}..HEAD` : 'HEAD';
  const read = (args) => execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });

  let output = '';
  try {
    output = read(['log', range, '--no-merges', '--pretty=format:%s', '-n', '40']);
  } catch (e) {
    try {
      output = read(['log', '--no-merges', '--pretty=format:%s', '-n', '25']);
    } catch (err) {
      return [];
    }
  }

  const seen = new Set();
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !RELEASE_NOISE_RE.test(line))
    .filter((line) => {
      const key = line.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 30);
}

export function extractPreviousCommitSha(releaseBody) {
  const match = String(releaseBody || '').match(/commit\s+`([0-9a-f]{7,40})`/i);
  return match ? match[1] : '';
}

function detectSignatureStatus(exePath) {
  if (process.platform !== 'win32' || !exePath || !fs.existsSync(exePath)) return 'unsigned';
  try {
    const escaped = String(exePath).replace(/'/g, "''");
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$s = Get-AuthenticodeSignature -LiteralPath '${escaped}'; [PSCustomObject]@{ Status = [string]$s.Status; Thumbprint = [string]($s.SignerCertificate.Thumbprint) } | ConvertTo-Json -Compress`
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: 10000 }
    );
    const parsed = JSON.parse(String(out || '{}').trim() || '{}');
    const thumb = String(parsed.Thumbprint || '').toUpperCase();
    if (!thumb) return 'unsigned';
    if (thumb === PINNED_CERT_THUMBPRINT) return 'signed-self';
    return 'signed-ca';
  } catch {
    return 'unsigned';
  }
}

function formatSignatureStatusLine(status) {
  if (status === 'signed-self') {
    return `Installer and portable executables are Authenticode-signed with the project's \`MYRAA Software\` self-signed certificate (timestamped by DigiCert; thumbprint \`${PINNED_CERT_THUMBPRINT}\`). \`MYRAA-MSIX.msix\` is unsigned. Verify integrity with \`SHA256SUMS.txt\`; see \`WINDOWS_INSTALLATION_GUIDE.md\` for SmartScreen details.`;
  }
  if (status === 'signed-ca') {
    return `Installer and portable executables are Authenticode-signed. \`MYRAA-MSIX.msix\` is unsigned. Verify integrity with \`SHA256SUMS.txt\`.`;
  }
  return `These are unsigned public OSS builds. Verify integrity with \`SHA256SUMS.txt\`; see \`WINDOWS_INSTALLATION_GUIDE.md\` for SmartScreen details.`;
}

export function buildReleaseNotes({
  version,
  commitSha = '',
  exeName = '',
  previousSha = '',
  repoRoot = DEFAULT_REPO_ROOT,
  changelogText = null,
  commitSubjects = null,
  repoSlug = DEFAULT_REPO_SLUG,
  signatureStatus = 'auto',
  exePath = ''
} = {}) {
  const normalizedVersion = normalizeVersion(version) || '0.0.0';
  const shortSha = String(commitSha || '').trim().slice(0, 7) || 'unknown';
  const resolvedExeName = String(exeName || '').trim() || `MYRAA-PS5-Setup-${normalizedVersion}.exe`;
  const resolvedExePath = exePath || path.join(repoRoot, 'release', resolvedExeName);
  const effectiveSigStatus = signatureStatus === 'auto'
    ? detectSignatureStatus(resolvedExePath)
    : signatureStatus;

  let changelog = changelogText;
  if (changelog === null) {
    try {
      changelog = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
    } catch (e) {
      changelog = '';
    }
  }

  const section = extractChangelogSection(changelog, normalizedVersion);
  const subjects = Array.isArray(commitSubjects)
    ? commitSubjects
    : collectCommitSubjects(previousSha, repoRoot);

  let changedBlock = '';
  if (section) {
    changedBlock = section;
  } else if (subjects.length) {
    changedBlock = `### What's Changed\n${subjects.map((subject) => `- ${String(subject).replace(/\s+/g, ' ').trim()}`).join('\n')}`;
  } else {
    changedBlock = "### What's Changed\n- Maintenance release with performance, stability, and launcher fixes.\n- See the GitHub commit history for the full list of changes.";
  }

  const lines = [
    `Windows x64 distribution for **MYRAA v${normalizedVersion}** (commit \`${shortSha}\`).`,
    '',
    changedBlock,
    '',
    '### Distribution Assets',
    `- \`${resolvedExeName}\` / \`MYRAA-Setup.exe\` — Per-user NSIS Windows 10/11 x64 installer (no admin required by default)`,
    '- `MYRAA-Portable.zip` — Portable x64 archive',
    '- `MYRAA-MSIX.msix` — Unsigned Store-ready MSIX package (`runFullTrust`)',
    '- `SHA256SUMS.txt` — SHA-256 checksums for verification',
    '',
    '### Signature Status',
    formatSignatureStatusLine(effectiveSigStatus),
    '',
    `Full release history: https://github.com/${repoSlug}/releases`
  ];

  return lines.join('\n');
}

function parseArgs(argv) {
  const args = {
    version: '',
    commit: '',
    exe: '',
    exePath: '',
    signatureStatus: 'auto',
    previous: '',
    output: '',
    repo: DEFAULT_REPO_SLUG
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    if (token === '--version' && next) {
      args.version = next;
      i += 1;
    } else if (token === '--commit' && next) {
      args.commit = next;
      i += 1;
    } else if (token === '--exe' && next) {
      args.exe = next;
      i += 1;
    } else if (token === '--exe-path' && next) {
      args.exePath = next;
      i += 1;
    } else if (token === '--signature-status' && next) {
      args.signatureStatus = next;
      i += 1;
    } else if (token === '--previous' && next) {
      args.previous = next;
      i += 1;
    } else if (token === '--output' && next) {
      args.output = next;
      i += 1;
    } else if (token === '--repo' && next) {
      args.repo = next;
      i += 1;
    }
  }
  return args;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.version) {
    console.error('[Release Notes] Missing --version.');
    process.exit(1);
  }
  const notes = buildReleaseNotes({
    version: args.version,
    commitSha: args.commit,
    exeName: args.exe,
    exePath: args.exePath,
    signatureStatus: args.signatureStatus,
    previousSha: args.previous,
    repoSlug: args.repo,
    repoRoot: process.cwd()
  });
  if (args.output) {
    const outputPath = path.resolve(process.cwd(), args.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${notes}\n`, 'utf8');
    console.log(`[Release Notes] Wrote ${outputPath}`);
  } else {
    process.stdout.write(`${notes}\n`);
  }
}

/* ==========================================================================
   MYRAA Update Checker (main process)
   - Reads the latest GitHub Release for this repository.
   - Compares the release version against the installed app version.
   - Parses release notes into display-ready sections (safe plain text).
   - Never throws into IPC callers: failures return { success: false }.
   ========================================================================== */

const path = require('path');

const GITHUB_REPO = 'satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters';
const RELEASES_URL = `https://github.com/${GITHUB_REPO}/releases`;
const RELEASES_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const PINNED_CERT_THUMBPRINT = '51AFB60A7529C109809FC4E08C9117B606ACC8E7';
const REQUEST_TIMEOUT_MS = 9000;
const SUCCESS_CACHE_TTL_MS = 15 * 60 * 1000;
const ERROR_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_NOTES_LENGTH = 20000;
const MAX_SECTION_ITEMS = 40;
const MAX_ITEM_LENGTH = 600;

// Sections that describe distribution/integrity rather than user-facing changes.
const NON_CHANGE_SECTION_RE = /^(distribution assets|assets|downloads?|signature status|digital signature|integrity|installation|verify|verification|checksums?|system requirements)$/i;

let cached = null;
let inFlight = null;

function readPackageVersion() {
  try {
    return String(require(path.join(__dirname, '..', 'package.json')).version || '');
  } catch (e) {
    return '';
  }
}

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '');
}

function parseSemver(value) {
  const match = normalizeVersion(value).match(
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/
  );
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : []
  };
}

function comparePrerelease(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      const diff = Number(left) - Number(right);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (leftNumeric) {
      return -1;
    } else if (rightNumeric) {
      return 1;
    } else if (left !== right) {
      return left > right ? 1 : -1;
    }
  }
  return 0;
}

function compareVersions(left, right) {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) return 0;
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

function resolveCurrentVersion() {
  try {
    const { app } = require('electron');
    const override = normalizeVersion(process.env.MYRAA_UPDATE_CURRENT_VERSION);
    // Developer-only override so the update dialog can be inspected without
    // publishing a fake release. Packaged builds always report app.getVersion().
    if (override && app && app.isPackaged === false && parseSemver(override)) {
      return override;
    }
    if (app && typeof app.getVersion === 'function') {
      return normalizeVersion(app.getVersion());
    }
  } catch (e) {}
  return normalizeVersion(readPackageVersion());
}

function isSafeGitHubUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'github.com' || host === 'www.github.com' || host.endsWith('.githubusercontent.com');
  } catch (e) {
    return false;
  }
}

function stripMarkdownInline(text) {
  return String(text || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\\n/g, ' ')
    .replace(/[*_~`]+/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractVersionFromRelease(release) {
  if (!release || typeof release !== 'object') return '';
  const body = String(release.body || '');
  const name = String(release.name || '');
  const tag = String(release.tag_name || '');
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const texts = [body, name, ...assets.map((asset) => String(asset?.name || ''))];
  const patterns = [
    /MYRAA\s+v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i,
    /MYRAA(?:[-\s]PS5)?[-\s]Setup[-\s]v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i
  ];
  for (const text of texts) {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) return normalizeVersion(match[1]);
    }
  }
  const tagMatch = tag.match(/^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/i);
  return tagMatch ? normalizeVersion(tagMatch[1]) : '';
}

/**
 * Turn a markdown release body into small, display-ready sections. The renderer
 * still inserts every string with textContent, so this is presentation-only.
 */
function parseReleaseNotes(body) {
  const rawNotes = String(body || '').trim();
  const lines = rawNotes.replace(/\r\n?/g, '\n').split('\n');
  const sections = [];
  const looseItems = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const heading = line.match(/^#{2,4}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      current = {
        title: stripMarkdownInline(heading[1]).replace(/:$/, '') || "What's Changed",
        items: []
      };
      sections.push(current);
      continue;
    }

    const bullet = line.match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
    const item = stripMarkdownInline(bullet ? bullet[1] : line);
    if (!item) continue;
    if (current) current.items.push(item);
    else looseItems.push(item);
  }

  const seen = new Set();
  const cleanedSections = sections
    .filter((section) => section.items.length && !NON_CHANGE_SECTION_RE.test(section.title.trim()))
    .map((section) => ({
      title: section.title.slice(0, 120),
      items: section.items
        .map((item) => item.slice(0, MAX_ITEM_LENGTH))
        .filter((item) => {
          const key = item.toLowerCase();
          if (!item || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, MAX_SECTION_ITEMS)
    }))
    .filter((section) => section.items.length);

  if (cleanedSections.length) {
    return { sections: cleanedSections, notes: rawNotes.slice(0, MAX_NOTES_LENGTH) };
  }

  const fallbackItems = looseItems
    .map((item) => item.slice(0, MAX_ITEM_LENGTH))
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_SECTION_ITEMS);

  return {
    sections: fallbackItems.length ? [{ title: "What's Changed", items: fallbackItems }] : [],
    notes: rawNotes.slice(0, MAX_NOTES_LENGTH)
  };
}

function pickDownloadAsset(assets) {
  const safeAssets = (Array.isArray(assets) ? assets : []).filter(
    (asset) => asset && isSafeGitHubUrl(asset.browser_download_url)
  );
  return (
    safeAssets.find((asset) => /^MYRAA-PS5-Setup-\d+\.\d+\.\d+.*\.exe$/i.test(String(asset.name || ''))) ||
    safeAssets.find((asset) => /^MYRAA-Setup\.exe$/i.test(String(asset.name || ''))) ||
    safeAssets.find((asset) => /MYRAA.*\.exe$/i.test(String(asset.name || ''))) ||
    null
  );
}

function pickDownloadUrl(assets) {
  const preferred = pickDownloadAsset(assets);
  return preferred ? String(preferred.browser_download_url) : '';
}

function pickChecksumsUrl(assets) {
  const safeAssets = (Array.isArray(assets) ? assets : []).filter(
    (asset) => asset && isSafeGitHubUrl(asset.browser_download_url)
  );
  const sums = safeAssets.find((asset) => /^SHA256SUMS\.txt$/i.test(String(asset.name || '').trim()));
  return sums ? String(sums.browser_download_url) : '';
}

function parseSha256Sums(text) {
  const map = new Map();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const match = rawLine.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match) {
      map.set(path.basename(match[2].trim()).toLowerCase(), match[1].toLowerCase());
    }
  }
  return map;
}

function verifyFileSha256(filePath, expectedSha256) {
  const crypto = require('crypto');
  const fs = require('fs');
  const hash = crypto.createHash('sha256');
  const CHUNK_SIZE = 4 * 1024 * 1024;
  const buffer = Buffer.allocUnsafe(CHUNK_SIZE);
  const fd = fs.openSync(filePath, 'r');
  try {
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(fd, buffer, 0, CHUNK_SIZE, null);
      if (bytesRead > 0) {
        hash.update(bytesRead === CHUNK_SIZE ? buffer : buffer.subarray(0, bytesRead));
      }
    } while (bytesRead > 0);
  } finally {
    fs.closeSync(fd);
  }
  const actual = hash.digest('hex').toLowerCase();
  const expected = String(expectedSha256 || '').trim().toLowerCase();
  return { valid: Boolean(expected) && actual === expected, actual, expected };
}

function verifyAuthenticodeSignature(filePath, expectedThumbprint = PINNED_CERT_THUMBPRINT) {
  if (process.platform !== 'win32') return { valid: true, signed: false, trusted: false, thumbprint: '' };
  const { execFileSync } = require('child_process');
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `$sig = Get-AuthenticodeSignature -LiteralPath '${String(filePath).replace(/'/g, "''")}'; [PSCustomObject]@{ Status = [string]$sig.Status; Thumbprint = [string]($sig.SignerCertificate.Thumbprint) } | ConvertTo-Json -Compress`
      ],
      { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: 20000 }
    );
    const parsed = JSON.parse(String(out || '{}').trim() || '{}');
    const status = String(parsed.Status || '');
    const thumbprint = String(parsed.Thumbprint || '').toUpperCase();
    if (status === 'HashMismatch') {
      return { valid: false, signed: true, trusted: false, thumbprint, reason: 'Installer signature hash mismatch (file may be corrupted or tampered).' };
    }
    if (thumbprint) {
      if (thumbprint !== String(expectedThumbprint || '').toUpperCase()) {
        return { valid: false, signed: true, trusted: false, thumbprint, reason: `Installer is signed by an unexpected certificate (${thumbprint}).` };
      }
      return { valid: true, signed: true, trusted: status === 'Valid', thumbprint };
    }
    return { valid: true, signed: false, trusted: false, thumbprint: '' };
  } catch (err) {
    return { valid: false, signed: false, trusted: false, thumbprint: '', reason: `Signature check failed: ${err?.message || err}` };
  }
}

function buildReleaseUrl(tagName) {
  const tag = String(tagName || '').trim();
  return tag
    ? `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`
    : `${RELEASES_URL}/latest`;
}

function normalizeRelease(release, currentVersion) {
  const checkedAt = Date.now();
  const latestVersion = extractVersionFromRelease(release);
  const current = normalizeVersion(currentVersion || resolveCurrentVersion());

  if (!latestVersion) {
    return {
      success: false,
      error: 'The latest GitHub release does not expose a readable version number.',
      currentVersion: current,
      latestVersion: '',
      updateAvailable: false,
      releaseName: '',
      releaseTag: '',
      releaseUrl: RELEASES_URL,
      releasesUrl: RELEASES_URL,
      downloadUrl: '',
      publishedAt: '',
      checkedAt,
      sections: [],
      notes: ''
    };
  }

  const parsedNotes = parseReleaseNotes(release.body);
  const tag = String(release.tag_name || '').trim();
  const downloadAsset = pickDownloadAsset(release.assets);
  const downloadSizeBytes = Number(downloadAsset?.size || 0);
  // Single rolling release tag ("ps5") keeps release.published_at pinned to the
  // original tag creation date; prefer the newest installer asset timestamp.
  const publishedAt = String(downloadAsset?.updated_at || downloadAsset?.created_at || release.published_at || '');
  return {
    success: true,
    currentVersion: current,
    latestVersion,
    updateAvailable: compareVersions(latestVersion, current) > 0,
    releaseName: String(release.name || '').trim(),
    releaseTag: tag,
    releaseUrl: buildReleaseUrl(tag),
    releasesUrl: RELEASES_URL,
    downloadUrl: downloadAsset ? String(downloadAsset.browser_download_url) : '',
    downloadFileName: downloadAsset ? String(downloadAsset.name || '') : '',
    downloadSizeBytes: Number.isFinite(downloadSizeBytes) && downloadSizeBytes > 0 ? downloadSizeBytes : 0,
    checksumsUrl: pickChecksumsUrl(release.assets),
    publishedAt,
    checkedAt,
    sections: parsedNotes.sections,
    notes: parsedNotes.notes
  };
}

async function performFetch(url, requestOptions, fetcher) {
  if (typeof fetcher === 'function') {
    return fetcher(url, requestOptions);
  }
  let electronNet = null;
  try {
    electronNet = require('electron').net;
  } catch (e) {}
  if (electronNet && typeof electronNet.fetch === 'function') {
    return electronNet.fetch(url, requestOptions);
  }
  if (typeof fetch === 'function') {
    return fetch(url, requestOptions);
  }
  throw new Error('No HTTP client is available for the update check.');
}

async function fetchLatestReleaseFromWeb({ timeoutMs = REQUEST_TIMEOUT_MS, fetcher = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': `MYRAA/${resolveCurrentVersion() || 'unknown'}`
    };
    const latestRes = await performFetch(`${RELEASES_URL}/latest`, { headers, signal: controller.signal }, fetcher);
    if (!latestRes || !latestRes.ok) {
      throw new Error('GitHub web release fallback failed.');
    }
    const finalUrl = String(latestRes.url || '');
    const tagMatch = finalUrl.match(/\/releases\/tag\/([^/?#]+)/i);
    const tag = tagMatch ? decodeURIComponent(tagMatch[1]) : 'ps5';
    const html = await latestRes.text();

    // Fetch expanded assets list for the resolved release tag
    const assetsUrl = `${RELEASES_URL}/expanded_assets/${encodeURIComponent(tag)}`;
    const assetsRes = await performFetch(assetsUrl, { headers, signal: controller.signal }, fetcher);
    const assetsHtml = assetsRes && assetsRes.ok ? await assetsRes.text() : html;

    const assets = [];
    const seen = new Set();
    const hrefRe = /href="(\/[^"]+\/releases\/download\/[^"]+)"/gi;
    let match;
    while ((match = hrefRe.exec(assetsHtml)) !== null) {
      const relPath = match[1];
      const fullUrl = `https://github.com${relPath}`;
      if (seen.has(fullUrl) || !isSafeGitHubUrl(fullUrl)) continue;
      seen.add(fullUrl);
      const assetName = decodeURIComponent(relPath.split('/').pop() || '');
      if (assetName) {
        assets.push({ name: assetName, browser_download_url: fullUrl });
      }
    }

    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    return {
      tag_name: tag,
      name: titleMatch ? stripMarkdownInline(titleMatch[1]) : tag,
      body: '',
      assets,
      published_at: ''
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestRelease({ timeoutMs = REQUEST_TIMEOUT_MS, fetcher = null } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `MYRAA/${resolveCurrentVersion() || 'unknown'}`,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    const requestOptions = { headers, signal: controller.signal };

    const response = await performFetch(RELEASES_API, requestOptions, fetcher);

    if (!response || !response.ok) {
      const status = Number(response?.status || 0);
      if (status === 403 || status === 429) {
        throw new Error('GitHub is rate-limiting update checks. Try again in a few minutes.');
      }
      throw new Error(status ? `GitHub release check returned HTTP ${status}.` : 'No response from GitHub.');
    }
    return await response.json();
  } catch (apiErr) {
    // Fallback to github.com/releases/latest when api.github.com is blocked or rate-limited
    if (typeof fetcher === 'function') {
      throw apiErr;
    }
    try {
      return await fetchLatestReleaseFromWeb({ timeoutMs, fetcher });
    } catch (webErr) {
      throw apiErr;
    }
  } finally {
    clearTimeout(timer);
  }
}

async function checkForUpdates(options = {}) {
  const force = options.force === true;
  const now = Date.now();
  if (!force && cached && now - cached.at < cached.ttl) {
    return cached.result;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    let currentVersion = normalizeVersion(options.currentVersion || resolveCurrentVersion());
    try {
      const release = await fetchLatestRelease({
        timeoutMs: options.timeoutMs || REQUEST_TIMEOUT_MS,
        fetcher: options.fetcher
      });
      const result = normalizeRelease(release, currentVersion);
      cached = {
        at: Date.now(),
        // While the release is still being uploaded (version visible but no
        // installer asset yet), retry soon instead of caching for 15 minutes.
        ttl: result.success ? (result.downloadUrl ? SUCCESS_CACHE_TTL_MS : 20000) : ERROR_CACHE_TTL_MS,
        result
      };
      return result;
    } catch (err) {
      const aborted = err?.name === 'AbortError';
      const message = aborted
        ? 'The update check timed out. Check your connection and try again.'
        : String(err?.message || err || 'Update check failed.');
      const result = {
        success: false,
        error: message,
        currentVersion,
        latestVersion: '',
        updateAvailable: false,
        releaseName: '',
        releaseTag: '',
        releaseUrl: RELEASES_URL,
        releasesUrl: RELEASES_URL,
        downloadUrl: '',
        publishedAt: '',
        checkedAt: Date.now(),
        sections: [],
        notes: ''
      };
      cached = { at: Date.now(), ttl: ERROR_CACHE_TTL_MS, result };
      return result;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

function escapeRegExp(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractChangelogBodyByRe(lines, headingRe) {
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

function findNewestChangelogVersion(lines) {
  for (const line of lines) {
    const match = line.trim().match(/^##\s+\[?v?(\d+\.\d+\.\d+)\]?(?:\s|$)/i);
    if (match) return normalizeVersion(match[1]);
  }
  return '';
}

function readLocalChangelogNotes(version) {
  const normalized = normalizeVersion(version);
  if (!normalized) return { sections: [], notes: '' };
  try {
    const fs = require('fs');
    const changelogPath = path.join(__dirname, '..', 'CHANGELOG.md');
    if (!fs.existsSync(changelogPath)) return { sections: [], notes: '' };
    const text = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n?/g, '\n');
    const lines = text.split('\n');

    const exact = extractChangelogBodyByRe(
      lines,
      new RegExp(`^##\\s+\\[?v?${escapeRegExp(normalized)}\\]?(?:\\s|$)`, 'i')
    );
    if (exact) return parseReleaseNotes(exact);

    // CI auto-bumps the patch version after the changelog is written, so the
    // newest release may only exist as `[Unreleased]` or as the newest entry.
    // Use those fallbacks only when the requested version is the newest one;
    // never show newer release notes to an older installed build.
    const newest = findNewestChangelogVersion(lines);
    const isNewest = !newest || compareVersions(normalized, newest) >= 0;
    if (isNewest) {
      const fallback =
        extractChangelogBodyByRe(lines, /^##\s+\[?Unreleased\]?(?:\s|$)/i) ||
        extractChangelogBodyByRe(lines, /^##\s+\[?v?\d+\.\d+\.\d+\]?(?:\s|$)/i);
      if (fallback) return parseReleaseNotes(fallback);
    }

    return { sections: [], notes: '' };
  } catch (e) {
    return { sections: [], notes: '' };
  }
}

async function getWhatsNew(version) {
  const current = normalizeVersion(version || resolveCurrentVersion());
  if (!current) return { success: false };

  const local = readLocalChangelogNotes(current);
  if (local.sections.length || local.notes) {
    return {
      success: true,
      version: current,
      releaseUrl: RELEASES_URL,
      releasesUrl: RELEASES_URL,
      sections: local.sections,
      notes: local.notes
    };
  }

  const latest = await checkForUpdates();
  if (latest?.success && normalizeVersion(latest.latestVersion) === current) {
    return {
      success: true,
      version: current,
      releaseUrl: latest.releaseUrl || RELEASES_URL,
      releasesUrl: latest.releasesUrl || RELEASES_URL,
      sections: latest.sections || [],
      notes: latest.notes || ''
    };
  }

  return { success: false };
}

module.exports = {
  GITHUB_REPO,
  RELEASES_URL,
  checkForUpdates,
  getWhatsNew,
  compareVersions,
  parseSemver,
  normalizeVersion,
  extractVersionFromRelease,
  parseReleaseNotes,
  normalizeRelease,
  resolveCurrentVersion,
  isSafeGitHubUrl,
  PINNED_CERT_THUMBPRINT,
  parseSha256Sums,
  verifyFileSha256,
  verifyAuthenticodeSignature
};

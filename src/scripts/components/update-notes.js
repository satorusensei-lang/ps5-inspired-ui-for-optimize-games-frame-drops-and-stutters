/* ==========================================================================
   Shared update-note rendering helpers
   - Release note strings come from the GitHub API and are inserted with
     textContent, never innerHTML.
   ========================================================================== */

export const MYRAA_RELEASES_URL =
  'https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases';

export function formatUpdateVersion(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return /^v/i.test(raw) ? raw : `v${raw}`;
}

export function formatUpdateDate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    }).format(date);
  } catch (e) {
    return date.toISOString().slice(0, 10);
  }
}

export function formatUpdateBytes(bytes) {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return '';
  const mb = value / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = value / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

function getSectionBadgeKind(title) {
  const lower = String(title || '').trim().toLowerCase();
  if (/fix|bug|patch|hotfix/.test(lower)) return 'fixed';
  if (/improv|perf|optim|enhanc|polish|faster/.test(lower)) return 'improved';
  if (/add|new|feature|introduc/.test(lower)) return 'added';
  if (/secur|vuln|auth|sign|cert/.test(lower)) return 'security';
  if (/chang|break|deprecat|remov|updat/.test(lower)) return 'changed';
  return 'default';
}

export function renderUpdateVersionRow(container, info) {
  if (!container || !info) return;
  container.textContent = '';
  const current = formatUpdateVersion(info.currentVersion);
  const latest = formatUpdateVersion(info.latestVersion || info.version);
  if (!latest && !current) {
    container.hidden = true;
    return;
  }
  container.hidden = false;

  if (current && info.updateAvailable) {
    const curPill = document.createElement('span');
    curPill.className = 'myraa-update-version-pill is-current';
    curPill.textContent = current;
    container.appendChild(curPill);

    const arrow = document.createElement('span');
    arrow.className = 'myraa-update-version-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    container.appendChild(arrow);
  }

  if (latest) {
    const nextPill = document.createElement('span');
    nextPill.className = 'myraa-update-version-pill is-latest';
    nextPill.textContent = latest;
    container.appendChild(nextPill);
  }

  const sizeLabel = formatUpdateBytes(info.downloadSizeBytes);
  if (sizeLabel) {
    const sizePill = document.createElement('span');
    sizePill.className = 'myraa-update-meta-pill';
    sizePill.textContent = sizeLabel;
    container.appendChild(sizePill);
  }

  const published = formatUpdateDate(info.publishedAt);
  if (published) {
    const dateEl = document.createElement('span');
    dateEl.className = 'myraa-update-meta-date';
    dateEl.textContent = `Released ${published}`;
    container.appendChild(dateEl);
  }
}

export function renderUpdateNotes(container, info, { compact = false } = {}) {
  if (!container) return;
  container.textContent = '';

  const sections = Array.isArray(info?.sections)
    ? info.sections.filter((section) => section && Array.isArray(section.items) && section.items.length)
    : [];

  if (sections.length) {
    const maxSections = compact ? 4 : 10;
    const maxItems = compact ? 8 : 40;
    for (const section of sections.slice(0, maxSections)) {
      const rawTitle = String(section.title || "What's Changed").trim();
      const titleRow = document.createElement('div');
      titleRow.className = 'myraa-update-section-title';
      const badge = document.createElement('span');
      badge.className = `myraa-update-section-badge is-${getSectionBadgeKind(rawTitle)}`;
      badge.textContent = rawTitle;
      titleRow.appendChild(badge);
      container.appendChild(titleRow);

      for (const item of section.items.slice(0, maxItems)) {
        const rawText = String(item || '').trim();
        if (!rawText) continue;

        const row = document.createElement('div');
        row.className = 'myraa-update-bullet';

        const dot = document.createElement('span');
        dot.className = 'myraa-update-bullet-dot';
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '•';

        const textWrap = document.createElement('span');
        textWrap.className = 'myraa-update-bullet-text';

        const splitMatch = rawText.match(/^([^:]{3,64}):\s+(.+)$/);
        if (splitMatch && !/^https?$/i.test(splitMatch[1].trim())) {
          const lead = document.createElement('strong');
          lead.className = 'myraa-update-bullet-lead';
          lead.textContent = splitMatch[1].trim();
          const desc = document.createElement('span');
          desc.className = 'myraa-update-bullet-desc';
          desc.textContent = ` — ${splitMatch[2].trim()}`;
          textWrap.appendChild(lead);
          textWrap.appendChild(desc);
        } else {
          textWrap.textContent = rawText;
        }

        row.appendChild(dot);
        row.appendChild(textWrap);
        container.appendChild(row);
      }
    }
    return;
  }

  const raw = String(info?.notes || '').trim();
  const body = document.createElement('div');
  body.className = 'myraa-update-raw';
  body.textContent = raw
    ? raw.slice(0, compact ? 1800 : 8000)
    : 'No release notes were provided for this version.';
  container.appendChild(body);
}

export function markUpdateSeen(info) {
  const version = info?.latestVersion;
  if (!version || !window.electronAPI?.markUpdateSeen) return;
  try {
    Promise.resolve(window.electronAPI.markUpdateSeen(version)).catch(() => {});
  } catch (e) {}
}

export function openUpdateUrl(url) {
  const raw = String(url || '').trim();
  if (!raw || !window.electronAPI?.openExternal) return;
  try {
    Promise.resolve(window.electronAPI.openExternal(raw)).catch(() => {});
  } catch (e) {}
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return '0 MB';
  const mb = value / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = value / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}

/**
 * Shared PS5 in-app download + Install & Restart UI flow for both the
 * startup update popup and Settings -> Check for Updates.
 */
export function startInAppUpdateDownload({
  info,
  progressHost,
  actionsEl,
  secondaryCloseLabel = 'Remind Me Later',
  onClose,
  onRestoreInitialActions,
  onSuccessChime
} = {}) {
  if (!info?.downloadUrl || !progressHost || !actionsEl) return () => {};

  if (!window.electronAPI?.downloadUpdate) {
    openUpdateUrl(info.downloadUrl);
    return () => {};
  }

  let active = true;
  let downloading = true;
  let unsubscribe = null;

  const cleanup = () => {
    active = false;
    if (typeof unsubscribe === 'function') {
      try { unsubscribe(); } catch (e) {}
      unsubscribe = null;
    }
  };

  progressHost.textContent = '';
  progressHost.hidden = false;
  progressHost.className = 'myraa-update-progress';

  const header = document.createElement('div');
  header.className = 'myraa-update-progress-header';
  const statusEl = document.createElement('span');
  statusEl.className = 'myraa-update-progress-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.textContent = 'Connecting to GitHub Releases...';
  const percentEl = document.createElement('span');
  percentEl.className = 'myraa-update-progress-percent';
  percentEl.textContent = '0%';
  header.appendChild(statusEl);
  header.appendChild(percentEl);

  const progressBar = document.createElement('progress');
  progressBar.className = 'myraa-update-progress-bar';
  progressBar.max = 100;
  progressBar.setAttribute('aria-label', 'System Software Update download progress');

  const detailEl = document.createElement('div');
  detailEl.className = 'myraa-update-progress-detail';
  detailEl.textContent = 'Resolving update package...';

  progressHost.appendChild(header);
  progressHost.appendChild(progressBar);
  progressHost.appendChild(detailEl);

  const renderDownloadingActions = () => {
    actionsEl.textContent = '';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'btn-close-update-available';
    cancelBtn.className = 'ps5-btn-secondary';
    cancelBtn.textContent = 'Cancel Download';
    cancelBtn.addEventListener('click', () => {
      if (downloading) {
        window.electronAPI?.cancelUpdateDownload?.().catch(() => {});
      }
      cleanup();
      if (typeof onRestoreInitialActions === 'function') {
        progressHost.hidden = true;
        onRestoreInitialActions();
      } else {
        onClose?.();
      }
    });
    actionsEl.appendChild(cancelBtn);
  };

  const renderReadyActions = () => {
    actionsEl.textContent = '';
    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.id = 'btn-close-update-available';
    laterBtn.className = 'ps5-btn-secondary';
    laterBtn.textContent = secondaryCloseLabel;
    laterBtn.addEventListener('click', () => {
      cleanup();
      onClose?.();
    });

    const installBtn = document.createElement('button');
    installBtn.type = 'button';
    installBtn.id = 'myraa-update-install';
    installBtn.className = 'ps5-btn-primary';
    installBtn.textContent = 'Install Update & Restart';
    installBtn.addEventListener('click', async () => {
      installBtn.disabled = true;
      laterBtn.disabled = true;
      installBtn.textContent = 'Restarting & Installing...';
      statusEl.textContent = 'Restarting to Install Update...';
      detailEl.textContent = 'MYRAA will install the update and relaunch automatically.';

      const res = await window.electronAPI.installUpdateAndRestart().catch((err) => ({
        success: false,
        error: err?.message || 'Could not launch installer.'
      }));

      if (!active) return;
      if (!res?.success) {
        installBtn.disabled = false;
        laterBtn.disabled = false;
        installBtn.textContent = 'Install Update & Restart';
        progressBar.classList.remove('is-complete');
        progressBar.classList.add('is-error');
        progressBar.value = 100;
        statusEl.textContent = 'Install Failed';
        detailEl.textContent = res?.error || 'Could not launch the downloaded installer.';
      }
    });

    actionsEl.appendChild(laterBtn);
    actionsEl.appendChild(installBtn);
    setTimeout(() => {
      if (active && document.contains(installBtn)) {
        installBtn.focus({ preventScroll: true });
      }
    }, 50);
  };

  const renderErrorActions = (message) => {
    actionsEl.textContent = '';
    progressBar.classList.remove('is-complete');
    progressBar.classList.add('is-error');
    progressBar.value = highestPercent > 0 ? highestPercent : 100;
    statusEl.textContent = 'Download Failed';
    percentEl.textContent = '';
    detailEl.textContent = message || 'Could not download the update package.';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'btn-close-update-available';
    closeBtn.className = 'ps5-btn-secondary';
    closeBtn.textContent = secondaryCloseLabel;
    closeBtn.addEventListener('click', () => {
      cleanup();
      onClose?.();
    });

    const browserBtn = document.createElement('button');
    browserBtn.type = 'button';
    browserBtn.className = 'ps5-btn-secondary';
    browserBtn.textContent = 'Download in Browser';
    browserBtn.addEventListener('click', () => {
      markUpdateSeen(info);
      openUpdateUrl(info.downloadUrl);
      cleanup();
      onClose?.();
    });

    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'ps5-btn-primary';
    retryBtn.textContent = 'Retry Download';
    retryBtn.addEventListener('click', () => {
      cleanup();
      startInAppUpdateDownload({
        info,
        progressHost,
        actionsEl,
        secondaryCloseLabel,
        onClose,
        onRestoreInitialActions,
        onSuccessChime
      });
    });

    actionsEl.appendChild(closeBtn);
    actionsEl.appendChild(browserBtn);
    actionsEl.appendChild(retryBtn);
  };

  let highestPercent = 0;
  let highestBytes = 0;

  const formatEta = (secs) => {
    if (!Number.isFinite(secs) || secs <= 0) return '';
    if (secs < 60) return ` • ~${secs}s left`;
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return ` • ~${mins}m ${rem}s left`;
  };

  const applyProgress = (state) => {
    if (!active || !state) return;
    if (state.status === 'downloading') {
      const phase = state.phase || 'downloading';
      const rawBytes = Math.max(0, Number(state.downloadedBytes || 0));
      highestBytes = Math.max(highestBytes, rawBytes);
      const rawPct = Math.max(0, Math.min(99, Number(state.percent || 0)));
      highestPercent = Math.max(highestPercent, rawPct);

      progressBar.classList.remove('is-complete', 'is-error');

      if (phase === 'connecting' && highestBytes === 0) {
        progressBar.removeAttribute('value');
        statusEl.textContent = 'Connecting to GitHub Releases...';
        percentEl.textContent = '0%';
        detailEl.textContent = 'Resolving update package...';
        return;
      }

      if (phase === 'verifying') {
        progressBar.removeAttribute('value');
        statusEl.textContent = 'Verifying Update Integrity...';
        percentEl.textContent = '99%';
        const sizeText = state.totalBytes > 0
          ? `${formatBytes(highestBytes)} / ${formatBytes(state.totalBytes)}`
          : formatBytes(highestBytes);
        detailEl.textContent = `${sizeText} • Checking SHA-256 & digital signature...`;
        return;
      }

      if (state.totalBytes > 0) {
        progressBar.value = highestPercent;
      } else {
        progressBar.removeAttribute('value');
      }

      statusEl.textContent = phase === 'retrying'
        ? 'Reconnecting Stalled Segment...'
        : 'Downloading System Software Update...';
      percentEl.textContent = state.totalBytes > 0 ? `${highestPercent}%` : formatBytes(highestBytes);
      const sizeText = state.totalBytes > 0
        ? `${formatBytes(highestBytes)} / ${formatBytes(state.totalBytes)}`
        : `${formatBytes(highestBytes)} downloaded`;
      const speedText = phase === 'retrying'
        ? ' • Retrying connection...'
        : (state.bytesPerSec > 0 ? ` • ${formatBytes(state.bytesPerSec)}/s${formatEta(state.etaSeconds)}` : '');
      detailEl.textContent = `${sizeText}${speedText}`;
    } else if (state.status === 'downloaded') {
      downloading = false;
      progressBar.value = 100;
      progressBar.classList.remove('is-error');
      progressBar.classList.add('is-complete');
      statusEl.textContent = state.signatureVerified
        ? 'Verified • Ready to Install'
        : 'Update Ready to Install';
      percentEl.textContent = '100%';
      const versionLabel = formatUpdateVersion(info.latestVersion);
      const sizeStr = formatBytes(state.downloadedBytes || state.totalBytes);
      detailEl.textContent = versionLabel
        ? `MYRAA ${versionLabel} (${sizeStr}) passed SHA-256 integrity verification and will update in place.`
        : 'The update package is verified and ready to install in place.';
      try { onSuccessChime?.(); } catch (e) {}
      renderReadyActions();
    } else if (state.status === 'cancelled') {
      downloading = false;
    } else if (state.status === 'error') {
      downloading = false;
      renderErrorActions(state.error);
    }
  };

  renderDownloadingActions();

  if (window.electronAPI.onUpdateDownloadProgress) {
    unsubscribe = window.electronAPI.onUpdateDownloadProgress(applyProgress);
  }

  window.electronAPI
    .downloadUpdate({
      downloadUrl: info.downloadUrl,
      version: info.latestVersion,
      checksumsUrl: info.checksumsUrl || ''
    })
    .then((result) => {
      if (!active) return;
      if (result?.success && result.status === 'downloaded') {
        applyProgress(result);
      } else if (result && !result.cancelled && result.status !== 'downloading') {
        downloading = false;
        renderErrorActions(result.error);
      }
    })
    .catch((err) => {
      if (!active) return;
      downloading = false;
      renderErrorActions(err?.message || 'Download failed.');
    });

  return cleanup;
}

/**
 * Shared PS5 "What's New" dialog used both by the one-time startup notifier
 * and by Settings -> System -> What's New in This Version.
 */
export function showWhatsNewModal(info, { markSeen = false, onClose, onPlayChime } = {}) {
  if (!info || !document.body) return null;

  const versionLabel = formatUpdateVersion(info.version);
  const overlay = document.createElement('div');
  overlay.className = 'ps5-modal-overlay active ps5-dialog-overlay myraa-update-overlay';
  overlay.id = 'myraa-whats-new-overlay';
  overlay.innerHTML = `
    <div class="ps5-dialog-box ps5-fade-in ps5-update-box" role="dialog" aria-modal="true" aria-labelledby="myraa-whats-new-title">
      <div class="myraa-update-eyebrow">System Software</div>
      <div class="ps5-dialog-title" id="myraa-whats-new-title">What's New</div>
      <div class="ps5-dialog-sub myraa-update-sub" id="myraa-whats-new-sub"></div>
      <div class="myraa-update-notes" id="myraa-whats-new-notes"></div>
      <div class="myraa-update-releases-row">
        <button class="myraa-update-releases-link" id="myraa-whats-new-releases-link" type="button">View full release notes on GitHub ↗</button>
      </div>
      <div class="ps5-dialog-actions myraa-update-actions">
        <button class="ps5-btn-secondary" id="myraa-whats-new-releases-btn" type="button">View Releases</button>
        <button class="ps5-btn-primary" id="btn-close-whats-new" type="button">Got It</button>
      </div>
    </div>
  `;

  const titleEl = overlay.querySelector('#myraa-whats-new-title');
  if (titleEl && versionLabel) {
    titleEl.textContent = `What's New in ${versionLabel}`;
  }

  const subEl = overlay.querySelector('#myraa-whats-new-sub');
  if (subEl) {
    subEl.textContent = versionLabel
      ? `MYRAA ${versionLabel} — here is what changed and improved:`
      : 'Here is what changed and improved in this version of MYRAA:';
  }

  renderUpdateNotes(overlay.querySelector('#myraa-whats-new-notes'), info, { compact: false });

  const releasesUrl = info.releasesUrl || MYRAA_RELEASES_URL;
  const linkBtn = overlay.querySelector('#myraa-whats-new-releases-link');
  if (linkBtn) {
    linkBtn.title = releasesUrl;
    linkBtn.addEventListener('click', () => openUpdateUrl(releasesUrl));
  }

  const closeAndFinish = () => {
    if (markSeen && info.version && window.electronAPI?.markWhatsNewSeen) {
      Promise.resolve(window.electronAPI.markWhatsNewSeen(info.version)).catch(() => {});
    }
    if (typeof onClose === 'function') {
      onClose(overlay);
    } else if (overlay.parentNode) {
      overlay.remove();
    }
  };

  overlay.querySelector('#myraa-whats-new-releases-btn')?.addEventListener('click', () => {
    openUpdateUrl(info.releaseUrl || releasesUrl);
    closeAndFinish();
  });

  overlay.querySelector('#btn-close-whats-new')?.addEventListener('click', () => {
    try { onPlayChime?.(); } catch (e) {}
    closeAndFinish();
  });

  document.body.appendChild(overlay);
  try { onPlayChime?.(); } catch (e) {}

  setTimeout(() => {
    if (document.contains(overlay)) {
      overlay.querySelector('#btn-close-whats-new')?.focus({ preventScroll: true });
    }
  }, 90);

  return overlay;
}

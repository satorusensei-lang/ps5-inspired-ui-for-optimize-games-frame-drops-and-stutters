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
      const title = document.createElement('div');
      title.className = 'myraa-update-section-title';
      title.textContent = String(section.title || "What's Changed");
      container.appendChild(title);

      for (const item of section.items.slice(0, maxItems)) {
        const row = document.createElement('div');
        row.className = 'myraa-update-bullet';

        const dot = document.createElement('span');
        dot.className = 'myraa-update-bullet-dot';
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '•';

        const text = document.createElement('span');
        text.className = 'myraa-update-bullet-text';
        text.textContent = String(item || '');

        row.appendChild(dot);
        row.appendChild(text);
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
  statusEl.textContent = 'Downloading System Software Update...';
  const percentEl = document.createElement('span');
  percentEl.className = 'myraa-update-progress-percent';
  percentEl.textContent = '0%';
  header.appendChild(statusEl);
  header.appendChild(percentEl);

  const track = document.createElement('div');
  track.className = 'myraa-update-progress-track';
  const fill = document.createElement('div');
  fill.className = 'myraa-update-progress-fill';
  fill.style.width = '0%';
  track.appendChild(fill);

  const detailEl = document.createElement('div');
  detailEl.className = 'myraa-update-progress-detail';
  detailEl.textContent = 'Connecting to GitHub Releases...';

  progressHost.appendChild(header);
  progressHost.appendChild(track);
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
      installBtn.textContent = 'Starting Installer...';
      statusEl.textContent = 'Launching MYRAA Installer...';
      detailEl.textContent = 'MYRAA will close automatically so the update can install.';

      const res = await window.electronAPI.installUpdateAndRestart().catch((err) => ({
        success: false,
        error: err?.message || 'Could not launch installer.'
      }));

      if (!active) return;
      if (!res?.success) {
        installBtn.disabled = false;
        laterBtn.disabled = false;
        installBtn.textContent = 'Install Update & Restart';
        fill.classList.remove('is-complete');
        fill.classList.add('is-error');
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
    fill.classList.remove('is-complete');
    fill.classList.add('is-error');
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

  const applyProgress = (state) => {
    if (!active || !state) return;
    if (state.status === 'downloading') {
      const pct = Math.max(0, Math.min(100, Number(state.percent || 0)));
      fill.style.width = `${pct}%`;
      percentEl.textContent = state.totalBytes > 0 ? `${pct}%` : formatBytes(state.downloadedBytes);
      const sizeText = state.totalBytes > 0
        ? `${formatBytes(state.downloadedBytes)} / ${formatBytes(state.totalBytes)}`
        : `${formatBytes(state.downloadedBytes)} downloaded`;
      const speedText = state.bytesPerSec > 0 ? ` • ${formatBytes(state.bytesPerSec)}/s` : '';
      detailEl.textContent = `${sizeText}${speedText}`;
    } else if (state.status === 'downloaded') {
      downloading = false;
      fill.style.width = '100%';
      fill.classList.add('is-complete');
      statusEl.textContent = 'Update Ready to Install';
      percentEl.textContent = '100%';
      const versionLabel = formatUpdateVersion(info.latestVersion);
      detailEl.textContent = versionLabel
        ? `MYRAA ${versionLabel} (${formatBytes(state.downloadedBytes || state.totalBytes)}) is ready to install.`
        : 'The update package is downloaded and ready to install.';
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
    .downloadUpdate({ downloadUrl: info.downloadUrl, version: info.latestVersion })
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

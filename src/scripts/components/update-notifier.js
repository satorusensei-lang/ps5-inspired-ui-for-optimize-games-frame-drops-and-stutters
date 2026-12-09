/* ==========================================================================
   Startup update notifier
   - Waits until the boot screen and profile/welcome overlay are gone.
   - Shows a single PS5-style dialog when GitHub has a newer release.
   - "Remind Me Later" is session-only; "Skip This Version" persists.
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import {
  MYRAA_RELEASES_URL,
  formatUpdateDate,
  formatUpdateVersion,
  markUpdateSeen,
  openUpdateUrl,
  renderUpdateNotes,
  startInAppUpdateDownload
} from './update-notes.js';

const POLL_INTERVAL_MS = 800;
const FALLBACK_CHECK_DELAY_MS = 4500;
const MAX_WAIT_MS = 10 * 60 * 1000;

let initialized = false;
let pendingInfo = null;
let pendingWhatsNew = null;
let dialogShown = false;
let pollTimer = null;
let fallbackTimer = null;
let giveUpTimer = null;

function isHomeScreenReady() {
  if (typeof document === 'undefined' || !document.body) return false;

  const boot = document.getElementById('ps5-boot-screen');
  if (boot && !boot.classList.contains('hidden')) return false;

  const startup = document.getElementById('ps5-startup-overlay');
  if (startup && startup.style.display !== 'none' && !startup.classList.contains('fade-out')) {
    return false;
  }

  // Do not interrupt an already-open settings/profile dialog or a game launch.
  if (document.querySelector('.ps5-modal-overlay.active, .ps5-picker-overlay, .ps5-dialog-overlay')) {
    return false;
  }
  return true;
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function closeUpdateDialog(overlay) {
  if (overlay && overlay.parentNode) overlay.remove();
  stopPolling();
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
  if (giveUpTimer) {
    clearTimeout(giveUpTimer);
    giveUpTimer = null;
  }
}

function showUpdateDialog(info) {
  if (!info || !document.body) return;

  const latest = formatUpdateVersion(info.latestVersion);
  const current = formatUpdateVersion(info.currentVersion);
  const published = formatUpdateDate(info.publishedAt);

  const overlay = document.createElement('div');
  overlay.className = 'ps5-modal-overlay active ps5-dialog-overlay myraa-update-overlay';
  overlay.id = 'myraa-update-overlay';
  overlay.innerHTML = `
    <div class="ps5-dialog-box ps5-fade-in ps5-update-box" role="dialog" aria-modal="true" aria-labelledby="myraa-update-title">
      <div class="myraa-update-eyebrow">System Software</div>
      <div class="ps5-dialog-title" id="myraa-update-title">Update Available</div>
      <div class="ps5-dialog-sub myraa-update-sub" id="myraa-update-sub"></div>
      <div class="myraa-update-meta" id="myraa-update-meta"></div>
      <div class="myraa-update-notes" id="myraa-update-notes"></div>
      <div class="myraa-update-progress" id="myraa-update-progress" hidden></div>
      <div class="myraa-update-releases-row">
        <span class="myraa-update-releases-label">Releases:</span>
        <button class="myraa-update-releases-link" id="myraa-update-releases-link" type="button"></button>
      </div>
      <div class="ps5-dialog-actions myraa-update-actions"></div>
    </div>
  `;

  const subtitle = overlay.querySelector('#myraa-update-sub');
  if (subtitle) {
    subtitle.textContent = latest
      ? `${latest} is available. You are currently on ${current || 'an older version'}.`
      : 'A newer version of MYRAA is available.';
  }

  const meta = overlay.querySelector('#myraa-update-meta');
  if (meta) {
    const pieces = [];
    if (info.releaseName) pieces.push(info.releaseName);
    if (published) pieces.push(`Released ${published}`);
    meta.textContent = pieces.join(' • ');
  }

  renderUpdateNotes(overlay.querySelector('#myraa-update-notes'), info, { compact: true });

  const releasesUrl = info.releasesUrl || MYRAA_RELEASES_URL;
  const releasesLinkBtn = overlay.querySelector('#myraa-update-releases-link');
  if (releasesLinkBtn) {
    releasesLinkBtn.textContent = releasesUrl;
    releasesLinkBtn.title = releasesUrl;
    releasesLinkBtn.addEventListener('click', () => {
      openUpdateUrl(releasesUrl);
    });
  }

  const progressHost = overlay.querySelector('#myraa-update-progress');
  const actionsEl = overlay.querySelector('.myraa-update-actions');
  let cleanupDownload = null;

  const dismissDialog = () => {
    cleanupDownload?.();
    cleanupDownload = null;
    closeUpdateDialog(overlay);
  };

  const renderInitialActions = () => {
    if (!actionsEl) return;
    actionsEl.textContent = '';

    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.id = 'btn-close-update-available';
    laterBtn.className = 'ps5-btn-secondary';
    laterBtn.textContent = 'Remind Me Later';
    laterBtn.addEventListener('click', () => {
      try { ps5Audio.playBackCancel(); } catch (e) {}
      // Session-only dismissal: the reminder can appear again on the next launch.
      dismissDialog();
    });

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'myraa-update-skip';
    skipBtn.className = 'ps5-btn-secondary';
    skipBtn.textContent = 'Skip This Version';
    skipBtn.addEventListener('click', () => {
      markUpdateSeen(info);
      dismissDialog();
    });

    actionsEl.appendChild(laterBtn);
    actionsEl.appendChild(skipBtn);

    if (info.downloadUrl) {
      const downloadBtn = document.createElement('button');
      downloadBtn.type = 'button';
      downloadBtn.id = 'myraa-update-download';
      downloadBtn.className = 'ps5-btn-primary';
      downloadBtn.textContent = 'Download Update';
      downloadBtn.addEventListener('click', () => {
        try { ps5Audio.playSelectChime(); } catch (e) {}
        cleanupDownload = startInAppUpdateDownload({
          info,
          progressHost,
          actionsEl,
          secondaryCloseLabel: 'Remind Me Later',
          onClose: dismissDialog,
          onRestoreInitialActions: renderInitialActions,
          onSuccessChime: () => {
            try { ps5Audio.playSelectChime(); } catch (e) {}
          }
        });
      });
      actionsEl.appendChild(downloadBtn);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.id = 'myraa-update-open';
    openBtn.className = info.downloadUrl ? 'ps5-btn-secondary' : 'ps5-btn-primary';
    openBtn.textContent = 'View Release';
    openBtn.addEventListener('click', () => {
      markUpdateSeen(info);
      openUpdateUrl(info.releaseUrl || info.releasesUrl || MYRAA_RELEASES_URL);
      dismissDialog();
    });
    actionsEl.appendChild(openBtn);
  };

  renderInitialActions();

  document.body.appendChild(overlay);
  try { ps5Audio.playSelectChime(); } catch (e) {}

  // Keep controller/keyboard focus on the primary action even though the
  // transient-dialog observer focuses the first button in DOM order.
  setTimeout(() => {
    if (document.contains(overlay)) {
      const primary = overlay.querySelector('#myraa-update-download, #myraa-update-open');
      primary?.focus({ preventScroll: true });
    }
  }, 90);
}

function showWhatsNewDialog(info) {
  if (!info || !document.body) return;

  const versionLabel = formatUpdateVersion(info.version);
  const overlay = document.createElement('div');
  overlay.className = 'ps5-modal-overlay active ps5-dialog-overlay myraa-update-overlay';
  overlay.id = 'myraa-whats-new-overlay';
  overlay.innerHTML = `
    <div class="ps5-dialog-box ps5-fade-in ps5-update-box" role="dialog" aria-modal="true" aria-labelledby="myraa-whats-new-title">
      <div class="myraa-update-eyebrow">System Software Updated</div>
      <div class="ps5-dialog-title" id="myraa-whats-new-title">What's New</div>
      <div class="ps5-dialog-sub myraa-update-sub" id="myraa-whats-new-sub"></div>
      <div class="myraa-update-notes" id="myraa-whats-new-notes"></div>
      <div class="myraa-update-releases-row">
        <span class="myraa-update-releases-label">Releases:</span>
        <button class="myraa-update-releases-link" id="myraa-whats-new-releases-link" type="button"></button>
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
      ? `MYRAA has been updated to ${versionLabel}. Here is what changed and improved:`
      : 'MYRAA has been updated. Here is what changed and improved:';
  }

  renderUpdateNotes(overlay.querySelector('#myraa-whats-new-notes'), info, { compact: false });

  const releasesUrl = info.releasesUrl || MYRAA_RELEASES_URL;
  const linkBtn = overlay.querySelector('#myraa-whats-new-releases-link');
  if (linkBtn) {
    linkBtn.textContent = releasesUrl;
    linkBtn.title = releasesUrl;
    linkBtn.addEventListener('click', () => openUpdateUrl(releasesUrl));
  }

  const markSeenAndClose = () => {
    if (info.version && window.electronAPI?.markWhatsNewSeen) {
      Promise.resolve(window.electronAPI.markWhatsNewSeen(info.version)).catch(() => {});
    }
    closeUpdateDialog(overlay);
  };

  overlay.querySelector('#myraa-whats-new-releases-btn')?.addEventListener('click', () => {
    openUpdateUrl(info.releaseUrl || releasesUrl);
    markSeenAndClose();
  });

  overlay.querySelector('#btn-close-whats-new')?.addEventListener('click', () => {
    try { ps5Audio.playSelectChime(); } catch (e) {}
    markSeenAndClose();
  });

  document.body.appendChild(overlay);
  try { ps5Audio.playSelectChime(); } catch (e) {}

  setTimeout(() => {
    if (document.contains(overlay)) {
      overlay.querySelector('#btn-close-whats-new')?.focus({ preventScroll: true });
    }
  }, 90);
}

function maybeShowPendingUpdate() {
  if (dialogShown || (!pendingInfo && !pendingWhatsNew)) return;
  if (!isHomeScreenReady()) return;

  if (pendingInfo) {
    const info = pendingInfo;
    pendingInfo = null;
    pendingWhatsNew = null;
    dialogShown = true;
    stopPolling();
    showUpdateDialog(info);
    return;
  }

  if (pendingWhatsNew) {
    const info = pendingWhatsNew;
    pendingWhatsNew = null;
    dialogShown = true;
    stopPolling();
    showWhatsNewDialog(info);
  }
}

function queueUpdate(info) {
  if (dialogShown || !info?.success || !info.updateAvailable || info.skipped) return;
  pendingInfo = info;
  maybeShowPendingUpdate();
}

function queueWhatsNew(info) {
  if (dialogShown || pendingInfo || !info?.success) return;
  pendingWhatsNew = info;
  maybeShowPendingUpdate();
}

export function initUpdateNotifier() {
  if (initialized) return;
  initialized = true;
  if (typeof window === 'undefined' || !window.electronAPI?.checkForUpdates) return;

  window.electronAPI.onUpdateAvailable?.((info) => queueUpdate(info));
  window.electronAPI.onWhatsNew?.((info) => queueWhatsNew(info));
  window.addEventListener('ps5-home-ready', maybeShowPendingUpdate);

  pollTimer = setInterval(maybeShowPendingUpdate, POLL_INTERVAL_MS);

  // Fallback for a renderer reload or a push that arrived before this module
  // registered its listener. The main-process checker returns its cache.
  fallbackTimer = setTimeout(async () => {
    if (dialogShown || pendingInfo || pendingWhatsNew) return;
    try {
      const info = await window.electronAPI.checkForUpdates({ respectSeen: true });
      queueUpdate(info);
    } catch (e) {}
  }, FALLBACK_CHECK_DELAY_MS);

  giveUpTimer = setTimeout(() => {
    if (!dialogShown) {
      stopPolling();
      pendingInfo = null;
    }
  }, MAX_WAIT_MS);
}

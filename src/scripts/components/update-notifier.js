/* ==========================================================================
   Startup update notifier
   - Waits until the boot screen and profile/welcome overlay are gone.
   - Shows a single PS5-style dialog when GitHub has a newer release.
   - "Remind Me Later" is session-only; "Skip This Version" persists.
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import {
  MYRAA_RELEASES_URL,
  formatUpdateVersion,
  markUpdateSeen,
  openUpdateUrl,
  renderUpdateNotes,
  renderUpdateVersionRow,
  showWhatsNewModal,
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

  const overlay = document.createElement('div');
  overlay.className = 'ps5-modal-overlay active ps5-dialog-overlay myraa-update-overlay';
  overlay.id = 'myraa-update-overlay';
  overlay.innerHTML = `
    <div class="ps5-dialog-box ps5-fade-in ps5-update-box" role="dialog" aria-modal="true" aria-labelledby="myraa-update-title">
      <div class="myraa-update-header">
        <div class="myraa-update-eyebrow">System Software Update</div>
        <div class="ps5-dialog-title" id="myraa-update-title">Update Available</div>
        <div class="myraa-update-version-row" id="myraa-update-version-row"></div>
        <div class="ps5-dialog-sub myraa-update-sub" id="myraa-update-sub"></div>
      </div>
      <div class="myraa-update-notes" id="myraa-update-notes"></div>
      <div class="myraa-update-progress" id="myraa-update-progress" hidden></div>
      <div class="myraa-update-releases-row">
        <button class="myraa-update-releases-link" id="myraa-update-releases-link" type="button">View full release notes on GitHub ↗</button>
      </div>
      <div class="ps5-dialog-actions myraa-update-actions"></div>
    </div>
  `;

  renderUpdateVersionRow(overlay.querySelector('#myraa-update-version-row'), info);

  const subtitle = overlay.querySelector('#myraa-update-sub');
  if (subtitle) {
    subtitle.textContent = latest
      ? `MYRAA ${latest} is ready to update your existing installation.`
      : `A newer version of MYRAA is ready to update ${current || 'your installation'}.`;
  }

  renderUpdateNotes(overlay.querySelector('#myraa-update-notes'), info, { compact: true });

  const releasesUrl = info.releaseUrl || info.releasesUrl || MYRAA_RELEASES_URL;
  const releasesLinkBtn = overlay.querySelector('#myraa-update-releases-link');
  if (releasesLinkBtn) {
    releasesLinkBtn.title = releasesUrl;
    releasesLinkBtn.addEventListener('click', () => {
      openUpdateUrl(releasesUrl);
    });
  }

  const progressHost = overlay.querySelector('#myraa-update-progress');
  const actionsEl = overlay.querySelector('.myraa-update-actions');
  let cleanupDownload = null;

  const onEscKey = (e) => {
    if (e.key === 'Escape' && document.contains(overlay)) {
      e.preventDefault();
      try { ps5Audio.playBackCancel(); } catch (err) {}
      dismissDialog();
    }
  };

  const dismissDialog = () => {
    window.removeEventListener('keydown', onEscKey);
    cleanupDownload?.();
    cleanupDownload = null;
    closeUpdateDialog(overlay);
  };

  const renderInitialActions = () => {
    if (!actionsEl) return;
    actionsEl.textContent = '';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'myraa-update-actions-group is-left';
    const rightGroup = document.createElement('div');
    rightGroup.className = 'myraa-update-actions-group is-right';

    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.id = 'btn-close-update-available';
    laterBtn.className = 'ps5-btn-secondary myraa-btn-quiet';
    laterBtn.textContent = 'Later';
    laterBtn.addEventListener('click', () => {
      try { ps5Audio.playBackCancel(); } catch (e) {}
      dismissDialog();
    });

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'myraa-update-skip';
    skipBtn.className = 'ps5-btn-secondary myraa-btn-quiet';
    skipBtn.textContent = 'Skip Version';
    skipBtn.addEventListener('click', () => {
      markUpdateSeen(info);
      dismissDialog();
    });

    leftGroup.appendChild(laterBtn);
    leftGroup.appendChild(skipBtn);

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
    rightGroup.appendChild(openBtn);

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
          secondaryCloseLabel: 'Later',
          onClose: dismissDialog,
          onRestoreInitialActions: renderInitialActions,
          onSuccessChime: () => {
            try { ps5Audio.playSelectChime(); } catch (e) {}
          }
        });
      });
      rightGroup.appendChild(downloadBtn);
    }

    actionsEl.appendChild(leftGroup);
    actionsEl.appendChild(rightGroup);
  };

  window.addEventListener('keydown', onEscKey);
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
  showWhatsNewModal(info, {
    markSeen: true,
    onClose: (overlay) => closeUpdateDialog(overlay),
    onPlayChime: () => {
      try { ps5Audio.playSelectChime(); } catch (e) {}
    }
  });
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

  pollTimer = setInterval(() => {
    if (document.body?.classList?.contains('rest-mode-active')) return;
    maybeShowPendingUpdate();
  }, POLL_INTERVAL_MS);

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

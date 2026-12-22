/* ==========================================================================
   PlayStation 5 Native System Overlays (Replacing all non-PS5 alert popups)
   - System Settings (Display 4K 120Hz, 3D Tempest Audio, Storage, Controllers)
   - Profile Card (PSN Lv.420, Platinum Trophies, PS Plus Premium)
   - Switcher (Fast-Switch between Suspended Games)
   - Game Base (Voice Parties & Friends Online)
   - Notifications Hub (Trophies & Downloads)
   - Power Menu (Rest Mode, Turn Off, Restart)
   - Game Options Menu (Square □ Context Flyout)
   - PlayStation Store Hub (Integrated 4K Catalog)
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { launchGame, isRunning, exitGame } from './game-launcher.js';
import { PS5_GAMES } from '../data/ps5-games-data.js';
import { enterRestMode } from './boot-screen.js';
import { getCurrentItem, moveGameInOrder } from './carousel.js';
import { downloadOfficialArtworkInBackground } from '../services/artwork-service.js';
import { openArtworkManager } from './artwork-modal.js';
import { closeControlCenter } from './control-center.js';
import { resetSettingsView, getNotificationSettings, setDoNotDisturb } from './settings-manager.js';
import {
  getPerGameBoostMode,
  cyclePerGameBoostMode,
  BOOST_MODE_LABELS,
  BOOST_MODE_DESCRIPTIONS
} from '../services/game-boost-profile-service.js';

let activeOverlayId = null;

export function initOverlays() {
  // Wire Settings button
  document.getElementById('btn-header-settings')?.addEventListener('click', () => openOverlay('ps5-settings-modal'));
  document.getElementById('setting-boot-themes-btn')?.addEventListener('click', () => openOverlay('ps5-boot-themes-modal'));

  // Wire Artwork Customization Studio in Game Options Menu
  document.getElementById('opt-btn-download-art')?.addEventListener('click', () => {
    closeActiveOverlay(false);
    const item = getCurrentItem();
    if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
      openArtworkManager(item);
    }
  });

  // Wire Quick Download Official Artwork
  document.getElementById('opt-btn-quick-download-art')?.addEventListener('click', () => {
    closeActiveOverlay(false);
    const item = getCurrentItem();
    if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
      downloadOfficialArtworkInBackground(item);
    }
  });

  // Wire Per-Game Boost Profile toggle
  document.getElementById('opt-btn-boost-profile')?.addEventListener('click', () => {
    const item = getCurrentItem();
    if (!item || item.isExplore || item.isStore || item.isLibrary) return;
    const nextMode = cyclePerGameBoostMode(item);
    const btn = document.getElementById('opt-btn-boost-profile');
    if (btn) {
      btn.textContent = `🚀 Game Boost: ${BOOST_MODE_LABELS[nextMode]}`;
    }
    try { ps5Audio.playSelectChime(); } catch (e) {}
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: `Game Boost • ${item.title}`,
        subtitle: `${BOOST_MODE_LABELS[nextMode]} — ${BOOST_MODE_DESCRIPTIONS[nextMode]}`
      }
    }));
  });

  // Wire Move Card Left / Right buttons
  document.getElementById('opt-btn-move-left')?.addEventListener('click', () => {
    const item = getCurrentItem();
    if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
      moveGameInOrder(item.id, 'left');
    }
  });

  document.getElementById('opt-btn-move-right')?.addEventListener('click', () => {
    const item = getCurrentItem();
    if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
      moveGameInOrder(item.id, 'right');
    }
  });

  // Wire Audio Mute/Unmute button
  const audioBtn = document.getElementById('btn-header-audio');
  const audioIconOn = document.getElementById('header-audio-icon-on');
  const audioIconMuted = document.getElementById('header-audio-icon-muted');
  audioBtn?.addEventListener('click', () => {
    const isMuted = ps5Audio.toggleMute();
    if (audioIconOn && audioIconMuted) {
      audioIconOn.style.display = isMuted ? 'none' : 'block';
      audioIconMuted.style.display = isMuted ? 'block' : 'none';
    }
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: isMuted ? '🔇 Audio Muted' : '🔊 Ambient Audio Enabled',
        subtitle: isMuted ? 'Dashboard music and game theme previews muted.' : 'Ambient synth drone & dynamic soundtrack previews active.'
      }
    }));
  });

  // Wire Profile button
  document.getElementById('btn-header-profile')?.addEventListener('click', () => openOverlay('ps5-profile-modal'));

  // Wire Options button on hero
  document.getElementById('ps5-options-btn')?.addEventListener('click', () => openOverlay('ps5-options-menu'));

  // Wire Close buttons for all modals
  document.querySelectorAll('[data-close-overlay]').forEach(btn => {
    btn.addEventListener('click', closeActiveOverlay);
  });

  // Allow clicking modal backdrop directly to dismiss
  document.querySelectorAll('.ps5-modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        closeActiveOverlay();
      }
    });
  });

  // Switcher direct launch actions & keyboard navigation
  const switcherItems = document.querySelectorAll('.switcher-item');
  const launchSwitcherGame = (gameId) => {
    if (!gameId) return;
    const game = PS5_GAMES.find(g => g.id === gameId || g.appId === gameId || (gameId === 'spiderman2' && g.id === 'pc_steam_2651280') || (gameId === 'gow-ragnarok' && g.id === 'pc_steam_2322010') || (gameId === 'astro-bot' && (g.id === 'pc_steam_2215430' || g.id === 'pc_steam_2483190')));
    if (game) {
      try { ps5Audio.playSelectChime(); } catch (e) {}
      closeActiveOverlay();
      window.dispatchEvent(new CustomEvent('ps5-launch-game', { detail: game }));
    }
  };

  switcherItems.forEach((item, idx) => {
    item.addEventListener('click', (e) => {
      const targetBtn = e.target.closest('[data-switch-to]');
      const gameId = targetBtn ? targetBtn.getAttribute('data-switch-to') : item.getAttribute('data-switch-to');
      launchSwitcherGame(gameId);
    });

    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const gameId = item.getAttribute('data-switch-to');
        launchSwitcherGame(gameId);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = (idx + 1) % switcherItems.length;
        switcherItems[nextIdx]?.focus();
        try { ps5Audio.playNavTick(); } catch (err) {}
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = (idx - 1 + switcherItems.length) % switcherItems.length;
        switcherItems[prevIdx]?.focus();
        try { ps5Audio.playNavTick(); } catch (err) {}
      }
    });

    item.addEventListener('focus', () => {
      switcherItems.forEach(it => it.classList.remove('selected'));
      item.classList.add('selected');
    });
  });

  // Power action buttons
  document.getElementById('btn-power-rest')?.addEventListener('click', () => {
    closeActiveOverlay(false);
    enterRestMode();
  });

  document.getElementById('btn-power-restart')?.addEventListener('click', () => {
    restartPS5();
  });

  document.getElementById('btn-power-off')?.addEventListener('click', () => {
    turnOffPS5();
  });

  // Do Not Disturb toggle in Notifications Center
  const dndToggle = document.getElementById('notify-dnd-toggle-btn');
  if (dndToggle) {
    let lastDndToggle = 0;
    const doDndToggle = (e) => {
      const now = Date.now();
      if (now - lastDndToggle < 160) {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
      lastDndToggle = now;

      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      const currentDnd = getNotificationSettings().doNotDisturb === true;
      const nextDnd = !currentDnd;
      setDoNotDisturb(nextDnd);

      dndToggle.classList.toggle('active', nextDnd);
      dndToggle.setAttribute('aria-checked', nextDnd ? 'true' : 'false');
      const pill = dndToggle.querySelector('.ps5-toggle-pill');
      if (pill) pill.classList.toggle('active', nextDnd);

      try { ps5Audio.playNavTick(); } catch (err) {}
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: nextDnd ? "🔕 Do Not Disturb On" : "🔔 Do Not Disturb Off",
          subtitle: nextDnd ? "Pop-up notifications will be muted." : "Notifications will appear normally."
        }
      }));
    };

    dndToggle.onclick = doDndToggle;
    dndToggle.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        doDndToggle(e);
      }
    };
  }

  // Clear / Delete notifications action
  document.getElementById('btn-clear-notifications')?.addEventListener('click', () => {
    const list = document.querySelector('.notify-list');
    if (list) {
      list.innerHTML = `
        <div class="notify-empty-state">
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="rgba(255,255,255,0.25)" stroke-width="1.8">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
          </svg>
          <div class="notify-empty-title">No New Notifications</div>
          <p class="notify-empty-sub">Downloads, updates, and trophies will appear here.</p>
        </div>
      `;
      try { ps5Audio.playBackCancel(); } catch (e) {}
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: "🗑️ Notifications Cleared",
          subtitle: "All system notifications deleted."
        }
      }));
    }
  });

  // Options button in Notifications HUD
  document.getElementById('btn-options-notifications')?.addEventListener('click', () => {
    try { ps5Audio.playSelectChime(); } catch (e) {}
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: "⚙️ Notification Settings",
        subtitle: "Pop-up timing: Standard • Downloads: Enabled • Trophies: All"
      }
    }));
  });

  // Interactive settings items feedback


  // Notification item clicks and focus tracking
  document.querySelectorAll('.notify-item').forEach(item => {
    item.addEventListener('focus', () => {
      document.querySelectorAll('.notify-item').forEach(i => i.classList.remove('active-focus'));
      item.classList.add('active-focus');
    });

    item.addEventListener('click', () => {
      document.querySelectorAll('.notify-item').forEach(i => i.classList.remove('active-focus'));
      item.classList.add('active-focus');
      const title = item.querySelector('.notify-title-line')?.textContent || item.querySelector('.notify-title-text')?.textContent || 'Notification';
      const desc = item.querySelector('.notify-subtitle-line')?.textContent || item.querySelector('.notify-desc-text')?.textContent || '';
      try { ps5Audio.playSelectChime(); } catch (e) {}
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: { title, subtitle: desc }
      }));
    });
  });
}

export function openOverlay(overlayId) {
  if (activeOverlayId) {
    closeActiveOverlay(false);
  }

  const modal = document.getElementById(overlayId);
  if (!modal) return;

  if (['ps5-settings-modal', 'ps5-profile-modal', 'ps5-boot-themes-modal', 'ps5-library-modal', 'ps5-store-modal'].includes(overlayId)) {
    window.dispatchEvent(new CustomEvent('ps5-close-control-center'));
  }

  activeOverlayId = overlayId;
  ps5Audio.playSelectChime();
  modal.classList.add('active');

  if (overlayId === 'ps5-settings-modal') {
    resetSettingsView();
    const scroll = modal.querySelector('.ps5-settings-scroll-authentic');
    if (scroll) scroll.scrollTop = 0;
  }

  if (overlayId === 'ps5-store-modal') {
    storeHubState.animate = true;
    refreshPlayStationStoreHub();
  }

  if (overlayId === 'ps5-profile-modal') {
    const profileScroll = modal.querySelector('.profile-scroll-body');
    if (profileScroll) profileScroll.scrollTop = 0;
    window.dispatchEvent(new CustomEvent('ps5-profile-opened'));
  }

  if (overlayId === 'ps5-game-base-modal') {
    refreshGameBaseModal();
  }

  if (overlayId === 'ps5-options-menu') {
    const boostBtn = document.getElementById('opt-btn-boost-profile');
    if (boostBtn) {
      const item = getCurrentItem();
      const isGame = Boolean(item && !item.isExplore && !item.isStore && !item.isLibrary && item.type !== 'media');
      boostBtn.style.display = isGame ? '' : 'none';
      if (isGame) {
        const mode = getPerGameBoostMode(item);
        boostBtn.textContent = `🚀 Game Boost: ${BOOST_MODE_LABELS[mode]}`;
      }
    }
  }

  if (overlayId === 'ps5-notifications-hub') {
    const dndActive = getNotificationSettings().doNotDisturb === true;
    const dndToggle = document.getElementById('notify-dnd-toggle-btn');
    if (dndToggle) {
      dndToggle.classList.toggle('active', dndActive);
      dndToggle.setAttribute('aria-checked', dndActive ? 'true' : 'false');
      const pill = dndToggle.querySelector('.ps5-toggle-pill');
      if (pill) pill.classList.toggle('active', dndActive);
    }
  }

  // Focus primary actionable item inside modal (prioritizing authentic settings rows over close button)
  setTimeout(() => {
    let primaryFocus = null;
    if (overlayId === 'ps5-switcher-modal') {
      primaryFocus = modal.querySelector('.switcher-item.active, .switcher-item');
    }
    if (!primaryFocus) {
      primaryFocus = modal.querySelector(
        '.settings-row-authentic.clickable, ' +
        '.settings-row-authentic, ' +
        '.settings-item.clickable, ' +
        '.power-option-btn, ' +
        '.theme-card, ' +
        '.opt-action-btn, ' +
        '.store-item-card, ' +
        'button:not([data-close-overlay]):not(.modal-close-btn), ' +
        '[tabindex="0"], ' +
        'input:not([disabled])'
      ) || modal.querySelector('button, [tabindex="0"]');
    }

    primaryFocus?.focus();
  }, 50);
}

export function closeActiveOverlay(playSound = true) {
  if (!activeOverlayId) {
    document.querySelectorAll('.ps5-modal-overlay.active').forEach(m => m.classList.remove('active'));
    return false;
  }

  const closingId = activeOverlayId;
  const modal = document.getElementById(activeOverlayId);
  if (modal) {
    modal.classList.remove('active');
  }

  activeOverlayId = null;

  try {
    if (document.activeElement && document.activeElement !== document.body && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  } catch (e) {}

  if (closingId === 'ps5-settings-modal') {
    resetSettingsView();
  }

  if (playSound) {
    ps5Audio.playBackCancel();
  }

  // Restore focus to active carousel tile (skip when the startup/profile switcher is visible)
  setTimeout(() => {
    const startupOverlay = document.getElementById('ps5-startup-overlay');
    if (startupOverlay && startupOverlay.style.display !== 'none' && getComputedStyle(startupOverlay).display !== 'none') return;
    document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
  }, 50);

  return true;
}

const STORE_HUB_ICONS = {
  steam: '<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><path d="M12 2a10 10 0 0 0-9.96 9.1l5.35 2.21a2.84 2.84 0 0 1 1.6-.49l2.38-3.45v-.05a3.78 3.78 0 1 1 3.78 3.78h-.09l-3.4 2.43a2.85 2.85 0 0 1-5.64.57l-3.83-1.58A10 10 0 1 0 12 2z"/></svg>',
  xbox: '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm4.83 3.92A8.17 8.17 0 0 1 19.6 10c-1.5-2.06-3.7-3.49-5.8-4.38a9.87 9.87 0 0 1 3.03.3zM7.17 5.92a9.87 9.87 0 0 1 3.03-.3c-2.1.89-4.3 2.32-5.8 4.38a8.17 8.17 0 0 1 2.77-4.08zM12 9.42c2.44 1.64 5.26 4.4 6.23 7.36a8.14 8.14 0 0 1-12.46 0C6.74 13.82 9.56 11.06 12 9.42z"/></svg>',
  epic: '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><path d="M5 3h14a1 1 0 0 1 1 1v12.4a2 2 0 0 1-1.1 1.79L12 21.5l-6.9-3.31A2 2 0 0 1 4 16.4V4a1 1 0 0 1 1-1zm3.5 4v7h7v-2h-4.5v-1h3.5v-1.8H11V9h4.5V7h-7z"/></svg>',
  ea: '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2.1"><path d="M4 16l4.5-8h6l-1.5 2.5H9.8L8.6 12.5h4.2l-1.3 2.2H7.4l-.8 1.3H4zm10.5 0L18 8l3 8h-2.3l-.5-1.5h-2.3l-.7 1.5h-0.7z"/></svg>',
  ubisoft: '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 7a5 5 0 1 1-4.5 7.2"/></svg>',
  riot: '<svg viewBox="0 0 24 24" width="32" height="32" fill="currentColor"><path d="M12 3L3 8l2 9 4 1.5V12l2 6.5 3 .5V10.5l2 8 3-1 2-9.5L12 3zm-2 16.5l4.5 1.5 2.5-1.5-7-1v1z"/></svg>',
  gog: '<svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8.5"/><path d="M9 12h6M12 9v6"/></svg>'
};

let storeHubState = {
  tab: 'installed',
  stores: [],
  activeIndex: 0,
  animate: false
};

function renderStoreHubContent() {
  const modal = document.getElementById('ps5-store-modal');
  const body = document.getElementById('ps5-store-hub-body');
  if (!modal || !body) return;

  const playEnter = storeHubState.animate === true;
  storeHubState.animate = false;
  body.classList.toggle('ps5-store-enter', playEnter);

  modal.querySelectorAll('.ps5-store-tab').forEach((tabBtn) => {
    const isActive = tabBtn.dataset.storeTab === storeHubState.tab;
    tabBtn.classList.toggle('active', isActive);
    tabBtn.setAttribute('aria-selected', isActive ? 'true' : 'false');
  });

  const stores = storeHubState.stores || [];
  if (storeHubState.activeIndex >= stores.length) storeHubState.activeIndex = 0;

  if (storeHubState.tab === 'featured') {
    body.innerHTML = `
      <div class="ps5-store-featured-grid">
        ${(stores.length ? stores : [{ id: 'steam', name: 'Steam', tagline: 'Install a PC storefront to launch directly from MYRAA.' }]).map((s) => `
          <div class="ps5-store-featured-card" tabindex="0" data-launch-store="${s.id}">
            <div class="ps5-store-featured-icon">${STORE_HUB_ICONS[s.id] || STORE_HUB_ICONS.steam}</div>
            <div class="ps5-store-featured-meta">
              <div class="ps5-store-featured-name">${s.name}</div>
              <div class="ps5-store-featured-sub">${s.tagline || 'PC Storefront'}</div>
            </div>
            <button class="ps5-btn-primary ps5-store-mini-open" type="button" data-launch-store="${s.id}">Open</button>
          </div>
        `).join('')}
      </div>
    `;
    wireStoreHubActions(body);
    return;
  }

  if (storeHubState.tab === 'sync') {
    const totalInstalled = stores.reduce((acc, s) => acc + Number(s.installedCount || 0), 0);
    body.innerHTML = `
      <div class="ps5-store-sync-panel">
        <div class="ps5-store-sync-summary">
          <div>
            <div class="ps5-store-eyebrow">Library Synchronization</div>
            <h3>${stores.length} Installed Storefront${stores.length === 1 ? '' : 's'} Detected</h3>
            <p>${totalInstalled} installed games discovered across your active PC storefronts.</p>
          </div>
          <div class="ps5-store-sync-btns">
            <button class="ps5-btn-primary" id="ps5-store-sync-now-btn" type="button">Sync All Stores Now</button>
            <button class="ps5-btn-secondary" id="ps5-store-open-settings-sync" type="button">Open Sync Diagnostics</button>
          </div>
        </div>
      </div>
    `;
    body.querySelector('#ps5-store-sync-now-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Synchronizing...';
      try {
        if (window.electronAPI?.syncAllStores) await window.electronAPI.syncAllStores();
        else if (window.electronAPI?.syncNow) await window.electronAPI.syncNow();
        if (typeof window.ps5SyncPCGames === 'function') await window.ps5SyncPCGames(true);
        await refreshPlayStationStoreHub();
        showPS5Notification('Store Sync Complete', 'Your installed stores and games are up to date.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sync All Stores Now';
        }
      }
    });
    body.querySelector('#ps5-store-open-settings-sync')?.addEventListener('click', () => {
      closeActiveOverlay(false);
      openOverlay('ps5-settings-modal');
    });
    return;
  }

  if (!stores.length) {
    body.innerHTML = `
      <div class="ps5-store-empty">
        <h3>No PC Game Stores Detected</h3>
        <p>Install Steam, Xbox App, Epic Games Store, EA App, Ubisoft Connect, Riot Client, or GOG Galaxy on this PC to launch and sync them here.</p>
      </div>
    `;
    return;
  }

  const activeStore = stores[storeHubState.activeIndex] || stores[0];
  const countText = activeStore.installedCount > 0
    ? `${activeStore.installedCount} Installed Game${activeStore.installedCount === 1 ? '' : 's'}`
    : (activeStore.ownedCount > 0 ? `${activeStore.ownedCount} Owned Title${activeStore.ownedCount === 1 ? '' : 's'}` : 'Launcher Ready');

  body.innerHTML = `
    <div class="ps5-store-carousel" role="listbox" aria-label="Installed Game Stores">
      ${stores.map((s, idx) => `
        <button class="ps5-store-tile ${idx === storeHubState.activeIndex ? 'active' : ''}" data-store-idx="${idx}" type="button" role="option" aria-selected="${idx === storeHubState.activeIndex}">
          <div class="ps5-store-tile-icon">${STORE_HUB_ICONS[s.id] || STORE_HUB_ICONS.steam}</div>
          <span class="ps5-store-tile-label">${s.shortName || s.name}</span>
        </button>
      `).join('')}
    </div>
    <div class="ps5-store-spotlight">
      <div class="ps5-store-eyebrow">${activeStore.status || 'Installed • Ready'} • ${countText}</div>
      <h3 class="ps5-store-spotlight-title">${activeStore.name}</h3>
      <p class="ps5-store-spotlight-sub">${activeStore.tagline || 'PC Storefront'}</p>
      <div class="ps5-store-spotlight-actions">
        <button class="ps5-play-btn ps5-store-open-pill" id="ps5-store-launch-btn" type="button" data-launch-store="${activeStore.id}">
          Open ${activeStore.name}
        </button>
        <button class="ps5-btn-secondary ps5-store-sync-pill" id="ps5-store-sync-btn" type="button">
          Sync Library
        </button>
      </div>
    </div>
  `;

  body.querySelectorAll('.ps5-store-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      const idx = Number(tile.dataset.storeIdx);
      if (Number.isFinite(idx) && idx !== storeHubState.activeIndex) {
        storeHubState.activeIndex = idx;
        try { ps5Audio.playNavTick(); } catch (e) {}
        renderStoreHubContent();
        body.querySelector(`.ps5-store-tile[data-store-idx="${idx}"]`)?.focus({ preventScroll: true });
      }
    });
  });

  body.querySelector('#ps5-store-sync-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Syncing...';
    try {
      if (window.electronAPI?.syncAllStores) await window.electronAPI.syncAllStores();
      if (typeof window.ps5SyncPCGames === 'function') await window.ps5SyncPCGames(true);
      await refreshPlayStationStoreHub();
      showPS5Notification(`${activeStore.name} Synced`, 'Library refreshed.');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sync Library';
      }
    }
  });

  wireStoreHubActions(body);
}

function wireStoreHubActions(root) {
  root.querySelectorAll('[data-launch-store]').forEach((el) => {
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const storeId = el.getAttribute('data-launch-store');
      if (!storeId) return;
      try { ps5Audio.playSelectChime(); } catch (err) {}
      if (window.electronAPI?.launchStoreApp) {
        const res = await window.electronAPI.launchStoreApp(storeId);
        if (res?.success) {
          showPS5Notification(`Opening ${res.launched || storeId}`, 'Launching storefront application...');
        } else {
          showPS5Notification('Could Not Open Store', res?.error || 'Store launcher not found.');
        }
      }
    });
  });
}

let storeHubWired = false;
async function refreshPlayStationStoreHub() {
  const modal = document.getElementById('ps5-store-modal');
  const body = document.getElementById('ps5-store-hub-body');
  if (!modal || !body) return;

  if (!storeHubWired) {
    storeHubWired = true;
    modal.querySelectorAll('.ps5-store-tab').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        storeHubState.tab = tabBtn.dataset.storeTab || 'installed';
        try { ps5Audio.playNavTick(); } catch (e) {}
        renderStoreHubContent();
      });
    });

    modal.addEventListener('keydown', (e) => {
      if (storeHubState.tab !== 'installed' || !storeHubState.stores.length) return;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        storeHubState.activeIndex = (storeHubState.activeIndex + 1) % storeHubState.stores.length;
        try { ps5Audio.playNavTick(); } catch (err) {}
        renderStoreHubContent();
        modal.querySelector(`.ps5-store-tile[data-store-idx="${storeHubState.activeIndex}"]`)?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        storeHubState.activeIndex = (storeHubState.activeIndex - 1 + storeHubState.stores.length) % storeHubState.stores.length;
        try { ps5Audio.playNavTick(); } catch (err) {}
        renderStoreHubContent();
        modal.querySelector(`.ps5-store-tile[data-store-idx="${storeHubState.activeIndex}"]`)?.focus({ preventScroll: true });
      }
    });
  }

  if (window.electronAPI?.detectInstalledStores) {
    try {
      const res = await window.electronAPI.detectInstalledStores();
      if (res?.success && Array.isArray(res.stores)) {
        storeHubState.stores = res.stores;
      }
    } catch (e) {}
  }

  renderStoreHubContent();
}

async function refreshGameBaseModal() {
  const modal = document.getElementById('ps5-game-base-modal');
  if (!modal) return;
  const listEl = modal.querySelector('.friends-list');
  const headingEl = modal.querySelector('h4');
  if (!listEl) return;

  if (!window.electronAPI?.getDiscordFriends) {
    return;
  }

  try {
    const res = await window.electronAPI.getDiscordFriends();
    if (!res?.configured) {
      if (headingEl) headingEl.textContent = 'Discord Friends (Not Connected)';
      listEl.innerHTML = `
        <div class="friend-item" style="justify-content: space-between;">
          <div class="friend-info">
            <span class="friend-name">Connect Discord Online Friends</span>
            <span class="friend-game">Sync real-time Discord online friends &amp; playing status into Game Hub</span>
          </div>
          <button class="ps5-btn-primary" type="button" id="ps5-gamebase-connect-discord">Connect</button>
        </div>
      `;
      listEl.querySelector('#ps5-gamebase-connect-discord')?.addEventListener('click', () => {
        closeActiveOverlay(false);
        window.ps5OpenDiscordConfigModal?.();
      });
      return;
    }

    const friends = Array.isArray(res.friends) ? res.friends : [];
    if (headingEl) headingEl.textContent = `Discord Friends Online (${res.onlineCount || 0})`;

    if (!friends.length) {
      listEl.innerHTML = `
        <div class="friend-item">
          <span class="friend-dot"></span>
          <div class="friend-info">
            <span class="friend-name">${res.error ? 'Could not load Discord friends' : 'No Discord friends currently online'}</span>
            <span class="friend-game">${res.error || 'Ensure Presence Intent & Server Members Intent are enabled for your Discord Bot.'}</span>
          </div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = friends.slice(0, 15).map((f) => `
      <div class="friend-item">
        <span class="friend-dot online"></span>
        <div class="friend-info">
          <span class="friend-name">${f.name}</span>
          <span class="friend-game">${f.statusText}</span>
        </div>
      </div>
    `).join('');
  } catch (e) {}
}

export function hasActiveOverlay() {
  if (!activeOverlayId) return false;
  const modal = document.getElementById(activeOverlayId);
  if (!modal || !modal.classList.contains('active')) {
    activeOverlayId = null;
    return false;
  }
  return true;
}

export function getActiveOverlayId() {
  return activeOverlayId;
}

export function restartPS5() {
  closeActiveOverlay(false);

  // Cleanly close any open overlays, modals, and control center dock
  document.querySelectorAll('.ps5-modal-overlay.active').forEach(m => m.classList.remove('active'));
  document.getElementById('ps5-control-center')?.classList.remove('active', 'open');
  document.getElementById('ps5-library-modal')?.classList.remove('active');
  try {
    closeControlCenter();
  } catch (e) {}

  try {
    ps5Audio.playBackCancel();
  } catch (e) {}

  const blackout = document.getElementById('ps5-power-blackout');
  const labelEl = document.getElementById('ps5-power-label');
  const sublabelEl = document.getElementById('ps5-power-sublabel');
  const spinner = blackout?.querySelector('.blackout-spinner');

  if (spinner) spinner.style.display = 'block';
  if (labelEl) {
    labelEl.textContent = "Restarting your MYRAA...";
  }
  if (sublabelEl) {
    sublabelEl.style.display = 'block';
    sublabelEl.textContent = "MYRAA will restart by itself in a few seconds.";
  }

  if (blackout) {
    blackout.classList.add('active');
  }

  // Authentic PS5 system reboot interval before browser page reload / Electron app reboot
  setTimeout(() => {
    if (window.electronAPI?.rebootApp) {
      window.electronAPI.rebootApp();
    } else if (typeof window !== 'undefined' && window.location) {
      window.location.reload();
    }
  }, 2200);
}

export function turnOffPS5() {
  closeActiveOverlay(false);

  document.querySelectorAll('.ps5-modal-overlay.active').forEach(m => m.classList.remove('active'));
  document.getElementById('ps5-control-center')?.classList.remove('active', 'open');
  document.getElementById('ps5-library-modal')?.classList.remove('active');
  try {
    closeControlCenter();
  } catch (e) {}

  try {
    ps5Audio.playBackCancel();
  } catch (e) {}

  const blackout = document.getElementById('ps5-power-blackout');
  const labelEl = document.getElementById('ps5-power-label');
  const sublabelEl = document.getElementById('ps5-power-sublabel');
  const spinner = blackout?.querySelector('.blackout-spinner');

  if (spinner) spinner.style.display = 'block';
  if (labelEl) {
    labelEl.textContent = "Turning off your MYRAA...";
  }
  if (sublabelEl) {
    sublabelEl.style.display = 'block';
    sublabelEl.textContent = "MYRAA will close and return you to Windows.";
  }

  if (blackout) {
    blackout.classList.add('active');
  }

  setTimeout(() => {
    if (window.electronAPI?.closeWindow) {
      window.electronAPI.closeWindow();
      return;
    }

    if (spinner) spinner.style.display = 'none';
    if (sublabelEl) sublabelEl.style.display = 'none';
    if (labelEl) {
      labelEl.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; gap: 20px;">
          <button id="ps5-turn-on-btn" style="padding: 14px 40px; border-radius: 999px; background: #ffffff; color: #000000; font-family: var(--ps-font); font-weight: 800; font-size: 1.05rem; border: none; cursor: pointer; box-shadow: 0 0 35px rgba(255,255,255,0.45); transition: transform 0.2s ease;">
            ⏻ Turn On MYRAA
          </button>
          <span style="font-size: 0.82rem; color: rgba(255,255,255,0.45); letter-spacing: 0.04em;">Press button or tap screen to power on</span>
        </div>
      `;
    }

    const turnOn = () => {
      window.location.reload();
    };

    document.getElementById('ps5-turn-on-btn')?.addEventListener('click', turnOn);
    blackout?.addEventListener('click', turnOn, { once: true });
    window.addEventListener('keydown', turnOn, { once: true });
  }, 2200);
}

/* ==========================================================================
   PS5 Trophy Notification Queue System
   - Authentic top-right slide-in banner
   - Queue support for multiple sequential notifications
   - Trophy-specific gold styling and chime
   - Auto-dismiss with configurable duration
   ========================================================================== */

const notificationQueue = [];
let isShowingNotification = false;
let activeNotification = null;
let activeDismissTimer = null;
let activeAdvanceTimer = null;
let notificationBanner = null;
const NOTIFICATION_HIDE_MS = 400;

function getNotificationBanner() {
  if (!notificationBanner) {
    notificationBanner = document.getElementById('ps5-notification-banner');
    if (!notificationBanner) {
      notificationBanner = document.createElement('div');
      notificationBanner.id = 'ps5-notification-banner';
      notificationBanner.className = 'ps5-notification-banner';
      document.body.appendChild(notificationBanner);
    }
  }
  return notificationBanner;
}

function getNotificationIconSvg(title, subtitle) {
  const lowerTitle = (title || '').toLowerCase();
  const lowerSub = (subtitle || '').toLowerCase();

  if (lowerTitle.includes('trophy') || lowerTitle.includes('🏆') || lowerTitle.includes('platinum') || lowerTitle.includes('gold') || lowerTitle.includes('silver') || lowerTitle.includes('bronze')) {
    return `
      <div class="ps5-toast-icon-wrap toast-icon-gold">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
        </svg>
      </div>`;
  }

  if (lowerTitle.includes('download') || lowerTitle.includes('update') || lowerTitle.includes('install')) {
    return `
      <div class="ps5-toast-icon-wrap toast-icon-cyan">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </div>`;
  }

  if (lowerTitle.includes('friend') || lowerTitle.includes('online') || lowerTitle.includes('party') || lowerTitle.includes('message') || lowerTitle.includes('invite')) {
    return `
      <div class="ps5-toast-icon-wrap toast-icon-purple">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
          <circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
      </div>`;
  }

  return `
    <div class="ps5-toast-icon-wrap toast-icon-blue">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"/>
        <path d="M12 16v-4"/>
        <path d="M12 8h.01"/>
      </svg>
    </div>`;
}

function getCurrentNotificationSettings() {
  try {
    // Use imported getNotificationSettings from settings-manager
    return getNotificationSettings();
  } catch (e) {}
  // Default fallback settings
  return {
    allowPopups: true,
    showPreview: true,
    playSound: true,
    displayTime: 'Standard (5s)',
    doNotDisturb: false,
    trophiesNotify: true,
    downloadsNotify: true,
    whenFriendsOnline: true,
    messagesNotify: true,
    gameInvitesNotify: true
  };
}

function playNotificationSound(type) {
  try {
    if (type === 'trophy') {
      ps5Audio.playTrophyChime();
    } else {
      ps5Audio.playNotificationChime();
    }
  } catch (e) {
    // Fallback to select chime
    ps5Audio.playSelectChime();
  }
}

function calculateDuration(displayTime) {
  if (!displayTime) return 5000;
  const str = displayTime.toLowerCase();
  if (str.includes('3s') || str.includes('short')) return 3000;
  if (str.includes('8s') || str.includes('long')) return 8000;
  return 5000;
}

export function showPS5Notification(title, subtitle, options = {}) {
  const settings = getCurrentNotificationSettings();

  // Check if popups are disabled
  if (settings.allowPopups === false) {
    return;
  }

  const lowerTitle = (title || '').toLowerCase();
  const lowerSub = (subtitle || '').toLowerCase();

  // Do Not Disturb check
  if (settings.doNotDisturb && !lowerTitle.includes('do not disturb')) {
    return;
  }

  // Category-specific notification filters
  if ((lowerTitle.includes('trophy') || lowerTitle.includes('🏆')) && settings.trophiesNotify === false) return;
  if (lowerTitle.includes('download') && settings.downloadsNotify === false) return;
  if ((lowerTitle.includes('friend') || lowerSub.includes('online')) && settings.whenFriendsOnline === false) return;
  if ((lowerTitle.includes('message') || lowerTitle.includes('party')) && settings.messagesNotify === false) return;
  if (lowerTitle.includes('invite') && settings.gameInvitesNotify === false) return;

  // Determine notification type
  const isTrophy = lowerTitle.includes('trophy') || lowerTitle.includes('🏆') || lowerTitle.includes('platinum') || lowerTitle.includes('gold') || lowerTitle.includes('silver') || lowerTitle.includes('bronze');
  const isDownload = lowerTitle.includes('download') || lowerTitle.includes('update') || lowerTitle.includes('install');
  const isSocial = lowerTitle.includes('friend') || lowerTitle.includes('online') || lowerTitle.includes('party') || lowerTitle.includes('message') || lowerTitle.includes('invite');

  // Build notification object
  const notification = {
    id: Date.now() + Math.random(),
    key: options.key ? String(options.key) : null,
    title,
    subtitle,
    isTrophy,
    isDownload,
    isSocial,
    playSound: settings.playSound && options.playSound !== false,
    duration: calculateDuration(options.displayTime || settings.displayTime),
    priority: isTrophy ? 2 : (isDownload ? 1 : 0) // Trophies have highest priority
  };

  // Keyed notifications (e.g. repeated "Card Moved" or real-time launch sync)
  // replace themselves instead of queueing behind the current banner.
  if (notification.key) {
    if (activeNotification && activeNotification.key === notification.key) {
      refreshActiveNotification(notification);
      return;
    }
    if (options.immediate) {
      for (let i = notificationQueue.length - 1; i >= 0; i -= 1) {
        if (notificationQueue[i].key === notification.key) {
          notificationQueue.splice(i, 1);
        }
      }
      presentNotification(notification);
      return;
    }
    const queuedIdx = notificationQueue.findIndex(item => item.key === notification.key);
    if (queuedIdx !== -1) {
      notificationQueue[queuedIdx] = { ...notification, id: notificationQueue[queuedIdx].id };
      return;
    }
  }

  // Show every notification immediately. A new notification replaces the
  // current banner right away instead of waiting for the old display timer
  // (3-8 seconds) or the hide animation to finish.
  notificationQueue.length = 0;
  presentNotification(notification);
}

function renderNotificationBanner(notification) {
  const banner = getNotificationBanner();
  const cleanTitle = (notification.title || '').replace(/^[\p{Emoji}\s]+/u, '').trim() || notification.title;
  const displaySubtitle = getCurrentNotificationSettings().showPreview === false
    ? 'Notification details hidden'
    : (notification.subtitle || '');

  banner.innerHTML = `
    <div class="ps5-toast-inner">
      ${getNotificationIconSvg(notification.title, notification.subtitle)}
      <div class="ps5-toast-text">
        <div class="ps5-toast-title">${cleanTitle}</div>
        <div class="ps5-toast-subtitle">${displaySubtitle}</div>
      </div>
      <div class="ps5-toast-prompt">
        <span class="ps5-glyph glyph-ps">PS</span>
      </div>
    </div>
  `;

  // Add trophy-specific class for gold glow effect
  if (notification.isTrophy) {
    banner.classList.add('trophy-notification');
  } else {
    banner.classList.remove('trophy-notification');
  }

  // Show banner with animation
  banner.classList.add('show');
  return banner;
}

function scheduleNotificationDismiss(notification) {
  if (activeDismissTimer) {
    clearTimeout(activeDismissTimer);
    activeDismissTimer = null;
  }
  activeDismissTimer = setTimeout(() => {
    activeDismissTimer = null;
    if (activeNotification !== notification) return;

    const banner = getNotificationBanner();
    banner.classList.remove('show');
    activeNotification = null;

    if (activeAdvanceTimer) clearTimeout(activeAdvanceTimer);
    activeAdvanceTimer = setTimeout(() => {
      activeAdvanceTimer = null;
      processNotificationQueue();
    }, NOTIFICATION_HIDE_MS);
  }, notification.duration);
}

function presentNotification(notification) {
  if (activeAdvanceTimer) {
    clearTimeout(activeAdvanceTimer);
    activeAdvanceTimer = null;
  }
  isShowingNotification = true;
  activeNotification = notification;
  renderNotificationBanner(notification);

  if (notification.playSound) {
    playNotificationSound(notification.isTrophy ? 'trophy' : 'notification');
  }

  scheduleNotificationDismiss(notification);
}

function refreshActiveNotification(notification) {
  if (!activeNotification) return;
  const previousId = activeNotification.id;
  activeNotification = { ...activeNotification, ...notification, id: previousId };
  renderNotificationBanner(activeNotification);
  scheduleNotificationDismiss(activeNotification);
}

function processNotificationQueue() {
  if (activeAdvanceTimer) {
    clearTimeout(activeAdvanceTimer);
    activeAdvanceTimer = null;
  }
  if (notificationQueue.length === 0) {
    isShowingNotification = false;
    return;
  }

  presentNotification(notificationQueue.shift());
}

// Export for external use (e.g., from controller-input.js)
export function triggerTrophyNotification(gameTitle, trophyName, trophyTier = 'Bronze') {
  const tierIcons = {
    'Platinum': '🏆',
    'Gold': '🥇',
    'Silver': '🥈',
    'Bronze': '🥉'
  };
  const icon = tierIcons[trophyTier] || '🏆';
  showPS5Notification(`${icon} ${trophyTier} Trophy Unlocked!`, `${trophyName} • ${gameTitle}`, {
    displayTime: 'Long (8s)'
  });
}

// Export for testing/debugging
export function clearNotificationQueue() {
  notificationQueue.length = 0;
  if (activeDismissTimer) {
    clearTimeout(activeDismissTimer);
    activeDismissTimer = null;
  }
  if (activeAdvanceTimer) {
    clearTimeout(activeAdvanceTimer);
    activeAdvanceTimer = null;
  }
  activeNotification = null;
  isShowingNotification = false;
  const banner = getNotificationBanner();
  banner.classList.remove('show');
}

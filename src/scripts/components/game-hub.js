/* ==========================================================================
   PlayStation 5 Authentic Home / Game Hub Widget Grid
   - Online Friends, Friend Activity & Media Gallery
   - Storage, Messages & PlayStation Plus
   - DualSense controller, Trophies & Friends Who Play
   - Wishlist rail
   - Live Windows storage + controller values, 2D focus navigation
   ========================================================================== */

import { syncRealtimeStoreStats } from '../services/store-sync-service.js';
import { markDiscordAppOpen } from './media-launcher.js';
import { getPS5Games } from '../data/ps5-games-data.js';

const HUB_CARD_SELECTOR = '#ps5-hub-widgets .ps5-hub-card';
const STORAGE_REFRESH_MS = 60000;
const CONTROLLER_REFRESH_MS = 4000;

const FALLBACK_GALLERY = [
  '/assets/games/spiderman2/tile.jpg',
  '/assets/games/gowragnarok/hero.jpg',
  '/assets/games/forzahorizon5/hero.jpg'
];

let hubIndex = 0;
let currentItem = null;
let currentHomeItems = [];
let drivesCache = null;
let lastStorageFetch = 0;
let storageRequestInFlight = false;
let controllerStatusCache = null;
let controllerPollTimer = null;
let discordStatusCache = null;
let discordFriendsCache = null;
let discordFriendsUnsub = null;
let screenshotsCache = null;
let lastScreenshotsFetch = 0;
let screenshotsRequestInFlight = false;

const HUB_WIDGET_CONFIG_KEY = 'myraa_welcome_widgets_v1';
const HUB_WIDGET_ORDER_KEY = 'myraa_welcome_widget_order_v1';
const HUB_WIDGET_SIZE_KEY = 'myraa_welcome_widget_size_v1';
const HUB_SLIDESHOW_KEY = 'myraa_welcome_slideshow_enabled';
const HUB_WIDGET_LABELS = {
  friends: 'Online Friends',
  activity: 'Recent Activity',
  gallery: 'Media Gallery',
  storage: 'M.2 SSD Storage',
  messages: 'Discord Messages',
  plus: 'PlayStation Plus',
  controller: 'DualSense Controller',
  trophies: 'Trophies',
  'friends-play': 'Friends Who Play',
  wishlist: 'Wishlist'
};

function loadWidgetVisibility() {
  try {
    const raw = localStorage.getItem(HUB_WIDGET_CONFIG_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveWidgetVisibility(map) {
  try {
    localStorage.setItem(HUB_WIDGET_CONFIG_KEY, JSON.stringify(map || {}));
  } catch {}
}

function loadWidgetOrder() {
  const defaults = Object.keys(HUB_WIDGET_LABELS);
  try {
    const raw = JSON.parse(localStorage.getItem(HUB_WIDGET_ORDER_KEY) || 'null');
    if (Array.isArray(raw) && raw.length) {
      const valid = raw.filter((k) => Object.prototype.hasOwnProperty.call(HUB_WIDGET_LABELS, k));
      for (const d of defaults) {
        if (!valid.includes(d)) valid.push(d);
      }
      return valid;
    }
  } catch {}
  return defaults;
}

function saveWidgetOrder(order) {
  try {
    localStorage.setItem(HUB_WIDGET_ORDER_KEY, JSON.stringify(order || Object.keys(HUB_WIDGET_LABELS)));
  } catch {}
}

function loadWidgetSizes() {
  try {
    const raw = localStorage.getItem(HUB_WIDGET_SIZE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveWidgetSizes(map) {
  try {
    localStorage.setItem(HUB_WIDGET_SIZE_KEY, JSON.stringify(map || {}));
  } catch {}
}

function applyWidgetVisibility() {
  const hiddenMap = loadWidgetVisibility();
  const orderList = loadWidgetOrder();
  const sizeMap = loadWidgetSizes();
  document.querySelectorAll(HUB_CARD_SELECTOR).forEach((card) => {
    const type = card.dataset?.hubType;
    if (!type) return;
    const isHidden = hiddenMap[type] === false;
    card.style.display = isHidden ? 'none' : '';
    const idx = orderList.indexOf(type);
    card.style.order = idx >= 0 ? String(idx) : '99';
    card.classList.toggle('hub-size-wide', sizeMap[type] === 'wide');
  });
}

function ensureHubEditButton() {
  const container = document.getElementById('ps5-hub-widgets');
  if (!container) return;
  if (document.getElementById('ps5-hub-edit-btn')) return;

  const btn = document.createElement('button');
  btn.id = 'ps5-hub-edit-btn';
  btn.type = 'button';
  btn.className = 'ps5-hub-edit-btn';
  btn.title = 'Customize Welcome Hub Widgets';
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
    </svg>
    <span>Edit Widgets</span>
  `;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    openHubWidgetEditorModal();
  });
  container.appendChild(btn);
}

function openHubWidgetEditorModal() {
  document.getElementById('ps5-hub-editor-modal')?.remove();
  const overlay = document.createElement('div');
  overlay.id = 'ps5-hub-editor-modal';
  overlay.className = 'ps5-hub-modal-backdrop';

  const renderModal = () => {
    const hiddenMap = loadWidgetVisibility();
    const orderList = loadWidgetOrder();
    const sizeMap = loadWidgetSizes();
    const slideshowOn = localStorage.getItem(HUB_SLIDESHOW_KEY) !== 'false';

    overlay.innerHTML = `
      <div class="ps5-hub-modal-panel" role="dialog" aria-modal="true" aria-label="Customize Welcome Hub">
        <div class="ps5-hub-modal-head">
          <div>
            <h3>Customize Welcome Hub</h3>
            <p>Toggle, reorder, and resize widgets on your PS5 Welcome screen.</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="ps5-hub-editor-mini-btn" id="ps5-hub-reset-layout">Reset Layout</button>
            <button type="button" class="ps5-hub-modal-close" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
        </div>
        <div class="ps5-hub-editor-list">
          <label class="ps5-hub-editor-row ps5-hub-editor-featured">
            <span>Owned-Game Artwork Slideshow (after 5s idle)</span>
            <input type="checkbox" id="ps5-hub-toggle-slideshow" ${slideshowOn ? 'checked' : ''} />
          </label>
          ${orderList.map((key, idx) => {
            const label = HUB_WIDGET_LABELS[key] || key;
            const isWide = sizeMap[key] === 'wide';
            return `
              <div class="ps5-hub-editor-row">
                <span>${escapeHtml(label)}</span>
                <div class="ps5-hub-editor-controls">
                  <button type="button" class="ps5-hub-editor-mini-btn" data-hub-move="${escapeHtml(key)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Move Up">↑</button>
                  <button type="button" class="ps5-hub-editor-mini-btn" data-hub-move="${escapeHtml(key)}" data-dir="1" ${idx === orderList.length - 1 ? 'disabled' : ''} title="Move Down">↓</button>
                  <button type="button" class="ps5-hub-editor-mini-btn" data-hub-size="${escapeHtml(key)}" title="Toggle Widget Width">${isWide ? 'Wide' : 'Std'}</button>
                  <input type="checkbox" data-hub-widget-key="${escapeHtml(key)}" ${hiddenMap[key] === false ? '' : 'checked'} aria-label="Show ${escapeHtml(label)}" />
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    overlay.querySelector('.ps5-hub-modal-close')?.addEventListener('click', () => overlay.remove());
    overlay.querySelector('#ps5-hub-reset-layout')?.addEventListener('click', () => {
      saveWidgetVisibility({});
      saveWidgetOrder(Object.keys(HUB_WIDGET_LABELS));
      saveWidgetSizes({});
      applyWidgetVisibility();
      renderModal();
    });

    overlay.querySelector('#ps5-hub-toggle-slideshow')?.addEventListener('change', (e) => {
      const enabled = Boolean(e.target.checked);
      try { localStorage.setItem(HUB_SLIDESHOW_KEY, String(enabled)); } catch {}
      window.dispatchEvent(new CustomEvent('ps5-welcome-slideshow-setting-changed', { detail: { enabled } }));
    });

    overlay.querySelectorAll('button[data-hub-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.hubMove;
        const dir = Number(btn.dataset.dir);
        const list = loadWidgetOrder();
        const i = list.indexOf(key);
        const target = i + dir;
        if (i < 0 || target < 0 || target >= list.length) return;
        [list[i], list[target]] = [list[target], list[i]];
        saveWidgetOrder(list);
        applyWidgetVisibility();
        renderModal();
      });
    });

    overlay.querySelectorAll('button[data-hub-size]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.hubSize;
        const sizes = loadWidgetSizes();
        sizes[key] = sizes[key] === 'wide' ? 'standard' : 'wide';
        saveWidgetSizes(sizes);
        applyWidgetVisibility();
        renderModal();
      });
    });

    overlay.querySelectorAll('input[data-hub-widget-key]').forEach((input) => {
      input.addEventListener('change', () => {
        const next = loadWidgetVisibility();
        next[input.dataset.hubWidgetKey] = Boolean(input.checked);
        saveWidgetVisibility(next);
        applyWidgetVisibility();
      });
    });
  };

  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  renderModal();
  document.body.appendChild(overlay);
}

function collectGameArtworkItems() {
  const artworks = [];
  const seen = new Set();
  for (const g of currentHomeItems || []) {
    if (!g || g.isExplore || g.isStore || g.isLibrary) continue;
    for (const [kind, url] of [['Hero Art', g.heroBg], ['Cover Art', g.tileIcon]]) {
      if (!url || typeof url !== 'string' || seen.has(url)) continue;
      seen.add(url);
      artworks.push({
        fileUrl: url,
        name: `${g.title || 'Game'} — ${kind}`,
        source: `${g.title || 'Game'} Artwork`,
        mediaType: 'artwork'
      });
    }
  }
  if (artworks.length === 0) {
    FALLBACK_GALLERY.forEach((url, i) => {
      artworks.push({
        fileUrl: url,
        name: `Featured Artwork ${i + 1}`,
        source: 'MYRAA Showcase',
        mediaType: 'artwork'
      });
    });
  }
  return artworks;
}

function buildMediaGalleryEntries() {
  const captures = Array.isArray(screenshotsCache)
    ? screenshotsCache.map((s) => ({
        ...s,
        mediaType: s.mediaType === 'video' ? 'video' : 'image'
      }))
    : [];
  const artworks = collectGameArtworkItems();
  return [...captures, ...artworks];
}

function openTrophiesModal() {
  document.getElementById('ps5-trophies-modal')?.remove();
  let activeStore = 'all';
  let isSyncing = false;

  const overlay = document.createElement('div');
  overlay.id = 'ps5-trophies-modal';
  overlay.className = 'ps5-hub-modal-backdrop';

  const getStoreTag = (g) => {
    const s = String(g?.store || '').toLowerCase();
    if (s === 'steam' || g?.appId) return 'steam';
    if (s === 'xbox') return 'xbox';
    if (s === 'epic') return 'epic';
    return 'other';
  };

  const renderModal = () => {
    const games = (getPS5Games() || []).filter(
      (g) => g && !g.isExplore && !g.isStore && !g.isLibrary
    );
    const tally = computeTrophyTotals(games);
    const filtered = activeStore === 'all'
      ? games
      : games.filter((g) => getStoreTag(g) === activeStore);

    const sorted = filtered.toSorted((a, b) => {
      const aTotal = (a?.trophies?.platinum || 0) * 1000 + (a?.trophies?.gold || 0) * 30 + (a?.trophies?.silver || 0) * 10 + (a?.trophies?.bronze || 0);
      const bTotal = (b?.trophies?.platinum || 0) * 1000 + (b?.trophies?.gold || 0) * 30 + (b?.trophies?.silver || 0) * 10 + (b?.trophies?.bronze || 0);
      if (bTotal !== aTotal) return bTotal - aTotal;
      return (Number(b?.playtimeMinutes) || 0) - (Number(a?.playtimeMinutes) || 0);
    });

    overlay.innerHTML = `
      <div class="ps5-hub-modal-panel ps5-trophies-panel" role="dialog" aria-modal="true" aria-label="PS5 Trophies & Playtime">
        <div class="ps5-hub-modal-head">
          <div>
            <h3>Trophies &amp; Playtime</h3>
            <p>🏆 ${tally.platinum} Platinum • 🥇 ${tally.gold} Gold • 🥈 ${tally.silver} Silver • 🥉 ${tally.bronze} Bronze (${tally.total} Total)</p>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button type="button" class="ps5-hub-editor-mini-btn" id="ps5-trophies-sync-btn" ${isSyncing ? 'disabled' : ''}>
              ${isSyncing ? 'Syncing Stores…' : '↻ Sync All Stores'}
            </button>
            <button type="button" class="ps5-hub-modal-close" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
        </div>
        <div class="ps5-gallery-filters" role="tablist">
          <button type="button" class="ps5-gallery-filter-btn ${activeStore === 'all' ? 'active' : ''}" data-trophy-store="all">All (${games.length})</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeStore === 'steam' ? 'active' : ''}" data-trophy-store="steam">Steam</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeStore === 'xbox' ? 'active' : ''}" data-trophy-store="xbox">Xbox</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeStore === 'epic' ? 'active' : ''}" data-trophy-store="epic">Epic</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeStore === 'other' ? 'active' : ''}" data-trophy-store="other">Other</button>
        </div>
        <div class="ps5-trophies-list">
          ${sorted.length === 0
            ? '<div style="opacity:0.7;padding:24px 0;">No games in this store category yet.</div>'
            : sorted.map((g) => {
                const tr = g.trophies || { platinum: 0, gold: 0, silver: 0, bronze: 0, unlocked: 0, total: 0, progressPercent: 0 };
                const pct = Number(tr.progressPercent) || (tr.total > 0 ? Math.round(((tr.unlocked || 0) / tr.total) * 100) : 0);
                const storeLabel = (g.storeName || g.store || 'PC').toUpperCase();
                const thumb = g.tileIcon || g.heroBg || '/assets/games/explore/hero.svg';
                return `
                  <div class="ps5-trophy-game-row">
                    <img class="ps5-trophy-game-thumb" src="${escapeHtml(thumb)}" alt="${escapeHtml(g.title || '')}" loading="lazy" />
                    <div class="ps5-trophy-game-info">
                      <div class="ps5-trophy-game-top">
                        <strong>${escapeHtml(g.title || 'Game')}</strong>
                        <span class="ps5-trophy-store-pill">${escapeHtml(storeLabel)}</span>
                        <span class="ps5-trophy-playtime">${escapeHtml(g.playTime || '0h')}</span>
                      </div>
                      <div class="ps5-trophy-progress-bar"><span style="width:${pct}%"></span></div>
                      <div class="ps5-trophy-tier-line">
                        <span>🏆 ${tr.platinum ?? 0}</span>
                        <span>🥇 ${tr.gold ?? 0}</span>
                        <span>🥈 ${tr.silver ?? 0}</span>
                        <span>🥉 ${tr.bronze ?? 0}</span>
                        <span class="ps5-trophy-pct">${tr.total > 0 ? `${tr.unlocked ?? 0}/${tr.total} (${pct}%)` : 'No achievement data'}</span>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
        </div>
      </div>
    `;

    overlay.querySelector('.ps5-hub-modal-close')?.addEventListener('click', () => overlay.remove());
    overlay.querySelectorAll('[data-trophy-store]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStore = btn.dataset.trophyStore || 'all';
        renderModal();
      });
    });
    overlay.querySelector('#ps5-trophies-sync-btn')?.addEventListener('click', async () => {
      if (isSyncing) return;
      isSyncing = true;
      renderModal();
      try {
        await syncRealtimeStoreStats({ force: true });
        renderTrophies(currentItem);
      } finally {
        isSyncing = false;
        renderModal();
      }
    });
  };

  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  renderModal();
  document.body.appendChild(overlay);
}

function openMediaGalleryModal() {
  document.getElementById('ps5-media-gallery-modal')?.remove();
  const allEntries = buildMediaGalleryEntries();
  const counts = {
    all: allEntries.length,
    image: allEntries.filter((e) => e.mediaType === 'image').length,
    video: allEntries.filter((e) => e.mediaType === 'video').length,
    artwork: allEntries.filter((e) => e.mediaType === 'artwork').length
  };

  let activeFilter = 'all';
  const overlay = document.createElement('div');
  overlay.id = 'ps5-media-gallery-modal';
  overlay.className = 'ps5-hub-modal-backdrop';

  const renderModal = () => {
    const visible = activeFilter === 'all'
      ? allEntries
      : allEntries.filter((e) => e.mediaType === activeFilter);

    overlay.innerHTML = `
      <div class="ps5-hub-modal-panel ps5-gallery-panel" role="dialog" aria-modal="true" aria-label="Media Gallery">
        <div class="ps5-hub-modal-head">
          <div>
            <h3>Media Gallery</h3>
            <p>${counts.image} screenshots • ${counts.video} recordings • ${counts.artwork} game artworks</p>
          </div>
          <button type="button" class="ps5-hub-modal-close" aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
        <div class="ps5-gallery-filters" role="tablist">
          <button type="button" class="ps5-gallery-filter-btn ${activeFilter === 'all' ? 'active' : ''}" data-gallery-filter="all">All (${counts.all})</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeFilter === 'image' ? 'active' : ''}" data-gallery-filter="image">Screenshots (${counts.image})</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeFilter === 'video' ? 'active' : ''}" data-gallery-filter="video">Recordings (${counts.video})</button>
          <button type="button" class="ps5-gallery-filter-btn ${activeFilter === 'artwork' ? 'active' : ''}" data-gallery-filter="artwork">Artworks (${counts.artwork})</button>
        </div>
        <div class="ps5-gallery-grid">
          ${visible.length === 0
            ? '<div style="grid-column:1/-1;opacity:0.7;padding:24px 0;">No items in this category yet.</div>'
            : visible.map((shot, idx) => `
              <button type="button" class="ps5-gallery-item" data-shot-idx="${idx}">
                ${shot.mediaType === 'video'
                  ? `<video src="${escapeHtml(shot.fileUrl)}" muted preload="metadata" playsinline></video><span class="ps5-gallery-video-badge">▶ Video</span>`
                  : `<img src="${escapeHtml(shot.fileUrl)}" alt="${escapeHtml(shot.name || 'Capture')}" loading="lazy" />`}
                <span class="ps5-gallery-caption">${escapeHtml(shot.source || 'Capture')}</span>
              </button>
            `).join('')}
        </div>
      </div>
    `;

    overlay.querySelector('.ps5-hub-modal-close')?.addEventListener('click', () => overlay.remove());
    overlay.querySelectorAll('[data-gallery-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.galleryFilter || 'all';
        renderModal();
      });
    });

    overlay.querySelectorAll('.ps5-gallery-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const shot = visible[Number(btn.dataset.shotIdx)];
        if (!shot) return;
        const lightbox = document.createElement('div');
        lightbox.className = 'ps5-hub-modal-backdrop ps5-gallery-lightbox';
        lightbox.innerHTML = `
          <div class="ps5-gallery-lightbox-inner">
            ${shot.mediaType === 'video'
              ? `<video src="${escapeHtml(shot.fileUrl)}" controls autoplay playsinline style="max-width:100%;max-height:76vh;border-radius:12px;background:#000;"></video>`
              : `<img src="${escapeHtml(shot.fileUrl)}" alt="${escapeHtml(shot.name || '')}" loading="lazy" decoding="async" />`}
            <div class="ps5-gallery-lightbox-bar">
              <span>${escapeHtml(shot.name || 'Media')} • ${escapeHtml(shot.source || '')}</span>
              <button type="button" class="ps5-hub-modal-close">✕</button>
            </div>
          </div>
        `;
        const closeBox = () => lightbox.remove();
        lightbox.addEventListener('click', (ev) => {
          if (ev.target === lightbox || ev.target.closest('.ps5-hub-modal-close')) closeBox();
        });
        document.body.appendChild(lightbox);
      });
    });
  };

  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  renderModal();
  document.body.appendChild(overlay);
}

function refreshScreenshots(force = false) {
  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (!api?.getScreenshots) return;
  if (!force && screenshotsCache && Date.now() - lastScreenshotsFetch < 60000) return;
  if (screenshotsRequestInFlight) return;

  screenshotsRequestInFlight = true;
  lastScreenshotsFetch = Date.now();
  api.getScreenshots()
    .then((list) => {
      screenshotsCache = Array.isArray(list) ? list : [];
      renderGallery(currentItem);
    })
    .catch(() => {})
    .finally(() => { screenshotsRequestInFlight = false; });
}

function getHubCards() {
  return Array.from(document.querySelectorAll(HUB_CARD_SELECTOR)).filter(
    (card) => card.style.display !== 'none'
  );
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value == null ? '' : String(value);
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatGb(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num >= 100 ? num.toFixed(1) : num.toFixed(2);
}

function notify(title, subtitle) {
  try {
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: { title, subtitle }
    }));
  } catch (err) {
    console.warn('[PS5 Game Hub] Notification dispatch failed:', err);
  }
}

/* --------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------- */
function refreshDiscordFriends() {
  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (!api?.getDiscordFriends) return;
  api.getDiscordFriends()
    .then((res) => {
      if (res) {
        discordFriendsCache = res;
        renderOnlineFriends();
        renderSocial(currentItem);
        renderFriendsWhoPlay(currentItem);
      }
    })
    .catch(() => {});
}

function renderOnlineFriends() {
  const avatars = document.getElementById('ps5-hub-online-avatars');
  const friends = Array.isArray(discordFriendsCache?.friends) ? discordFriendsCache.friends : [];

  if (avatars) {
    avatars.innerHTML = friends.slice(0, 8).map((friend) => `
      <img class="ps5-hub-avatar" src="${escapeHtml(friend.avatar)}" alt="" title="${escapeHtml(friend.name)} (${escapeHtml(friend.statusText)})" loading="lazy" draggable="false" />
    `).join('');
  }

  if (discordFriendsCache?.configured) {
    setText('ps5-hub-online-count', String(discordFriendsCache.onlineCount || 0));
    setText(
      'ps5-hub-online-names',
      friends.length
        ? friends.slice(0, 4).map((f) => f.name).join(', ') + (friends.length > 4 ? '…' : '')
        : (discordFriendsCache.error || (discordFriendsCache.connected ? 'No Discord friends currently online' : 'Connecting to Discord...'))
    );
    return;
  }

  const running = Boolean(discordStatusCache?.running);
  setText('ps5-hub-online-count', running ? 'Discord' : '0');
  setText(
    'ps5-hub-online-names',
    'Select to connect Discord Bot for live online friends'
  );
}

function refreshDiscordCard() {
  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (!api?.getDiscordStatus) {
    setText('ps5-hub-msg-count', 'Web');
    setText('ps5-hub-msg-badge', 'Discord');
    setText('ps5-hub-msg-name', 'Direct Messages & Voice');
    setText('ps5-hub-msg-time', '');
    setText('ps5-hub-msg-invite', 'Select to open Discord in browser.');
    return;
  }

  api.getDiscordStatus()
    .then((status) => {
      discordStatusCache = status;
      const running = Boolean(status?.running);
      const installed = Boolean(status?.installed);
      setText('ps5-hub-msg-count', running ? 'Active' : (installed ? 'Ready' : 'Web'));
      setText('ps5-hub-msg-badge', running ? 'Live' : 'Discord');
      setText('ps5-hub-msg-name', running ? 'Discord Running' : (installed ? 'Discord Desktop' : 'Discord Web'));
      setText('ps5-hub-msg-time', '');
      setText(
        'ps5-hub-msg-invite',
        running
          ? 'Click to switch to Discord messages & voice.'
          : 'Click to launch Discord messages & voice.'
      );
      renderOnlineFriends();
    })
    .catch(() => {});
}

function renderSocial(item) {
  const accountName = (() => {
    try { return localStorage.getItem('ps5_account_name') || 'Player One'; }
    catch (e) { return 'Player One'; }
  })();

  const friends = Array.isArray(discordFriendsCache?.friends) ? discordFriendsCache.friends : [];
  const inGameFriend = friends.find((f) => f.inGame && f.gameName);

  if (inGameFriend) {
    setText('ps5-hub-activity-title', `${inGameFriend.name} is playing ${inGameFriend.gameName}`);
    setText('ps5-hub-activity-time', 'Live on Discord');
    const avatar = document.getElementById('ps5-hub-activity-avatar');
    if (avatar) {
      if (inGameFriend.avatar) {
        avatar.textContent = '';
        avatar.style.background = `url("${inGameFriend.avatar}") center / cover no-repeat`;
      } else {
        avatar.textContent = inGameFriend.name.charAt(0).toUpperCase();
        avatar.style.background = 'linear-gradient(135deg, #5865F2, #4338ca)';
      }
    }
  } else {
    const gameTitle = item && !item.isStore && !item.isLibrary && !item.isExplore
      ? item.title
      : (currentHomeItems.find((g) => g.installed && !g.isStore && !g.isLibrary && !g.isExplore)?.title || 'Your Library');

    setText('ps5-hub-activity-title', `${accountName} • ${gameTitle}`);
    setText('ps5-hub-activity-time', item?.playTime || (item?.installed ? 'Ready to Play' : 'PC Library'));

    const avatar = document.getElementById('ps5-hub-activity-avatar');
    if (avatar) {
      avatar.textContent = accountName.charAt(0).toUpperCase() || 'P';
      avatar.style.background = 'linear-gradient(135deg, #3b82f6, #1d4ed8)';
    }
  }

  refreshDiscordCard();
}

function renderGallery(item) {
  const gallery = document.getElementById('ps5-hub-gallery');
  if (!gallery) return;

  const entries = buildMediaGalleryEntries();
  const preview = entries.slice(0, 3);
  if (preview.length < 3 && item?.heroBg) {
    preview.push({ fileUrl: item.heroBg, mediaType: 'artwork' });
  }
  while (preview.length < 3) {
    preview.push({ fileUrl: FALLBACK_GALLERY[preview.length % FALLBACK_GALLERY.length], mediaType: 'artwork' });
  }

  gallery.innerHTML = preview.slice(0, 3).map((entry) => {
    if (entry.mediaType === 'video') {
      return `<span class="ps5-hub-gallery-thumb ps5-hub-gallery-video"><video src="${escapeHtml(entry.fileUrl)}" muted preload="metadata" playsinline></video><span class="ps5-hub-gallery-play">▶</span></span>`;
    }
    return `<span class="ps5-hub-gallery-thumb" style="background-image:url('${escapeHtml(entry.fileUrl)}')"></span>`;
  }).join('');
}

function renderPlus(item) {
  setText('ps5-hub-plus-title', item?.title || 'No featured game yet');
  const art = document.getElementById('ps5-hub-plus-art');
  if (art) {
    art.src = item?.tileIcon || item?.heroBg || '/assets/games/explore/hero.svg';
    art.alt = item?.title || '';
  }
}

function renderWishlist(item) {
  const art = document.getElementById('ps5-hub-wishlist-art');
  if (art) {
    art.src = item?.heroBg || item?.tileIcon || '/assets/games/explore/hero.svg';
    art.alt = item?.title || '';
  }
  setText('ps5-hub-wishlist-title', item?.title || 'No wishlist item yet');
}

function computeTrophyTotals(items) {
  const tally = { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  for (const entry of items || []) {
    const trophies = entry?.trophies;
    if (!trophies) continue;
    tally.platinum += Number(trophies.platinum) || 0;
    tally.gold += Number(trophies.gold) || 0;
    tally.silver += Number(trophies.silver) || 0;
    tally.bronze += Number(trophies.bronze) || 0;
  }
  tally.total = tally.platinum + tally.gold + tally.silver + tally.bronze;
  return tally;
}

function renderTrophies(item) {
  let tally = computeTrophyTotals(currentHomeItems);
  if (tally.total === 0 && item?.trophies) {
    tally = {
      platinum: Number(item.trophies.platinum) || 0,
      gold: Number(item.trophies.gold) || 0,
      silver: Number(item.trophies.silver) || 0,
      bronze: Number(item.trophies.bronze) || 0
    };
    tally.total = tally.platinum + tally.gold + tally.silver + tally.bronze;
  }
  if (tally.total === 0) {
    setText('ps5-hub-trophy-plat', '—');
    setText('ps5-hub-trophy-gold', '—');
    setText('ps5-hub-trophy-silver', '—');
    setText('ps5-hub-trophy-bronze', '—');
    setText('ps5-hub-trophy-total', '—');
    return;
  }

  setText('ps5-hub-trophy-plat', tally.platinum);
  setText('ps5-hub-trophy-gold', tally.gold);
  setText('ps5-hub-trophy-silver', tally.silver);
  setText('ps5-hub-trophy-bronze', tally.bronze);
  setText('ps5-hub-trophy-total', tally.total);
}

function renderFriendsWhoPlay(item) {
  const friends = Array.isArray(discordFriendsCache?.friends) ? discordFriendsCache.friends : [];
  const itemTitle = String(item?.title || '').toLowerCase();
  const playingThisGame = itemTitle
    ? friends.filter((f) => f.inGame && f.gameName && (
      f.gameName.toLowerCase().includes(itemTitle) || itemTitle.includes(f.gameName.toLowerCase())
    ))
    : [];
  const list = (playingThisGame.length ? playingThisGame : friends.filter((f) => f.inGame)).slice(0, 5);

  const avatars = document.getElementById('ps5-hub-friends-avatars');
  if (avatars) {
    avatars.innerHTML = list.map((friend) => friend.avatar
      ? `<img class="ps5-hub-avatar" src="${escapeHtml(friend.avatar)}" alt="" title="${escapeHtml(friend.name)} — ${escapeHtml(friend.statusText)}" loading="lazy" draggable="false" />`
      : `<span class="ps5-hub-avatar ps5-hub-avatar-text" title="${escapeHtml(friend.name || 'Friend')}" style="background:linear-gradient(135deg, #5865F2, #4338ca)">${escapeHtml((friend.name || 'D').charAt(0))}</span>`
    ).join('');
  }
  const label = list.map((f) => f.name).filter(Boolean).join(', ');
  setText(
    'ps5-hub-friends-label',
    label
      ? (playingThisGame.length ? `${label} playing now` : `${label} in-game on Discord`)
      : 'No friends currently playing'
  );
}

/* --------------------------------------------------------------------------
   Live storage widget
   -------------------------------------------------------------------------- */
function applyStorageWidget(drives) {
  const list = Array.isArray(drives) ? drives : [];
  const main = list.find((drive) => String(drive?.drive || '').toUpperCase().startsWith('C')) || list[0];

  const freeEl = document.getElementById('ps5-hub-storage-free');
  const barEl = document.getElementById('ps5-hub-storage-bar');
  const infoEl = document.querySelector('#ps5-hub-widgets .ps5-hub-info');

  if (!main) {
    setText('ps5-hub-storage-title', 'M.2 SSD Storage');
    if (freeEl) freeEl.textContent = '—';
    if (barEl) barEl.style.width = '0%';
    if (infoEl) infoEl.title = 'Storage information is unavailable on this system.';
    return;
  }

  setText('ps5-hub-storage-title', 'M.2 SSD Storage');
  if (freeEl) freeEl.textContent = `${formatGb(main.freeGb)} GB`;

  const total = Number(main.totalGb) || 0;
  const free = Number(main.freeGb) || 0;
  const freePercent = total > 0 ? Math.max(0, Math.min(100, (free / total) * 100)) : 0;
  if (barEl) barEl.style.width = `${freePercent.toFixed(1)}%`;
  if (infoEl) {
    infoEl.title = `${formatGb(free)} GB free of ${formatGb(total)} GB on ${main.drive || 'this drive'}`;
  }
}

function refreshStorageWidget(force = false) {
  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (!api?.getStorageDrives) {
    applyStorageWidget(drivesCache);
    return;
  }

  if (!force && drivesCache && Date.now() - lastStorageFetch < STORAGE_REFRESH_MS) {
    applyStorageWidget(drivesCache);
    return;
  }
  if (storageRequestInFlight) return;

  storageRequestInFlight = true;
  lastStorageFetch = Date.now();
  api.getStorageDrives()
    .then((drives) => {
      drivesCache = Array.isArray(drives) ? drives : [];
      applyStorageWidget(drivesCache);
    })
    .catch(() => applyStorageWidget(drivesCache))
    .finally(() => { storageRequestInFlight = false; });
}

/* --------------------------------------------------------------------------
   Live controller widget
   -------------------------------------------------------------------------- */
function applyControllerWidget(pad, hostStatus) {
  const nameEl = document.getElementById('ps5-hub-controller-name');
  const batteryEl = document.getElementById('ps5-hub-controller-battery');
  const ringEl = document.getElementById('ps5-hub-controller-battery-ring');
  const labelEl = document.getElementById('ps5-hub-controller-label');

  const isConnected = Boolean(pad || hostStatus?.connected);
  if (isConnected) {
    const rawName = String(pad?.id || hostStatus?.name || 'Wireless Controller').split('(')[0].trim();
    let name = rawName || 'Wireless Controller';
    if (/dualsense|ps5|054c/i.test(pad?.id || hostStatus?.name || '')) name = 'DualSense Wireless Controller';
    else if (/xbox|045e/i.test(pad?.id || hostStatus?.name || '')) name = 'Xbox Wireless Controller';

    const padLevel = Number(pad?.battery && pad.battery.level);
    const hostPct = Number(hostStatus?.batteryPercent);
    const charging = Boolean((pad?.battery && pad.battery.charging) || hostStatus?.charging);
    const connType = hostStatus?.connectionType || (charging ? 'USB' : 'Connected');

    if (nameEl) nameEl.textContent = name;
    if (ringEl) {
      ringEl.classList.remove('is-off');
      ringEl.classList.toggle('is-charging', charging);
    }
    if (batteryEl) {
      if (Number.isFinite(hostPct) && hostPct >= 0) {
        batteryEl.textContent = charging ? `⚡${hostPct}%` : `${hostPct}%`;
      } else if (Number.isFinite(padLevel)) {
        const pct = Math.round(padLevel * 100);
        batteryEl.textContent = charging ? `⚡${pct}%` : `${pct}%`;
      } else {
        batteryEl.textContent = charging ? '⚡USB' : 'ON';
      }
    }
    if (labelEl) {
      labelEl.textContent = charging
        ? `Charging (${connType})`
        : (connType ? `Connected • ${connType}` : 'Connected');
    }
  } else {
    if (nameEl) nameEl.textContent = 'DualSense Wireless Controller';
    if (ringEl) {
      ringEl.classList.add('is-off');
      ringEl.classList.remove('is-charging');
    }
    if (batteryEl) {
      batteryEl.textContent = 'OFF';
    }
    if (labelEl) labelEl.textContent = 'No controller connected';
  }
}

function refreshControllerWidget() {
  const pads = (typeof navigator !== 'undefined' && navigator.getGamepads)
    ? Array.from(navigator.getGamepads()).filter(Boolean)
    : [];
  const pad = pads[0] || null;
  applyControllerWidget(pad, controllerStatusCache);

  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (api?.getControllerStatus) {
    api.getControllerStatus()
      .then((status) => {
        if (status?.success) {
          controllerStatusCache = status;
          applyControllerWidget(pad, status);
        }
      })
      .catch(() => {});
  }
}

/* --------------------------------------------------------------------------
   Public API
   -------------------------------------------------------------------------- */
export function initGameHub() {
  const grid = document.getElementById('ps5-hub-widgets');
  if (!grid) return;

  grid.addEventListener('click', (event) => {
    const card = event.target.closest('.ps5-hub-card');
    if (!card) return;
    const cards = getHubCards();
    const index = cards.indexOf(card);
    if (index >= 0) {
      hubIndex = index;
      paintHubFocus();
    }
    activateCard(card);
  });

  window.addEventListener('focus', () => {
    refreshControllerWidget();
    refreshDiscordCard();
    refreshDiscordFriends();
  });
  window.addEventListener('gamepadconnected', () => refreshControllerWidget());
  window.addEventListener('gamepaddisconnected', () => refreshControllerWidget());

  if (typeof window !== 'undefined' && window.electronAPI?.onDiscordFriendsUpdated && !discordFriendsUnsub) {
    discordFriendsUnsub = window.electronAPI.onDiscordFriendsUpdated((snapshot) => {
      if (snapshot) {
        discordFriendsCache = snapshot;
        renderOnlineFriends();
        renderSocial(currentItem);
        renderFriendsWhoPlay(currentItem);
      }
    });
  }

  if (!controllerPollTimer) {
    controllerPollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden && !document.body?.classList?.contains('game-boost-idle') && !document.body?.classList?.contains('rest-mode-active')) {
        refreshControllerWidget();
      }
    }, CONTROLLER_REFRESH_MS);
  }

  // Overlay close restores focus to the active carousel tile. While the hub is
  // open, send focus back to the focused widget instead so controller
  // navigation keeps working after closing Settings, Store, etc.
  document.addEventListener('focusin', (event) => {
    if (!document.body.classList.contains('game-hub-active')) return;
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('#ps5-hub-widgets')) return;
    if (!target.closest('.ps5-tile')) return;
    setTimeout(() => {
      if (document.body.classList.contains('game-hub-active')) paintHubFocus();
    }, 0);
  });
  renderOnlineFriends();
  refreshStorageWidget(false);
  refreshControllerWidget();
  refreshDiscordFriends();
}

export function renderGameHub(item, homeItems = []) {
  currentItem = item || null;
  currentHomeItems = Array.isArray(homeItems) ? homeItems : [];

  // Pick games other than the current hero for the Plus / Wishlist cards so
  // those widgets feel like separate store surfaces instead of duplicates.
  const candidates = currentHomeItems.filter((entry) => (
    entry && entry !== currentItem && (entry.tileIcon || entry.heroBg) &&
    !entry.isLibrary && !entry.isStore && !entry.isAddApp
  ));
  const plusFeature = candidates[0] || currentItem;
  const wishlistFeature = candidates[1] || candidates[0] || currentItem;

  renderOnlineFriends();
  renderSocial(currentItem);
  renderGallery(currentItem);
  renderPlus(plusFeature);
  renderWishlist(wishlistFeature);
  renderTrophies(currentItem);
  renderFriendsWhoPlay(currentItem);
  ensureHubEditButton();
  applyWidgetVisibility();
  refreshStorageWidget(false);
  refreshControllerWidget();
  refreshDiscordFriends();
  refreshScreenshots(false);
}

export function focusFirstGameHubCard() {
  hubIndex = 0;
  paintHubFocus();
}

export function focusCurrentGameHubCard() {
  paintHubFocus();
}

export function clearGameHubCardFocus() {
  getHubCards().forEach((card) => card.classList.remove('card-focused'));
}

function paintHubFocus() {
  const cards = getHubCards();
  if (!cards.length) return;
  if (hubIndex < 0 || hubIndex >= cards.length) hubIndex = 0;

  cards.forEach((card, index) => {
    const isFocused = index === hubIndex;
    card.classList.toggle('card-focused', isFocused);
    if (isFocused) {
      try { card.focus({ preventScroll: true }); }
      catch (err) { try { card.focus(); } catch (e) {} }
    }
  });
}

export function moveGameHubFocus(direction) {
  if (typeof document === 'undefined' || !document.body?.classList.contains('game-hub-active')) return false;

  const cards = getHubCards();
  if (!cards.length) return false;
  if (hubIndex < 0 || hubIndex >= cards.length) hubIndex = 0;

  const current = cards[hubIndex];
  const currentCol = Number(current?.dataset?.hubCol);
  const currentRow = Number(current?.dataset?.hubRow);
  if (!Number.isFinite(currentCol) || !Number.isFinite(currentRow)) return false;

  let bestIndex = -1;
  let bestScore = Infinity;

  cards.forEach((card, index) => {
    if (index === hubIndex) return;

    const col = Number(card?.dataset?.hubCol);
    const row = Number(card?.dataset?.hubRow);
    if (!Number.isFinite(col) || !Number.isFinite(row)) return;

    let primary = 0;
    let secondary = 0;

    if (direction === 'left') {
      if (col >= currentCol) return;
      primary = currentCol - col;
      secondary = Math.abs(row - currentRow);
    } else if (direction === 'right') {
      if (col <= currentCol) return;
      primary = col - currentCol;
      secondary = Math.abs(row - currentRow);
    } else if (direction === 'up') {
      if (row >= currentRow) return;
      primary = currentRow - row;
      secondary = Math.abs(col - currentCol);
    } else if (direction === 'down') {
      if (row <= currentRow) return;
      primary = row - currentRow;
      secondary = Math.abs(col - currentCol);
    } else {
      return;
    }

    // Prefer the nearest column/row and, within it, the card aligned on the
    // perpendicular axis. This keeps the D-pad path predictable on the grid.
    const score = primary * 100 + secondary * 10 + (secondary === 0 ? 0 : 1);
    if (score < bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  });

  if (bestIndex === -1) {
    if (direction === 'left' || direction === 'right') {
      let wrapIndex = -1;
      let bestWrapScore = -Infinity;
      cards.forEach((card, index) => {
        const col = Number(card?.dataset?.hubCol);
        const row = Number(card?.dataset?.hubRow);
        if (!Number.isFinite(col) || !Number.isFinite(row)) return;
        const rowPenalty = Math.abs(row - currentRow) * 100;
        const colScore = direction === 'left' ? col : -col;
        const score = colScore - rowPenalty;
        if (score > bestWrapScore) {
          bestWrapScore = score;
          wrapIndex = index;
        }
      });
      if (wrapIndex !== -1) {
        hubIndex = wrapIndex;
        paintHubFocus();
        return true;
      }
    }
    return false;
  }
  hubIndex = bestIndex;
  paintHubFocus();
  return true;
}

export function activateGameHubCard() {
  if (typeof document === 'undefined' || !document.body?.classList.contains('game-hub-active')) return false;
  const cards = getHubCards();
  const card = cards[hubIndex];
  if (!card) return false;
  activateCard(card);
  return true;
}

export function resetGameHub() {
  getHubCards().forEach((card) => card.classList.remove('card-focused'));
  const active = document.activeElement;
  if (active && typeof active.closest === 'function' && active.closest('#ps5-hub-widgets')) {
    try { active.blur(); } catch (err) {}
  }
}

function activateCard(card) {
  const type = card?.dataset?.hubType;

  try {
    switch (type) {
      case 'friends':
        if (!discordFriendsCache?.configured && typeof window.ps5OpenDiscordConfigModal === 'function') {
          window.ps5OpenDiscordConfigModal();
        } else {
          refreshDiscordFriends();
          notify('Discord Online Friends', document.getElementById('ps5-hub-online-names')?.textContent || 'Refreshing Discord friends...');
        }
        break;
      case 'activity':
        notify('Recent Activity', document.getElementById('ps5-hub-activity-title')?.textContent || 'Your PC Library');
        break;
      case 'gallery':
        openMediaGalleryModal();
        break;
      case 'storage':
        if (typeof window.ps5OpenSettingsView === 'function') {
          window.ps5OpenSettingsView('storage');
        } else {
          document.getElementById('btn-header-settings')?.click();
        }
        break;
      case 'messages':
        if (window.electronAPI?.openDiscord) {
          document.body.classList.add('game-boost-idle');
          const restoreIdle = () => document.body.classList.remove('game-boost-idle');
          window.addEventListener('focus', restoreIdle, { once: true });
          window.electronAPI.openDiscord()
            .then((res) => {
              if (res?.success && res.method === 'desktop') markDiscordAppOpen();
            })
            .catch(() => { restoreIdle(); });
        } else {
          notify('Discord Messages', 'Opening Discord...');
          window.open('https://discord.com/channels/@me', '_blank', 'noopener');
        }
        break;
      case 'plus':
        window.ps5OpenStore?.();
        break;
      case 'controller':
        notify(
          document.getElementById('ps5-hub-controller-name')?.textContent || 'Controller',
          document.getElementById('ps5-hub-controller-label')?.textContent || 'Controller status'
        );
        break;
      case 'trophies':
        openTrophiesModal();
        break;
      case 'friends-play':
        notify('Friends Who Play', document.getElementById('ps5-hub-friends-label')?.textContent || 'No friends currently playing');
        break;
      case 'wishlist':
        window.ps5OpenStore?.();
        break;
      default:
        notify('PlayStation', '');
    }
  } catch (err) {
    console.warn('[PS5 Game Hub] Widget activation failed:', err);
  }
}

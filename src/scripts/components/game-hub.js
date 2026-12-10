/* ==========================================================================
   PlayStation 5 Authentic Home / Game Hub Widget Grid
   - Online Friends, Friend Activity & Media Gallery
   - Storage, Messages & PlayStation Plus
   - DualSense controller, Trophies & Friends Who Play
   - Wishlist rail
   - Live Windows storage + controller values, 2D focus navigation
   ========================================================================== */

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

function applyWidgetVisibility() {
  const hiddenMap = loadWidgetVisibility();
  document.querySelectorAll(HUB_CARD_SELECTOR).forEach((card) => {
    const type = card.dataset?.hubType;
    if (!type) return;
    const isHidden = hiddenMap[type] === false;
    card.style.display = isHidden ? 'none' : '';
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
  const hiddenMap = loadWidgetVisibility();
  const slideshowOn = localStorage.getItem(HUB_SLIDESHOW_KEY) !== 'false';

  const overlay = document.createElement('div');
  overlay.id = 'ps5-hub-editor-modal';
  overlay.className = 'ps5-hub-modal-backdrop';
  overlay.innerHTML = `
    <div class="ps5-hub-modal-panel" role="dialog" aria-modal="true" aria-label="Customize Welcome Hub">
      <div class="ps5-hub-modal-head">
        <div>
          <h3>Customize Welcome Hub</h3>
          <p>Choose which widgets appear on your PS5 Welcome screen.</p>
        </div>
        <button type="button" class="ps5-hub-modal-close" aria-label="Close">✕</button>
      </div>
      <div class="ps5-hub-editor-list">
        <label class="ps5-hub-editor-row ps5-hub-editor-featured">
          <span>Owned-Game Artwork Slideshow (after 5s idle)</span>
          <input type="checkbox" id="ps5-hub-toggle-slideshow" ${slideshowOn ? 'checked' : ''} />
        </label>
        ${Object.entries(HUB_WIDGET_LABELS).map(([key, label]) => `
          <label class="ps5-hub-editor-row">
            <span>${escapeHtml(label)}</span>
            <input type="checkbox" data-hub-widget-key="${escapeHtml(key)}" ${hiddenMap[key] === false ? '' : 'checked'} />
          </label>
        `).join('')}
      </div>
    </div>
  `;

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('.ps5-hub-modal-close')?.addEventListener('click', close);

  overlay.querySelector('#ps5-hub-toggle-slideshow')?.addEventListener('change', (e) => {
    const enabled = Boolean(e.target.checked);
    try { localStorage.setItem(HUB_SLIDESHOW_KEY, String(enabled)); } catch {}
    window.dispatchEvent(new CustomEvent('ps5-welcome-slideshow-setting-changed', { detail: { enabled } }));
  });

  overlay.querySelectorAll('input[data-hub-widget-key]').forEach((input) => {
    input.addEventListener('change', () => {
      const next = loadWidgetVisibility();
      next[input.dataset.hubWidgetKey] = Boolean(input.checked);
      saveWidgetVisibility(next);
      applyWidgetVisibility();
    });
  });

  document.body.appendChild(overlay);
}

function openMediaGalleryModal() {
  document.getElementById('ps5-media-gallery-modal')?.remove();
  const shots = Array.isArray(screenshotsCache) && screenshotsCache.length > 0
    ? screenshotsCache
    : FALLBACK_GALLERY.map((url, i) => ({ fileUrl: url, name: `Featured Capture ${i + 1}`, source: 'MYRAA Showcase' }));

  const overlay = document.createElement('div');
  overlay.id = 'ps5-media-gallery-modal';
  overlay.className = 'ps5-hub-modal-backdrop';
  overlay.innerHTML = `
    <div class="ps5-hub-modal-panel ps5-gallery-panel" role="dialog" aria-modal="true" aria-label="Media Gallery">
      <div class="ps5-hub-modal-head">
        <div>
          <h3>Media Gallery</h3>
          <p>${screenshotsCache?.length ? `${screenshotsCache.length} local captures from Windows & Steam` : 'No local captures found yet — showing featured artwork'}</p>
        </div>
        <button type="button" class="ps5-hub-modal-close" aria-label="Close">✕</button>
      </div>
      <div class="ps5-gallery-grid">
        ${shots.map((shot, idx) => `
          <button type="button" class="ps5-gallery-item" data-shot-idx="${idx}">
            <img src="${escapeHtml(shot.fileUrl)}" alt="${escapeHtml(shot.name || 'Capture')}" loading="lazy" />
            <span class="ps5-gallery-caption">${escapeHtml(shot.source || 'Capture')}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  overlay.querySelector('.ps5-hub-modal-close')?.addEventListener('click', close);

  overlay.querySelectorAll('.ps5-gallery-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const shot = shots[Number(btn.dataset.shotIdx)];
      if (!shot) return;
      const lightbox = document.createElement('div');
      lightbox.className = 'ps5-hub-modal-backdrop ps5-gallery-lightbox';
      lightbox.innerHTML = `
        <div class="ps5-gallery-lightbox-inner">
          <img src="${escapeHtml(shot.fileUrl)}" alt="${escapeHtml(shot.name || '')}" />
          <div class="ps5-gallery-lightbox-bar">
            <span>${escapeHtml(shot.name || 'Screenshot')} • ${escapeHtml(shot.source || '')}</span>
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
  return Array.from(document.querySelectorAll(HUB_CARD_SELECTOR));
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

  const realShots = Array.isArray(screenshotsCache) && screenshotsCache.length > 0
    ? screenshotsCache.map((s) => s.fileUrl).filter(Boolean)
    : [];
  const sources = realShots.length > 0
    ? [...realShots]
    : [item?.heroBg, item?.tileIcon, item?.logoImg].filter(Boolean);
  while (sources.length < 3) {
    sources.push(FALLBACK_GALLERY[sources.length % FALLBACK_GALLERY.length]);
  }

  gallery.innerHTML = sources.slice(0, 3).map((src) => `
    <span class="ps5-hub-gallery-thumb" style="background-image:url('${escapeHtml(src)}')"></span>
  `).join('');
}

function renderPlus(item) {
  setText('ps5-hub-plus-title', item?.title || 'Harry Potter: Quidditch Champions');
  const art = document.getElementById('ps5-hub-plus-art');
  if (art) {
    art.src = item?.tileIcon || item?.heroBg || '/assets/games/explore/hero.svg';
    art.alt = item?.title || '';
  }
}

function renderWishlist(item) {
  const art = document.getElementById('ps5-hub-wishlist-art');
  if (art) {
    art.src = item?.heroBg || item?.tileIcon || '/assets/games/spiderman2/hero.jpg';
    art.alt = item?.title || '';
  }
  setText('ps5-hub-wishlist-title', item?.title || "Marvel's Spider-Man 2");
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
    tally = { platinum: 7, gold: 103, silver: 212, bronze: 855, total: 1177 };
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
      if (typeof document !== 'undefined' && !document.hidden && !document.body?.classList?.contains('game-boost-idle')) {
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

  if (bestIndex === -1) return false;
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
          window.electronAPI.openDiscord().then((res) => {
            if (res?.success) {
              notify('Discord', 'Opening Discord messages & voice channels.');
            }
          }).catch(() => {});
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
      case 'trophies': {
        const total = document.getElementById('ps5-hub-trophy-total')?.textContent || '0';
        notify('Trophies', `Total unlocked: ${total}`);
        break;
      }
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

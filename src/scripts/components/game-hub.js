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

const ONLINE_FRIENDS = [
  { name: 'AffordableQ', avatar: '/assets/avatars/avatar-1.svg' },
  { name: 'AidenDaGoat24', avatar: '/assets/avatars/avatar-2.svg' },
  { name: 'AkaSongy_', avatar: '/assets/avatars/avatar-3.svg' },
  { name: 'AkEMTHIE', avatar: '/assets/avatars/avatar-4.svg' },
  { name: 'AceOfSpades', avatar: '/assets/avatars/avatar-5.svg' },
  { name: 'BlazeRunner', avatar: '/assets/avatars/avatar-6.svg' },
  { name: 'CrimsonFox', avatar: '/assets/avatars/avatar-7.svg' },
  { name: 'DarkNova_', avatar: '/assets/avatars/avatar-8.svg' }
];

const FALLBACK_GALLERY = [
  '/assets/games/spiderman2/tile.jpg',
  '/assets/games/gowragnarok/hero.jpg',
  '/assets/games/forzahorizon5/hero.jpg'
];

const FALLBACK_FRIENDS = [
  { name: 'Alex', avatar: 'A', color: 'linear-gradient(135deg, #3b82f6, #1d4ed8)' },
  { name: 'Chen', avatar: 'C', color: 'linear-gradient(135deg, #10b981, #047857)' },
  { name: 'David', avatar: 'D', color: 'linear-gradient(135deg, #f59e0b, #b45309)' },
  { name: 'Elena', avatar: 'E', color: 'linear-gradient(135deg, #8b5cf6, #6d28d9)' }
];

let hubIndex = 0;
let currentItem = null;
let currentHomeItems = [];
let drivesCache = null;
let lastStorageFetch = 0;
let storageRequestInFlight = false;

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
function renderOnlineFriends() {
  const avatars = document.getElementById('ps5-hub-online-avatars');
  if (avatars) {
    avatars.innerHTML = ONLINE_FRIENDS.map((friend) => `
      <img class="ps5-hub-avatar" src="${friend.avatar}" alt="" title="${escapeHtml(friend.name)}" loading="lazy" draggable="false" />
    `).join('');
  }

  setText('ps5-hub-online-names', ONLINE_FRIENDS.slice(0, 4).map((friend) => friend.name).join(', ') + '…');
  setText('ps5-hub-online-count', '113');
}

function renderSocial(item) {
  const friend = item?.friendsWhoPlay?.[0] || FALLBACK_FRIENDS[2];
  const gameTitle = item?.title || 'EA SPORTS™ Madden NFL 25';

  setText('ps5-hub-activity-title', `${friend?.name || 'D Rose'} played ${gameTitle}`);
  setText('ps5-hub-activity-time', '25.1 hour ago');

  const avatar = document.getElementById('ps5-hub-activity-avatar');
  if (avatar) {
    avatar.textContent = friend?.avatar || (friend?.name ? friend.name.charAt(0) : 'D');
    avatar.style.background = friend?.color || '';
  }

  const accountName = (() => {
    try { return localStorage.getItem('ps5_account_name') || 'Player One'; }
    catch (e) { return 'Player One'; }
  })();

  setText('ps5-hub-msg-name', 'YT_2ExclusiveK');
  setText('ps5-hub-msg-time', '5:15 PM');
  setText('ps5-hub-msg-invite', `YT_2ExclusiveK invited ${accountName} to a party.`);
}

function renderGallery(item) {
  const gallery = document.getElementById('ps5-hub-gallery');
  if (!gallery) return;

  const sources = [item?.heroBg, item?.tileIcon, item?.logoImg].filter(Boolean);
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
  const list = (item?.friendsWhoPlay && item.friendsWhoPlay.length ? item.friendsWhoPlay : FALLBACK_FRIENDS).slice(0, 5);
  const avatars = document.getElementById('ps5-hub-friends-avatars');
  if (avatars) {
    avatars.innerHTML = list.map((friend) => `
      <span class="ps5-hub-avatar ps5-hub-avatar-text" title="${escapeHtml(friend.name || 'Friend')}" style="background:${friend.color || 'linear-gradient(135deg, #3b82f6, #1d4ed8)'}">${escapeHtml(friend.avatar || (friend.name ? friend.name.charAt(0) : 'P'))}</span>
    `).join('');
  }
  const label = list.map((friend) => friend.name).filter(Boolean).join(', ');
  setText('ps5-hub-friends-label', label ? `${label} playing` : 'No friends currently playing');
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
function refreshControllerWidget() {
  const pads = (typeof navigator !== 'undefined' && navigator.getGamepads)
    ? Array.from(navigator.getGamepads()).filter(Boolean)
    : [];
  const pad = pads[0];

  const nameEl = document.getElementById('ps5-hub-controller-name');
  const batteryEl = document.getElementById('ps5-hub-controller-battery');
  const labelEl = document.getElementById('ps5-hub-controller-label');

  if (pad) {
    let name = String(pad.id || 'Wireless Controller').split('(')[0].trim();
    if (/dualsense|ps5/i.test(pad.id || '')) name = 'DualSense Wireless Controller';
    else if (/xbox/i.test(pad.id || '')) name = 'Xbox Wireless Controller';
    else if (!name) name = 'Wireless Controller';

    const level = Number(pad.battery && pad.battery.level);
    const charging = Boolean(pad.battery && pad.battery.charging);

    if (nameEl) nameEl.textContent = name;
    if (batteryEl) {
      batteryEl.textContent = Number.isFinite(level)
        ? `${Math.max(1, Math.round(level * 10))}h`
        : 'ON';
      batteryEl.classList.remove('is-off');
    }
    if (labelEl) labelEl.textContent = charging ? 'Charging' : 'Connected';
  } else {
    if (nameEl) nameEl.textContent = 'DualSense Wireless Controller';
    if (batteryEl) {
      batteryEl.textContent = 'OFF';
      batteryEl.classList.add('is-off');
    }
    if (labelEl) labelEl.textContent = 'No controller connected';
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

  window.addEventListener('focus', () => refreshControllerWidget());
  window.addEventListener('gamepadconnected', () => refreshControllerWidget());
  window.addEventListener('gamepaddisconnected', () => refreshControllerWidget());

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
  refreshStorageWidget(false);
  refreshControllerWidget();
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
        notify('Online Friends', `113 friends online • ${ONLINE_FRIENDS.slice(0, 3).map((f) => f.name).join(', ')}…`);
        break;
      case 'activity':
        notify('Friend Activity', document.getElementById('ps5-hub-activity-title')?.textContent || 'Recent friend activity');
        break;
      case 'gallery':
        notify('Media Gallery', `${currentItem?.title || 'Recent gameplay'} • 4K captures ready to view`);
        break;
      case 'storage':
        if (typeof window.ps5OpenSettingsView === 'function') {
          window.ps5OpenSettingsView('storage');
        } else {
          document.getElementById('btn-header-settings')?.click();
        }
        break;
      case 'messages':
        notify('Messages', 'GANG • 7 members • Open party chat to reply');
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

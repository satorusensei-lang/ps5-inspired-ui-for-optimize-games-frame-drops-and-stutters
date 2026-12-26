/* ==========================================================================
   PS5GameCard - Standardized PlayStation 5 Game Card Component
   - Ensures 100% visual parity across Home Carousel & Game Library Grid
   - Authentic 1:1 square tiles with PS5 curvature, selection ring, & soft glow
   - Controlled selection scaling with smooth 120fps hardware-accelerated transitions
   - Non-obtrusive platform badges & download progress bars
   - High-fidelity asset resolution with CDN & local fallbacks
   ========================================================================== */

import { resolveAssetUrl } from '../services/artwork-service.js';

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export const PS5GameCard = {
  /**
   * Returns canonical compact platform badge text used on tiles/library cards
   * (STEAM, XBOX, EPIC, RIOT, UBI, EA, GOG, PS5, PC).
   */
  getPlatformBadge(item, currentTab = 'games') {
    if (!item) return 'PC';
    if (currentTab === 'media') return item.badge || 'App';
    if (item.platformBadge) return String(item.platformBadge).toUpperCase();
    if (item.platform && item.platform !== 'PC' && item.platform !== 'PS5') {
      return String(item.platform).toUpperCase();
    }
    const idStr = String(item.id || '').toLowerCase();
    const store = String(item.store || item.source || '').toLowerCase();
    if (store === 'steam') return 'STEAM';
    if (store === 'epic') return 'EPIC';
    if (store === 'xbox') return 'XBOX';
    if (store === 'riot') return 'RIOT';
    if (store === 'ubisoft') return 'UBI';
    if (store === 'ea') return 'EA';
    if (store === 'gog') return 'GOG';
    if (store === 'playstation') return 'PS5';
    if (idStr.startsWith('epic_')) return 'EPIC';
    if (item.xboxTitleId || idStr.startsWith('xbox_')) return 'XBOX';
    if (idStr === 'pc_valorant') return 'RIOT';
    if (idStr.startsWith('ubisoft_')) return 'UBI';
    if (idStr.startsWith('ea_')) return 'EA';
    if (idStr.startsWith('gog_')) return 'GOG';
    if (idStr.startsWith('ps-')) return 'PS5';
    if (idStr.startsWith('pc_steam_') || item.appId) return 'STEAM';
    return 'PC';
  },

  /**
   * Returns the full platform label used by the selected-game info row
   * (STEAM, XBOX, EPIC GAMES, UBISOFT, RIOT GAMES, EA, GOG, PS5, PC).
   */
  getPlatformLabel(item, currentTab = 'games') {
    const short = this.getPlatformBadge(item, currentTab);
    const fullMap = {
      EPIC: 'EPIC GAMES',
      RIOT: 'RIOT GAMES',
      UBI: 'UBISOFT'
    };
    return fullMap[short] || short;
  },

  /**
   * Standardized game action state for Play/Install buttons
   */
  getActionState(item, currentTab = 'games', dlState = null) {
    if (!item) {
      return { label: 'Play Game', action: 'launch', isInstalled: true, isDownloading: false };
    }
    if (item.isStore) {
      return { label: 'Browse Store', action: 'browse', isInstalled: true, isDownloading: false };
    }
    if (item.isLibrary) {
      return { label: currentTab === 'games' ? 'Open Library' : 'Open Apps', action: 'browse', isInstalled: true, isDownloading: false };
    }
    if (item.isExplore) {
      return { label: 'Explore News', action: 'browse', isInstalled: true, isDownloading: false };
    }

    if (dlState) {
      const isPaused = dlState.status === 'Paused';
      const pct = dlState.downloadPercent !== undefined ? Math.round(dlState.downloadPercent) : null;
      if (isPaused) {
        return { label: 'Resume', action: 'resume', isInstalled: false, isDownloading: true, isPaused: true };
      }
      return {
        label: pct !== null ? `Downloading ${pct}%` : dlState.status || 'Downloading',
        action: 'pause',
        isInstalled: false,
        isDownloading: true,
        percent: pct
      };
    }

    if (item.installed) {
      return {
        label: currentTab === 'media' ? 'Open App' : 'Play Game',
        action: 'launch',
        isInstalled: true,
        isDownloading: false
      };
    }

    return {
      label: 'Install',
      action: 'install',
      isInstalled: false,
      isDownloading: false
    };
  },

  /**
   * Renders a carousel track card (Store, Library, Explore, or Game Tile)
   */
  renderTrackCard(item, idx, activeIndex, options = {}) {
    const { dlState = null, currentTab = 'games', dividerHtml = '' } = options;
    const isActive = idx === activeIndex;

    // 0. Official PlayStation Welcome Tile (2x2 PlayStation Symbols)
    if (item.isExplore) {
      return `
        ${dividerHtml}
        <div class="ps5-tile tile-explore ${isActive ? 'active' : ''}" data-index="${idx}" data-game-id="${item.id}" tabindex="0">
          <div class="ps5-tile-inner explore-gradient">
            <div class="ps5-welcome-symbols" aria-hidden="true">
              <span class="ps5-sym-box ps5-sym-card">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.8"><rect x="4" y="4" width="16" height="16" rx="1.5"/></svg>
              </span>
              <span class="ps5-sym-box ps5-sym-card is-tilted">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"><polygon points="12 4.5 20.5 19 3.5 19"/></svg>
              </span>
              <span class="ps5-sym-box ps5-sym-bare">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3.1" stroke-linecap="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="19" y1="5" x2="5" y2="19"/></svg>
              </span>
              <span class="ps5-sym-box ps5-sym-bare">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3.0"><circle cx="12" cy="12" r="8.2"/></svg>
              </span>
            </div>
          </div>
        </div>
      `;
    }

    // 1. PlayStation Store Tile
    if (item.isStore) {
      return `
        ${dividerHtml}
        <div class="ps5-tile tile-store ${isActive ? 'active' : ''}" data-index="${idx}" data-game-id="${item.id}" tabindex="0">
          <div class="ps5-tile-inner store-gradient">
            <div class="ps5-tile-store-content">
              <div class="ps5-tile-store-bag">
                <svg viewBox="0 0 24 24" width="44" height="44" fill="none">
                  <path d="M8.5 7V5.5a3.5 3.5 0 0 1 7 0V7" stroke="#f59e0b" stroke-width="2" stroke-linecap="round"/>
                  <path d="M5 7h14l1 12.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5L5 7z" fill="#0070d1"/>
                  <path d="M9.5 14.5c0-1.1.9-2 2-2h1.2c.8 0 1.3.5 1.3 1.2 0 .6-.4 1-.9 1.2l-2.1.6v1.4h3" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    // 2. Game Library Tile
    if (item.isLibrary) {
      return `
        ${dividerHtml}
        <div class="ps5-tile tile-library ${isActive ? 'active' : ''}" data-index="${idx}" data-game-id="${item.id}" tabindex="0">
          <div class="ps5-tile-inner">
            <div class="ps5-tile-library-content">
              <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.8">
                <rect x="3" y="3" width="7" height="7" rx="1.5"/>
                <rect x="14" y="3" width="7" height="7" rx="1.5"/>
                <rect x="3" y="14" width="7" height="7" rx="1.5"/>
                <rect x="14" y="14" width="7" height="7" rx="1.5"/>
              </svg>
            </div>
          </div>
        </div>
      `;
    }

    // 3. Regular Installed / Owned Game Tile
    const resolvedIcon = resolveAssetUrl(item.tileIcon, item.appId, 'tile');
    const isDownloadingTile = Boolean(dlState);
    const dlTilePct = dlState && dlState.downloadPercent !== undefined ? Math.round(dlState.downloadPercent) : null;
    const platformBadgeText = this.getPlatformBadge(item, currentTab);
    const badgeLabel = dlState
      ? (dlTilePct !== null ? `${dlTilePct}%` : dlState.status)
      : platformBadgeText;
    const isReadyToDownload = !item.installed && item.appId && !isDownloadingTile;

    return `
      ${dividerHtml}
      <div class="ps5-tile ${isActive ? 'active' : ''} ${item.installed ? 'installed' : 'cloud'} ${isDownloadingTile ? 'tile-downloading ' + dlState.status.toLowerCase() : ''}" data-index="${idx}" data-game-id="${item.id}" draggable="${!item.isExplore && !item.isStore && !item.isLibrary}" tabindex="0">
        <div class="ps5-tile-inner">
          ${isDownloadingTile ? `
            <div class="ps5-tile-platform-badge dl-badge shown">
              <span class="ps5-tile-cloud-wrap">
                <svg class="ps5-dl-cloud-svg ${dlState?.status === 'Downloading' ? 'animating' : ''}" viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z"/></svg>
              </span>
              <span class="ps5-badge-text ps5-badge-dl-text">${escapeHtml(badgeLabel)}</span>
            </div>
          ` : `
            ${currentTab === 'media' ? `<div class="ps5-tile-platform-badge shown">${escapeHtml(platformBadgeText)}</div>` : ''}
          `}
          ${resolvedIcon ? `
            <img class="ps5-tile-img" src="${resolvedIcon}" alt="${escapeHtml(item.title)}" loading="${idx <= 5 ? 'eager' : 'lazy'}" decoding="async" onerror="if (!this.dataset.cdnTried && '${item.appId || ''}') { this.dataset.cdnTried='1'; this.src='https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${item.appId}/library_600x900_2x.jpg'; } else if (this.dataset.cdnTried==='1' && '${item.appId || ''}') { this.dataset.cdnTried='2'; this.src='https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${item.appId}/header.jpg'; } else { this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.style.display='flex'; }" />
          ` : ''}
          <div class="ps5-tile-fallback" style="${resolvedIcon ? 'display: none;' : 'display: flex;'}">
            <svg viewBox="0 0 24 24" width="22" height="18" fill="rgba(255,255,255,0.35)" style="margin-bottom: 6px;">
              <path d="M15.858 11.451c-.313.395-1.079.676-1.079.676l-5.696 2.046v-1.509l4.192-1.493c.476-.17.549-.412.162-.538c-.386-.127-1.085-.09-1.56.08l-2.794.984v-1.566l.161-.054s.807-.286 1.942-.412c1.135-.125 2.525.017 3.616.43c1.23.39 1.368.962 1.056 1.356M9.625 8.883v-3.86c0-.453-.083-.87-.508-.988c-.326-.105-.528.198-.528.65v9.664l-2.606-.827V2c1.108.206 2.722.692 3.59.985c2.207.757 2.955 1.7 2.955 3.825c0 2.071-1.278 2.856-2.903 2.072Zm-8.424 3.625C-.061 12.15-.271 11.41.304 10.984c.532-.394 1.436-.69 1.436-.69l3.737-1.33v1.515l-2.69.963c-.474.17-.547.411-.161.538c.386.126 1.085.09 1.56-.08l1.29-.469v1.356l-.257.043a8.45 8.45 0 0 1-4.018-.323Z"/>
            </svg>
            <span class="fallback-title">${escapeHtml(item.title)}</span>
          </div>
          ${isDownloadingTile ? `
            <div class="ps5-tile-dl-bar">
              <div class="ps5-tile-dl-fill ${dlState.status.toLowerCase()}" style="width: ${dlTilePct !== null ? dlTilePct : 0}%;"></div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  },

  /**
   * Renders a game card in the full-screen Game Library Grid
   */
  renderLibraryCard(item, idx, options = {}) {
    const { storeMeta = null } = options;
    const badgeColor = storeMeta ? storeMeta.color : '#3b82f6';
    const badgeText = storeMeta ? storeMeta.name : this.getPlatformBadge(item);
    const resolvedIcon = resolveAssetUrl(item.tileIcon, item.appId, 'tile');

    return `
      <div class="lib-card ${item.installed ? 'installed' : 'uninstalled'}" tabindex="0" role="button" data-index="${idx}" data-game-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.title)} — ${item.installed ? 'Installed' : 'Owned'}">
        <div class="lib-card-thumb">
          ${resolvedIcon ? `
            <img class="lib-card-img" src="${escapeHtml(resolvedIcon)}" alt="${escapeHtml(item.title)}" loading="lazy" decoding="async" draggable="false" onerror="this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.style.display='flex';" />
          ` : ''}
          <div class="lib-card-fallback" style="${resolvedIcon ? 'display: none;' : 'display: flex;'}">
            <span>${escapeHtml(item.title)}</span>
          </div>
          <span class="lib-store-badge" style="border-left: 3px solid ${escapeHtml(badgeColor)};">
            <span class="lib-store-dot" aria-hidden="true"></span>
            <span>${escapeHtml(badgeText)}</span>
          </span>
          <span class="lib-badge ${item.installed ? 'badge-green' : 'badge-owned'}">
            ${item.installed ? 'Installed' : 'Owned'}
          </span>
        </div>
        <div class="lib-card-info">
          <h4 class="lib-card-title">${escapeHtml(item.title)}</h4>
          <div class="lib-card-meta">${escapeHtml(item.installed ? (item.playTime || 'Ready to Play') : (item.installSize ? `${item.installSize} download` : 'Not installed'))}</div>
        </div>
      </div>
    `;
  }
};

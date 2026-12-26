/* ==========================================================================
   PlayStation 5 Official Artwork Engine & Automatic Background Downloader
   - Fully automatic background artwork discovery & downloading engine
   - Multi-source provider system:
     1. Verified Curated Official Catalog (PlayStation Studios, Xbox Studios, Epic, Rockstar)
     2. Official Steam Store Web Resources & Akamai/Cloudflare CDN (4K hero, 600x900 tile, transparent logo)
     3. Official Xbox & PlayStation Web Catalog fallbacks
     4. Public verified official game key art (Wikipedia Public API / DuckDuckGo Instant Answer)
   - Client-side & Node-side hardware-accelerated cropping & aspect ratio optimization:
     * PS5 Dynamic Background: 16:9 widescreen (1920x1080)
     * PS5 Game Card (Tile): 1:1 Square (600x600) or 2:3 Vertical (600x900)
     * PS5 Transparent Title Logo: Trimmed PNG
   - Persistent storage to local disk cache and localStorage
   - Zero modal popups, non-blocking asynchronous execution, authentic PS5 notifications
   ========================================================================== */

import { PS5_GAMES, getPS5Games, deduplicateGameList, getCanonicalTitleKey } from '../data/ps5-games-data.js';
import { findCuratedOfficialArtwork, applyCuratedArtworkOverrides, isUserCustomArtwork } from '../data/official-artwork-overrides.js';
import { ps5Audio } from '../audio/ps5-audio.js';

// Concurrency tracking set to prevent duplicate download jobs and protect against stale overwrites
const inProgressDownloads = new Set();

/**
 * Checks if an artwork download job is currently running for a specific game
 */
export function isArtworkDownloadInProgress(gameId) {
  return inProgressDownloads.has(gameId);
}

// Curated official high-resolution fallback assets for top titles
export const KNOWN_OFFICIAL_CATALOG = {
  'minecraft': {
    title: 'Minecraft',
    tile: '/assets/games/minecraft/tile.png',
    hero: '/assets/games/minecraft/hero.jpg',
    logo: '/assets/games/minecraft/logo.png',
    source: 'Xbox / Mojang Official Web'
  },
  'fortnite': {
    title: 'Fortnite',
    tile: '/assets/games/fortnite/tile.jpg',
    hero: '/assets/games/fortnite/hero.jpg',
    logo: '/assets/games/fortnite/logo.png',
    source: 'Epic Games Official Web'
  },
  'alan wake 2': {
    title: 'Alan Wake 2',
    tile: '/assets/games/alanwake2/tile.jpg',
    hero: '/assets/games/alanwake2/hero.jpg',
    logo: '/assets/games/alanwake2/logo.png',
    source: 'Epic Games / Remedy Official Web'
  },
  'valorant': {
    title: 'VALORANT',
    tile: '/assets/games/valorant/ps5_master.png',
    hero: '/assets/games/valorant/ps5_gamehub_cover.png',
    logo: '/assets/games/valorant/ps5_logo.png',
    source: 'Riot Games Official Web'
  },
  'rocket league': {
    title: 'Rocket League',
    tile: '/assets/games/rocketleague/tile.png',
    hero: '/assets/games/rocketleague/hero.jpg',
    logo: '/assets/games/rocketleague/logo.png',
    source: 'Epic Games / Psyonix Official Web'
  },
  'fall guys': {
    title: 'Fall Guys',
    tile: '/assets/games/fallguys/tile.png',
    hero: '/assets/games/fallguys/hero.jpg',
    logo: '/assets/games/fallguys/logo.png',
    source: 'Epic Games Official Web'
  },
  'ghost of tsushima': {
    title: 'Ghost of Tsushima DIRECTOR\'S CUT',
    tile: '/assets/games/got/tile.jpg',
    hero: '/assets/games/got/hero_clean.jpg',
    logo: '/assets/games/got/logo.png',
    source: 'PlayStation Studios Official Web'
  },
  'forza horizon 5': {
    title: 'Forza Horizon 5',
    tile: '/assets/games/forzahorizon5/tile.jpg',
    hero: '/assets/games/forzahorizon5/hero.jpg',
    logo: '/assets/games/forzahorizon5/logo.png',
    source: 'Xbox Game Studios Official Web'
  },
  'halo infinite': {
    title: 'Halo Infinite',
    tile: '/assets/games/haloinfinite/tile.jpg',
    hero: '/assets/games/haloinfinite/hero.jpg',
    logo: '/assets/games/haloinfinite/logo.png',
    source: 'Xbox Game Studios Official Web'
  },
  'starfield': {
    title: 'Starfield',
    tile: '/assets/games/starfield/tile.jpg',
    hero: '/assets/games/starfield/hero.jpg',
    logo: '/assets/games/starfield/logo.png',
    source: 'Bethesda / Xbox Official Web'
  },
  'sea of thieves': {
    title: 'Sea of Thieves',
    tile: '/assets/games/seaofthieves/tile.jpg',
    hero: '/assets/games/seaofthieves/hero.jpg',
    logo: '/assets/games/seaofthieves/logo.png',
    source: 'Xbox / Rare Official Web'
  },
  'grand theft auto v': {
    title: 'Grand Theft Auto V',
    tile: '/assets/games/gtav/tile.jpg',
    hero: '/assets/games/gtav/hero.jpg',
    logo: '/assets/games/gtav/logo.png',
    source: 'Rockstar Games Official Web'
  },
  'wuthering waves': {
    title: 'Wuthering Waves',
    tile: '/assets/games/wutheringwaves/tile.jpg',
    hero: '/assets/games/wutheringwaves/hero.jpg',
    logo: '/assets/games/wutheringwaves/logo.png',
    source: 'Kuro Games / Steam Store Official Art'
  },
  'god of war ragnarok': {
    title: 'God of War Ragnarök',
    tile: '/assets/games/gowragnarok/tile.webp',
    hero: '/assets/games/gowragnarok/hero.webp',
    logo: '/assets/games/gowragnarok/logo.png',
    source: 'PlayStation Studios Official Web'
  },
  'god of war': {
    title: 'God of War',
    tile: '/assets/games/gow/tile.webp',
    hero: '/assets/games/gow/hero.webp',
    logo: '/assets/games/gow/logo.png',
    source: 'PlayStation Studios Official Web'
  },
  'spider-man 2': {
    title: 'Marvel\'s Spider-Man 2',
    tile: '/assets/games/spiderman2/tile.webp',
    hero: '/assets/games/spiderman2/hero.webp',
    logo: '/assets/games/spiderman2/logo.png',
    source: 'PlayStation Studios / Insomniac Official Web'
  },
  'spider-man remastered': {
    title: 'Marvel\'s Spider-Man Remastered',
    tile: '/assets/games/spidermanremastered/tile.webp',
    hero: '/assets/games/spidermanremastered/hero.webp',
    logo: '/assets/games/spidermanremastered/logo.png',
    source: 'PlayStation Studios / Insomniac Official Web'
  },
  'miles morales': {
    title: 'Marvel\'s Spider-Man: Miles Morales',
    tile: '/assets/games/spidermanmilesmorales/tile.webp',
    hero: '/assets/games/spidermanmilesmorales/hero.webp',
    logo: '/assets/games/spidermanmilesmorales/logo.png',
    source: 'PlayStation Studios / Insomniac Official Web'
  },
  'the last of us': {
    title: 'The Last of Us Part I',
    tile: '/assets/games/tlou1/tile.webp',
    hero: '/assets/games/tlou1/hero.webp',
    logo: '/assets/games/tlou1/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'the last of us part ii': {
    title: 'The Last of Us Part II Remastered',
    tile: '/assets/games/tlou2/tile.webp',
    hero: '/assets/games/tlou2/hero.webp',
    logo: '/assets/games/tlou2/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'the last of us part 2': {
    title: 'The Last of Us Part II Remastered',
    tile: '/assets/games/tlou2/tile.webp',
    hero: '/assets/games/tlou2/hero.webp',
    logo: '/assets/games/tlou2/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'the last of us 2': {
    title: 'The Last of Us Part II Remastered',
    tile: '/assets/games/tlou2/tile.webp',
    hero: '/assets/games/tlou2/hero.webp',
    logo: '/assets/games/tlou2/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'last of us 2': {
    title: 'The Last of Us Part II Remastered',
    tile: '/assets/games/tlou2/tile.webp',
    hero: '/assets/games/tlou2/hero.webp',
    logo: '/assets/games/tlou2/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'tlou 2': {
    title: 'The Last of Us Part II Remastered',
    tile: '/assets/games/tlou2/tile.webp',
    hero: '/assets/games/tlou2/hero.webp',
    logo: '/assets/games/tlou2/logo.png',
    source: 'PlayStation Studios / Naughty Dog Official Web'
  },
  'counter-strike 2': {
    title: 'Counter-Strike 2',
    tile: '/assets/games/cs2/tile.webp',
    hero: '/assets/games/cs2/hero.webp',
    logo: '/assets/games/cs2/logo.png',
    source: 'Valve Official Web'
  },
  'black myth: wukong': {
    title: 'Black Myth: Wukong',
    tile: '/assets/games/wukong/tile.jpg',
    hero: '/assets/games/wukong/hero.jpg',
    logo: '/assets/games/wukong/logo.png',
    source: 'Game Science Official Web'
  },
  'resident evil 4': {
    title: 'Resident Evil 4',
    tile: '/assets/games/re4/tile.webp',
    hero: '/assets/games/re4/hero.webp',
    logo: '/assets/games/re4/logo.png',
    source: 'Capcom Official Web'
  },
  'sparking zero': {
    title: 'DRAGON BALL: Sparking! ZERO',
    tile: '/assets/games/sparkingzero/tile.webp',
    hero: '/assets/games/sparkingzero/hero.webp',
    logo: '/assets/games/sparkingzero/logo.png',
    source: 'Bandai Namco Official Web'
  },
  'dragon ball z kakarot': {
    title: 'DRAGON BALL Z: KAKAROT',
    tile: '/assets/games/dbzkakarot/tile.webp',
    hero: '/assets/games/dbzkakarot/hero.webp',
    logo: '/assets/games/dbzkakarot/logo.png',
    source: 'Bandai Namco Official Web'
  },
  'ride 5': {
    title: 'RIDE 5',
    tile: '/assets/games/ride5/tile.webp',
    hero: '/assets/games/ride5/hero.webp',
    logo: '/assets/games/ride5/logo.png',
    source: 'Milestone Official Web'
  },
  'asphalt legends': {
    title: 'Asphalt Legends Unite',
    tile: '/assets/games/asphaltlegends/tile.webp',
    hero: '/assets/games/asphaltlegends/hero.webp',
    logo: '/assets/games/asphaltlegends/logo.png',
    source: 'Gameloft Official Web'
  },
  'forza motorsport': {
    title: 'Forza Motorsport',
    tile: '/assets/games/forzamotorsport/tile.jpg',
    hero: '/assets/games/forzamotorsport/hero.jpg',
    logo: '/assets/games/forzamotorsport/logo.png',
    source: 'Xbox Game Studios Official Web'
  },
  'tekken 8': {
    title: 'TEKKEN 8',
    tile: '/assets/cache/games/pc_steam_1778820/tile.jpg',
    hero: '/assets/cache/games/pc_steam_1778820/hero.jpg',
    logo: '/assets/cache/games/pc_steam_1778820/logo.png',
    source: 'Bandai Namco / Steam Official Web'
  },
  'tekken 7': {
    title: 'TEKKEN 7',
    tile: '/assets/cache/games/pc_steam_389730/tile.jpg',
    hero: '/assets/cache/games/pc_steam_389730/hero.jpg',
    logo: '/assets/cache/games/pc_steam_389730/logo.png',
    source: 'Bandai Namco / Steam Official Web'
  },
  'where winds meet': {
    title: 'Where Winds Meet',
    tile: '/assets/cache/games/pc_steam_3564740/tile.jpg',
    hero: '/assets/cache/games/pc_steam_3564740/hero.jpg',
    logo: '/assets/cache/games/pc_steam_3564740/logo.png',
    source: 'Everstone Studio / NetEase'
  },
  'lego batman': {
    title: 'LEGO® Batman™ 3: Beyond Gotham',
    tile: '/assets/games/legobatman/tile.jpg',
    hero: '/assets/games/legobatman/hero.jpg',
    logo: '/assets/games/legobatman/logo.png',
    source: 'Warner Bros. Official Web'
  },
  'red dead redemption 2': {
    title: 'Red Dead Redemption 2',
    tile: '/assets/games/rdr2/tile.jpg',
    hero: '/assets/games/rdr2/hero.jpg',
    logo: '/assets/games/rdr2/logo.png',
    source: 'Rockstar Games Official Art'
  },
  'red dead redemption': {
    title: 'Red Dead Redemption',
    tile: '/assets/games/rdr1/tile.jpg',
    hero: '/assets/games/rdr1/hero.jpg',
    logo: '/assets/games/rdr1/logo.png',
    source: 'Rockstar Games Official Art'
  },
  'sekiro': {
    title: 'Sekiro™: Shadows Die Twice - GOTY Edition',
    tile: '/assets/cache/games/pc_steam_814380/tile.jpg',
    hero: '/assets/cache/games/pc_steam_814380/hero.jpg',
    logo: '/assets/cache/games/pc_steam_814380/logo.png',
    source: 'FromSoftware / Activision Official'
  },
  'dark souls remastered': {
    title: 'DARK SOULS™: REMASTERED',
    tile: '/assets/cache/games/pc_steam_570940/tile.jpg',
    hero: '/assets/cache/games/pc_steam_570940/hero.jpg',
    logo: '/assets/cache/games/pc_steam_570940/logo.png',
    source: 'FromSoftware / Bandai Namco Official'
  },
  'dark souls 3': {
    title: 'DARK SOULS™ III',
    tile: '/assets/cache/games/pc_steam_374320/tile.jpg',
    hero: '/assets/cache/games/pc_steam_374320/hero.jpg',
    logo: '/assets/cache/games/pc_steam_374320/logo.png',
    source: 'FromSoftware / Bandai Namco Official'
  },
  'dark souls 2': {
    title: 'DARK SOULS™ II: Scholar of the First Sin',
    tile: '/assets/cache/games/pc_steam_335300/tile.jpg',
    hero: '/assets/cache/games/pc_steam_335300/hero.jpg',
    logo: '/assets/cache/games/pc_steam_335300/logo.png',
    source: 'FromSoftware / Bandai Namco Official'
  },
  'resident evil 0': {
    title: 'Resident Evil 0',
    tile: '/assets/cache/games/pc_steam_339340/tile.jpg',
    hero: '/assets/cache/games/pc_steam_339340/hero.jpg',
    logo: '/assets/cache/games/pc_steam_339340/logo.png',
    source: 'Capcom Official'
  },
  'the crew motorfest': {
    title: 'The Crew Motorfest',
    tile: '/assets/cache/games/pc_steam_2698940/tile.jpg',
    hero: '/assets/cache/games/pc_steam_2698940/hero.jpg',
    logo: '/assets/cache/games/pc_steam_2698940/logo.png',
    source: 'Ubisoft Ivory Tower'
  },
  'wwe 2k24': {
    title: 'WWE 2K24',
    tile: '/assets/cache/games/pc_steam_2315690/tile.jpg',
    hero: '/assets/cache/games/pc_steam_2315690/hero.jpg',
    logo: '/assets/cache/games/pc_steam_2315690/logo.png',
    source: '2K Sports'
  },
  'roblox': {
    title: 'Roblox',
    tile: '/assets/games/roblox/tile.jpg',
    hero: '/assets/games/roblox/hero.jpg',
    logo: '/assets/games/roblox/logo.svg',
    source: 'Roblox Corporation / Microsoft Store Official Art'
  },
  'call of duty': {
    title: 'Call of Duty',
    tile: '/assets/games/callofduty/tile.jpg',
    hero: '/assets/games/callofduty/hero.jpg',
    logo: '/assets/games/callofduty/logo.png',
    source: 'Xbox / Activision Official Store Art'
  },
  'retro classics': {
    title: 'Retro Classics',
    tile: '/assets/games/retroclassics/tile.jpg',
    hero: '/assets/games/retroclassics/hero.jpg',
    logo: '/assets/games/retroclassics/logo.png',
    source: 'Xbox Store Official Titled Hero Art'
  },
  'plateup': {
    title: 'PlateUp!',
    tile: '/assets/games/plateup/tile.jpg',
    hero: '/assets/games/plateup/hero.jpg',
    logo: '/assets/games/plateup/logo.png',
    source: 'Steam Store Official Art'
  },
  'aniimo': {
    title: 'Aniimo',
    tile: '/assets/games/aniimo/tile.jpg',
    hero: '/assets/games/aniimo/hero.jpg',
    logo: '/assets/games/aniimo/logo.webp',
    source: 'Xbox Store Official Art'
  },
  'vampir': {
    title: 'VAMPIR',
    tile: '/assets/games/vampir/tile.jpg',
    hero: '/assets/games/vampir/hero.jpg',
    logo: '/assets/games/vampir/logo.png',
    source: 'Epic Games Official Store Art'
  },
  'my time at sandrock multiplayer': {
    title: 'My Time at Sandrock Multiplayer',
    tile: '/assets/games/sandrockmultiplayer/tile.jpg',
    hero: '/assets/games/sandrockmultiplayer/hero.jpg',
    logo: '/assets/games/sandrockmultiplayer/logo.png',
    source: 'Epic Games Official CDN'
  },
  'my time at sandrock': {
    title: 'My Time at Sandrock',
    tile: '/assets/games/sandrock/tile.jpg',
    hero: '/assets/games/sandrock/hero.jpg',
    logo: '/assets/games/sandrock/logo.png',
    source: 'Epic Games Official CDN'
  },
  'i have no mouth': {
    title: 'I Have No Mouth, and I Must Scream',
    tile: '/assets/games/ihavenomouth/tile.jpg',
    hero: '/assets/games/ihavenomouth/hero.jpg',
    logo: '/assets/games/ihavenomouth/logo.png',
    source: 'Epic Games Official CDN'
  },
  'river city girls 2': {
    title: 'River City Girls 2',
    tile: '/assets/games/rivercitygirls2/tile.jpg',
    hero: '/assets/games/rivercitygirls2/hero.jpg',
    logo: '/assets/games/rivercitygirls2/logo.png',
    source: 'Epic Games Official CDN'
  },
  'skull and bones': {
    title: 'Skull and Bones',
    tile: '/assets/games/skullandbones/tile.jpg',
    hero: '/assets/games/skullandbones/hero.jpg',
    logo: '/assets/games/skullandbones/logo.png',
    source: 'Epic Games Official CDN'
  },
  'resident evil requiem': {
    title: 'Resident Evil Requiem',
    tile: '/assets/games/rerequiem/tile.jpg',
    hero: '/assets/games/rerequiem/hero.jpg',
    logo: '/assets/games/rerequiem/logo.png',
    source: 'Capcom Official Share Art'
  }
};

/**
 * Normalizes raw folder, binary, or shortcut title into clean searchable game title
 */
export function normalizeGameTitle(rawTitle) {
  if (!rawTitle) return '';
  let clean = rawTitle.trim();

  // Strip file extensions
  clean = clean.replace(/\.(exe|lnk|url|app|bat)$/i, '');

  // Strip release tags & version numbers (e.g., v1.0, Build.1234, x64, CODEX)
  clean = clean.replace(/-(codex|rune|flt|skidrow|reloaded|cpt|fitgirl|dodi|plaza|goldberg|empress)\b/gi, '');
  clean = clean.replace(/\b(v\d+(\.\d+)*|build\.\d+|shipping|win64|win32|x64|x86|pc|rip|repack|multi\d*)\b/gi, '');
  clean = clean.replace(/\[.*?\]|\(.*?\)/g, ' ');

  // Replace underscores and dots with spaces
  clean = clean.replace(/[_\.]+/g, ' ');

  // Split CamelCase into words (e.g. SeaOfThieves -> Sea Of Thieves)
  clean = clean.replace(/([a-z])([A-Z])/g, '$1 $2');

  // Collapse whitespace
  clean = clean.replace(/\s+/g, ' ').trim();

  return clean;
}

async function getSteamStoreArtwork(appId) {
  const id = String(appId || '').trim();
  if (!/^\d+$/.test(id)) return null;
  try {
    let details = null;
    if (typeof window !== 'undefined' && window.electronAPI?.getSteamAppDetails) {
      details = await window.electronAPI.getSteamAppDetails(id);
    } else {
      const isBrowser = typeof window !== 'undefined' && window.location.protocol.startsWith('http');
      const endpoint = isBrowser
        ? `/api/steam/appdetails?appId=${encodeURIComponent(id)}`
        : `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(id)}&l=english&cc=US`;
      const response = await fetch(endpoint);
      if (response.ok) {
        const payload = await response.json();
        details = payload?.[id]?.success ? payload[id].data : payload;
      }
    }
    if (!details?.name) return null;
    const hero = details.background_raw || details.screenshots?.[0]?.path_full || details.background || '';
    const tile = details.header_image || details.capsule_image || '';
    if (!tile && !hero) return null;
    return {
      success: true,
      title: details.name,
      appId: id,
      tile,
      hero,
      logo: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/logo.png`,
      source: 'Steam Store official artwork'
    };
  } catch (error) {
    console.warn(`[Artwork Service] Steam Store artwork lookup failed for ${id}:`, error);
    return null;
  }
}

/**
 * Verifies that an image URL actually loads and decodes with valid non-zero dimensions
 * @param {string} sourceUrl - Image URL or data URL
 * @returns {Promise<boolean>}
 */
export function verifyImageLoads(sourceUrl) {
  return new Promise((resolve) => {
    if (!sourceUrl || typeof sourceUrl !== 'string') return resolve(false);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      resolve(Boolean(img.naturalWidth > 0 && img.naturalHeight > 0));
    };
    img.onerror = () => resolve(false);
    img.src = sourceUrl;
  });
}

/**
 * Searches real, official artwork for any game title from internet sources
 * (Steam Akamai CDN -> Steam Store Search -> Curated Fallbacks -> Public Web Key Art)
 * @param {string} title - Game title
 * @param {object} metadata - Optional additional game metadata (appId, publisher)
 */
export async function searchOfficialArtwork(title, metadata = {}) {
  const cleanTitle = normalizeGameTitle(title);
  if (!cleanTitle && !metadata.appId) return null;

  const lowerTitle = (cleanTitle || '').toLowerCase();
  let appId = metadata.appId;
  const isDesktop = typeof window !== 'undefined' && Boolean(window.electronAPI?.isDesktop);

  // 0. Explicit canonical match for franchise split titles (TLOU Part II vs Part I)
  const canonKey = getCanonicalTitleKey(cleanTitle);
  if (canonKey === 'thelastofuspart2' || metadata.appId === '2531310') {
    return {
      success: true,
      title: 'The Last of Us™ Part II Remastered',
      appId: metadata.appId ? String(metadata.appId) : '2531310',
      tile: '/assets/games/tlou2/tile.webp',
      hero: '/assets/games/tlou2/hero.webp',
      logo: '/assets/games/tlou2/logo.png',
      source: 'PlayStation Studios / Naughty Dog Official Web'
    };
  }
  if (canonKey === 'thelastofuspart1' || metadata.appId === '1888930') {
    return {
      success: true,
      title: 'The Last of Us™ Part I',
      appId: metadata.appId ? String(metadata.appId) : '1888930',
      tile: '/assets/games/tlou1/tile.webp',
      hero: '/assets/games/tlou1/hero.webp',
      logo: '/assets/games/tlou1/logo.png',
      source: 'PlayStation Studios / Naughty Dog Official Web'
    };
  }

  // 0b. Curated official artwork overrides (local verified official assets)
  const curatedMatch = findCuratedOfficialArtwork({ title: cleanTitle, appId: metadata.appId });
  if (curatedMatch?.assets) {
    return {
      success: true,
      title: curatedMatch.assets.title || cleanTitle,
      appId: appId ? String(appId) : undefined,
      tile: curatedMatch.assets.tile,
      hero: curatedMatch.assets.hero,
      logo: curatedMatch.assets.logo || '',
      source: curatedMatch.source || 'Curated Official Artwork'
    };
  }

  // 1. Check known curated official catalog first (verified on disk/cache; fall back to Steam CDN if cache not yet populated)
  // Sort by key length descending so more specific keys (e.g. 'the last of us part ii')
  // are matched before shorter overlapping keys (e.g. 'the last of us')
  const sortedCatalogEntries = Object.entries(KNOWN_OFFICIAL_CATALOG).sort((a, b) => b[0].length - a[0].length);
  for (const [key, item] of sortedCatalogEntries) {
    if (lowerTitle && (lowerTitle.includes(key) || key.includes(lowerTitle))) {
      const tileIsUncached = item.tile?.includes('/assets/cache/') && !(await verifyImageLoads(item.tile));
      if (tileIsUncached) {
        if (!appId) {
          const idMatch = item.tile.match(/pc_steam_(\d+)/);
          if (idMatch) appId = idMatch[1];
        }
        continue;
      }
      return {
        success: true,
        title: item.title,
        appId: appId ? String(appId) : undefined,
        tile: item.tile,
        hero: item.hero,
        logo: item.logo || '',
        source: item.source
      };
    }
  }

  // 2. Direct match for games with a known numeric Steam App ID (Official Steam Akamai CDN)
  // Non-Steam stores (Epic appName hex strings, Xbox ids, etc.) must never be treated as Steam IDs.
  if (appId && /^\d+$/.test(String(appId).trim())) {
    const steamAppId = String(appId).trim();
    const storeArtwork = await getSteamStoreArtwork(steamAppId);
    if (storeArtwork) return storeArtwork;
    return {
      success: true,
      title: cleanTitle || `App ${steamAppId}`,
      appId: steamAppId,
      tile: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/library_600x900_2x.jpg`,
      hero: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${steamAppId}/library_hero.jpg`,
      logo: getSteamLogoUrl(steamAppId),
      source: 'Steam Web / Akamai CDN (Official)'
    };
  }

  // 3. Query official Steam Store Web Search API to resolve Steam App ID for official 4K assets
  if (cleanTitle) {
    try {
      // Use the same-origin proxy in packaged app:// builds and Vite dev/browser HTTP
      // (direct store.steampowered.com requests from the Electron renderer are blocked by CORS).
      const canProxySteamSearch = typeof window !== 'undefined' && (
        window.location.protocol === 'app:' ||
        (window.location.protocol.startsWith('http') && window.location.host)
      );
      const steamApiUrl = canProxySteamSearch
        ? `/api/steam/search?term=${encodeURIComponent(cleanTitle)}`
        : `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleanTitle)}&l=english&cc=US`;
      const response = await fetch(steamApiUrl);
      if (response.ok) {
        const data = await response.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          // Require a strong title match so ambiguous titles (e.g. "VAMPIR") never grab a different game's assets
          const targetKey = normalizeTitleForLogoMatch(cleanTitle);
          const match = data.items
            .filter(it => it && it.id && it.type === 'app')
            .map(it => ({ item: it, score: titleMatchScore(targetKey, normalizeTitleForLogoMatch(it.name)) }))
            .filter(entry => entry.score >= 0.8)
            .sort((a, b) => b.score - a.score)[0]?.item;
          if (match && match.id) {
            appId = String(match.id);
            const storeArtwork = await getSteamStoreArtwork(appId);
            if (storeArtwork) {
              return { ...storeArtwork, title: match.name || storeArtwork.title };
            }
            return {
              success: true,
              title: match.name || cleanTitle,
              appId: String(appId),
              tile: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`,
              hero: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg`,
              logo: getSteamLogoUrl(appId),
              source: 'Steam Web / Akamai CDN (Official)'
            };
          }
        }
      }
    } catch (err) {
      console.warn('[Artwork Service] Steam store search query error:', err);
    }
  }

  // 4. Never substitute arbitrary/Wikipedia images: only verified official sources are accepted.
  return {
    success: false,
    title: cleanTitle,
    error: 'No official artwork found for this game title'
  };
}

/**
 * Loads an image from URL and crops/resizes it to exact PS5 dimensions using HTML5 Canvas
 * @param {string} sourceUrl - Image URL (HTTP, HTTPS, local, or data URL)
 * @param {number} targetWidth - Width in pixels (e.g. 1920 for hero, 600 for card)
 * @param {number} targetHeight - Height in pixels (e.g. 1080 for hero, 600 for card)
 * @param {string} focal - 'top' | 'center' | 'bottom' | 'left' | 'right'
 * @returns {Promise<string>} - High-quality Data URL (image/jpeg or image/png)
 */
export function cropAndResizeImage(sourceUrl, targetWidth, targetHeight, focal = 'center', zoomFactor = 1.0) {
  return new Promise((resolve, reject) => {
    if (!sourceUrl) {
      return reject(new Error('No image source provided'));
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          return resolve(sourceUrl);
        }

        // Enable highest quality bicubic interpolation
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        // Apply zoomFactor (safely bounded between 0.5 and 3.0)
        const safeZoom = Math.max(0.5, Math.min(3.0, Number(zoomFactor) || 1.0));
        const baseScale = Math.max(targetWidth / img.naturalWidth, targetHeight / img.naturalHeight);
        const scale = baseScale * safeZoom;
        const renderW = img.naturalWidth * scale;
        const renderH = img.naturalHeight * scale;

        // Calculate focal alignment multipliers
        let focalXMult = 0.5;
        let focalYMult = 0.5;

        if (typeof focal === 'string') {
          switch (focal.toLowerCase()) {
            case 'top':
              focalYMult = 0.12;
              break;
            case 'bottom':
              focalYMult = 0.88;
              break;
            case 'left':
              focalXMult = 0.12;
              break;
            case 'right':
              focalXMult = 0.88;
              break;
            case 'center':
            default:
              focalXMult = 0.5;
              focalYMult = 0.5;
              break;
          }
        }

        let renderX = (targetWidth - renderW) * focalXMult;
        let renderY = (targetHeight - renderH) * focalYMult;

        // If zoomed out below canvas bounds, create a blurred ambient backdrop so there are no empty borders
        if (renderW < targetWidth || renderH < targetHeight) {
          ctx.save();
          ctx.filter = 'blur(24px) brightness(0.35)';
          const bgScale = Math.max(targetWidth / img.naturalWidth, targetHeight / img.naturalHeight);
          const bgW = img.naturalWidth * bgScale;
          const bgH = img.naturalHeight * bgScale;
          ctx.drawImage(img, (targetWidth - bgW) / 2, (targetHeight - bgH) / 2, bgW, bgH);
          ctx.restore();
        }

        // Draw cropped, scaled and aligned image
        ctx.drawImage(img, renderX, renderY, renderW, renderH);

        // Check if output is transparent (PNG) or photographic (JPEG)
        const isPng = sourceUrl.toLowerCase().includes('.png') || targetWidth <= 400;
        const outFormat = isPng ? 'image/png' : 'image/jpeg';
        const outQuality = isPng ? undefined : 0.94;

        const dataUrl = canvas.toDataURL(outFormat, outQuality);
        resolve(dataUrl);
      } catch (err) {
        console.warn('[Artwork Service] Canvas crop fallback to source URL:', err);
        resolve(sourceUrl);
      }
    };

    img.onerror = (err) => {
      console.warn('[Artwork Service] Failed to load image for crop:', sourceUrl, err);
      reject(new Error(`Failed to load image for crop: ${sourceUrl}`));
    };

    img.src = sourceUrl;
  });
}

function loadImageElement(url) {
  return new Promise((resolve, reject) => {
    if (!url || typeof url !== 'string') return reject(new Error('No image URL'));
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => (img.naturalWidth > 0 && img.naturalHeight > 0 ? resolve(img) : reject(new Error('Empty image')));
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

/**
 * Builds a square PS5-style game card (600x600) from the wide background art and the
 * complete transparent title logo. Cropping a tall portrait cover to a square cuts off
 * the logo and the characters, so the card is composed instead.
 * @param {string} heroUrl - Wide background artwork
 * @param {string[]} logoUrls - Candidate transparent logo URLs (first valid one wins)
 * @param {number} size - Output card size in pixels
 * @returns {Promise<string|null>} - JPEG data URL, or null when the background cannot be drawn
 */
export async function composeSquareCardTile(heroUrl, logoUrls = [], size = 600) {
  if (!heroUrl || typeof heroUrl !== 'string') return null;
  try {
    const heroImg = await loadImageElement(heroUrl);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Find the complete official logo first (first valid candidate wins)
    let logoImg = null;
    for (const candidate of logoUrls) {
      if (!candidate || typeof candidate !== 'string' || isGeneratedWordmarkLogo(candidate)) continue;
      try {
        logoImg = await loadImageElement(candidate);
        if (logoImg) break;
      } catch (e) {}
    }

    // Some games (mostly Epic-only titles) have no transparent logo file: the title
    // mark is painted into the key art itself. A square crop would cut that mark, so
    // keep the whole background visible on a blurred, darkened fill of the same art.
    if (!logoImg) {
      try {
        ctx.save();
        ctx.filter = 'blur(26px)';
        const bleed = 1.18;
        const bScale = Math.max(size / heroImg.naturalWidth, size / heroImg.naturalHeight) * bleed;
        const bW = heroImg.naturalWidth * bScale;
        const bH = heroImg.naturalHeight * bScale;
        ctx.drawImage(heroImg, (size - bW) / 2, (size - bH) / 2, bW, bH);
      } catch (e) {}
      ctx.restore();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(0, 0, size, size);
      const fit = Math.min(size / heroImg.naturalWidth, size / heroImg.naturalHeight);
      const fW = heroImg.naturalWidth * fit;
      const fH = heroImg.naturalHeight * fit;
      ctx.drawImage(heroImg, (size - fW) / 2, (size - fH) / 2, fW, fH);
      return canvas.toDataURL('image/jpeg', 0.92);
    }

    // Full-bleed square crop from the wide background (keeps the main subject centered)
    const scale = Math.max(size / heroImg.naturalWidth, size / heroImg.naturalHeight);
    const drawW = heroImg.naturalWidth * scale;
    const drawH = heroImg.naturalHeight * scale;
    ctx.drawImage(heroImg, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);

    // Soft bottom shade so the logo stays readable on bright art
    const shade = ctx.createLinearGradient(0, size * 0.5, 0, size);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, size * 0.5, size, size * 0.5);

    // Soft side shade so leftover art marks at the cut edges stay subtle
    const leftShade = ctx.createLinearGradient(0, 0, size * 0.16, 0);
    leftShade.addColorStop(0, 'rgba(0,0,0,0.5)');
    leftShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = leftShade;
    ctx.fillRect(0, 0, size * 0.16, size);
    const rightShade = ctx.createLinearGradient(size, 0, size * 0.84, 0);
    rightShade.addColorStop(0, 'rgba(0,0,0,0.5)');
    rightShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rightShade;
    ctx.fillRect(size * 0.84, 0, size * 0.16, size);

    // Draw the complete official logo, fitted inside the card
    const maxW = size * 0.74;
    const maxH = size * 0.3;
    const lScale = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight);
    const lw = logoImg.naturalWidth * lScale;
    const lh = logoImg.naturalHeight * lScale;
    const lx = (size - lw) / 2;
    const ly = size - size * 0.085 - lh;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 4;
    ctx.drawImage(logoImg, lx, ly, lw, lh);
    ctx.restore();

    return canvas.toDataURL('image/jpeg', 0.92);
  } catch (e) {
    return null;
  }
}

/**
 * Saves and attaches downloaded / cropped artwork directly to a game
 * Persists to disk cache, localStorage, and triggers live UI refresh
 */
export async function applyArtworkToGame(gameId, artwork) {
  if (!gameId || !artwork) return false;

  const { tile, hero, logo, title, heroBgPos, heroBgSize, heroBgZoom, heroBgOrigin, source } = artwork;
  const hasLogoValue = Object.prototype.hasOwnProperty.call(artwork, 'logo');
  const timestamp = Date.now();

  // 1. Save to local disk cache via Electron IPC if running in desktop app
  let diskCached = {};
  if (typeof window !== 'undefined' && window.electronAPI?.cacheArtwork) {
    try {
      const res = await window.electronAPI.cacheArtwork({
        gameId,
        tileDataUrl: tile,
        heroDataUrl: hero,
        logoDataUrl: logo
      });
      if (res?.success && res.saved) {
        diskCached = res.saved;
      }
    } catch (e) {
      console.warn('[Artwork Service] Electron disk cache error:', e);
    }
  }

  // 2. Fallback to Vite dev API if in browser dev mode
  if (!diskCached.tileIcon && typeof window !== 'undefined' && window.location.protocol !== 'file:') {
    try {
      const res = await fetch('/api/pc/cache-artwork', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId,
          tileDataUrl: tile,
          heroDataUrl: hero,
          logoDataUrl: logo
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.saved) diskCached = data.saved;
      }
    } catch (e) {}
  }

  let finalTile = diskCached.tileIcon || tile;
  let finalHero = diskCached.heroBg || hero;
  let finalLogo = diskCached.logoImg || logo;

  // Append cache-busting timestamp to persistent asset URLs to invalidate Chromium image texture cache
  if (finalTile && typeof finalTile === 'string' && finalTile.includes('/assets/cache/') && !finalTile.includes('?')) {
    finalTile += `?t=${timestamp}`;
  }
  if (finalHero && typeof finalHero === 'string' && finalHero.includes('/assets/cache/') && !finalHero.includes('?')) {
    finalHero += `?t=${timestamp}`;
  }
  if (finalLogo && typeof finalLogo === 'string' && finalLogo.includes('/assets/cache/') && !finalLogo.includes('?')) {
    finalLogo += `?t=${timestamp}`;
  }

  // 3. Update active game in memory
  const allGames = typeof getPS5Games === 'function' ? getPS5Games() : PS5_GAMES;
  const inputNorm = getCanonicalTitleKey(title);
  const inputAppId = /^\d+$/.test(String(gameId)) ? String(gameId) : (typeof gameId === 'string' && gameId.startsWith('pc_steam_') ? gameId.replace('pc_steam_', '') : null);

  const matchGame = g => {
    if (!g) return false;
    if (g.id === gameId) return true;
    const gAppId = g.appId ? String(g.appId) : (g.launchUri?.match(/rungameid\/(\d+)/)?.[1]);
    if (inputAppId && gAppId && inputAppId === gAppId) return true;
    if (inputNorm && getCanonicalTitleKey(g.title) === inputNorm) return true;
    if (gameId === 'the-last-of-us-part-1' && (gAppId === '1888930' || g.id === 'pc_steam_1888930' || getCanonicalTitleKey(g.title) === 'thelastofuspart1')) return true;
    if (gameId === 'pc_steam_1888930' && (g.id === 'the-last-of-us-part-1' || gAppId === '1888930' || getCanonicalTitleKey(g.title) === 'thelastofuspart1')) return true;
    if (gameId === 'the-last-of-us-part-2' && (gAppId === '2531310' || g.id === 'pc_steam_2531310' || getCanonicalTitleKey(g.title) === 'thelastofuspart2')) return true;
    if (gameId === 'pc_steam_2531310' && (g.id === 'the-last-of-us-part-2' || gAppId === '2531310' || getCanonicalTitleKey(g.title) === 'thelastofuspart2')) return true;
    return false;
  };

  const targetGame = allGames.find(matchGame);

  const existingListRaw = localStorage.getItem('ps5_synced_pc_games');
  let existingList = [];
  try { existingList = existingListRaw ? JSON.parse(existingListRaw) : []; } catch (e) {}
  const existingItem = existingList.find(matchGame);
  const safeLogo = hasLogoValue ? (finalLogo || '') : (finalLogo || targetGame?.logoImg || existingItem?.logoImg || '');

  if (targetGame) {
    if (finalTile) targetGame.tileIcon = finalTile;
    if (finalHero) targetGame.heroBg = finalHero;
    if (hasLogoValue || safeLogo) targetGame.logoImg = safeLogo;
    if (title && (!targetGame.title || /^Steam App \d+$/i.test(targetGame.title))) targetGame.title = title;
    if (heroBgPos) targetGame.heroBgPos = heroBgPos;
    if (heroBgSize) targetGame.heroBgSize = heroBgSize;
    if (heroBgZoom !== undefined) targetGame.heroBgZoom = heroBgZoom;
    if (heroBgOrigin) targetGame.heroBgOrigin = heroBgOrigin;
    targetGame.hasCustomArtwork = true;
    targetGame.customArtwork = true;
    targetGame.artworkAutoFetched = true;
    if (source) targetGame.artworkSource = source;
    targetGame.artworkTimestamp = timestamp;
  }

  // 4. Update localStorage persistence
  try {
    const list = existingList;
    const existingIdx = list.findIndex(matchGame);

    const canonicalId = targetGame?.id || (inputAppId ? `pc_steam_${inputAppId}` : gameId);
    const updatedObj = targetGame ? { ...targetGame } : {
      id: canonicalId,
      appId: inputAppId || (inputNorm === 'thelastofuspart1' ? '1888930' : undefined),
      title: title || 'Game',
      tileIcon: finalTile,
      heroBg: finalHero,
      logoImg: safeLogo,
      hasCustomArtwork: true,
      customArtwork: true,
      artworkAutoFetched: true,
      artworkSource: source || 'Automatic artwork discovery',
      artworkTimestamp: timestamp,
      heroBgPos: heroBgPos || 'center center',
      heroBgSize: heroBgSize || 'cover',
      heroBgZoom: heroBgZoom !== undefined ? heroBgZoom : 1.0,
      heroBgOrigin: heroBgOrigin || 'center center'
    };

    if (existingIdx >= 0) {
      list[existingIdx] = { ...list[existingIdx], ...updatedObj, id: canonicalId, hasCustomArtwork: true, customArtwork: true, artworkAutoFetched: true };
    } else {
      list.push({ ...updatedObj, id: canonicalId, hasCustomArtwork: true, customArtwork: true });
    }

    localStorage.setItem('ps5_synced_pc_games', JSON.stringify(deduplicateGameList(list)));
  } catch (e) {
    console.warn('[Artwork Service] LocalStorage save error:', e);
  }

  // 5. Notify system components for live UI update without reloading
  const resolvedGameId = targetGame?.id || gameId;
  window.dispatchEvent(new CustomEvent('ps5-game-artwork-updated', {
    detail: { gameId: resolvedGameId, title, tileIcon: finalTile, heroBg: finalHero, logoImg: safeLogo, heroBgPos, heroBgSize, heroBgZoom, heroBgOrigin }
  }));
  window.dispatchEvent(new CustomEvent('ps5-refresh-hero-display', { detail: { gameId: resolvedGameId } }));

  return true;
}

/**
 * Fully automatic background artwork discovery & downloading engine.
 * Triggered when user selects a game and clicks "Download Official Artwork from Site".
 * 
 * Requirements handled:
 * - No manual URL fields, no modal dialogs, no manual search controls
 * - User stays on the Games screen with zero interruption
 * - Searches official sources in background with concurrency protection
 * - Unobtrusive notifications for Finding -> Downloading -> Applying -> Updated
 * - Stale downloads from a previous game cannot overwrite a newly focused game
 * - Fallbacks tried; if all fail, existing artwork is 100% kept
 * 
 * @param {object} game - Currently selected game object
 * @returns {Promise<boolean>}
 */
export async function downloadOfficialArtworkInBackground(game, quiet = false) {
  if (!game || !game.id) return false;

  const targetGameId = game.id;
  const gameTitle = game.title || 'Selected Game';

  // 1. Prevent duplicate jobs if user clicks repeatedly
  if (inProgressDownloads.has(targetGameId)) {
    if (!quiet) {
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: 'Artwork Download In Progress',
          subtitle: `Artwork discovery is already running for "${gameTitle}".`
        }
      }));
    }
    return false;
  }

  inProgressDownloads.add(targetGameId);

  try {
    // 2. Status notification: Finding artwork...
    if (!quiet) {
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: '🔍 Finding Official Artwork...',
          subtitle: `Searching trusted official sources for "${gameTitle}".`
        }
      }));
    }

    // Extract numeric Steam App ID if present (never treat Epic/Xbox ids as Steam ids)
    let appId = /^\d+$/.test(String(game.appId || '').trim()) ? String(game.appId).trim() : '';
    if (!appId && typeof targetGameId === 'string' && targetGameId.startsWith('pc_steam_')) {
      const candidate = targetGameId.replace('pc_steam_', '');
      if (/^\d+$/.test(candidate)) appId = candidate;
    }

    // 3. Search multi-source providers (Curated -> Steam Store/Akamai CDN -> Web Key Art)
    const artResult = await searchOfficialArtwork(gameTitle, { appId, publisher: game.studio });

    if (!artResult || !artResult.success || (!artResult.hero && !artResult.tile)) {
      // 4. Failure: Keep existing artwork completely intact
      if (!quiet) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: '⚠️ Artwork Not Found',
            subtitle: "Couldn't find suitable artwork. Your current artwork has been kept."
          }
        }));
        try {
          ps5Audio.playBackCancel();
        } catch (e) {}
      }
      return false;
    }

    // 5. Status notification: Downloading artwork...
    if (!quiet) {
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: '📥 Downloading 4K Artwork...',
          subtitle: `Retrieving official background, game card & logo for "${gameTitle}".`
        }
      }));
    }

    // 6. Crop and resize to authentic PS5 dimensions (16:9 for hero, 1:1 or 2:3 for tile)
    // Only accept verified official sources (local curated paths or trusted official hosts).
    const officialHero = validateArtworkUrl(artResult.hero, 'hero').valid ? artResult.hero : '';
    const officialTile = validateArtworkUrl(artResult.tile, 'tile').valid ? artResult.tile : '';
    const officialLogo = validateArtworkUrl(artResult.logo, 'logo').valid ? artResult.logo : '';
    let processedHero = officialHero;
    let processedTile = officialTile;
    let processedLogo = officialLogo || '';

    if (officialHero && (officialHero.startsWith('http://') || officialHero.startsWith('https://'))) {
      try {
        processedHero = await cropAndResizeImage(officialHero, 1920, 1080, 'center');
      } catch (e) {
        console.warn('[Artwork Service] Hero crop fallback to source URL:', e);
      }
    }

    // Downloadable card art is often a tall portrait cover. A square crop of it cuts off the
    // logo and characters, so compose the card from the wide background plus the full logo.
    const tileNeedsCompose = !officialTile || /^https?:\/\//i.test(officialTile) || officialTile.includes('/assets/cache/');
    let composedCard = null;
    if (tileNeedsCompose) {
      composedCard = await composeSquareCardTile(processedHero || game.heroBg, [processedLogo, game.logoImg]);
    }
    if (composedCard) {
      processedTile = composedCard;
    } else if (officialTile && (officialTile.startsWith('http://') || officialTile.startsWith('https://'))) {
      try {
        processedTile = await cropAndResizeImage(officialTile, 600, 600, 'center');
      } catch (e) {
        console.warn('[Artwork Service] Tile crop fallback to source URL:', e);
      }
    }

    // Image decoding validation: Ensure each processed image is real and decodable
    const heroValid = processedHero ? await verifyImageLoads(processedHero) : false;
    const tileValid = processedTile ? await verifyImageLoads(processedTile) : false;
    const logoValid = processedLogo ? await verifyImageLoads(processedLogo) : false;
    const currentHeroValid = !heroValid && game.heroBg && game.heroBg !== processedHero
      ? await verifyImageLoads(game.heroBg) : false;
    const currentTileValid = !tileValid && game.tileIcon && game.tileIcon !== processedTile
      ? await verifyImageLoads(game.tileIcon) : false;
    const currentLogoValid = !logoValid && game.logoImg && game.logoImg !== processedLogo
      ? await verifyImageLoads(game.logoImg) : false;

    // Strict validation: if neither hero nor tile could be loaded, do not modify the game
    if (!heroValid && !tileValid && !logoValid) {
      throw new Error('Downloaded artwork failed decoding verification: no valid images could be loaded.');
    }

    // Only apply valid images; fallback to current game artwork for any asset that failed
    const heroToApply = heroValid ? processedHero : (currentHeroValid ? game.heroBg : '');
    const tileToApply = tileValid ? processedTile : (currentTileValid ? game.tileIcon : '');
    const logoToApply = logoValid ? processedLogo : (currentLogoValid ? game.logoImg : '');

    // 7. Status notification: Applying artwork...
    if (!quiet) {
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: '🎨 Applying Artwork...',
          subtitle: `Saving 4K assets and updating PlayStation 5 dashboard.`
        }
      }));
    }

    // 8. Save to persistent storage and live update target game
    const applied = await applyArtworkToGame(targetGameId, {
      tile: tileToApply,
      hero: heroToApply,
      logo: logoToApply,
      title: artResult.title || gameTitle,
      source: artResult.source
    });

    if (applied) {
      // 9. Status notification: Artwork updated
      if (!quiet) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: '✅ Official Artwork Updated',
            subtitle: `New 4K background and game card applied to "${gameTitle}".`
          }
        }));
        try {
          ps5Audio.playSelectChime();
        } catch (e) {}
      }
      return true;
    } else {
      if (!quiet) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: '⚠️ Artwork Save Failed',
            subtitle: "Couldn't save downloaded artwork. Your current artwork has been kept."
          }
        }));
      }
      return false;
    }
  } catch (error) {
    console.error(`[Artwork Service] Error during background artwork download for ${gameTitle}:`, error);
    if (!quiet) {
      window.dispatchEvent(new CustomEvent('ps5-show-notification', {
        detail: {
          title: '⚠️ Artwork Not Found',
          subtitle: "Couldn't find suitable artwork. Your current artwork has been kept."
        }
      }));
      try {
        ps5Audio.playBackCancel();
      } catch (e) {}
    }
    return false;
  } finally {
    inProgressDownloads.delete(targetGameId);
  }
}

const verifiedArtworkCache = new Map();
const CARD_REPAIR_STORE_KEY = 'ps5_composed_square_cards_v2';

function readCardRepairMap() {
  try { return JSON.parse(localStorage.getItem(CARD_REPAIR_STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function writeCardRepairMap(map) {
  try { localStorage.setItem(CARD_REPAIR_STORE_KEY, JSON.stringify(map)); } catch (e) {}
}

/**
 * One-time repair for game cards that were cut from tall portrait covers, or
 * cropped so a title logo painted into the background was cut off.
 * Rebuilds each cached card from the game's own background and full logo
 * (logo-less games get the complete background on a blurred square fill).
 */
async function upgradeCroppedGameCards(gamesList = []) {
  if (!Array.isArray(gamesList) || typeof window === 'undefined' || typeof document === 'undefined') return;
  const repairMap = readCardRepairMap();
  const targets = gamesList.filter(g => {
    if (!g || !g.id || g.isStore || g.isExplore || g.isLibrary || g.isMedia) return false;
    if (isUserCustomArtwork(g)) return false;
    // Curated official artwork is already verified local art; never overwrite it
    if (findCuratedOfficialArtwork(g)) return false;
    if (!g.heroBg || !g.tileIcon) return false;
    if (repairMap[g.id]) return false;
    return /^(https?:\/\/|\/assets\/cache\/|\/api\/pc\/asset)/i.test(String(g.tileIcon));
  });
  if (targets.length === 0) return;

  const queue = [...targets];
  const workers = Array(Math.min(3, queue.length)).fill(0).map(async () => {
    while (queue.length > 0) {
      const game = queue.shift();
      if (!game) continue;
      const composed = await composeSquareCardTile(game.heroBg, [game.logoImg, getSteamLogoUrl(getSteamAppIdFromGame(game))]);
      if (!composed) continue;
      let newTileUrl = '';
      try {
        if (window.electronAPI?.cacheArtwork) {
          const res = await window.electronAPI.cacheArtwork({ gameId: game.id, tileDataUrl: composed });
          newTileUrl = res?.success && res.saved?.tileIcon ? res.saved.tileIcon : '';
        }
        if (!newTileUrl && window.location.protocol !== 'file:') {
          const res = await fetch('/api/pc/cache-artwork', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ gameId: game.id, tileDataUrl: composed })
          });
          if (res.ok) {
            const data = await res.json();
            newTileUrl = data?.saved?.tileIcon || '';
          }
        }
      } catch (e) {}
      if (!newTileUrl) continue;
      if (!newTileUrl.includes('?')) newTileUrl += `?t=${Date.now()}`;

      // Do not overwrite artwork that was switched (for example to curated art) while composing
      const currentGames = typeof getPS5Games === 'function' ? getPS5Games() : PS5_GAMES;
      const currentLive = currentGames.find(g => g && g.id === game.id);
      if (currentLive && currentLive.tileIcon && String(currentLive.tileIcon) !== String(game.tileIcon)) continue;
      try {
        const rawNow = localStorage.getItem('ps5_synced_pc_games');
        if (rawNow) {
          const listNow = JSON.parse(rawNow);
          const matchNow = listNow.find(x => x && x.id === game.id);
          if (matchNow && matchNow.tileIcon && String(matchNow.tileIcon) !== String(game.tileIcon)) continue;
        }
      } catch (e) {}

      repairMap[game.id] = Date.now();
      writeCardRepairMap(repairMap);

      const allGames = typeof getPS5Games === 'function' ? getPS5Games() : PS5_GAMES;
      const live = allGames.find(g => g && g.id === game.id);
      if (live) live.tileIcon = newTileUrl;
      try {
        const raw = localStorage.getItem('ps5_synced_pc_games');
        if (raw) {
          const list = JSON.parse(raw);
          const match = list.find(g => g && g.id === game.id);
          if (match) {
            match.tileIcon = newTileUrl;
            localStorage.setItem('ps5_synced_pc_games', JSON.stringify(deduplicateGameList(list)));
          }
        }
      } catch (e) {}
      window.dispatchEvent(new CustomEvent('ps5-game-artwork-updated', { detail: { gameId: game.id, tileIcon: newTileUrl } }));
    }
  });
  await Promise.all(workers);
}

/**
 * Automatically searches and downloads missing artwork for all scanned games in the background
 */
export async function autoDownloadMissingGameArtworks(gamesList, quiet = true) {
  if (!Array.isArray(gamesList)) return;

  // Repair cards that were cut from tall portrait covers (old cached cards).
  upgradeCroppedGameCards(gamesList).catch(e => console.warn('[Artwork Service] Card repair warning:', e));

  const candidates = gamesList.filter(g => {
    if (!g || !g.id || g.isStore || g.isExplore || g.isLibrary) return false;
    // Preserve user-selected artwork. Automatically fetched records may be retried
    // when any of their card, background, or logo files is still unavailable.
    if (isUserCustomArtwork(g)) return false;
    const sig = `${g.tileIcon || ''}|${g.heroBg || ''}|${g.logoImg || ''}`;
    if (verifiedArtworkCache.get(g.id) === sig) return false;
    return true;
  });

  if (candidates.length === 0) return;

  // Repair curated library titles with verified local official artwork first.
  applyCuratedArtworkOverrides(candidates);

  const needsArt = [];
  const needsLogoOnly = [];
  const checkQueue = [...candidates];
  const checkWorkers = Array(Math.min(8, checkQueue.length)).fill(0).map(async () => {
    while (checkQueue.length) {
      const game = checkQueue.shift();
      const fields = [['tile', game.tileIcon], ['hero', game.heroBg], ['logo', game.logoImg]];
      const missing = await Promise.all(fields.map(async ([kind, source]) => {
        if (!source) return true;
        if (!validateArtworkUrl(source, kind).valid) return true;
        const dims = await verifyArtworkDimensions(source, kind);
        if (!dims.valid) return true;
        return false;
      }));
      if (missing[0] || missing[1]) {
        needsArt.push(game);
      } else if (missing[2]) {
        // Tile and hero are already valid; only the logo is missing. Fill it without
        // replacing existing official key art.
        needsLogoOnly.push(game);
      } else {
        verifiedArtworkCache.set(game.id, `${game.tileIcon || ''}|${game.heroBg || ''}|${game.logoImg || ''}`);
      }
    }
  });
  await Promise.all(checkWorkers);

  if (needsLogoOnly.length > 0) {
    await ensureGameLogos(needsLogoOnly).catch(e => console.warn('[Artwork Service] Logo backfill warning:', e));
  }

  if (needsArt.length === 0) return;

  // Process in parallel worker pool of 4 concurrent jobs for instant responsiveness
  const queue = [...needsArt];
  const workers = Array(4).fill(0).map(async () => {
    while (queue.length > 0) {
      const game = queue.shift();
      if (game) {
        try {
          await downloadOfficialArtworkInBackground(game, quiet);
        } catch (e) {
          console.warn(`[Artwork Service] Auto-download failed for ${game.title}:`, e);
        }
      }
    }
  });
  await Promise.all(workers);
  // Guarantee every newly-enriched game ends up with a logo (official or wordmark fallback)
  await ensureGameLogos(needsArt).catch(() => {});
}

/* --------------------------------------------------------------------------
   Universal Game Logo Engine
   - Finds an official transparent title logo (Steam CDN via appId or title lookup)
   - Falls back to a crisp vector wordmark so no game ever falls back to plain text
   -------------------------------------------------------------------------- */

const WORDMARK_LOGO_CACHE = new Map();
const logoLookupInFlight = new Set();

export function buildFallbackWordmarkLogo(title) {
  const rawTitle = String(title || 'GAME').replace(/\s+/g, ' ').trim() || 'GAME';
  const label = rawTitle.toUpperCase();
  if (WORDMARK_LOGO_CACHE.has(label)) return WORDMARK_LOGO_CACHE.get(label);

  const escaped = label
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

  const letterSpacing = 6;
  const maxWidth = 1900;
  const estimateWidth = (fs) => Math.ceil(label.length * fs * 0.72 + Math.max(0, label.length - 1) * letterSpacing + 96);
  let fontSize = 132;
  if (estimateWidth(fontSize) > maxWidth) {
    const usable = maxWidth - 96 - Math.max(0, label.length - 1) * letterSpacing;
    fontSize = Math.max(48, Math.floor(usable / Math.max(1, label.length * 0.72)));
  }
  const width = Math.max(420, estimateWidth(fontSize));
  const height = Math.round(fontSize * 1.65);
  const x = 48;
  const baselineY = Math.round(height / 2 + fontSize * 0.36);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="${x}" y="${baselineY}" fill="#ffffff" font-family="'Segoe UI', 'Inter', 'Arial Black', Arial, sans-serif" font-size="${fontSize}" font-weight="800" letter-spacing="${letterSpacing}" text-rendering="geometricPrecision">${escaped}</text></svg>`;
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  WORDMARK_LOGO_CACHE.set(label, dataUrl);
  return dataUrl;
}

export function isGeneratedWordmarkLogo(url) {
  return typeof url === 'string' && url.startsWith('data:image/svg+xml');
}

export function getSteamAppIdFromGame(game) {
  if (!game) return '';
  const candidates = [
    game.appId,
    typeof game.id === 'string' && game.id.startsWith('pc_steam_') ? game.id.slice('pc_steam_'.length) : '',
    typeof game.launchUri === 'string' ? game.launchUri.match(/rungameid\/(\d+)/)?.[1] : ''
  ];
  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (/^\d+$/.test(value)) return value;
  }
  return '';
}

function normalizeTitleForLogoMatch(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[®™©]/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleMatchScore(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return 0.9 * ratio;
  }
  const bigrams = (value) => {
    const map = new Map();
    for (let i = 0; i < value.length - 1; i += 1) {
      const gram = value.slice(i, i + 2);
      map.set(gram, (map.get(gram) || 0) + 1);
    }
    return map;
  };
  const aGrams = bigrams(a);
  const bGrams = bigrams(b);
  let overlap = 0;
  for (const [gram, count] of aGrams) {
    overlap += Math.min(count, bGrams.get(gram) || 0);
  }
  const total = Math.max(0, a.length - 1) + Math.max(0, b.length - 1);
  return total > 0 ? (2 * overlap) / total : 0;
}

async function searchSteamLogoByTitle(title) {
  const cleanTitle = normalizeGameTitle(title);
  if (!cleanTitle) return '';
  try {
    const canProxySteamSearch = typeof window !== 'undefined' && (
      window.location.protocol === 'app:' ||
      (window.location.protocol.startsWith('http') && window.location.host)
    );
    const steamApiUrl = canProxySteamSearch
      ? `/api/steam/search?term=${encodeURIComponent(cleanTitle)}`
      : `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleanTitle)}&l=english&cc=US`;
    const response = await fetch(steamApiUrl);
    if (!response.ok) return '';
    const data = await response.json();
    const items = Array.isArray(data?.items) ? data.items.filter(it => it && it.type === 'app' && it.id) : [];
    if (!items.length) return '';
    const target = normalizeTitleForLogoMatch(cleanTitle);
    const ranked = items
      .map(it => ({ id: String(it.id), score: titleMatchScore(target, normalizeTitleForLogoMatch(it.name)) }))
      .filter(entry => entry.score >= 0.8)
      .sort((a, b) => b.score - a.score);
    for (const candidate of ranked.slice(0, 3)) {
      const logoUrl = getSteamLogoUrl(candidate.id);
      if (logoUrl && await isUsableLogoUrl(logoUrl)) return logoUrl;
    }
  } catch (err) {
    console.warn('[Artwork Service] Steam logo lookup failed for', title, err);
  }
  return '';
}

/* --------------------------------------------------------------------------
   Official Artwork Validator
   - Rejects generated SVG wordmarks, non-allowlisted SVGs, inline data URLs,
     placeholder endpoints, fabricated Steam cache paths, stock placeholders,
     and non-official remote hosts.
   - Validates official game logos / cards / heroes and optional image dimensions
     so square store icons and low-resolution placeholder cards never pass.
   -------------------------------------------------------------------------- */

export const OFFICIAL_ARTWORK_HOSTS = [
  'shared.akamai.steamstatic.com',
  'steamcdn-a.akamaihd.net',
  'store-images.s-microsoft.com',
  'cdn1.epicgames.com',
  'cdn2.unrealengine.com',
  'static.epicgames.com',
  'image.api.playstation.com'
];

// Genuinely official vector wordmarks that are explicitly verified.
export const OFFICIAL_SVG_LOGO_ALLOWLIST = new Set([
  '/assets/games/roblox/logo.svg'
]);

// Explicit exceptions for genuine official logos that are compact/vertical.
export const OFFICIAL_LOGO_EXCEPTIONS = {
  '/assets/cache/games/pc_steam_221040/logo.png': {
    allowCompact: true,
    reason: 'Official tall Steam transparent logo for Resident Evil 6'
  }
};

const PLACEHOLDER_ARTWORK_RE = /unsplash|photo-1550745165|via\.placeholder|placehold\.|dummyimage/i;

function normalizeArtworkAssetPath(url) {
  let clean = String(url || '').trim();
  if (clean.startsWith('.')) clean = clean.slice(1);
  clean = clean.split('#')[0].split('?')[0];
  return clean;
}

export function isOfficialArtworkHost(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return OFFICIAL_ARTWORK_HOSTS.some(allowed => host === allowed || host.endsWith('.' + allowed));
  } catch (err) {
    return false;
  }
}

export function validateArtworkUrl(url, kind = 'tile', meta = {}) {
  const issues = [];
  if (!url || typeof url !== 'string') {
    return { valid: false, kind, url: '', issues: ['missing-url'] };
  }
  const trimmed = url.trim();
  const clean = normalizeArtworkAssetPath(trimmed);

  if (isGeneratedWordmarkLogo(trimmed)) issues.push('generated-svg-wordmark');
  else if (trimmed.startsWith('data:')) issues.push('inline-data-url');
  if (/\/api\/pc\/asset/i.test(trimmed)) issues.push('placeholder-api-endpoint');
  if (BOGUS_STEAM_CACHE_PATH_RE.test(trimmed)) issues.push('bogus-steam-cache-path');
  if (PLACEHOLDER_ARTWORK_RE.test(trimmed)) issues.push('stock-placeholder-image');

  if (clean.toLowerCase().endsWith('.svg')) {
    if (!(kind === 'logo' && OFFICIAL_SVG_LOGO_ALLOWLIST.has(clean))) {
      issues.push('non-allowlisted-svg');
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    if (!isOfficialArtworkHost(trimmed)) issues.push('non-official-host');
  } else if (!trimmed.startsWith('data:') && !clean.startsWith('/assets/')) {
    issues.push('not-official-local-asset');
  }

  const width = Number(meta?.width || meta?.w || 0);
  const height = Number(meta?.height || meta?.h || 0);
  if (width > 0 && height > 0) {
    const aspect = width / height;
    if (kind === 'logo') {
      const exception = OFFICIAL_LOGO_EXCEPTIONS[clean] || {};
      const minWidth = exception.minWidth ?? 280;
      // Official ultra-wide Steam wordmarks can be ~58px tall (e.g. Dark Souls III 579x58).
      const minHeight = exception.minHeight ?? 48;
      if (width < minWidth || height < minHeight) issues.push(`logo-too-small(${width}x${height})`);
      if (Math.abs(aspect - 1) < 0.1) issues.push('square-icon-logo');
      if (!exception.allowCompact && aspect < 1.3) issues.push(`logo-not-horizontal(${width}x${height})`);
    } else if (kind === 'tile') {
      if (width < 500 || height < 500) issues.push(`card-too-small(${width}x${height})`);
      // PS5 home cards are square. Non-square card art gets cropped or cuts off the logo.
      if (aspect < 0.4 || aspect > 2.2) issues.push(`card-bad-aspect(${width}x${height})`);
      else if (Math.abs(aspect - 1) > 0.08) issues.push(`card-not-square(${width}x${height})`);
    } else if (kind === 'hero') {
      if (width < 1200 || height < 500) issues.push(`hero-too-small(${width}x${height})`);
      if (aspect < 1.2) issues.push(`hero-not-widescreen(${width}x${height})`);
      if (aspect > 2.2) issues.push(`hero-ultrawide-banner(${width}x${height})`);
    }
  }

  return {
    valid: issues.length === 0,
    kind,
    url: trimmed,
    width: width || undefined,
    height: height || undefined,
    issues
  };
}

export function isOfficialGameLogo(logo, meta = {}) {
  return validateArtworkUrl(logo, 'logo', meta).valid;
}

export function isOfficialGameCard(card, meta = {}) {
  return validateArtworkUrl(card, 'tile', meta).valid;
}

export function isOfficialHeroArtwork(hero, meta = {}) {
  return validateArtworkUrl(hero, 'hero', meta).valid;
}

export function validateGameArtwork(game, meta = {}) {
  if (!game || typeof game !== 'object') {
    return { valid: false, gameId: '', title: '', customArtwork: false, issues: [{ field: 'game', kind: 'game', url: '', issues: ['missing-game'] }] };
  }
  if (isUserCustomArtwork(game)) {
    return { valid: true, gameId: game.id || '', title: game.title || '', customArtwork: true, issues: [] };
  }
  const issues = [];
  for (const [field, kind] of [['logoImg', 'logo'], ['tileIcon', 'tile'], ['heroBg', 'hero']]) {
    const kindMeta = meta?.[kind] || meta?.[field] || {};
    const result = validateArtworkUrl(game[field], kind, kindMeta);
    if (!result.valid) {
      issues.push({ field, kind, url: game[field] || '', issues: result.issues });
    }
  }
  return {
    valid: issues.length === 0,
    gameId: game.id || '',
    title: game.title || '',
    customArtwork: false,
    issues
  };
}

function loadImageDimensions(url) {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || !url || typeof url !== 'string') return resolve(null);
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 0, height: img.naturalHeight || 0 });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function verifyArtworkDimensions(url, kind) {
  if (!validateArtworkUrl(url, kind).valid) {
    return { valid: false, width: 0, height: 0 };
  }
  const dims = await loadImageDimensions(url);
  if (!dims || !dims.width || !dims.height) {
    return { valid: false, width: 0, height: 0 };
  }
  const check = validateArtworkUrl(url, kind, dims);
  return { valid: check.valid, ...dims, issues: check.issues };
}

const usableLogoCache = new Set();

async function isUsableLogoUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (isGeneratedWordmarkLogo(url)) return false;
  if (!validateArtworkUrl(url, 'logo').valid) return false;
  if (usableLogoCache.has(url)) return true;
  const result = await verifyArtworkDimensions(url, 'logo');
  if (result.valid) usableLogoCache.add(url);
  return result.valid;
}

export async function resolveLogoForGame(game) {
  if (!game || !game.title) return '';
  if (isUserCustomArtwork(game) && game.logoImg && isOfficialGameLogo(game.logoImg)) {
    return game.logoImg;
  }
  const curated = findCuratedOfficialArtwork(game);
  if (curated?.assets?.logo && isOfficialGameLogo(curated.assets.logo)) {
    return curated.assets.logo;
  }
  const steamId = getSteamAppIdFromGame(game);
  if (steamId) {
    const steamLogo = getSteamLogoUrl(steamId);
    if (steamLogo && await isUsableLogoUrl(steamLogo)) return steamLogo;
  }
  const foundByTitle = await searchSteamLogoByTitle(game.title);
  if (foundByTitle && await isUsableLogoUrl(foundByTitle)) return foundByTitle;
  // Never fabricate an unofficial generated wordmark; the UI falls back to the game title text.
  return '';
}

function applyResolvedLogoToGame(game, logoUrl) {
  const allGames = typeof getPS5Games === 'function' ? getPS5Games() : PS5_GAMES;
  const gameTitleNorm = String(game.title || '').trim().toLowerCase();
  const isSameGame = (item) => {
    if (!item) return false;
    if (item.id === game.id) return true;
    if (game.appId && item.appId && String(item.appId) === String(game.appId)) return true;
    return Boolean(gameTitleNorm && String(item.title || '').trim().toLowerCase() === gameTitleNorm);
  };
  if (Array.isArray(allGames)) {
    for (const item of allGames) {
      if (isSameGame(item) && !item.isStore && !item.isExplore && !item.isLibrary) {
        item.logoImg = logoUrl;
      }
    }
  }
  if (Array.isArray(PS5_GAMES)) {
    for (const item of PS5_GAMES) {
      if (isSameGame(item) && !item.isStore && !item.isExplore && !item.isLibrary) {
        item.logoImg = logoUrl;
      }
    }
  }
  try {
    const raw = localStorage.getItem('ps5_synced_pc_games');
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        let changed = false;
        for (const item of list) {
          if (isSameGame(item) && !item.isStore && !item.isExplore && !item.isLibrary) {
            item.logoImg = logoUrl;
            changed = true;
          }
        }
        if (changed) localStorage.setItem('ps5_synced_pc_games', JSON.stringify(deduplicateGameList(list)));
      }
    }
  } catch (err) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ps5-game-artwork-updated', {
      detail: { gameId: game.id, logoImg: logoUrl, autoGeneratedLogo: true }
    }));
  }
}

export async function ensureGameLogos(gamesList = null, { concurrency = 3 } = {}) {
  if (typeof window === 'undefined') return;
  const sourceGames = Array.isArray(gamesList) && gamesList.length > 0
    ? gamesList
    : (typeof getPS5Games === 'function' ? getPS5Games() : PS5_GAMES);
  if (!Array.isArray(sourceGames)) return;

  const queue = [];
  for (const game of sourceGames) {
    if (!game || !game.id || !game.title) continue;
    if (game.isStore || game.isExplore || game.isLibrary || game.isMedia) continue;
    if (logoLookupInFlight.has(game.id)) continue;
    logoLookupInFlight.add(game.id);
    queue.push(game);
  }
  if (queue.length === 0) return;

  const workers = Array(Math.min(concurrency, queue.length)).fill(0).map(async () => {
    while (queue.length > 0) {
      const game = queue.shift();
      try {
        if (isUserCustomArtwork(game)) continue;
        const curated = findCuratedOfficialArtwork(game);
        if (curated?.assets?.logo && isOfficialGameLogo(curated.assets.logo)) {
          if (game.logoImg !== curated.assets.logo) applyResolvedLogoToGame(game, curated.assets.logo);
          continue;
        }
        const currentIsWordmark = isGeneratedWordmarkLogo(game.logoImg);
        const currentResolved = resolveAssetUrl(game.logoImg, game.appId, 'logo');
        if (!currentIsWordmark && currentResolved && await isUsableLogoUrl(currentResolved)) {
          continue;
        }
        if (inProgressDownloads.has(game.id) && !currentIsWordmark) {
          // A full artwork download is already running for this game; let it finish first.
          continue;
        }
        const logo = await resolveLogoForGame(game);
        if (!logo || !isOfficialGameLogo(logo)) continue;
        let persistedLogo = logo;
        if (!logo.startsWith('data:')) {
          if (window.electronAPI?.cacheArtwork) {
            try {
              const res = await window.electronAPI.cacheArtwork({ gameId: game.id, logoDataUrl: logo });
              if (res?.success && res.saved?.logoImg) persistedLogo = res.saved.logoImg;
            } catch (e) {}
          }
        }
        applyResolvedLogoToGame(game, persistedLogo);
      } catch (err) {
        console.warn('[Artwork Service] Logo resolution failed for', game?.title, err);
      } finally {
        logoLookupInFlight.delete(game.id);
      }
    }
  });
  await Promise.all(workers);
}

export const OFFICIAL_LOCAL_ASSETS = {
  '2358720': { tile: '/assets/games/wukong/tile.jpg', hero: '/assets/games/wukong/hero.jpg', logo: '/assets/games/wukong/logo.png' },
  '1593500': { tile: '/assets/games/gow/tile.jpg', hero: '/assets/games/gow/hero.jpg', logo: '/assets/games/gow/logo.png' },
  '2322010': { tile: '/assets/games/gowragnarok/tile.jpg', hero: '/assets/games/gowragnarok/hero.jpg', logo: '/assets/games/gowragnarok/logo.png' },
  '3513350': { tile: '/assets/games/wutheringwaves/tile.jpg', hero: '/assets/games/wutheringwaves/hero.jpg', logo: '/assets/games/wutheringwaves/logo.png' },
  '3764200': { tile: '/assets/games/rerequiem/tile.jpg', hero: '/assets/games/rerequiem/hero.jpg', logo: '/assets/games/rerequiem/logo.png' },
  '4080220': { tile: '/assets/games/eafc27/tile.png', hero: '/assets/games/eafc27/hero.jpg', logo: '/assets/games/eafc27/logo.png' },
  '3357650': { tile: '/assets/games/pragmata/tile.jpg', hero: '/assets/games/pragmata/hero.jpg', logo: '/assets/games/pragmata/logo.png' },
  '2668510': { tile: '/assets/games/rdr1/tile.jpg', hero: '/assets/games/rdr1/hero.jpg', logo: '/assets/games/rdr1/logo.png' },
  '1174180': { tile: '/assets/games/rdr2/tile.jpg', hero: '/assets/games/rdr2/hero.jpg', logo: '/assets/games/rdr2/logo.png' },
  '3240220': { tile: '/assets/games/gtav/tile.jpg', hero: '/assets/games/gtav/hero.jpg', logo: '/assets/games/gtav/logo.png' },
  '1599600': { tile: '/assets/games/plateup/tile.jpg', hero: '/assets/games/plateup/hero.jpg', logo: '/assets/games/plateup/logo.png' },
  '1551360': { tile: '/assets/games/forzahorizon5/tile.jpg', hero: '/assets/games/forzahorizon5/hero.jpg', logo: '/assets/games/forzahorizon5/logo.png' },
  '2440510': { tile: '/assets/games/forzamotorsport/tile.jpg', hero: '/assets/games/forzamotorsport/hero.jpg', logo: '/assets/games/forzamotorsport/logo.png' },
  '431960': { tile: '/assets/games/wallpaper/tile.jpg', hero: '/assets/games/wallpaper/hero.jpg', logo: '/assets/games/wallpaper/logo.png' }
};

// Matches only numeric Steam app cache folders, e.g. /assets/cache/games/pc_steam_730/tile.jpg
const NUMERIC_STEAM_CACHE_PATH_RE = /\/assets\/cache\/games\/pc_steam_\d+\//i;
// Detects broken cache paths fabricated from non-Steam store ids (Epic hex appNames etc.)
const BOGUS_STEAM_CACHE_PATH_RE = /\/assets\/cache\/games\/pc_steam_(?!\d+\/)/i;

export function getSteamLogoUrl(appId) {
  const id = String(appId || '').trim();
  if (!/^\d+$/.test(id)) return '';
  return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/logo.png`;
}

export function resolveAssetUrl(url, appId, type = 'tile') {
  const isFileProto = typeof window !== 'undefined' && window.location?.protocol === 'file:';
  const aid = appId || (url && url.includes('appId=') ? url.split('appId=')[1]?.split('&')[0] : '');
  const numericAid = /^\d+$/.test(String(aid || '').trim()) ? String(aid).trim() : '';
  const aType = type || (url && url.includes('type=') ? url.split('type=')[1]?.split('&')[0] : 'tile');

  // Never resolve a fabricated Steam cache/Steam CDN path for non-Steam ids (Epic/Xbox ids are not Steam appIds)
  if (typeof url === 'string' && BOGUS_STEAM_CACHE_PATH_RE.test(url)) {
    url = '';
  }
  // Never render generated SVG wordmarks or non-official remote artwork; fall through to curated/cache assets.
  if (typeof url === 'string') {
    if (isGeneratedWordmarkLogo(url)) {
      url = '';
    } else if (/^https?:\/\//i.test(url) && !isOfficialArtworkHost(url)) {
      url = '';
    }
  }

  const getCachedAsset = (id, assetType) => {
    if (!numericAid || !id) return '';
    if (String(id).trim() !== numericAid) return '';
    const file = assetType === 'logo' ? 'logo.png' : (assetType === 'hero' ? 'hero.jpg' : 'tile.jpg');
    return `/assets/cache/games/pc_steam_${numericAid}/${file}`;
  };

  const getSteamCdn = (id, assetType) => {
    if (!numericAid || !id || String(id).trim() !== numericAid) return '';
    if (assetType === 'logo') return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${numericAid}/logo.png`;
    if (assetType === 'hero') return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${numericAid}/library_hero.jpg`;
    return `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${numericAid}/library_600x900_2x.jpg`;
  };

  if (!url) {
    if (numericAid && OFFICIAL_LOCAL_ASSETS[numericAid]?.[aType]) {
      const local = OFFICIAL_LOCAL_ASSETS[numericAid][aType];
      return isFileProto ? '.' + local : local;
    }
    if (numericAid) {
      const cached = getCachedAsset(numericAid, aType);
      return cached ? (isFileProto ? '.' + cached : cached) : '';
    }
    return '';
  }

  // 1. Data URLs always take highest priority
  if (url.startsWith('data:')) {
    return url;
  }

  // 2. Cached persistent assets: verified curated local art wins for known titles,
  //    but versioned cache uploads (?t=...) stay untouched because they are user custom art.
  if (url.includes('/assets/cache/') || url.startsWith('/assets/cache/')) {
    const isVersionedUpload = /[?&]t=/.test(url);
    if (!isVersionedUpload && numericAid && OFFICIAL_LOCAL_ASSETS[numericAid]?.[aType] && url.includes(`pc_steam_${numericAid}/`)) {
      const local = OFFICIAL_LOCAL_ASSETS[numericAid][aType];
      return isFileProto ? '.' + local : local;
    }
    return isFileProto && !url.startsWith('.') ? '.' + url : url;
  }

  // 3. Direct HTTP / HTTPS URLs
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  // 4. Handle /api/pc/asset placeholder endpoints
  if (url.startsWith('/api/pc/asset')) {
    if (numericAid && OFFICIAL_LOCAL_ASSETS[numericAid]?.[aType]) {
      const local = OFFICIAL_LOCAL_ASSETS[numericAid][aType];
      return isFileProto ? '.' + local : local;
    }
    if (numericAid) {
      const cached = getCachedAsset(numericAid, aType);
      return cached ? (isFileProto ? '.' + cached : cached) : '';
    }
    return url;
  }

  // 5. Handle generic placeholder images
  if (url.includes('unsplash') || url.includes('photo-1550745165-9bc0b252726f')) {
    if (numericAid && OFFICIAL_LOCAL_ASSETS[numericAid]?.[aType]) {
      const local = OFFICIAL_LOCAL_ASSETS[numericAid][aType];
      return isFileProto ? '.' + local : local;
    }
    if (numericAid) {
      const cached = getCachedAsset(numericAid, aType);
      return cached ? (isFileProto ? '.' + cached : cached) : '';
    }
  }

  // 6. Handle local /assets/ paths
  if (url.startsWith('/assets/')) {
    if (isFileProto) {
      return '.' + url;
    }
    return url;
  }

  return url;
}

export async function saveCustomArtwork(data) {
  if (typeof window !== 'undefined' && window.electronAPI?.saveCustomArtwork) {
    return await window.electronAPI.saveCustomArtwork(data);
  }
  return { success: false, error: 'Desktop bridge unavailable' };
}

export async function restoreDefaultArtwork(gameId) {
  if (typeof window !== 'undefined' && window.electronAPI?.restoreDefaultArtwork) {
    return await window.electronAPI.restoreDefaultArtwork(gameId);
  }
  return { success: false, error: 'Desktop bridge unavailable' };
}

export const GameArtworkManager = {
  resolveAssetUrl,
  downloadOfficialArtworkInBackground,
  autoDownloadMissingGameArtworks,
  saveCustomArtwork,
  restoreDefaultArtwork
};

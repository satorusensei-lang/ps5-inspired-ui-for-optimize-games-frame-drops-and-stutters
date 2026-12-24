/* ==========================================================================
   Curated Official Game Artwork Overrides
   - Maps known library / synced / store titles to verified official local art
   - Every asset path points at a real file under public/assets/games/<slug>/
   - Used by catalog normalization, carousel loading, artwork resolver, and tests
   - Preserves genuine user-selected custom artwork (hasCustomArtwork)
   ========================================================================== */

function normalizeArtworkTitle(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function assetsFor(slug) {
  return {
    logo: `/assets/games/${slug}/logo.png`,
    tile: `/assets/games/${slug}/tile.jpg`,
    hero: `/assets/games/${slug}/hero.jpg`
  };
}

// Ordered from most specific to least specific. First match wins.
export const CURATED_OFFICIAL_ARTWORK = [
  {
    slug: 'fortuneseller',
    ids: ['epic_ea0afb218ebf460b9916422014a09388', 'pc_steam_3874000'],
    match: (g, title) => title === 'fortune seller' || title === 'fortuneseller',
    assets: assetsFor('fortuneseller'),
    source: 'Kiwick Official Key Art (Steam / Epic Games)'
  },
  {
    slug: 'sandrockmultiplayer',
    ids: ['epic_47cc2a272ccf40d2b2bc651a1eefa9cc'],
    match: (g, title) => title.includes('sandrock multiplayer') || title.includes('sandrockmultiplayer'),
    assets: assetsFor('sandrockmultiplayer'),
    source: 'Epic Games Official CDN'
  },
  {
    slug: 'sandrock',
    ids: ['epic_674b8fb570594e5db2f986a4fddc4de9'],
    match: (g, title) => title === 'my time at sandrock' || title === 'sandrock',
    assets: assetsFor('sandrock'),
    source: 'Epic Games Official CDN'
  },
  {
    slug: 'vampir',
    ids: ['epic_5cdb2ad232234b3db33069b2616f355a'],
    match: (g, title) => title === 'vampir',
    assets: assetsFor('vampir'),
    source: 'Epic Games Official Store Art'
  },
  {
    slug: 'retroclassics',
    ids: ['xbox_id_1874517142'],
    match: (g, title) => title === 'retro classics',
    assets: assetsFor('retroclassics'),
    source: 'Xbox Store Official Titled Hero Art'
  },
  {
    slug: 'callofduty',
    ids: ['xbox_id_2001700854'],
    match: (g, title) => title === 'call of duty' || title.startsWith('call of duty '),
    assets: assetsFor('callofduty'),
    source: 'Xbox / Activision Official Store Art'
  },
  {
    slug: 'roblox',
    ids: ['xbox_id_1746894998'],
    match: (g, title) => title === 'roblox' || title.startsWith('roblox '),
    assets: {
      logo: '/assets/games/roblox/logo.svg',
      tile: '/assets/games/roblox/tile.jpg',
      hero: '/assets/games/roblox/hero.jpg'
    },
    source: 'Roblox Corporation / Microsoft Store Official Art'
  },
  {
    slug: 'aniimo',
    ids: ['xbox_id_1799950478'],
    match: (g, title) => title === 'aniimo',
    assets: {
      logo: '/assets/games/aniimo/logo.webp',
      tile: '/assets/games/aniimo/tile.jpg',
      hero: '/assets/games/aniimo/hero.jpg'
    },
    source: 'Xbox Store Official Art'
  },
  {
    slug: 'ihavenomouth',
    ids: ['epic_be206f84f9e94500a33e1265fa1d9117'],
    match: (g, title) => title.includes('i have no mouth'),
    assets: assetsFor('ihavenomouth'),
    source: 'Epic Games Official CDN'
  },
  {
    slug: 'rivercitygirls2',
    ids: ['epic_972f47c7ed8e4eeaae92cb6b8d5b3fd7'],
    match: (g, title) => title.includes('river city girls 2'),
    assets: assetsFor('rivercitygirls2'),
    source: 'Epic Games Official CDN'
  },
  {
    slug: 'skullandbones',
    ids: ['epic_f9b5d1f1a85e4a63acd3a4471cafed29'],
    match: (g, title) => title.includes('skull and bones'),
    assets: assetsFor('skullandbones'),
    source: 'Epic Games Official CDN'
  },
  {
    slug: 'rocketleague',
    ids: ['epic_Sugar'],
    match: (g, title) => title === 'rocket league',
    assets: {
      logo: '/assets/games/rocketleague/logo.png',
      tile: '/assets/games/rocketleague/tile.png',
      hero: '/assets/games/rocketleague/hero.jpg'
    },
    source: 'Epic Games / Psyonix Official Web'
  },
  {
    slug: 'fortnite',
    ids: ['epic_fortnite'],
    match: (g, title) => title === 'fortnite',
    assets: assetsFor('fortnite'),
    source: 'Epic Games Official Web'
  },
  {
    slug: 'minecraft',
    ids: ['xbox_minecraft'],
    match: (g, title) => /^minecraft(?: for windows| java| bedrock| windows)?$/.test(title),
    assets: {
      logo: '/assets/games/minecraft/logo.png',
      tile: '/assets/games/minecraft/tile.png',
      hero: '/assets/games/minecraft/hero.jpg'
    },
    source: 'Xbox / Mojang Official Web'
  },
  {
    slug: 'plateup',
    ids: ['pc_steam_1599600', '1599600'],
    match: (g, title) => title === 'plateup' || title.startsWith('plateup '),
    assets: assetsFor('plateup'),
    source: 'Steam Store Official Art'
  },
  {
    slug: 'forza6',
    ids: ['pc_forza_horizon', 'pc_steam_2483190', '2483190'],
    match: (g, title) => title.includes('forza horizon 6'),
    assets: assetsFor('forza6'),
    source: 'Xbox / Playground Games Official Art'
  },
  {
    slug: 'gtav',
    ids: ['epic_gtav', 'pc_steam_3240220', '3240220'],
    match: (g, title) => title.includes('grand theft auto v') && !title.includes('vice'),
    assets: assetsFor('gtav'),
    source: 'Rockstar Games Official Web'
  },
  {
    slug: 'wutheringwaves',
    ids: ['pc_steam_3513350', '3513350'],
    match: (g, title) => title.includes('wuthering waves'),
    assets: assetsFor('wutheringwaves'),
    source: 'Kuro Games / Steam Store Official Art'
  },
  {
    slug: 'starfield',
    ids: ['xbox_starfield'],
    match: (g, title) => title === 'starfield',
    assets: assetsFor('starfield'),
    source: 'Bethesda / Xbox Official Web'
  },
  {
    slug: 'valorant',
    ids: ['pc_valorant'],
    match: (g, title) => title === 'valorant',
    assets: {
      logo: '/assets/games/valorant/ps5_logo.png',
      tile: '/assets/games/valorant/ps5_master.png',
      hero: '/assets/games/valorant/ps5_gamehub_cover.png'
    },
    source: 'Riot Games Official Web'
  },
  {
    slug: 'wukong',
    ids: ['pc_steam_2358720'],
    match: (g, title) => title.includes('black myth') && title.includes('wukong'),
    assets: {
      logo: '/assets/games/wukong/logo.png',
      tile: '/assets/games/wukong/tile.jpg',
      hero: '/assets/games/wukong/hero.jpg'
    },
    source: 'Game Science Official Web'
  },
  {
    slug: 'rerequiem',
    ids: ['pc_steam_3764200'],
    match: (g, title) => title.includes('resident evil requiem') || title === 'requiem',
    assets: assetsFor('rerequiem'),
    source: 'Capcom Official Share Art'
  },
  {
    slug: 're4',
    ids: ['pc_steam_2050650'],
    match: (g, title) => title === 'resident evil 4',
    assets: {
      logo: '/assets/games/re4/logo.png',
      tile: '/assets/games/re4/tile.webp',
      hero: '/assets/games/re4/hero.webp'
    },
    source: 'Capcom Official Web'
  },
  {
    slug: 'gow',
    ids: ['pc_steam_1593500', '1593500'],
    match: (g, title) => title === 'god of war',
    assets: assetsFor('gow'),
    source: 'Santa Monica Studio / PlayStation PC Official Art'
  },
  {
    slug: 'gowragnarok',
    ids: ['pc_steam_2322010', '2322010'],
    match: (g, title) => title.startsWith('god of war') && title !== 'god of war',
    assets: assetsFor('gowragnarok'),
    source: 'Santa Monica Studio / PlayStation PC Official Art'
  },
  {
    slug: 'pragmata',
    ids: ['pc_steam_3357650', '3357650'],
    match: (g, title) => title === 'pragmata',
    assets: assetsFor('pragmata'),
    source: 'Capcom Official Art'
  },
  {
    slug: 'rdr2',
    ids: ['pc_steam_1174180', '1174180'],
    match: (g, title) => title.includes('red dead redemption 2') || title.includes('red dead redemption ii'),
    assets: assetsFor('rdr2'),
    source: 'Rockstar Games Official Art'
  },
  {
    slug: 'rdr1',
    ids: ['pc_steam_2668510', '2668510'],
    match: (g, title) => title === 'red dead redemption',
    assets: assetsFor('rdr1'),
    source: 'Rockstar Games Official Art'
  }
];

export function isUserCustomArtwork(game) {
  if (!game || game.artworkAutoFetched) return false;
  if (!(game.hasCustomArtwork || game.customArtwork)) return false;
  // Current saveCustomArtwork() always tags user uploads explicitly.
  if (game.artworkSource === 'User Custom') return true;
  if (game.artworkSource) return /^user\b/i.test(String(game.artworkSource));
  // Legacy records without artworkSource: only treat inline image data as
  // genuine user art. Stale custom flags copied onto store CDN/cache records
  // (Roblox, Call of Duty, Aniimo) must not block curated official artwork.
  // Generated SVG wordmarks are auto-fallbacks, never genuine user uploads.
  const urls = [game.logoImg, game.tileIcon, game.heroBg].filter(v => typeof v === 'string');
  return urls.some(v => v.startsWith('data:image/') && !v.startsWith('data:image/svg+xml'));
}

export function findCuratedOfficialArtwork(game) {
  if (!game || game.isMedia || game.isStore || game.isExplore || game.isLibrary) return null;
  if (isUserCustomArtwork(game)) return null;
  const title = normalizeArtworkTitle(game.title);
  const ids = [game.id, game.appId].filter(Boolean).map(String);
  for (const entry of CURATED_OFFICIAL_ARTWORK) {
    if (Array.isArray(entry.ids) && entry.ids.some(id => ids.includes(id))) return entry;
    if (typeof entry.match === 'function' && entry.match(game, title)) return entry;
  }
  return null;
}

export function getCuratedOfficialArtworkByTitle(title) {
  return findCuratedOfficialArtwork({ title });
}

/**
 * Applies verified local official artwork to matching game records in place.
 * Only touches records that do not carry genuine user-selected custom art.
 */
export function applyCuratedArtworkOverrides(games) {
  const list = Array.isArray(games) ? games : [games];
  let changed = 0;
  for (const game of list) {
    const entry = findCuratedOfficialArtwork(game);
    if (!entry || !entry.assets) continue;
    const { logo, tile, hero } = entry.assets;
    let touched = false;
    if (logo && game.logoImg !== logo) { game.logoImg = logo; touched = true; }
    if (tile && game.tileIcon !== tile) { game.tileIcon = tile; touched = true; }
    if (hero && game.heroBg !== hero) { game.heroBg = hero; touched = true; }
    if (touched) {
      game.artworkSource = entry.source || game.artworkSource;
      // Clear stale custom flags copied onto legacy auto-synced store records so
      // other resolver paths no longer mistake them for user uploads.
      if (game.hasCustomArtwork) game.hasCustomArtwork = false;
      if (game.customArtwork) game.customArtwork = false;
      changed++;
    }
  }
  return changed;
}

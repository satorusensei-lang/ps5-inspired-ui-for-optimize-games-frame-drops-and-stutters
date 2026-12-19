/* ==========================================================================
   MYRAA Real-Time Store Stats & PS5 Trophy Converter
   - Syncs live playtime & achievements from Steam / Xbox / local stores
   - Converts PC store achievements into authentic PS5 Trophy tiers
     (Platinum, Gold, Silver, Bronze) with completion %
   ========================================================================== */

const STATS_CACHE_TTL_MS = 5 * 60 * 1000;
const statsCache = new Map();

function formatPlayTimeLabel(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return null;
  if (mins >= 60) {
    const hrs = mins / 60;
    const rounded = hrs >= 10 ? Math.round(hrs) : Math.round(hrs * 10) / 10;
    return `${rounded} hrs`;
  }
  return `${Math.round(mins)} mins`;
}

function formatAchievementApiName(apiname) {
  const clean = String(apiname || '').trim();
  if (!clean) return '';
  return clean
    .replace(/^(ach|achievement|trophy|stat)[_-]+/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function decodeXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = String(block || '').match(re);
  if (!match) return '';
  let val = String(match[1] || '').trim();
  const cdata = val.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) val = cdata[1].trim();
  return val
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function normalizeRarestAchievement(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pct = Number(raw.percent);
  const name = String(raw.name || formatAchievementApiName(raw.apiname) || '').trim();
  if (!name || !Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  return {
    name,
    percent: Math.round(pct * 10) / 10,
    ...(raw.apiname ? { apiname: String(raw.apiname) } : {})
  };
}

/**
 * Convert PC store achievement counts (and optional global rarity percentages)
 * into PS5-style Trophy tiers: Platinum, Gold, Silver, Bronze.
 */
function convertAchievementsToPs5Trophies({ unlocked = 0, total = 0, unlockedRarities = [], source = 'store', rarestAchievement = null } = {}) {
  const unlockedCount = Math.max(0, Math.round(Number(unlocked) || 0));
  const totalCount = Math.max(unlockedCount, Math.round(Number(total) || 0));
  const platinum = totalCount > 0 && unlockedCount >= totalCount ? 1 : 0;

  let gold = 0;
  let silver = 0;
  let bronze = 0;

  if (Array.isArray(unlockedRarities) && unlockedRarities.length > 0) {
    for (const rawPct of unlockedRarities.slice(0, unlockedCount)) {
      const pct = Number(rawPct);
      if (Number.isFinite(pct) && pct <= 10) gold += 1;
      else if (Number.isFinite(pct) && pct <= 35) silver += 1;
      else bronze += 1;
    }
    const accounted = gold + silver + bronze;
    if (accounted < unlockedCount) {
      bronze += unlockedCount - accounted;
    }
  } else if (unlockedCount > 0) {
    gold = unlockedCount >= 10 ? Math.max(1, Math.round(unlockedCount * 0.12)) : (unlockedCount >= 5 ? 1 : 0);
    silver = unlockedCount >= 3 ? Math.max(1, Math.round(unlockedCount * 0.26)) : (unlockedCount >= 2 ? 1 : 0);
    if (gold + silver > unlockedCount) {
      silver = Math.max(0, unlockedCount - gold);
    }
    bronze = Math.max(0, unlockedCount - gold - silver);
  }

  const progressPercent = totalCount > 0 ? Math.min(100, Math.round((unlockedCount / totalCount) * 100)) : 0;
  const rarest = normalizeRarestAchievement(rarestAchievement);

  return {
    platinum,
    gold,
    silver,
    bronze,
    unlocked: unlockedCount,
    total: totalCount,
    progressPercent,
    source,
    ...(rarest ? { rarestAchievement: rarest } : {})
  };
}

function parseSteamCommunityStatsXml(xmlText, rarityMap = null) {
  const text = String(xmlText || '');
  if (!text || /<error>/i.test(text) || /<privacyState>\s*private\s*<\/privacyState>/i.test(text)) {
    return null;
  }
  const allMatches = [...text.matchAll(/<achievement\b([^>]*?)(?:\/>|>([\s\S]*?)<\/achievement>)/gi)];
  if (!allMatches.length) return null;

  const hasRarities = rarityMap instanceof Map && rarityMap.size > 0;
  const unlockedRarities = [];
  let unlocked = 0;
  let rarest = null;

  for (const m of allMatches) {
    if (!/closed\s*=\s*["']1["']/i.test(m[1] || '')) continue;
    unlocked += 1;
    if (!hasRarities) continue;
    const body = m[2] || '';
    const apiname = decodeXmlTag(body, 'apiname');
    const name = decodeXmlTag(body, 'name') || formatAchievementApiName(apiname);
    if (apiname && rarityMap.has(apiname)) {
      const pct = Number(rarityMap.get(apiname));
      unlockedRarities.push(Number.isFinite(pct) ? pct : 50);
      if (Number.isFinite(pct) && name && (!rarest || pct < rarest.percent)) {
        rarest = { name, percent: pct, apiname };
      }
    } else {
      unlockedRarities.push(50);
    }
  }
  return convertAchievementsToPs5Trophies({
    unlocked,
    total: allMatches.length,
    unlockedRarities: hasRarities ? unlockedRarities : [],
    source: 'steam-xml',
    rarestAchievement: rarest
  });
}

async function fetchJsonSafe(url, fetcher, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { signal: controller.signal });
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSafe(url, fetcher, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(url, { signal: controller.signal });
    if (!res || !res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSteamGlobalRarities(appId, fetcher) {
  const globalData = await fetchJsonSafe(
    `https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${encodeURIComponent(appId)}`,
    fetcher
  );
  const rarityMap = new Map();
  for (const g of globalData?.achievementpercentages?.achievements || []) {
    if (g?.name) {
      const pct = Number(g.percent);
      if (Number.isFinite(pct)) rarityMap.set(String(g.name), pct);
    }
  }
  return rarityMap;
}

async function fetchSteamAchievementsForApp({
  appId,
  steamId64,
  steamWebApiKey = '',
  force = false,
  fetcher = typeof fetch === 'function' ? fetch : null
} = {}) {
  const aid = String(appId || '').trim();
  const sid = String(steamId64 || '').trim();
  if (!aid || !sid || !fetcher) return null;

  const cacheKey = `steam:${sid}:${aid}`;
  const cached = statsCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.at < STATS_CACHE_TTL_MS) {
    return cached.trophies;
  }

  let trophies = null;
  let rarityMap = null;
  if (steamWebApiKey) {
    const [playerData, fetchedRarities] = await Promise.all([
      fetchJsonSafe(
        `https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?appid=${encodeURIComponent(aid)}&key=${encodeURIComponent(steamWebApiKey)}&steamid=${encodeURIComponent(sid)}&l=english`,
        fetcher
      ),
      fetchSteamGlobalRarities(aid, fetcher)
    ]);
    rarityMap = fetchedRarities;

    const achievements = playerData?.playerstats?.achievements;
    if (playerData?.playerstats?.success && Array.isArray(achievements) && achievements.length > 0) {
      const unlockedRarities = [];
      let unlocked = 0;
      let rarest = null;
      for (const a of achievements) {
        if (Number(a?.achieved) === 1) {
          unlocked += 1;
          const hasPct = rarityMap.has(a.apiname);
          const pct = hasPct ? rarityMap.get(a.apiname) : 50;
          unlockedRarities.push(pct);
          if (hasPct) {
            const name = String(a.name || formatAchievementApiName(a.apiname) || '').trim();
            if (name && (!rarest || pct < rarest.percent)) {
              rarest = { name, percent: pct, apiname: a.apiname };
            }
          }
        }
      }
      trophies = convertAchievementsToPs5Trophies({
        unlocked,
        total: achievements.length,
        unlockedRarities,
        source: 'steam-api',
        rarestAchievement: rarest
      });
    }
  }

  if (!trophies) {
    const xml = await fetchTextSafe(
      `https://steamcommunity.com/profiles/${encodeURIComponent(sid)}/stats/appid/${encodeURIComponent(aid)}/?xml=1`,
      fetcher
    );
    const hasUnlockedApiName = /closed\s*=\s*["']1["'][\s\S]*?<apiname>/i.test(xml);
    if (hasUnlockedApiName && !rarityMap) {
      rarityMap = await fetchSteamGlobalRarities(aid, fetcher);
    }
    trophies = parseSteamCommunityStatsXml(xml, rarityMap);
  }

  statsCache.set(cacheKey, { at: Date.now(), trophies });
  return trophies;
}

function extractXboxAchievementsFromStats(statsArr) {
  if (!Array.isArray(statsArr) || statsArr.length === 0) return null;
  const findStat = (names) => {
    for (const name of names) {
      const hit = statsArr.find((s) => s && String(s.name || '').toLowerCase() === name.toLowerCase());
      if (hit && hit.value !== undefined) return Number(hit.value);
    }
    return null;
  };

  const unlocked = findStat(['AchievementsEarned', 'CurrentAchievements', 'UnlockedAchievements', 'Achievements']);
  const total = findStat(['TotalAchievements', 'MaxAchievements']);
  if (unlocked !== null && Number.isFinite(unlocked)) {
    return convertAchievementsToPs5Trophies({
      unlocked,
      total: Number.isFinite(total) && total >= unlocked ? total : unlocked,
      source: 'xbox'
    });
  }

  // Fallback to Xbox Gamerscore ratio when explicit achievement counts aren't cached
  const currentGs = findStat(['CurrentGamerscore', 'Gamerscore']);
  const maxGs = findStat(['MaxGamerscore', 'TotalGamerscore']);
  if (currentGs !== null && Number.isFinite(currentGs) && currentGs > 0) {
    const estUnlocked = Math.max(1, Math.round(currentGs / 25));
    const estTotal = maxGs && Number.isFinite(maxGs) && maxGs >= currentGs
      ? Math.max(estUnlocked, Math.round(maxGs / 25))
      : estUnlocked;
    return convertAchievementsToPs5Trophies({
      unlocked: estUnlocked,
      total: estTotal,
      source: 'xbox-gamerscore'
    });
  }

  return null;
}

function readSessionPlaytimes(userDataDir) {
  const fs = require('fs');
  const path = require('path');
  if (!userDataDir) return {};
  try {
    const p = path.join(userDataDir, 'game_session_playtime.json');
    if (!fs.existsSync(p)) return {};
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function recordSessionPlaytime(userDataDir, gameKey, deltaMinutes) {
  const fs = require('fs');
  const path = require('path');
  const key = String(gameKey || '').trim();
  const mins = Number(deltaMinutes);
  if (!userDataDir || !key || !Number.isFinite(mins) || mins <= 0) return null;
  try {
    const p = path.join(userDataDir, 'game_session_playtime.json');
    const current = readSessionPlaytimes(userDataDir);
    current[key] = Math.round(((Number(current[key]) || 0) + mins) * 10) / 10;
    fs.writeFileSync(p, JSON.stringify(current, null, 2), 'utf8');
    return current[key];
  } catch {
    return null;
  }
}

module.exports = {
  formatPlayTimeLabel,
  convertAchievementsToPs5Trophies,
  parseSteamCommunityStatsXml,
  fetchSteamAchievementsForApp,
  extractXboxAchievementsFromStats,
  readSessionPlaytimes,
  recordSessionPlaytime
};

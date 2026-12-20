/* ==========================================================================
   PlayStation 5 User & Account Management Service
   - Enables changing Online ID / Player Name with persistent storage & HUD updates
   - Manages Player Profile Avatars & Backgrounds (MYRAA Presets)
   - Drives Out-of-Box Experience (OOBE) First-Time Console Setup flow
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { openOverlay, closeActiveOverlay } from './overlays.js';
import { syncPCGames } from './carousel.js';
import { triggerFirstBootExperience } from './boot-screen.js';
import { getPS5Games } from '../data/ps5-games-data.js';
import { syncRealtimeStoreStats } from '../services/store-sync-service.js';
import { openAccountSwitcher } from './startup-flow.js';

const STORAGE_KEY = 'ps5_account_name';
const DEFAULT_NAME = 'MYRAA Player';
const AVATAR_KEY = 'ps5_avatar_url';
const BACKGROUND_KEY = 'ps5_profile_background';
const CUSTOM_AVATARS_KEY = 'ps5_custom_avatars_v1';
const CUSTOM_BACKGROUNDS_KEY = 'ps5_custom_backgrounds_v1';
const MAX_CUSTOM_AVATARS = 6;
const MAX_CUSTOM_BACKGROUNDS = 4;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_UPLOAD_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const LEGACY_VECTOR_AVATAR_RE = /^\/assets\/avatars\/avatar-\d+\.svg$/i;
const DEFAULT_BACKGROUND = '/assets/games/got/hero.jpg';
const SETUP_COMPLETED_KEY = 'ps5_setup_completed';
const PROFILES_KEY = 'ps5_profiles_v1';
const ACTIVE_PROFILE_KEY = 'ps5_active_profile_id';
const STARTUP_PREFS_KEY = 'ps5_startup_prefs_v1';
const SETUP_STEP_KEY = 'ps5_setup_incomplete_step';

const DEFAULT_STARTUP_PREFS = {
  enableStartupAnimation: true,
  enableStartupSound: true,
  enableWelcomeAnimation: true,
  autoSelectLastProfile: false,
  alwaysShowAccountSelection: true,
  fullscreenStartup: false,
  skipAnimations: false,
  controllerNavigation: true,
  language: 'English (United States)',
  region: 'United States',
  displayMode: 'borderless'
};

let guestActive = false;
let guestProfile = null;

function persistStartupStateToDisk() {
  if (typeof window === 'undefined' || !window.electronAPI?.savePersistentSettings) return;
  try {
    window.electronAPI.savePersistentSettings({
      setupCompleted: isSetupCompleted(),
      incompleteSetupStep: getIncompleteSetupStep(),
      profiles: getProfiles(),
      activeProfileId: getActiveProfileId(),
      startupPrefs: getStartupPrefs()
    }).catch(() => {});
  } catch (e) {}
}

export async function reconcileStartupFromDisk() {
  if (typeof window === 'undefined' || !window.electronAPI?.loadPersistentSettings) return false;
  try {
    const disk = await window.electronAPI.loadPersistentSettings();
    if (!disk || typeof disk !== 'object') return false;
    if (typeof disk.setupCompleted === 'boolean') {
      if (disk.setupCompleted) localStorage.setItem(SETUP_COMPLETED_KEY, 'true');
      else localStorage.removeItem(SETUP_COMPLETED_KEY);
    }
    if (typeof disk.incompleteSetupStep === 'number' && disk.incompleteSetupStep > 0 && !localStorage.getItem(SETUP_STEP_KEY)) {
      localStorage.setItem(SETUP_STEP_KEY, String(disk.incompleteSetupStep));
    }
    if (Array.isArray(disk.profiles) && disk.profiles.length > 0 && !localStorage.getItem(PROFILES_KEY)) {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(disk.profiles));
    }
    if (disk.activeProfileId && !localStorage.getItem(ACTIVE_PROFILE_KEY)) {
      localStorage.setItem(ACTIVE_PROFILE_KEY, disk.activeProfileId);
    }
    if (disk.startupPrefs && typeof disk.startupPrefs === 'object') {
      const merged = { ...DEFAULT_STARTUP_PREFS, ...getStartupPrefs(), ...disk.startupPrefs };
      localStorage.setItem(STARTUP_PREFS_KEY, JSON.stringify(merged));
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function getStartupPrefs() {
  try {
    const raw = localStorage.getItem(STARTUP_PREFS_KEY);
    if (!raw) return { ...DEFAULT_STARTUP_PREFS };
    return { ...DEFAULT_STARTUP_PREFS, ...JSON.parse(raw) };
  } catch (e) {
    return { ...DEFAULT_STARTUP_PREFS };
  }
}

export function setStartupPrefs(partial = {}) {
  const next = { ...getStartupPrefs(), ...partial };
  try {
    localStorage.setItem(STARTUP_PREFS_KEY, JSON.stringify(next));
  } catch (e) {}
  persistStartupStateToDisk();
  return next;
}

export function getIncompleteSetupStep() {
  try {
    const v = localStorage.getItem(SETUP_STEP_KEY);
    return v ? Number(v) : 0;
  } catch (e) {
    return 0;
  }
}

export function setIncompleteSetupStep(step) {
  try {
    if (step === null || step === undefined) localStorage.removeItem(SETUP_STEP_KEY);
    else localStorage.setItem(SETUP_STEP_KEY, String(step));
  } catch (e) {}
  persistStartupStateToDisk();
}

export function getProfiles() {
  try {
    const raw = localStorage.getItem(PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(p => ({ ...p, avatar: sanitizeProfileAvatar(p.avatar), background: sanitizeProfileBackground(p.background) }));
      }
    }
  } catch (e) {}
  // Migrate legacy single-profile keys if setup was already completed
  const legacyName = localStorage.getItem(STORAGE_KEY);
  const legacyAvatar = localStorage.getItem(AVATAR_KEY);
  if (legacyName || localStorage.getItem(SETUP_COMPLETED_KEY) === 'true') {
    const now = new Date().toISOString();
    const migrated = [{
      id: 'profile_1',
      username: legacyName || DEFAULT_NAME,
      avatar: legacyAvatar || PS5_PRESET_AVATARS[0].url,
      background: DEFAULT_BACKGROUND,
      createdAt: now,
      lastUsedAt: now,
      preferences: {}
    }];
    try {
      localStorage.setItem(PROFILES_KEY, JSON.stringify(migrated));
      localStorage.setItem(ACTIVE_PROFILE_KEY, migrated[0].id);
    } catch (e) {}
    return migrated;
  }
  return [];
}

function saveProfiles(profiles) {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(profiles));
  } catch (e) {}
  persistStartupStateToDisk();
}

export function getActiveProfileId() {
  if (guestActive) return 'guest';
  try {
    return localStorage.getItem(ACTIVE_PROFILE_KEY) || getProfiles()[0]?.id || null;
  } catch (e) {
    return null;
  }
}

export function getActiveProfile() {
  if (guestActive && guestProfile) return guestProfile;
  const profiles = getProfiles();
  const id = getActiveProfileId();
  return profiles.find(p => p.id === id) || profiles[0] || null;
}

export function isGuestSession() {
  return guestActive;
}

export function createProfile({ username, avatar, background, preferences = {} }) {
  const cleanName = (username || '').trim().slice(0, 24) || DEFAULT_NAME;
  const cleanAvatar = avatar || PS5_PRESET_AVATARS[0].url;
  const profiles = getProfiles();
  const now = new Date().toISOString();
  const newProfile = {
    id: `profile_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    username: cleanName,
    avatar: cleanAvatar,
    background: sanitizeProfileBackground(background),
    createdAt: now,
    lastUsedAt: now,
    preferences
  };
  profiles.push(newProfile);
  saveProfiles(profiles);
  selectProfile(newProfile.id);
  return newProfile;
}

export function selectProfile(profileId) {
  const profiles = getProfiles();
  const target = profiles.find(p => p.id === profileId);
  if (!target) return null;
  guestActive = false;
  guestProfile = null;
  target.lastUsedAt = new Date().toISOString();
  saveProfiles(profiles);
  try {
    localStorage.setItem(ACTIVE_PROFILE_KEY, target.id);
    localStorage.setItem(STORAGE_KEY, target.username);
    localStorage.setItem(AVATAR_KEY, target.avatar);
    localStorage.setItem(BACKGROUND_KEY, sanitizeProfileBackground(target.background));
  } catch (e) {}
  updateAllAccountNameDisplays(target.username);
  updateAllAvatarDisplays(target.avatar);
  updateAllBackgroundDisplays(sanitizeProfileBackground(target.background));
  persistStartupStateToDisk();
  return target;
}

export function deleteProfile(profileId) {
  const profiles = getProfiles();
  if (profiles.length <= 1) {
    return { deleted: false, reason: 'last-profile' };
  }
  const idx = profiles.findIndex(p => p.id === profileId);
  if (idx === -1) {
    return { deleted: false, reason: 'not-found' };
  }
  const [removed] = profiles.splice(idx, 1);
  const wasActive = getActiveProfileId() === profileId || (() => {
    try { return localStorage.getItem(ACTIVE_PROFILE_KEY) === profileId; } catch (e) { return false; }
  })();

  saveProfiles(profiles);

  if (wasActive && profiles[0]) {
    selectProfile(profiles[0].id);
  } else {
    persistStartupStateToDisk();
  }

  return { deleted: true, removed, nextActive: getActiveProfile() };
}

export function enterGuestProfile() {
  guestActive = true;
  guestProfile = {
    id: 'guest',
    username: 'Guest User',
    avatar: PS5_PRESET_AVATARS[0].url,
    isGuest: true
  };
  updateAllAccountNameDisplays(guestProfile.username);
  updateAllAvatarDisplays(guestProfile.avatar);
  updateAllBackgroundDisplays(DEFAULT_BACKGROUND);
  return guestProfile;
}

export function isSafeCustomImageUrl(url) {
  return typeof url === 'string' && SAFE_DATA_IMAGE_RE.test(url.trim());
}

export function sanitizeProfileAvatar(url) {
  if (!url || typeof url !== 'string') return PS5_PRESET_AVATARS[0].url;
  const trimmed = url.trim();
  if (isSafeCustomImageUrl(trimmed)) return trimmed;
  if (LEGACY_VECTOR_AVATAR_RE.test(trimmed)) return PS5_PRESET_AVATARS[0].url;
  if (PS5_PRESET_AVATARS.some(av => av.url === trimmed)) return trimmed;
  if (/^\/assets\/(?:avatars\/games|games)\/.+\.(?:jpg|jpeg|png|webp)$/i.test(trimmed)) return trimmed;
  return PS5_PRESET_AVATARS[0].url;
}

export const PS5_PRESET_AVATARS = [
  { id: 'got', name: 'Jin Sakai (Ghost of Tsushima)', url: '/assets/avatars/games/got.jpg' },
  { id: 'gowragnarok', name: 'Kratos (God of War Ragnarök)', url: '/assets/avatars/games/gowragnarok.jpg' },
  { id: 'gow', name: 'Kratos & Atreus (God of War)', url: '/assets/avatars/games/gow.jpg' },
  { id: 'spiderman2', name: "Marvel's Spider-Man 2", url: '/assets/avatars/games/spiderman2.jpg' },
  { id: 'miles', name: 'Miles Morales', url: '/assets/avatars/games/miles.jpg' },
  { id: 'spiderman', name: 'Spider-Man', url: '/assets/avatars/games/spiderman.jpg' },
  { id: 'wukong', name: 'Destined One (Black Myth: Wukong)', url: '/assets/avatars/games/wukong.jpg' },
  { id: 're4', name: 'Leon (Resident Evil 4)', url: '/assets/avatars/games/re4.jpg' },
  { id: 'rerequiem', name: 'Grace (Resident Evil Requiem)', url: '/assets/avatars/games/rerequiem.jpg' },
  { id: 'tlou1', name: 'Ellie (The Last of Us Part I)', url: '/assets/avatars/games/tlou1.jpg' },
  { id: 'tlou2', name: 'Ellie (The Last of Us Part II)', url: '/assets/avatars/games/tlou2.jpg' },
  { id: 'rdr2', name: 'Arthur Morgan (RDR2)', url: '/assets/avatars/games/rdr2.jpg' },
  { id: 'rdr1', name: 'John Marston (RDR)', url: '/assets/avatars/games/rdr1.jpg' },
  { id: 'gtav_franklin', name: 'Franklin (GTA V)', url: '/assets/avatars/games/gtav_franklin.jpg' },
  { id: 'gtav_michael', name: 'Michael (GTA V)', url: '/assets/avatars/games/gtav_michael.jpg' },
  { id: 'gtav_trevor', name: 'Trevor (GTA V)', url: '/assets/avatars/games/gtav_trevor.jpg' },
  { id: 'alanwake2', name: 'Alan Wake 2', url: '/assets/avatars/games/alanwake2.jpg' },
  { id: 'dbzkakarot', name: 'Goku (DBZ: Kakarot)', url: '/assets/avatars/games/dbzkakarot.jpg' },
  { id: 'sparkingzero', name: 'Dragon Ball: Sparking! ZERO', url: '/assets/avatars/games/sparkingzero.jpg' },
  { id: 'haloinfinite', name: 'Master Chief (Halo Infinite)', url: '/assets/avatars/games/haloinfinite.jpg' },
  { id: 'starfield', name: 'Explorer (Starfield)', url: '/assets/avatars/games/starfield.jpg' },
  { id: 'callofduty', name: 'Operator (Call of Duty)', url: '/assets/avatars/games/callofduty.jpg' },
  { id: 'cs2', name: 'Counter-Strike 2', url: '/assets/avatars/games/cs2.jpg' },
  { id: 'valorant', name: 'VALORANT', url: '/assets/avatars/games/valorant.jpg' },
  { id: 'wutheringwaves', name: 'Rover (Wuthering Waves)', url: '/assets/avatars/games/wutheringwaves.jpg' },
  { id: 'pragmata', name: 'Diana (PRAGMATA)', url: '/assets/avatars/games/pragmata.jpg' },
  { id: 'aniimo', name: 'Aniimo', url: '/assets/avatars/games/aniimo.jpg' },
  { id: 'forza6', name: 'Forza Horizon 6', url: '/assets/avatars/games/forza6.jpg' },
  { id: 'forzahorizon5', name: 'Forza Horizon 5', url: '/assets/avatars/games/forzahorizon5.jpg' },
  { id: 'forzamotorsport', name: 'Forza Motorsport', url: '/assets/avatars/games/forzamotorsport.jpg' },
  { id: 'ride5', name: 'RIDE 5', url: '/assets/avatars/games/ride5.jpg' },
  { id: 'rocketleague', name: 'Rocket League', url: '/assets/avatars/games/rocketleague.jpg' },
  { id: 'asphaltlegends', name: 'Asphalt Legends', url: '/assets/avatars/games/asphaltlegends.jpg' },
  { id: 'minecraft', name: 'Minecraft', url: '/assets/avatars/games/minecraft.jpg' },
  { id: 'fallguys', name: 'Fall Guys', url: '/assets/avatars/games/fallguys.jpg' },
  { id: 'legobatman', name: 'LEGO Batman', url: '/assets/avatars/games/legobatman.jpg' },
  { id: 'seaofthieves', name: 'Sea of Thieves', url: '/assets/avatars/games/seaofthieves.jpg' },
  { id: 'skullandbones', name: 'Skull and Bones', url: '/assets/avatars/games/skullandbones.jpg' },
  { id: 'sandrock', name: 'My Time at Sandrock', url: '/assets/avatars/games/sandrock.jpg' },
  { id: 'vampir', name: 'Vampir', url: '/assets/avatars/games/vampir.jpg' }
];

export const PS5_PROFILE_BACKGROUNDS = [
  { id: 'got', name: 'Ghost of Tsushima', url: '/assets/games/got/hero.jpg' },
  { id: 'spiderman2', name: "Marvel's Spider-Man 2", url: '/assets/games/spiderman2/hero.jpg' },
  { id: 'spidermanmilesmorales', name: 'Spider-Man: Miles Morales', url: '/assets/games/spidermanmilesmorales/hero.jpg' },
  { id: 'spidermanremastered', name: 'Spider-Man Remastered', url: '/assets/games/spidermanremastered/hero.jpg' },
  { id: 'wukong', name: 'Black Myth: Wukong', url: '/assets/games/wukong/hero.jpg' },
  { id: 'gowragnarok', name: 'God of War Ragnarök', url: '/assets/games/gowragnarok/hero.jpg' },
  { id: 'gow', name: 'God of War', url: '/assets/games/gow/hero.jpg' },
  { id: 'tlou1', name: 'The Last of Us Part I', url: '/assets/games/tlou1/hero.jpg' },
  { id: 'tlou2', name: 'The Last of Us Part II', url: '/assets/games/tlou2/hero.jpg' },
  { id: 're4', name: 'Resident Evil 4', url: '/assets/games/re4/hero.jpg' },
  { id: 'rerequiem', name: 'Resident Evil Requiem', url: '/assets/games/rerequiem/hero.jpg' },
  { id: 'alanwake2', name: 'Alan Wake 2', url: '/assets/games/alanwake2/hero.jpg' },
  { id: 'gtav', name: 'Grand Theft Auto V', url: '/assets/games/gtav/hero.jpg' },
  { id: 'rdr2', name: 'Red Dead Redemption 2', url: '/assets/games/rdr2/hero.jpg' },
  { id: 'rdr1', name: 'Red Dead Redemption', url: '/assets/games/rdr1/hero.jpg' },
  { id: 'starfield', name: 'Starfield', url: '/assets/games/starfield/hero.jpg' },
  { id: 'forzahorizon5', name: 'Forza Horizon 5', url: '/assets/games/forzahorizon5/hero.jpg' },
  { id: 'forza6', name: 'Forza Horizon 6', url: '/assets/games/forza6/hero.jpg' },
  { id: 'forzamotorsport', name: 'Forza Motorsport', url: '/assets/games/forzamotorsport/hero.jpg' },
  { id: 'ride5', name: 'RIDE 5', url: '/assets/games/ride5/hero.jpg' },
  { id: 'asphaltlegends', name: 'Asphalt Legends', url: '/assets/games/asphaltlegends/hero.jpg' },
  { id: 'rocketleague', name: 'Rocket League', url: '/assets/games/rocketleague/hero.jpg' },
  { id: 'eafc27', name: 'EA SPORTS FC 27', url: '/assets/games/eafc27/hero.jpg' },
  { id: 'fortnite', name: 'Fortnite', url: '/assets/games/fortnite/hero.jpg' },
  { id: 'valorant', name: 'VALORANT', url: '/assets/games/valorant/hero.jpg' },
  { id: 'cs2', name: 'Counter-Strike 2', url: '/assets/games/cs2/hero.jpg' },
  { id: 'callofduty', name: 'Call of Duty', url: '/assets/games/callofduty/hero.jpg' },
  { id: 'haloinfinite', name: 'Halo Infinite', url: '/assets/games/haloinfinite/hero.jpg' },
  { id: 'wutheringwaves', name: 'Wuthering Waves', url: '/assets/games/wutheringwaves/hero.jpg' },
  { id: 'sparkingzero', name: 'Dragon Ball: Sparking! ZERO', url: '/assets/games/sparkingzero/hero.jpg' },
  { id: 'dbzkakarot', name: 'Dragon Ball Z: Kakarot', url: '/assets/games/dbzkakarot/hero.jpg' },
  { id: 'pragmata', name: 'PRAGMATA', url: '/assets/games/pragmata/hero.jpg' },
  { id: 'seaofthieves', name: 'Sea of Thieves', url: '/assets/games/seaofthieves/hero.jpg' },
  { id: 'skullandbones', name: 'Skull and Bones', url: '/assets/games/skullandbones/hero.jpg' },
  { id: 'minecraft', name: 'Minecraft', url: '/assets/games/minecraft/hero.jpg' },
  { id: 'roblox', name: 'Roblox', url: '/assets/games/roblox/hero.jpg' },
  { id: 'fallguys', name: 'Fall Guys', url: '/assets/games/fallguys/hero.jpg' },
  { id: 'plateup', name: 'PlateUp!', url: '/assets/games/plateup/hero.jpg' },
  { id: 'aniimo', name: 'Aniimo', url: '/assets/games/aniimo/hero.jpg' },
  { id: 'sandrock', name: 'My Time at Sandrock', url: '/assets/games/sandrock/hero.jpg' },
  { id: 'sandrockmultiplayer', name: 'Sandrock Online', url: '/assets/games/sandrockmultiplayer/hero.jpg' },
  { id: 'legobatman', name: 'LEGO Batman', url: '/assets/games/legobatman/hero.jpg' },
  { id: 'rivercitygirls2', name: 'River City Girls 2', url: '/assets/games/rivercitygirls2/hero.jpg' },
  { id: 'retroclassics', name: 'Retro Classics', url: '/assets/games/retroclassics/hero.jpg' },
  { id: 'vampir', name: 'Vampir', url: '/assets/games/vampir/hero.jpg' },
  { id: 'ihavenomouth', name: 'I Have No Mouth', url: '/assets/games/ihavenomouth/hero.jpg' }
];

export function sanitizeProfileBackground(url) {
  if (!url || typeof url !== 'string') return DEFAULT_BACKGROUND;
  const trimmed = url.trim();
  if (isSafeCustomImageUrl(trimmed)) return trimmed;
  return PS5_PROFILE_BACKGROUNDS.some(bg => bg.url === trimmed) ? trimmed : DEFAULT_BACKGROUND;
}

function getCustomMediaList(storageKey) {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.id === 'string' && isSafeCustomImageUrl(item.url));
  } catch (e) {
    return [];
  }
}

function saveCustomMediaList(storageKey, items, maxItems) {
  const trimmed = items.slice(0, maxItems);
  try {
    localStorage.setItem(storageKey, JSON.stringify(trimmed));
    return trimmed;
  } catch (e) {
    if (trimmed.length > 1) {
      const onlyNewest = [trimmed[0]];
      try {
        localStorage.setItem(storageKey, JSON.stringify(onlyNewest));
        return onlyNewest;
      } catch (err) {}
    }
    throw new Error('Storage is full. Remove an older custom image first.');
  }
}

export function getCustomAvatars() {
  return getCustomMediaList(CUSTOM_AVATARS_KEY);
}

export function getCustomBackgrounds() {
  return getCustomMediaList(CUSTOM_BACKGROUNDS_KEY);
}

function processCustomImageFile(file, { maxWidth = 256, maxHeight = 256, squareCrop = false, mimeType = 'image/jpeg', quality = 0.86 } = {}) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('No image selected.'));
    if (!ALLOWED_UPLOAD_TYPES.has(String(file.type || '').toLowerCase())) {
      return reject(new Error('Choose a PNG, JPG, WebP, or GIF image.'));
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return reject(new Error('Image must be 20 MB or smaller.'));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not load image file.'));
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Canvas not available.'));

          if (squareCrop) {
            const side = Math.min(img.naturalWidth, img.naturalHeight);
            const sx = Math.max(0, Math.round((img.naturalWidth - side) / 2));
            const sy = Math.max(0, Math.round((img.naturalHeight - side) / 2));
            const outSize = Math.min(maxWidth, side || maxWidth);
            canvas.width = outSize;
            canvas.height = outSize;
            ctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);
          } else {
            const scale = Math.min(1, maxWidth / (img.naturalWidth || maxWidth), maxHeight / (img.naturalHeight || maxHeight));
            canvas.width = Math.max(1, Math.round((img.naturalWidth || maxWidth) * scale));
            canvas.height = Math.max(1, Math.round((img.naturalHeight || maxHeight) * scale));
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          }

          let dataUrl = canvas.toDataURL(mimeType, quality);
          if (!isSafeCustomImageUrl(dataUrl)) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          if (!isSafeCustomImageUrl(dataUrl)) {
            return reject(new Error('Could not convert image.'));
          }
          resolve(dataUrl);
        } catch (err) {
          reject(new Error('Could not process image.'));
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function getProfileBackground() {
  try {
    return sanitizeProfileBackground(localStorage.getItem(BACKGROUND_KEY));
  } catch (e) {
    return DEFAULT_BACKGROUND;
  }
}

export function setProfileBackground(url) {
  if (!url) return false;
  const cleanUrl = sanitizeProfileBackground(url);
  if (!guestActive) {
    try {
      localStorage.setItem(BACKGROUND_KEY, cleanUrl);
    } catch (e) {}
    const profiles = getProfiles();
    const activeId = getActiveProfileId();
    const active = profiles.find(p => p.id === activeId);
    if (active) {
      active.background = cleanUrl;
      saveProfiles(profiles);
    }
  }
  updateAllBackgroundDisplays(cleanUrl);
  return true;
}

export function updateAllBackgroundDisplays(url = getProfileBackground()) {
  const heroBg = document.getElementById('profile-hero-bg');
  if (heroBg) {
    heroBg.style.backgroundImage = `url("${sanitizeProfileBackground(url)}")`;
  }
}

export function getAccountName() {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_NAME;
  } catch (e) {
    return DEFAULT_NAME;
  }
}

export function setAccountName(newName) {
  const trimmed = (newName || '').trim();
  if (!trimmed || trimmed.length < 2) {
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: "⚠️ Invalid Player Name",
        subtitle: "Player name must be at least 2 characters long."
      }
    }));
    return false;
  }

  const finalName = trimmed.slice(0, 24);

  if (!guestActive) {
    try {
      localStorage.setItem(STORAGE_KEY, finalName);
    } catch (e) {}
    const profiles = getProfiles();
    const activeId = getActiveProfileId();
    const active = profiles.find(p => p.id === activeId);
    if (active) {
      active.username = finalName;
      saveProfiles(profiles);
    }
  } else if (guestProfile) {
    guestProfile.username = finalName;
  }

  updateAllAccountNameDisplays(finalName);

  try {
    ps5Audio.playSelectChime();
  } catch (e) {}

  window.dispatchEvent(new CustomEvent('ps5-show-notification', {
    detail: {
      title: "🎮 Player Name Updated",
      subtitle: `Your player name is now: ${finalName}`
    }
  }));

  return true;
}

export function getAccountAvatar() {
  try {
    return sanitizeProfileAvatar(localStorage.getItem(AVATAR_KEY));
  } catch (e) {
    return PS5_PRESET_AVATARS[0].url;
  }
}

export function setAccountAvatar(avatarUrl) {
  if (!avatarUrl) return false;
  if (!guestActive) {
    try {
      localStorage.setItem(AVATAR_KEY, avatarUrl);
    } catch (e) {}
    const profiles = getProfiles();
    const activeId = getActiveProfileId();
    const active = profiles.find(p => p.id === activeId);
    if (active) {
      active.avatar = avatarUrl;
      saveProfiles(profiles);
    }
  } else if (guestProfile) {
    guestProfile.avatar = avatarUrl;
  }
  updateAllAvatarDisplays(avatarUrl);
  return true;
}

export function updateAllAccountNameDisplays(name = getAccountName()) {
  const headerName = document.getElementById('ps5-header-profile-name');
  if (headerName) headerName.textContent = name;

  const modalName = document.getElementById('ps5-modal-profile-name');
  if (modalName) modalName.textContent = name;

  const settingsTag = document.getElementById('current-account-name-tag');
  if (settingsTag) settingsTag.textContent = name;

  const settingsHeaderName = document.getElementById('ps5-settings-header-name');
  if (settingsHeaderName) settingsHeaderName.textContent = name;
}

export function updateAllAvatarDisplays(avatarUrl = getAccountAvatar()) {
  document.querySelectorAll('.ps5-avatar-img, .profile-avatar-large img').forEach(img => {
    img.src = avatarUrl;
  });

  // Home-screen profile badge: the markup starts as a gradient disc with a "P"
  // initial. Swap it to the selected avatar so the HUD matches the profile screen.
  const headerDisc = document.getElementById('ps5-header-avatar-disc');
  if (headerDisc && avatarUrl) {
    headerDisc.style.backgroundImage = `url("${avatarUrl}"), linear-gradient(135deg, #3b82f6, #7c3aed)`;
    headerDisc.style.backgroundSize = 'cover';
    headerDisc.style.backgroundPosition = 'center';
    headerDisc.style.backgroundRepeat = 'no-repeat';
    const initial = headerDisc.querySelector('.ps5-avatar-initial');
    if (initial) initial.style.display = 'none';
  }
}

export function isSetupCompleted() {
  try {
    return localStorage.getItem(SETUP_COMPLETED_KEY) === 'true';
  } catch (e) {
    return false;
  }
}

export function setSetupCompleted(completed = true) {
  try {
    if (completed) {
      localStorage.setItem(SETUP_COMPLETED_KEY, 'true');
      localStorage.removeItem(SETUP_STEP_KEY);
    } else {
      localStorage.removeItem(SETUP_COMPLETED_KEY);
      localStorage.removeItem(SETUP_STEP_KEY);
    }
  } catch (e) {}
  persistStartupStateToDisk();
}

export function showSetupScreen() {
  const setupScreen = document.getElementById('ps5-setup-screen');
  if (!setupScreen) return;

  setupScreen.style.display = 'flex';
  setupScreen.classList.remove('hidden', 'fade-out');

  // Populate avatar options
  const avatarRow = document.getElementById('ps5-setup-avatar-row');
  let currentAvatarUrl = getAccountAvatar();

  if (avatarRow) {
    avatarRow.innerHTML = PS5_PRESET_AVATARS.map(avatar => `
      <div class="ps5-setup-avatar-item ${avatar.url === currentAvatarUrl ? 'selected' : ''}" data-avatar-url="${avatar.url}" title="${avatar.name}">
        <img src="${avatar.url}" alt="${avatar.name}" loading="lazy" decoding="async" />
      </div>
    `).join('');

    avatarRow.querySelectorAll('.ps5-setup-avatar-item').forEach(item => {
      item.addEventListener('click', () => {
        avatarRow.querySelectorAll('.ps5-setup-avatar-item').forEach(i => i.classList.remove('selected'));
        item.classList.add('selected');
        currentAvatarUrl = item.getAttribute('data-avatar-url');
        try { ps5Audio.playNavTick(); } catch (e) {}
      });
    });
  }

  // Pre-fill input
  const nameInput = document.getElementById('ps5-setup-input-name');
  if (nameInput) {
    // If electronAPI has system info with user, prefill it if not customized
    if (typeof window !== 'undefined' && window.electronAPI?.getSystemInfo) {
      window.electronAPI.getSystemInfo().then(info => {
        if (info?.user && (!nameInput.value || nameInput.value === DEFAULT_NAME)) {
          nameInput.value = info.user;
          nameInput.placeholder = info.user;
        }
      }).catch(() => {});
    } else {
      const existing = getAccountName();
      if (existing && existing !== DEFAULT_NAME) {
        nameInput.value = existing;
      }
    }

    setTimeout(() => {
      nameInput.focus();
      nameInput.select();
    }, 150);
  }

  // Handle confirmation
  const submitBtn = document.getElementById('btn-submit-ps5-setup');
  const doSubmit = () => {
    const rawVal = nameInput ? nameInput.value.trim() : '';
    const finalName = rawVal && rawVal.length >= 2 ? rawVal : (nameInput?.placeholder || 'MYRAA Player');
    
    setAccountName(finalName);
    setAccountAvatar(currentAvatarUrl);
    setSetupCompleted(true);

    try { ps5Audio.playSelectChime(); } catch (e) {}

    setupScreen.classList.add('fade-out');
    setTimeout(() => {
      setupScreen.style.display = 'none';
      setupScreen.classList.remove('fade-out');
    }, 700);

    // Automatically synchronize all of friend's laptop game stores (Steam, Xbox, Epic Games)
    syncPCGames(false).catch(() => {});

    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: `👋 Welcome to PlayStation®5, ${finalName}!`,
        subtitle: "Setup completed! All Steam, Xbox & Epic games synchronized."
      }
    }));
  };

  if (submitBtn) {
    submitBtn.onclick = (e) => {
      e.preventDefault();
      doSubmit();
    };
  }

  if (nameInput) {
    nameInput.onkeydown = (e) => {
      if (e.key === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        doSubmit();
      }
    };
  }
}

const XP_PER_LEVEL = 500;
const FALLBACK_GAME_COVER = '/assets/games/explore/hero.svg';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isLibraryGame(g) {
  return Boolean(g && !g.isExplore && !g.isStore && !g.isLibrary && g.type !== 'media');
}

function isSyncedTrophies(tr) {
  if (!tr || typeof tr !== 'object') return false;
  if (typeof tr.source === 'string' && tr.source.trim().length > 0) return true;
  const total = Number(tr.total);
  return Number.isFinite(total) && total > 0 && tr.unlocked !== undefined;
}

function getGamePlaytimeMinutes(game) {
  const numeric = Number(game?.playtimeMinutes);
  if (Number.isFinite(numeric) && numeric > 0) return numeric;
  const label = String(game?.playTime || game?.playtime || '').trim();
  if (!label) return 0;
  let total = 0;
  const hrsMatch = label.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h\b)/i);
  const minsMatch = label.match(/(\d+(?:\.\d+)?)\s*(?:mins?|minutes?|m\b)/i);
  if (hrsMatch) total += Number(hrsMatch[1]) * 60;
  if (minsMatch) total += Number(minsMatch[1]);
  return Number.isFinite(total) && total > 0 ? total : 0;
}

function formatTotalPlaytime(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  if (minutes < 60) return `${Math.round(minutes)} mins`;
  const hrs = minutes / 60;
  const rounded = hrs >= 10 ? Math.round(hrs) : Math.round(hrs * 10) / 10;
  return `${rounded.toLocaleString()} ${rounded === 1 ? 'hour' : 'hours'}`;
}

function formatRarityPct(pct) {
  const val = Number(pct);
  if (!Number.isFinite(val)) return '';
  return `${val < 10 ? val.toFixed(1) : Math.round(val)}%`;
}

function getRarityTierLabel(pct) {
  const val = Number(pct);
  if (!Number.isFinite(val)) return '';
  if (val <= 5) return 'Ultra Rare';
  if (val <= 15) return 'Very Rare';
  if (val <= 50) return 'Rare';
  return 'Common';
}

export function computeProfileStats(rawGames = getPS5Games()) {
  const games = (Array.isArray(rawGames) ? rawGames : []).filter(isLibraryGame);
  const installedGames = games.filter(g => Boolean(g.installed));
  const totalMinutes = games.reduce((sum, g) => sum + getGamePlaytimeMinutes(g), 0);

  let platinum = 0;
  let gold = 0;
  let silver = 0;
  let bronze = 0;
  let syncedCount = 0;
  let rarestEntry = null;
  let platinumGame = null;
  let topProgressGame = null;

  for (const g of games) {
    if (!isSyncedTrophies(g.trophies)) continue;
    const tr = g.trophies;
    const gPlat = Math.max(0, Number(tr.platinum) || 0);
    const gGold = Math.max(0, Number(tr.gold) || 0);
    const gSilver = Math.max(0, Number(tr.silver) || 0);
    const gBronze = Math.max(0, Number(tr.bronze) || 0);
    const unlocked = Math.max(0, Number(tr.unlocked) || (gGold + gSilver + gBronze));
    const total = Math.max(unlocked, Number(tr.total) || 0);
    const pct = total > 0
      ? Math.min(100, Math.round(Number.isFinite(Number(tr.progressPercent)) ? Number(tr.progressPercent) : (unlocked / total) * 100))
      : 0;

    syncedCount += 1;
    platinum += gPlat;
    gold += gGold;
    silver += gSilver;
    bronze += gBronze;

    const r = tr.rarestAchievement;
    const rPct = Number(r?.percent);
    if (r?.name && Number.isFinite(rPct) && rPct >= 0 && rPct <= 100) {
      if (!rarestEntry || rPct < rarestEntry.percent) {
        rarestEntry = { name: String(r.name), percent: rPct, gameTitle: g.title || 'Game' };
      }
    }

    if (gPlat > 0 && (!platinumGame || unlocked > platinumGame.unlocked)) {
      platinumGame = { gameTitle: g.title || 'Game', unlocked, total };
    }

    if (unlocked > 0) {
      if (
        !topProgressGame ||
        pct > topProgressGame.pct ||
        (pct === topProgressGame.pct && unlocked > topProgressGame.unlocked)
      ) {
        topProgressGame = { gameTitle: g.title || 'Game', pct, unlocked, total };
      }
    }
  }

  const totalTrophies = platinum + gold + silver + bronze;
  const totalXp = platinum * 300 + gold * 90 + silver * 30 + bronze * 15;
  const level = 1 + Math.floor(totalXp / XP_PER_LEVEL);
  const xpInLevel = totalXp % XP_PER_LEVEL;
  const levelPct = Math.round((xpInLevel / XP_PER_LEVEL) * 100);

  let rarestCard;
  if (rarestEntry) {
    rarestCard = {
      label: 'RAREST TROPHY',
      name: rarestEntry.name,
      sub: `${rarestEntry.gameTitle} · ${formatRarityPct(rarestEntry.percent)} ${getRarityTierLabel(rarestEntry.percent)}`
    };
  } else if (platinumGame) {
    rarestCard = {
      label: 'PLATINUM EARNED',
      name: platinumGame.gameTitle,
      sub: `100% · ${platinumGame.unlocked} / ${platinumGame.total} achievements`
    };
  } else if (topProgressGame) {
    rarestCard = {
      label: 'TOP PROGRESS',
      name: topProgressGame.gameTitle,
      sub: `${topProgressGame.pct}% · ${topProgressGame.unlocked} / ${topProgressGame.total} achievements`
    };
  } else {
    rarestCard = {
      label: 'RAREST TROPHY',
      name: 'No achievements yet',
      sub: 'Click Sync Trophies to pull store stats'
    };
  }

  const wallPool = installedGames.length > 0
    ? installedGames
    : games.filter(g => isSyncedTrophies(g.trophies) && (Number(g.trophies.total) || 0) > 0);

  const wallGames = [...wallPool]
    .sort((a, b) => {
      const aSynced = isSyncedTrophies(a.trophies) && (Number(a.trophies.total) || 0) > 0 ? 1 : 0;
      const bSynced = isSyncedTrophies(b.trophies) && (Number(b.trophies.total) || 0) > 0 ? 1 : 0;
      if (bSynced !== aSynced) return bSynced - aSynced;
      if (aSynced && bSynced) {
        const aPlat = Number(a.trophies.platinum) || 0;
        const bPlat = Number(b.trophies.platinum) || 0;
        if (bPlat !== aPlat) return bPlat - aPlat;
        const aPct = Number(a.trophies.progressPercent) || 0;
        const bPct = Number(b.trophies.progressPercent) || 0;
        if (bPct !== aPct) return bPct - aPct;
        const aUnl = Number(a.trophies.unlocked) || 0;
        const bUnl = Number(b.trophies.unlocked) || 0;
        if (bUnl !== aUnl) return bUnl - aUnl;
      }
      const timeDiff = getGamePlaytimeMinutes(b) - getGamePlaytimeMinutes(a);
      if (timeDiff !== 0) return timeDiff;
      return String(a.title || '').localeCompare(String(b.title || ''));
    })
    .slice(0, 5);

  return {
    gameCount: games.length,
    installedCount: installedGames.length,
    totalMinutes,
    playtimeLabel: formatTotalPlaytime(totalMinutes),
    syncedCount,
    platinum,
    gold,
    silver,
    bronze,
    total: totalTrophies,
    level,
    xpInLevel,
    xpPerLevel: XP_PER_LEVEL,
    levelPct,
    rarestCard,
    wallGames
  };
}

export function renderProfileStats() {
  const stats = computeProfileStats();

  const metaSummary = document.getElementById('profile-meta-summary');
  if (metaSummary) {
    if (stats.gameCount === 0) {
      metaSummary.textContent = 'No games synced yet';
    } else {
      const parts = [`${stats.installedCount} installed`];
      if (stats.playtimeLabel) {
        parts.push(stats.playtimeLabel);
      } else if (stats.gameCount > stats.installedCount) {
        parts.push(`${stats.gameCount} in library`);
      }
      metaSummary.textContent = parts.join(' · ');
    }
  }

  const levelLabel = document.getElementById('profile-level-label');
  if (levelLabel) levelLabel.textContent = `LEVEL ${stats.level}`;

  const levelBarFill = document.getElementById('profile-level-bar-fill');
  if (levelBarFill) levelBarFill.style.width = `${stats.levelPct}%`;

  const levelXp = document.getElementById('profile-level-xp');
  if (levelXp) {
    levelXp.textContent = `${stats.levelPct}% · ${stats.xpInLevel.toLocaleString()} / ${stats.xpPerLevel.toLocaleString()} XP`;
  }

  const rarestLabel = document.getElementById('profile-rarest-label');
  if (rarestLabel) rarestLabel.textContent = stats.rarestCard.label;
  const rarestName = document.getElementById('profile-rarest-name');
  if (rarestName) rarestName.textContent = stats.rarestCard.name;
  const rarestSub = document.getElementById('profile-rarest-sub');
  if (rarestSub) rarestSub.textContent = stats.rarestCard.sub;

  const setCount = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = Number(val).toLocaleString();
  };
  setCount('profile-count-total', stats.total);
  setCount('profile-count-plat', stats.platinum);
  setCount('profile-count-gold', stats.gold);
  setCount('profile-count-silver', stats.silver);
  setCount('profile-count-bronze', stats.bronze);

  const wall = document.getElementById('profile-games-wall');
  if (wall) {
    if (stats.wallGames.length === 0) {
      wall.innerHTML = `
        <div class="profile-game-empty">
          No installed games detected yet. Sync your game stores to build your Game Wall.
        </div>
      `;
    } else {
      wall.innerHTML = stats.wallGames.map((g) => {
        const synced = isSyncedTrophies(g.trophies) && (Number(g.trophies.total) || 0) > 0;
        const tr = synced ? g.trophies : null;
        const unlocked = tr ? Math.max(0, Number(tr.unlocked) || 0) : 0;
        const total = tr ? Math.max(unlocked, Number(tr.total) || 0) : 0;
        const pct = tr
          ? Math.min(100, Math.round(Number.isFinite(Number(tr.progressPercent)) ? Number(tr.progressPercent) : (total > 0 ? (unlocked / total) * 100 : 0)))
          : 0;
        const hasPlat = Boolean(tr && Number(tr.platinum) > 0);
        const cover = g.tileIcon || g.heroBg || FALLBACK_GAME_COVER;
        const title = g.title || 'Game';
        const playtime = formatTotalPlaytime(getGamePlaytimeMinutes(g));
        const subText = tr
          ? `${unlocked} / ${total} achievements`
          : (playtime ? playtime : (g.installed ? 'Installed' : 'Synced'));

        return `
          <div class="profile-game${hasPlat ? ' done' : ''}" tabindex="0">
            <div class="cover">
              <img src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" />
              ${hasPlat ? '<span class="medal-tag"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#profile-i-trophy"/></svg>PLATINUM</span>' : ''}
              <span class="pct${tr ? '' : ' is-muted'}">${tr ? `${pct}<small>%</small>` : '—'}</span>
            </div>
            <div class="title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
            <div class="sub">${escapeHtml(subText)}</div>
            <div class="mini-track"><i style="width:${pct}%"></i></div>
          </div>
        `;
      }).join('');
    }
  }

  return stats;
}

export function initProfileManager() {
  // 1. Initial display sync from localStorage & live library stats
  const currentName = getAccountName();
  updateAllAccountNameDisplays(currentName);
  updateAllAvatarDisplays();
  updateAllBackgroundDisplays();
  renderProfileStats();

  window.addEventListener('ps5-store-stats-updated', () => renderProfileStats());
  window.addEventListener('ps5-profile-opened', () => renderProfileStats());

  // 2. Wire Profile Modal Edit Elements
  const editBtn = document.getElementById('btn-edit-profile-name');
  const cancelBtn = document.getElementById('btn-cancel-profile-name');
  const form = document.getElementById('profile-name-edit-form');
  const input = document.getElementById('profile-name-input');
  const displayRow = document.getElementById('profile-name-display-row');
  const settingsAccountBtn = document.getElementById('setting-account-name-btn');
  const settingFirstBootBtn = document.getElementById('setting-first-boot-btn');

  function showEditForm() {
    if (!form || !displayRow || !input) return;
    input.value = getAccountName();
    displayRow.style.display = 'none';
    form.style.display = 'flex';
    setTimeout(() => {
      input.focus();
      input.select();
    }, 50);
  }

  function hideEditForm() {
    if (!form || !displayRow) return;
    form.style.display = 'none';
    displayRow.style.display = 'flex';
  }

  const switchProfileBtn = document.getElementById('btn-switch-profile');
  if (switchProfileBtn) {
    switchProfileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideEditForm();
      closeActiveOverlay(false);
      openAccountSwitcher();
    });
  }

  if (editBtn) {
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try { ps5Audio.playNavTick(); } catch (err) {}
      showEditForm();
    });
  }

  if (cancelBtn) {
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try { ps5Audio.playBackCancel(); } catch (err) {}
      hideEditForm();
    });
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const newName = input?.value;
      if (setAccountName(newName)) {
        hideEditForm();
      }
    });
  }

  // Handle Escape key to cancel edit
  if (input) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        try { ps5Audio.playBackCancel(); } catch (err) {}
        hideEditForm();
      }
    });
  }

  // 3. Avatar & Background Picker in Profile Modal (single button with 2 sub-tabs + custom upload)
  const avatarToggleBtn = document.getElementById('btn-toggle-avatar-picker');
  const avatarTray = document.getElementById('profile-avatar-picker-tray');
  const pickerScroll = document.getElementById('profile-picker-scroll');
  const avatarGrid = document.getElementById('profile-avatar-grid');
  const bgGrid = document.getElementById('profile-bg-grid');
  const customAvatarInput = document.getElementById('profile-custom-avatar-input');
  const customBgInput = document.getElementById('profile-custom-bg-input');
  const pickerTabs = avatarTray ? Array.from(avatarTray.querySelectorAll('[data-picker-tab]')) : [];
  const pickerHint = avatarTray ? avatarTray.querySelector('.profile-picker-hint') : null;
  let activePickerTab = 'avatars';

  function updatePickerHint() {
    if (!pickerHint) return;
    if (activePickerTab === 'avatars') {
      const total = getCustomAvatars().length + PS5_PRESET_AVATARS.length;
      pickerHint.textContent = `${total} avatars · Pick or add custom`;
    } else {
      const total = getCustomBackgrounds().length + PS5_PROFILE_BACKGROUNDS.length;
      pickerHint.textContent = `${total} backgrounds · Pick or add custom`;
    }
  }

  function setPickerTab(tab) {
    if (!avatarTray) return;
    activePickerTab = tab === 'backgrounds' ? 'backgrounds' : 'avatars';
    pickerTabs.forEach(t => t.classList.toggle('active', t.getAttribute('data-picker-tab') === activePickerTab));
    if (avatarGrid) avatarGrid.style.display = activePickerTab === 'avatars' ? '' : 'none';
    if (bgGrid) bgGrid.style.display = activePickerTab === 'backgrounds' ? '' : 'none';
    if (pickerScroll) pickerScroll.scrollTop = 0;
    updatePickerHint();
  }

  function renderAvatarPickerGrid() {
    if (!avatarGrid) return;
    const currentAvatar = getAccountAvatar();
    const customAvatars = getCustomAvatars();

    const addTileHtml = `
      <button type="button" class="profile-avatar-add-btn" id="btn-add-custom-avatar" title="Add custom avatar image" aria-label="Add custom avatar">
        <span class="add-plus" aria-hidden="true">+</span>
      </button>
    `;

    const customHtml = customAvatars.map(av => `
      <div class="profile-avatar-slot">
        <div class="profile-avatar-option ${av.url === currentAvatar ? 'selected' : ''}" data-avatar-url="${escapeHtml(av.url)}" title="${escapeHtml(av.name || 'Custom Avatar')}" tabindex="0" role="button">
          <img src="${escapeHtml(av.url)}" alt="${escapeHtml(av.name || 'Custom Avatar')}" loading="lazy" decoding="async" />
        </div>
        <button type="button" class="profile-custom-remove-btn" data-remove-custom-avatar="${escapeHtml(av.id)}" title="Remove custom avatar" aria-label="Remove custom avatar">×</button>
      </div>
    `).join('');

    const presetHtml = PS5_PRESET_AVATARS.map(av => `
      <div class="profile-avatar-option ${av.url === currentAvatar ? 'selected' : ''}" data-avatar-url="${escapeHtml(av.url)}" title="${escapeHtml(av.name)}" tabindex="0" role="button">
        <img src="${escapeHtml(av.url)}" alt="${escapeHtml(av.name)}" loading="lazy" decoding="async" />
      </div>
    `).join('');

    avatarGrid.innerHTML = addTileHtml + customHtml + presetHtml;

    avatarGrid.querySelector('#btn-add-custom-avatar')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (customAvatarInput) {
        customAvatarInput.value = '';
        customAvatarInput.click();
      }
    });

    avatarGrid.querySelectorAll('[data-remove-custom-avatar]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-remove-custom-avatar');
        const list = getCustomAvatars();
        const removed = list.find(item => item.id === id);
        const next = list.filter(item => item.id !== id);
        try { localStorage.setItem(CUSTOM_AVATARS_KEY, JSON.stringify(next)); } catch (err) {}
        if (removed && getAccountAvatar() === removed.url) {
          setAccountAvatar(PS5_PRESET_AVATARS[0].url);
        }
        renderAvatarPickerGrid();
        updatePickerHint();
        try { ps5Audio.playBackCancel(); } catch (err) {}
      });
    });

    avatarGrid.querySelectorAll('.profile-avatar-option').forEach(opt => {
      const selectAvatar = () => {
        const url = opt.getAttribute('data-avatar-url');
        if (url) {
          setAccountAvatar(url);
          avatarGrid.querySelectorAll('.profile-avatar-option').forEach(o => o.classList.remove('selected'));
          opt.classList.add('selected');
          try { ps5Audio.playNavTick(); } catch (err) {}
          window.dispatchEvent(new CustomEvent('ps5-show-notification', {
            detail: {
              title: "👤 Avatar Updated",
              subtitle: "Profile avatar updated across all MYRAA screens."
            }
          }));
        }
      };

      opt.addEventListener('click', selectAvatar);
      opt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectAvatar();
        }
      });
    });
  }

  function renderBackgroundPickerGrid() {
    if (!bgGrid) return;
    const currentBg = getProfileBackground();
    const customBgs = getCustomBackgrounds();

    const addTileHtml = `
      <button type="button" class="profile-bg-add-btn" id="btn-add-custom-bg" title="Add custom background image">
        <span class="add-plus" aria-hidden="true">+</span>
        <span class="add-label">Add Custom</span>
      </button>
    `;

    const customHtml = customBgs.map(bg => `
      <div class="profile-bg-slot">
        <button type="button" class="profile-bg-option ${bg.url === currentBg ? 'selected' : ''}" data-bg-url="${escapeHtml(bg.url)}" title="${escapeHtml(bg.name || 'Custom Background')}">
          <img src="${escapeHtml(bg.url)}" alt="${escapeHtml(bg.name || 'Custom Background')}" loading="lazy" decoding="async" />
          <span>${escapeHtml(bg.name || 'Custom')}</span>
        </button>
        <button type="button" class="profile-custom-remove-btn" data-remove-custom-bg="${escapeHtml(bg.id)}" title="Remove custom background" aria-label="Remove custom background">×</button>
      </div>
    `).join('');

    const presetHtml = PS5_PROFILE_BACKGROUNDS.map(bg => `
      <button type="button" class="profile-bg-option ${bg.url === currentBg ? 'selected' : ''}" data-bg-url="${escapeHtml(bg.url)}" title="${escapeHtml(bg.name)}">
        <img src="${escapeHtml(bg.url)}" alt="${escapeHtml(bg.name)}" loading="lazy" decoding="async" />
        <span>${escapeHtml(bg.name)}</span>
      </button>
    `).join('');

    bgGrid.innerHTML = addTileHtml + customHtml + presetHtml;

    bgGrid.querySelector('#btn-add-custom-bg')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (customBgInput) {
        customBgInput.value = '';
        customBgInput.click();
      }
    });

    bgGrid.querySelectorAll('[data-remove-custom-bg]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-remove-custom-bg');
        const list = getCustomBackgrounds();
        const removed = list.find(item => item.id === id);
        const next = list.filter(item => item.id !== id);
        try { localStorage.setItem(CUSTOM_BACKGROUNDS_KEY, JSON.stringify(next)); } catch (err) {}
        if (removed && getProfileBackground() === removed.url) {
          setProfileBackground(DEFAULT_BACKGROUND);
        }
        renderBackgroundPickerGrid();
        updatePickerHint();
        try { ps5Audio.playBackCancel(); } catch (err) {}
      });
    });

    bgGrid.querySelectorAll('.profile-bg-option').forEach(opt => {
      opt.addEventListener('click', () => {
        const url = opt.getAttribute('data-bg-url');
        if (!url) return;
        setProfileBackground(url);
        bgGrid.querySelectorAll('.profile-bg-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        try { ps5Audio.playNavTick(); } catch (err) {}
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "🖼️ Background Updated",
            subtitle: "Profile background updated."
          }
        }));
      });
    });
  }

  if (customAvatarInput) {
    customAvatarInput.addEventListener('change', async () => {
      const file = customAvatarInput.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await processCustomImageFile(file, {
          maxWidth: 256,
          maxHeight: 256,
          squareCrop: true,
          mimeType: 'image/webp',
          quality: 0.86
        });
        const label = String(file.name || 'Custom Avatar').replace(/\.[^.]+$/, '').slice(0, 28) || 'Custom Avatar';
        const item = { id: `cav_${Date.now()}`, name: label, url: dataUrl };
        saveCustomMediaList(CUSTOM_AVATARS_KEY, [item, ...getCustomAvatars()], MAX_CUSTOM_AVATARS);
        setAccountAvatar(dataUrl);
        renderAvatarPickerGrid();
        updatePickerHint();
        try { ps5Audio.playSelectChime(); } catch (err) {}
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "👤 Custom Avatar Added",
            subtitle: `${label} is now your profile avatar.`
          }
        }));
      } catch (err) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "⚠️ Could Not Add Avatar",
            subtitle: err?.message || 'Choose a valid image file.'
          }
        }));
      }
    });
  }

  if (customBgInput) {
    customBgInput.addEventListener('change', async () => {
      const file = customBgInput.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await processCustomImageFile(file, {
          maxWidth: 1600,
          maxHeight: 900,
          squareCrop: false,
          mimeType: 'image/jpeg',
          quality: 0.84
        });
        const label = String(file.name || 'Custom Background').replace(/\.[^.]+$/, '').slice(0, 28) || 'Custom Background';
        const item = { id: `cbg_${Date.now()}`, name: label, url: dataUrl };
        saveCustomMediaList(CUSTOM_BACKGROUNDS_KEY, [item, ...getCustomBackgrounds()], MAX_CUSTOM_BACKGROUNDS);
        setProfileBackground(dataUrl);
        renderBackgroundPickerGrid();
        updatePickerHint();
        try { ps5Audio.playSelectChime(); } catch (err) {}
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "🖼️ Custom Background Added",
            subtitle: `${label} is now your profile background.`
          }
        }));
      } catch (err) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "⚠️ Could Not Add Background",
            subtitle: err?.message || 'Choose a valid image file.'
          }
        }));
      }
    });
  }

  function openPicker(tab = 'avatars') {
    if (!avatarTray) return;
    renderAvatarPickerGrid();
    renderBackgroundPickerGrid();
    setPickerTab(tab);
    avatarTray.style.display = 'block';
    try { ps5Audio.playNavTick(); } catch (err) {}
    setTimeout(() => {
      avatarTray.querySelector('.profile-picker-tab.active')?.focus();
    }, 50);
  }

  if (avatarToggleBtn && avatarTray) {
    avatarToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = avatarTray.style.display !== 'none';
      if (isVisible) {
        avatarTray.style.display = 'none';
        try { ps5Audio.playBackCancel(); } catch (err) {}
      } else {
        openPicker('avatars');
      }
    });
  }

  pickerTabs.forEach(tabBtn => {
    tabBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPickerTab(tabBtn.getAttribute('data-picker-tab'));
      try { ps5Audio.playNavTick(); } catch (err) {}
    });
  });

  // 4. Sync Trophies Action (real store stats sync)
  const syncTrophiesBtn = document.getElementById('btn-sync-trophies-profile');
  if (syncTrophiesBtn) {
    let isSyncingTrophies = false;
    syncTrophiesBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (isSyncingTrophies) return;

      const canLiveSync = typeof window !== 'undefined' && typeof window.electronAPI?.syncRealtimeStats === 'function';
      if (!canLiveSync) {
        const stats = renderProfileStats();
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "🏆 Trophy Sync",
            subtitle: stats.total > 0
              ? `Showing ${stats.total.toLocaleString()} synced trophies. Open MYRAA desktop to refresh.`
              : "Open the MYRAA desktop app to sync live store achievements."
          }
        }));
        return;
      }

      isSyncingTrophies = true;
      syncTrophiesBtn.disabled = true;
      syncTrophiesBtn.textContent = 'Syncing…';
      try {
        await syncRealtimeStoreStats({ force: true });
        const stats = renderProfileStats();
        try {
          if (ps5Audio.playTrophyChime) {
            ps5Audio.playTrophyChime();
          } else {
            ps5Audio.playSelectChime();
          }
        } catch (err) {}
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "🏆 Trophies Synchronized",
            subtitle: stats.syncedCount > 0
              ? `Synced ${stats.total.toLocaleString()} trophies across ${stats.syncedCount} ${stats.syncedCount === 1 ? 'game' : 'games'}.`
              : "No store achievements found yet. Check Steam or Xbox sync in Settings."
          }
        }));
      } catch (err) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: "⚠️ Trophy Sync Failed",
            subtitle: "Could not refresh store achievements right now."
          }
        }));
      } finally {
        isSyncingTrophies = false;
        syncTrophiesBtn.disabled = false;
        syncTrophiesBtn.textContent = 'Sync Trophies';
      }
    });
  }

  // 5. Settings shortcut: clicking "User & Account Management" opens profile modal with edit open
  if (settingsAccountBtn) {
    settingsAccountBtn.addEventListener('click', () => {
      openOverlay('ps5-profile-modal');
      setTimeout(showEditForm, 150);
    });
  }

  // 6. Test / Re-run First-Time Setup flow
  if (settingFirstBootBtn) {
    settingFirstBootBtn.addEventListener('click', () => {
      closeActiveOverlay(false);
      triggerFirstBootExperience();
    });
  }
}

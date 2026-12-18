/* ==========================================================================
   PlayStation 5 User & Account Management Service
   - Enables changing Online ID / Player Name with persistent storage & HUD updates
   - Manages Player Profile Avatars (8 Official PlayStation Character Presets)
   - Drives Out-of-Box Experience (OOBE) First-Time Console Setup flow
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { openOverlay, closeActiveOverlay } from './overlays.js';
import { syncPCGames } from './carousel.js';
import { triggerFirstBootExperience } from './boot-screen.js';

const STORAGE_KEY = 'ps5_account_name';
const DEFAULT_NAME = 'PlayStation Master';
const AVATAR_KEY = 'ps5_avatar_url';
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
        return parsed.map(p => ({ ...p, avatar: sanitizeProfileAvatar(p.avatar) }));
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

export function createProfile({ username, avatar, preferences = {} }) {
  const cleanName = (username || '').trim().slice(0, 24) || DEFAULT_NAME;
  const cleanAvatar = avatar || PS5_PRESET_AVATARS[0].url;
  const profiles = getProfiles();
  const now = new Date().toISOString();
  const newProfile = {
    id: `profile_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    username: cleanName,
    avatar: cleanAvatar,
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
  } catch (e) {}
  updateAllAccountNameDisplays(target.username);
  updateAllAvatarDisplays(target.avatar);
  persistStartupStateToDisk();
  return target;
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
  return guestProfile;
}

export function sanitizeProfileAvatar(url) {
  if (!url || typeof url !== 'string' || url.includes('/assets/games/')) {
    return PS5_PRESET_AVATARS[0].url;
  }
  return url;
}

export const PS5_PRESET_AVATARS = [
  { id: 'astro', name: 'Astro Bot', url: '/assets/avatars/avatar-1.svg' },
  { id: 'knight', name: 'Cosmic Knight', url: '/assets/avatars/avatar-2.svg' },
  { id: 'samurai', name: 'Cyber Samurai', url: '/assets/avatars/avatar-3.svg' },
  { id: 'fox', name: 'Neon Fox', url: '/assets/avatars/avatar-4.svg' },
  { id: 'explorer', name: 'Starlight Explorer', url: '/assets/avatars/avatar-5.svg' },
  { id: 'wolf', name: 'Midnight Wolf', url: '/assets/avatars/avatar-6.svg' },
  { id: 'dragon', name: 'Emerald Dragon', url: '/assets/avatars/avatar-7.svg' },
  { id: 'phoenix', name: 'Solar Phoenix', url: '/assets/avatars/avatar-8.svg' }
];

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
        title: "⚠️ Invalid Account Name",
        subtitle: "Online ID must be at least 2 characters long."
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
      title: "🎮 Online ID Updated",
      subtitle: `Your PlayStation account name is now: ${finalName}`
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
    const finalName = rawVal && rawVal.length >= 2 ? rawVal : (nameInput?.placeholder || 'PlayStation Player');
    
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

export function initProfileManager() {
  // 1. Initial display sync from localStorage
  const currentName = getAccountName();
  updateAllAccountNameDisplays(currentName);
  updateAllAvatarDisplays();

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

  // 3. Avatar Picker in Profile Modal
  const avatarToggleBtn = document.getElementById('btn-toggle-avatar-picker');
  const avatarTray = document.getElementById('profile-avatar-picker-tray');
  const avatarGrid = document.getElementById('profile-avatar-grid');

  function renderAvatarPickerGrid() {
    if (!avatarGrid) return;
    const currentAvatar = getAccountAvatar();
    avatarGrid.innerHTML = PS5_PRESET_AVATARS.map(av => `
      <div class="profile-avatar-option ${av.url === currentAvatar ? 'selected' : ''}" data-avatar-url="${av.url}" title="${av.name}" tabindex="0" role="button">
        <img src="${av.url}" alt="${av.name}" loading="lazy" decoding="async" />
      </div>
    `).join('');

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
              subtitle: "Profile avatar updated across all PlayStation screens."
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

  if (avatarToggleBtn && avatarTray) {
    avatarToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = avatarTray.style.display !== 'none';
      if (isVisible) {
        avatarTray.style.display = 'none';
        try { ps5Audio.playBackCancel(); } catch (err) {}
      } else {
        renderAvatarPickerGrid();
        avatarTray.style.display = 'block';
        try { ps5Audio.playNavTick(); } catch (err) {}
        setTimeout(() => {
          avatarTray.querySelector('.profile-avatar-option.selected, .profile-avatar-option')?.focus();
        }, 50);
      }
    });
  }

  // 4. Sync Trophies Action
  const syncTrophiesBtn = document.getElementById('btn-sync-trophies-profile');
  if (syncTrophiesBtn) {
    syncTrophiesBtn.addEventListener('click', (e) => {
      e.stopPropagation();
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
          subtitle: "All 316 PlayStation™Network trophies up to date."
        }
      }));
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

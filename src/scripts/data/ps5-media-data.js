/* ==========================================================================
   PlayStation 5 Media Apps Database with Install States
   ========================================================================== */

export const INITIAL_PS5_MEDIA_APPS = [
  {
    id: "youtube",
    title: "YouTube",
    studio: "Google LLC • 4K HDR Streaming",
    genre: "Video Streaming",
    logoImg: "/assets/media/youtube/logo.svg",
    tileIcon: "/assets/media/youtube/tile.svg",
    heroBg: "/assets/media/youtube/hero.svg",
    badge: "Installed",
    installed: true,
    installSize: "1.4 GB",
    storageType: "Console Storage",
    playTime: "340 hours",
    trophies: null,
    friends: "8 friends watching streams",
    activities: [
      { id: "yt1", title: "PlayStation Showcase Live", tag: "Live Stream", progress: 100, timeEst: "4K 60FPS" },
      { id: "yt2", title: "Liked Gaming Videos", tag: "Library", progress: 100, timeEst: "180 videos" }
    ],
    liveStatus: "Signed in • 4K HDR Streaming Ready"
  },
  {
    id: "youtube-music",
    title: "YouTube Music",
    studio: "Google LLC • Hi-Fi Background Streaming",
    genre: "Music & Podcasts",
    logoImg: "/assets/media/ytmusic/logo.svg",
    tileIcon: "/assets/media/ytmusic/tile.svg",
    heroBg: "/assets/media/ytmusic/hero.svg",
    badge: "Installed",
    installed: true,
    installSize: "780 MB",
    storageType: "Console Storage",
    playTime: "185 hours",
    trophies: null,
    friends: "Now Playing in Background",
    activities: [
      { id: "ytm1", title: "Liked Music & Replay Mix", tag: "Personal Mix", progress: 100, timeEst: "Continuous" },
      { id: "ytm2", title: "Gaming High-Energy Beats", tag: "Soundtrack", progress: 85, timeEst: "Track 12" }
    ],
    liveStatus: "Active in Quick Menu • Background Audio Ready"
  },
  {
    id: "spotify",
    title: "Spotify Music",
    studio: "Spotify AB • Background Game Soundtrack",
    genre: "Music & Podcasts",
    logoImg: "/assets/media/spotify/logo.svg",
    tileIcon: "/assets/media/spotify/tile.svg",
    heroBg: "/assets/media/spotify/hero.svg",
    badge: "Installed",
    installed: true,
    installSize: "850 MB",
    storageType: "Console Storage",
    playTime: "620 hours",
    trophies: null,
    friends: "Now Playing in Background",
    activities: [
      { id: "spt1", title: "Cyberpunk 2077 Official OST", tag: "Playlist", progress: 40, timeEst: "Track 4" },
      { id: "spt2", title: "Lo-Fi Gaming Chill Beats", tag: "Focus Mix", progress: 100, timeEst: "Looping" }
    ],
    liveStatus: "Active in Quick Menu • Background Audio Ready"
  },

  /* --------------------------------------------------------------------------
     Uninstalled Media Apps
     -------------------------------------------------------------------------- */
  {
    id: "netflix",
    title: "Netflix",
    studio: "Netflix Inc. • Dolby Atmos & 4K",
    genre: "Movies & TV Series",
    logoImg: "/assets/media/netflix/logo.svg",
    tileIcon: "/assets/media/netflix/tile.svg",
    heroBg: "/assets/media/netflix/hero.svg",
    badge: "Not Installed",
    installed: false,
    installSize: "2.1 GB",
    storageType: "Ready to Download",
    playTime: "190 hours",
    trophies: null,
    friends: "Available in Media Store",
    activities: [
      { id: "nfx1", title: "Arcane Season 2", tag: "Series", progress: 100, timeEst: "Download App" }
    ],
    liveStatus: "Not Installed • 2.1 GB Download Required"
  },
  {
    id: "discord",
    title: "Discord Voice & Communities",
    studio: "Discord Inc. • Cross-Play Voice Chat",
    genre: "Communication & Guilds",
    logoImg: "/assets/media/discord/logo.svg",
    tileIcon: "/assets/media/discord/tile.svg",
    heroBg: "/assets/media/discord/hero.svg",
    badge: "Not Installed",
    installed: false,
    installSize: "1.2 GB",
    storageType: "Ready to Download",
    playTime: "410 hours",
    trophies: null,
    friends: "Voice Server Available",
    activities: [
      { id: "dsc1", title: "Raid Squad Voice Server", tag: "Guild", progress: 100, timeEst: "Download App" }
    ],
    liveStatus: "Not Installed • 1.2 GB Download Required"
  },
  {
    id: "twitch",
    title: "Twitch",
    studio: "Twitch Interactive • Live Broadcasts",
    genre: "Live Streaming & Esports",
    logoImg: "/assets/media/twitch/logo.svg",
    tileIcon: "/assets/media/twitch/tile.svg",
    heroBg: "/assets/media/twitch/hero.svg",
    badge: "Not Installed",
    installed: false,
    installSize: "890 MB",
    storageType: "Ready to Download",
    playTime: "85 hours",
    trophies: null,
    friends: "12 channels live",
    activities: [
      { id: "tw1", title: "PlayStation Tournaments Live", tag: "Broadcast", progress: 100, timeEst: "Watch" }
    ],
    liveStatus: "Not Installed • 890 MB Download Required"
  }
];

export let PS5_MEDIA_APPS = JSON.parse(JSON.stringify(INITIAL_PS5_MEDIA_APPS));

const MEDIA_INSTALL_STORAGE_KEY = 'ps5_media_install_state';

function readSavedMediaInstallState() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MEDIA_INSTALL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (e) {
    return null;
  }
}

function persistMediaInstallState() {
  try {
    if (typeof localStorage === 'undefined') return;
    const state = {};
    PS5_MEDIA_APPS.forEach(app => {
      if (app && app.id) state[app.id] = Boolean(app.installed);
    });
    localStorage.setItem(MEDIA_INSTALL_STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('[PS5 Media] Failed to persist installed media apps:', e);
  }
}

function applyMediaInstallState(id, isInstalled) {
  const app = PS5_MEDIA_APPS.find(a => a.id === id);
  if (!app) return null;
  app.installed = Boolean(isInstalled);
  app.badge = app.installed ? "Installed" : "Not Installed";
  app.storageType = app.installed ? "Console Storage" : "Ready to Download";
  if (app.installed) {
    // Keep richer per-app status copy (e.g. YouTube's 4K HDR status) intact.
    if (!app.liveStatus || app.liveStatus.includes('Not Installed')) {
      app.liveStatus = "Installed • Ready to Launch";
    }
  } else {
    app.liveStatus = `Not Installed • ${app.installSize || 'Download'} Download Required`;
  }
  return app;
}

// Restore install states so downloaded media apps survive a restart.
const savedMediaInstallState = readSavedMediaInstallState();
if (savedMediaInstallState) {
  Object.keys(savedMediaInstallState).forEach(id => {
    applyMediaInstallState(id, savedMediaInstallState[id]);
  });
}

export function setMediaInstalled(id, isInstalled) {
  const app = applyMediaInstallState(id, isInstalled);
  if (app) persistMediaInstallState();
  return app;
}

let mediaAppsSyncInFlight = null;

export async function syncMediaAppsFromHost() {
  if (typeof window === 'undefined' || !window.electronAPI?.detectInstalledMediaApps) {
    return false;
  }
  if (mediaAppsSyncInFlight) {
    return mediaAppsSyncInFlight;
  }
  mediaAppsSyncInFlight = (async () => {
    try {
      const res = await window.electronAPI.detectInstalledMediaApps();
      if (!res?.success || !res.installed || typeof res.installed !== 'object') {
        return false;
      }
      let changed = false;
      PS5_MEDIA_APPS.forEach(app => {
        if (!app?.id || !(app.id in res.installed)) return;
        const nextInstalled = Boolean(res.installed[app.id]);
        if (Boolean(app.installed) !== nextInstalled) {
          applyMediaInstallState(app.id, nextInstalled);
          changed = true;
        }
      });
      if (changed) {
        persistMediaInstallState();
        window.dispatchEvent(new CustomEvent('ps5-catalog-changed'));
      }
      return changed;
    } catch (err) {
      console.warn('[PS5 Media] Host media app detection failed:', err);
      return false;
    } finally {
      mediaAppsSyncInFlight = null;
    }
  })();
  return mediaAppsSyncInFlight;
}

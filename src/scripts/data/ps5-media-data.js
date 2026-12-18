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
      { id: "yt1", title: "Subscriptions Feed", tag: "Subscriptions", progress: 100, timeEst: "4K 60FPS", url: "https://www.youtube.com/feed/subscriptions" },
      { id: "yt2", title: "Liked Gaming Videos", tag: "Library", progress: 100, timeEst: "Playlist", url: "https://www.youtube.com/playlist?list=LL" }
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
      { id: "ytm1", title: "Your Music Library", tag: "Library", progress: 100, timeEst: "Continuous", url: "https://music.youtube.com/library" },
      { id: "ytm2", title: "Liked Music & Mixes", tag: "Liked Songs", progress: 85, timeEst: "Playlist", url: "https://music.youtube.com/playlist?list=LM" }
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
      { id: "spt1", title: "Liked Songs", tag: "Library", progress: 100, timeEst: "Favorites", url: "https://open.spotify.com/collection/tracks" },
      { id: "spt2", title: "Browse Gaming Playlists", tag: "Gaming", progress: 100, timeEst: "Mixes", url: "https://open.spotify.com/genre/gaming-page" }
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
      { id: "nfx1", title: "My List & Continue Watching", tag: "Watchlist", progress: 100, timeEst: "4K HDR", url: "https://www.netflix.com/browse/my-list" }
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
      { id: "dsc1", title: "Direct Messages & Voice", tag: "Friends", progress: 100, timeEst: "Discord", url: "https://discord.com/channels/@me" }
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
      { id: "tw1", title: "Following Live Channels", tag: "Broadcast", progress: 100, timeEst: "Watch", url: "https://www.twitch.tv/directory/following" }
    ],
    liveStatus: "Not Installed • 890 MB Download Required"
  },
  {
    id: "vlc",
    title: "VLC Media Player",
    studio: "VideoLAN • Local 4K HDR & MKV Player",
    genre: "Video & Audio Player",
    logoImg: "/assets/media/vlc/logo.svg",
    tileIcon: "/assets/media/vlc/tile.svg",
    heroBg: "/assets/media/vlc/hero.svg",
    badge: "Installed",
    installed: true,
    installSize: "120 MB",
    storageType: "PC Local App",
    playTime: "Local Media",
    trophies: null,
    friends: "Hardware Accelerated Playback",
    activities: [
      { id: "vlc1", title: "Open VLC Media Player", tag: "Desktop App", progress: 100, timeEst: "Native" }
    ],
    liveStatus: "Native Desktop Player • Ready to Launch"
  }
];

export let PS5_MEDIA_APPS = structuredClone(INITIAL_PS5_MEDIA_APPS);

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

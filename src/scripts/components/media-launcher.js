/* ==========================================================================
   PlayStation 5 Dedicated Media App Launcher
   - Launches official YouTube, YouTube Music, and Spotify in frameless app mode
   - Preserves user's signed-in Google / Spotify accounts
   - Standalone PS5 app window without browser tabs or address bars
   - Live PS5 In-Dashboard HUD card with quick switcher and return controls
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { PS5_MEDIA_APPS, setMediaInstalled } from '../data/ps5-media-data.js';

let isMediaOpen = false;
let currentMediaApp = null;
let currentMediaPid = null;
let discoveredMediaCache = null;

const BRAVE_PATH = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

export async function syncDiscoveredMediaApps(forceRefresh = false) {
  if (!window.electronAPI?.discoverMediaApps) return null;
  try {
    const res = await window.electronAPI.discoverMediaApps(forceRefresh);
    discoveredMediaCache = res;
    const appsMap = res?.apps || {};
    for (const item of PS5_MEDIA_APPS) {
      const detected = appsMap[item.id];
      if (!detected) continue;
      if (detected.installed) {
        setMediaInstalled(item.id, true);
        item.installed = true;
        item.badge = detected.native ? 'Native App' : (detected.browser ? `${detected.browser} App` : 'Installed');
        item.liveStatus = detected.native
          ? `Native ${item.title} detected • Ready to Launch`
          : `Ready via ${detected.browser || res?.browsers?.[0]?.name || 'Browser'} App Mode`;
      }
    }
    window.dispatchEvent(new CustomEvent('ps5-catalog-changed'));
    return res;
  } catch (e) {
    return null;
  }
}

export function initMediaLauncher() {
  const closeBtn = document.getElementById('media-app-close-btn');
  const reopenBtn = document.getElementById('btn-reopen-media-app');

  syncDiscoveredMediaApps(false).catch(() => {});

  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeMediaApp());
  }

  if (reopenBtn) {
    reopenBtn.addEventListener('click', async () => {
      ps5Audio.playSelectChime();
      if (window.electronAPI?.focusMediaApp) {
        const res = await window.electronAPI.focusMediaApp().catch(() => null);
        if (res?.success) return;
      }
      if (currentMediaApp) {
        launchDedicatedWindow(currentMediaApp);
      }
    });
  }

  // Close when clicking modal backdrop outside the card
  const modal = document.getElementById('ps5-media-app-modal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeMediaApp();
      }
    });
  }
}

export function isMediaAppOpen() {
  return isMediaOpen;
}

export function getCurrentMediaApp() {
  return currentMediaApp;
}

let lastMediaOpenAt = 0;
let lastMediaOpenId = '';

let discordIdlePollTimer = null;

// Discord runs as its own app while MYRAA idles in the background. The idle
// class must come off again as soon as MYRAA regains focus; the window focus
// event is normally enough, but a poll is kept as a safety net because Windows
// can hand focus back late (or without a DOM focus event) after Discord's
// window hides to the tray.
function clearDiscordIdleNow() {
  if (discordIdlePollTimer) {
    clearInterval(discordIdlePollTimer);
    discordIdlePollTimer = null;
  }
  document.body.classList.remove('game-boost-idle');
}

function watchForDiscordIdleExit() {
  if (discordIdlePollTimer) clearInterval(discordIdlePollTimer);
  const startedAt = Date.now();
  discordIdlePollTimer = setInterval(() => {
    if (document.hasFocus() || Date.now() - startedAt > 900000) {
      clearDiscordIdleNow();
    }
  }, 500);
}

// Discord Desktop runs in its own window. Mark it as the open media app so the
// controller bridge sends gamepad input to Discord while it has focus.
export function markDiscordAppOpen() {
  isMediaOpen = true;
  currentMediaApp = { id: 'discord', title: 'Discord' };
  document.body.classList.add('game-boost-idle');
  watchForDiscordIdleExit();
  try {
    window.dispatchEvent(new CustomEvent('ps5-media-bridge-resume'));
  } catch (e) {}
}

export async function openMediaApp(app, customUrl = '') {
  if (!app) return;
  const now = Date.now();
  if (app.id === lastMediaOpenId && now - lastMediaOpenAt < 700) {
    return;
  }
  lastMediaOpenAt = now;
  lastMediaOpenId = app.id;
  currentMediaApp = app;

  // For Discord Desktop, hand off directly without opening the web-wrapper modal
  if (app?.id === 'discord' && window.electronAPI?.openDiscord) {
    document.body.classList.add('game-boost-idle');
    watchForDiscordIdleExit();

    try {
      const res = await window.electronAPI.openDiscord();
      if (res?.success) {
        ps5Audio.playBootChord();
        if (res.method === 'desktop') {
          markDiscordAppOpen();
        } else {
          isMediaOpen = false;
          clearDiscordIdleNow();
        }
        return;
      }
    } catch (e) {}
    clearDiscordIdleNow();
  }

  isMediaOpen = true;

  // Fire IPC launch immediately on frame 0 before modal/audio updates
  launchDedicatedWindow(app, customUrl);

  // Update In-Dashboard HUD Card
  updateMediaModalUI(app);

  ps5Audio.playBootChord();

  const modal = document.getElementById('ps5-media-app-modal');
  modal?.classList.add('active');

  window.dispatchEvent(new CustomEvent('ps5-show-notification', {
    detail: {
      title: `📺 ${app.title}`,
      subtitle: customUrl
        ? 'Opening section • Controller: D-pad / stick to move, right stick pointer, L2 click, ○ Circle returns'
        : 'Controller: D-pad / stick to move • Right stick pointer • L2 click • △ Play/Pause • ○ Circle returns'
    }
  }));
}

export async function closeMediaApp() {
  ps5Audio.playBackCancel();

  if (window.electronAPI?.closeMediaApp) {
    try {
      await window.electronAPI.closeMediaApp();
    } catch (err) {
      console.warn('[PS5 Media Launcher] Error closing media window:', err);
    }
  } else if (currentMediaPid && window.electronAPI) {
    try {
      if (window.electronAPI.killPid) {
        await window.electronAPI.killPid(currentMediaPid);
      } else if (window.electronAPI.closeGame) {
        await window.electronAPI.closeGame({
          pid: currentMediaPid,
          title: currentMediaApp?.title
        });
      }
    } catch (err) {
      console.warn('[PS5 Media Launcher] Error terminating media process:', err);
    }
  }
  currentMediaPid = null;

  const modal = document.getElementById('ps5-media-app-modal');
  modal?.classList.remove('active');

  if (currentMediaApp?.id === 'discord') {
    clearDiscordIdleNow();
  }

  isMediaOpen = false;
  currentMediaApp = null;
}

async function launchDedicatedWindow(app, customUrl = '') {
  const info = getAppInfo(app);
  const targetUrl = String(customUrl || info.url || '').trim();
  currentMediaPid = null;

  // Prefer native Discord desktop app when launching Discord from Media
  if (app?.id === 'discord' && window.electronAPI?.openDiscord) {
    try {
      const status = window.electronAPI.getDiscordStatus
        ? await window.electronAPI.getDiscordStatus()
        : null;
      if (status?.installed || status?.running) {
        const res = await window.electronAPI.openDiscord();
        if (res?.success) return;
      }
    } catch (e) {}
  }

  // 1. Unified Electron Media Launcher (auto-detects native apps + all Chromium browsers)
  if (window.electronAPI?.launchMediaApp) {
    try {
      const res = await window.electronAPI.launchMediaApp({
        id: app?.id,
        url: targetUrl,
        title: app?.title || info.title,
        preferNative: !customUrl
      });
      if (res?.success) {
        if (res.pid) currentMediaPid = res.pid;
        return;
      }
    } catch (err) {
      console.warn('[PS5 Media Launcher] media:launch warning:', err);
    }
  }

  // 2. Legacy Electron Desktop launch via IPC
  if (window.electronAPI?.launchGame) {
    try {
      let res = await window.electronAPI.launchGame({
        execPath: BRAVE_PATH,
        args: `--app=${targetUrl}`,
        title: `${app.title} (PS5 Dedicated App)`,
        isMediaApp: true
      });

      if (!res?.success) {
        // Fallback to Edge
        res = await window.electronAPI.launchGame({
          execPath: EDGE_PATH,
          args: `--app=${targetUrl}`,
          title: `${app.title} (PS5 Dedicated App)`,
          isMediaApp: true
        });
      }

      if (res?.success && res.pid) {
        currentMediaPid = res.pid;
      }
      return;
    } catch (err) {
      console.warn('[PS5 Media Launcher] Failed to launch via electronAPI:', err);
    }
  }

  // 2. Fallback to local Vite server in web mode
  try {
    const res = await fetch('/api/pc/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        execPath: BRAVE_PATH,
        args: `--app=${info.url}`,
        title: `${app.title} (PS5 Dedicated App)`
      })
    });

    const data = await res.json();
    if (!data.success) {
      // Fallback to Edge
      await fetch('/api/pc/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          execPath: EDGE_PATH,
          args: `--app=${info.url}`,
          title: `${app.title} (PS5 Dedicated App)`
        })
      });
    }
  } catch (err) {
    console.warn('[PS5 Media Launcher] Failed to launch via /api/pc/launch:', err);
    window.open(info.url, '_blank', 'popup,width=1320,height=820,menubar=no,toolbar=no,location=no,status=no');
  }
}

function getAppInfo(app) {
  if (!app) {
    return {
      title: 'YouTube',
      url: 'https://www.youtube.com',
      color: '#ff0000',
      desc: 'Running official YouTube with your signed-in Google account in dedicated frameless PS5 mode.'
    };
  }

  if (app.id === 'youtube-music') {
    return {
      title: 'YouTube Music',
      url: 'https://music.youtube.com',
      color: '#ff0000',
      desc: 'Streaming YouTube Music with your personal mixes, history, and background audio.'
    };
  }

  if (app.id === 'spotify') {
    return {
      title: 'Spotify Music',
      url: 'https://open.spotify.com',
      color: '#1db954',
      desc: 'Streaming Spotify with your saved playlists and high-fidelity background audio.'
    };
  }

  if (app.id === 'netflix') {
    return {
      title: 'Netflix',
      url: 'https://www.netflix.com',
      color: '#e50914',
      desc: 'Streaming Netflix with 4K HDR and Dolby Atmos support in dedicated console mode.'
    };
  }

  if (app.id === 'discord') {
    return {
      title: 'Discord',
      url: 'https://discord.com/app',
      color: '#5865f2',
      desc: 'Connect with voice channels, gaming servers, and direct messages.'
    };
  }

  if (app.id === 'twitch') {
    return {
      title: 'Twitch',
      url: 'https://www.twitch.tv',
      color: '#9146ff',
      desc: 'Watch live gaming broadcasts, esports tournaments, and streamer chats.'
    };
  }

  if (app.id === 'appletv') {
    return {
      title: 'Apple TV',
      url: 'https://tv.apple.com',
      color: '#ffffff',
      desc: 'Stream Apple Original movies and series in 4K Dolby Vision.'
    };
  }

  if (app.id === 'crunchyroll') {
    return {
      title: 'Crunchyroll',
      url: 'https://www.crunchyroll.com',
      color: '#f47521',
      desc: 'Stream anime simulcasts from Japan in HD with ad-free playback.'
    };
  }

  if (app.id === 'vlc') {
    return {
      title: 'VLC Media Player',
      url: '',
      color: '#ff8800',
      desc: 'Play local 4K HDR videos, MKV files, and audio with hardware acceleration.'
    };
  }

  return {
    title: app.title || 'Media Player',
    url: 'https://www.youtube.com',
    color: '#0070d1',
    desc: `Running official ${app.title || 'Media'} in dedicated frameless app mode.`
  };
}

function updateMediaModalUI(app) {
  const info = getAppInfo(app);

  const titleEl = document.getElementById('ps5-media-app-name');
  const editionEl = document.getElementById('ps5-media-app-edition');
  const urlEl = document.getElementById('ps5-media-active-url');
  const descEl = document.getElementById('ps5-media-desc');
  const iconWrap = document.getElementById('ps5-media-icon-wrap');

  if (titleEl) titleEl.textContent = info.title;
  if (editionEl) editionEl.textContent = 'PlayStation®5 Dedicated App Mode';
  if (urlEl) {
    urlEl.textContent = info.url || 'Native Desktop Application';
  }
  if (descEl) descEl.textContent = info.desc;

  if (iconWrap) {
    if (app.id === 'spotify') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#1db954">
          <path d="M12 2C6.477 2 2 6.477 2 12c0 5.524 4.477 10 10 10 5.524 0 10-4.476 10-10 0-5.523-4.476-10-10-10zm4.587 14.428a.627.627 0 0 1-.86.208c-2.355-1.439-5.32-1.764-8.813-.966a.627.627 0 1 1-.278-1.223c3.823-.873 7.098-.506 9.743 1.12.301.185.395.578.208.861zm1.226-2.724a.785.785 0 0 1-1.08.258c-2.696-1.657-6.806-2.136-9.995-1.168a.784.784 0 1 1-.453-1.5c3.642-1.106 8.192-.577 11.27 1.33.364.223.48.704.258 1.08zm.106-2.835C14.69 8.922 9.387 8.745 6.302 9.68a.94.94 0 0 1-.55-1.796c3.553-1.079 9.429-.87 13.13 1.328a.942.942 0 0 1-.963 1.657z"/>
        </svg>
      `;
    } else if (app.id === 'youtube-music') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#ff0000">
          <circle cx="12" cy="12" r="10" stroke="#ff0000" stroke-width="2" fill="none"/>
          <circle cx="12" cy="12" r="6" fill="#ff0000"/>
          <polygon points="10,9 15,12 10,15" fill="#ffffff"/>
        </svg>
      `;
    } else if (app.id === 'netflix') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#e50914">
          <path d="M4 2v20l7-10.5L4 2zm16 0l-7 9.5L20 22V2z"/>
        </svg>
      `;
    } else if (app.id === 'discord') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#5865f2">
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
        </svg>
      `;
    } else if (app.id === 'vlc') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48">
          <path d="M12 2L16.8 19H7.2L12 2Z" fill="#ff8800"/>
          <path d="M9.6 10H14.4L15.1 12.6H8.9L9.6 10Z" fill="#ffffff"/>
          <path d="M8.3 14.8H15.7L16.3 17.1H7.7L8.3 14.8Z" fill="#ffffff"/>
          <rect x="5" y="18.6" width="14" height="2.4" rx="0.8" fill="#ff7a00"/>
        </svg>
      `;
    } else if (app.id === 'twitch') {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#9146ff">
          <path d="M2.149 0l-1.612 4.119v16.8h5.9v3.081h3.763l3.08-3.081h4.693l5.527-5.527V0H2.149zm17.518 14.288l-3.322 3.322H11.5l-3.08 3.08v-3.08H4.664V2.215h15.003v12.073zM16.48 5.922h-2.15v6.438h2.15V5.922zm-5.526 0H8.804v6.438h2.15V5.922z"/>
        </svg>
      `;
    } else {
      iconWrap.innerHTML = `
        <svg viewBox="0 0 24 24" width="48" height="48" fill="#ff0000">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
        </svg>
      `;
    }
  }
}

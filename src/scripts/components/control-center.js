/* ==========================================================================
   PlayStation 5 Control Centre (Authentic DualSense Quick Menu)
   - Persistent Bottom Dock: Home, Switcher, Notifications, Game Base, Music, Mic, Accessories, Power
   - Floating Activity Cards Rack: Active Mission Resume, Voice Party, Spotify Player
   - Real-Time DualSense Mic Mute with Amber LED Indicator
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { openOverlay, closeActiveOverlay, hasActiveOverlay } from './overlays.js';
import { getCurrentItem } from './carousel.js';
import { isRunning } from './game-launcher.js';

let isOpen = false;
let isMicMuted = false;
let isPlayingMusic = false;
let ccClickOutsideHandler = null;
let ccKeydownHandler = null;
let ccMediaPollTimer = null;

export function initControlCenter() {
  const triggerBtn = document.getElementById('ps5-btn-trigger');
  const ccBar = document.getElementById('ps5-control-center');

  if (triggerBtn) {
    triggerBtn.addEventListener('click', toggleControlCenter);
  }

  // Bottom Dock Actions
  document.getElementById('cc-dock-home')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    window.dispatchEvent(new CustomEvent('ps5-return-home'));
  });

  document.getElementById('cc-dock-library')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    if (window.ps5OpenLibrary) {
      window.ps5OpenLibrary('all');
    } else {
      openOverlay('ps5-library-modal');
    }
  });

  document.getElementById('cc-dock-switcher')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    openOverlay('ps5-switcher-modal');
  });

  document.getElementById('cc-dock-notifications')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    openOverlay('ps5-notifications-modal');
  });

  document.getElementById('cc-dock-downloads')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    openOverlay('ps5-notifications-modal');
  });

  document.getElementById('cc-dock-gamebase')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    openOverlay('ps5-gamebase-modal');
  });

  document.getElementById('cc-dock-music')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    toggleMusicPlayState();
  });

  document.getElementById('cc-dock-mic')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    toggleMicMute();
  });

  document.getElementById('cc-dock-accessories')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    window.dispatchEvent(new CustomEvent('ps5-show-notification', {
      detail: {
        title: "🎮 DualSense Wireless Controller",
        subtitle: "Battery 100% • Standard Rumble Vibration: Active"
      }
    }));
  });

  document.getElementById('cc-dock-profile')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    openOverlay('ps5-profile-modal');
  });

  document.getElementById('cc-dock-boot-themes')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    openOverlay('ps5-boot-themes-modal');
  });

  document.getElementById('cc-dock-power')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    openOverlay('ps5-power-modal');
  });

  // Top Card Actions in Control Center
  document.getElementById('cc-card-resume-btn')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    window.dispatchEvent(new CustomEvent('ps5-request-launch', { detail: { resume: true } }));
  });

  document.getElementById('cc-card-close-btn')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    closeControlCenter();
    window.dispatchEvent(new CustomEvent('ps5-request-close-game'));
  });

  document.getElementById('cc-card-party-btn')?.addEventListener('click', () => {
    ps5Audio.playSelectChime();
    openOverlay('ps5-gamebase-modal');
  });

  document.getElementById('cc-card-music-toggle')?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerMediaControl('playpause');
  });
  document.getElementById('cc-card-music-prev')?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerMediaControl('previous');
  });
  document.getElementById('cc-card-music-next')?.addEventListener('click', (e) => {
    e.stopPropagation();
    triggerMediaControl('next');
  });

  // Close Control Center when a full-screen overlay requests it
  window.addEventListener('ps5-close-control-center', () => {
    closeControlCenter();
  });

  // Keyboard navigation for Control Center (only when no modal overlay is on top;
  // Arrow/Escape navigation is handled centrally by controller-input.js)
  ccKeydownHandler = (e) => {
    if (!isOpen || hasActiveOverlay()) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      closeControlCenter();
    }
  };

  document.addEventListener('keydown', ccKeydownHandler);
}

export function isControlCenterOpen() {
  return isOpen;
}

export function openControlCenter() {
  if (isOpen) return;
  isOpen = true;
  ps5Audio.playControlCenterChime();
  const ccBar = document.getElementById('ps5-control-center');
  ccBar?.classList.add('open');
  document.body.classList.add('control-center-open');
  updateControlCenterCards();

  // Attach click-outside handler
  if (!ccClickOutsideHandler) {
    ccClickOutsideHandler = (e) => {
      const ccBar = document.getElementById('ps5-control-center');
      const triggerBtn = document.getElementById('ps5-btn-trigger');
      if (ccBar && !ccBar.contains(e.target) && triggerBtn && !triggerBtn.contains(e.target)) {
        closeControlCenter();
      }
    };
    // Use setTimeout to avoid immediate close on the same click that opened it
    setTimeout(() => {
      document.addEventListener('click', ccClickOutsideHandler);
    }, 0);
  }

  // Focus home icon by default
  document.getElementById('cc-dock-home')?.focus();

  // Sync live Windows SMTC Now Playing state while Control Centre is open
  refreshNowPlayingCard();
  if (ccMediaPollTimer) clearInterval(ccMediaPollTimer);
  ccMediaPollTimer = setInterval(() => {
    if (isOpen) refreshNowPlayingCard();
  }, 3500);
}

export function closeControlCenter() {
  if (!isOpen) return;
  if (ccMediaPollTimer) {
    clearInterval(ccMediaPollTimer);
    ccMediaPollTimer = null;
  }
  if (hasActiveOverlay()) {
    closeActiveOverlay(false);
  }
  isOpen = false;
  ps5Audio.playBackCancel();
  const ccBar = document.getElementById('ps5-control-center');
  ccBar?.classList.remove('open');
  document.body.classList.remove('control-center-open');

  // Remove click-outside handler
  if (ccClickOutsideHandler) {
    document.removeEventListener('click', ccClickOutsideHandler);
  }

  setTimeout(() => {
    document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
  }, 50);
}

export function toggleControlCenter() {
  if (isOpen) {
    closeControlCenter();
  } else {
    openControlCenter();
  }
}

function updateControlCenterCards() {
  const currentItem = getCurrentItem();
  const gameTitleEl = document.getElementById('cc-card-game-title');
  const gameSubEl = document.getElementById('cc-card-game-sub');
  const gameThumbEl = document.getElementById('cc-card-game-thumb');
  const resumeBtn = document.getElementById('cc-card-resume-btn');
  const closeBtn = document.getElementById('cc-card-close-btn');

  if (currentItem && gameTitleEl) {
    gameTitleEl.textContent = currentItem.title;
    const gameIsRunning = isRunning();
    if (gameSubEl) {
      gameSubEl.textContent = gameIsRunning
        ? "Game Suspended in Background • Click to Resume"
        : (currentItem.liveStatus || "Ready to Resume");
    }
    if (resumeBtn) {
      const label = resumeBtn.querySelector('span');
      if (label) label.textContent = currentItem.isExplore ? "Open Explore" : currentItem.isStore ? "Open Store" : currentItem.isLibrary ? "Open Library" : gameIsRunning ? "Resume Activity" : "Play Game";
    }
    if (closeBtn) {
      closeBtn.hidden = !gameIsRunning;
    }
    if (gameThumbEl) {
      const artwork = currentItem.tileIcon || currentItem.heroBg || '';
      gameThumbEl.style.backgroundImage = artwork ? `url('${artwork}')` : 'none';
      gameThumbEl.classList.toggle('is-placeholder', !artwork);
    }
  }
}

function toggleMicMute() {
  isMicMuted = !isMicMuted;
  ps5Audio.playSelectChime();

  const amberLed = document.querySelector('.cc-mic-amber-led');
  const micBtn = document.getElementById('cc-dock-mic');

  if (amberLed) {
    amberLed.style.display = isMicMuted ? 'block' : 'none';
  }

  if (micBtn) {
    micBtn.classList.toggle('muted', isMicMuted);
    micBtn.title = isMicMuted ? 'Microphone Muted (Amber LED On)' : 'Microphone Active';
  }

  window.dispatchEvent(new CustomEvent('ps5-show-notification', {
    detail: {
      title: isMicMuted ? "🎤 Microphone Muted" : "🎤 Microphone Active",
      subtitle: isMicMuted ? "Amber indicator active on DualSense" : "Party members can hear you"
    }
  }));
}

function renderMusicCardState({ playing, title, artist, sourceApp, available }) {
  isPlayingMusic = Boolean(playing);
  const tagEl = document.getElementById('cc-music-source-tag');
  const titleEl = document.getElementById('cc-music-title');
  const label = document.getElementById('cc-music-status-label');
  const toggleBtn = document.getElementById('cc-card-music-toggle');
  const icon = document.getElementById('cc-music-play-icon');
  const waveform = document.getElementById('cc-music-waveform');

  if (tagEl) {
    const cleanSource = String(sourceApp || '')
      .replace(/\.exe$/i, '')
      .replace(/![\s\S]*$/, '')
      .split(/[\\/]/)
      .pop();
    tagEl.textContent = available && cleanSource ? `${cleanSource} • Live` : 'Media Player';
  }
  if (titleEl) {
    titleEl.textContent = available && title ? title : 'Ready for Playback';
  }
  if (label) {
    if (available && title) {
      const stateWord = isPlayingMusic ? 'Playing' : 'Paused';
      label.textContent = artist ? `${stateWord} • ${artist}` : stateWord;
    } else {
      label.textContent = 'Open Spotify, YouTube, or any media app';
    }
  }
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-pressed', isPlayingMusic ? 'true' : 'false');
  }
  if (waveform) {
    waveform.classList.toggle('is-paused', !isPlayingMusic);
  }
  if (icon) {
    icon.innerHTML = isPlayingMusic
      ? `<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>`
      : `<polygon points="5 3 19 12 5 21 5 3"/>`;
  }
}

async function refreshNowPlayingCard() {
  if (!window.electronAPI?.getNowPlaying) return;
  try {
    const np = await window.electronAPI.getNowPlaying();
    if (np) renderMusicCardState(np);
  } catch (e) {}
}

async function triggerMediaControl(action) {
  ps5Audio.playSelectChime();
  if (window.electronAPI?.sendMediaControl) {
    try {
      await window.electronAPI.sendMediaControl(action);
      setTimeout(() => { refreshNowPlayingCard(); }, 220);
      return;
    } catch (e) {}
  }
  if (action === 'playpause') {
    renderMusicCardState({
      playing: !isPlayingMusic,
      title: document.getElementById('cc-music-title')?.textContent || 'Media Player',
      artist: '',
      available: true
    });
  }
}

export function isMediaPlaying() {
  return Boolean(isPlayingMusic);
}

// Cleanup function for proper disposal
export function destroyControlCenter() {
  if (ccMediaPollTimer) {
    clearInterval(ccMediaPollTimer);
    ccMediaPollTimer = null;
  }
  if (ccClickOutsideHandler) {
    document.removeEventListener('click', ccClickOutsideHandler);
    ccClickOutsideHandler = null;
  }
  if (ccKeydownHandler) {
    document.removeEventListener('keydown', ccKeydownHandler);
    ccKeydownHandler = null;
  }
}
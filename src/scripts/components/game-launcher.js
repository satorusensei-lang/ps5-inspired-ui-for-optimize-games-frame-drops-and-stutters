/* ==========================================================================
   PlayStation 5 Game Launch & Running Mode Experience
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { consumeGameSessionSummary } from '../services/game-boost-profile-service.js';
import { getCurrentItem, getCurrentTab, resolveAssetUrl } from './carousel.js';
import { launchPCApp, closePCApp, cancelPendingBoostMinimize, ensureAutoGameBoost } from './pc-launcher.js';
import { openMediaApp, isMediaAppOpen, closeMediaApp } from './media-launcher.js';
import { getSteamDownload, resumeSteamDownload, pauseSteamDownload } from '../services/steam-download-service.js';
import { getGameBoostSettings } from './settings-manager.js';
import { setMediaInstalled } from '../data/ps5-media-data.js';
import { isSteamCatalogEntry } from '../data/ps5-games-data.js';
import { showLaunchCinematic } from './cinematics.js';

let isGameRunning = false;
let currentGame = null;
let launchTransitionTimer = null;

export function initGameLauncher() {
  const playBtn = document.getElementById('ps5-play-btn');
  const modal = document.getElementById('ps5-running-game-modal');
  const exitBtn = document.getElementById('btn-exit-game');
  const resumeBtn = document.getElementById('btn-resume-game');
  const ccCloseBtn = document.getElementById('cc-card-close-btn');
  const optCloseBtn = document.getElementById('opt-btn-close-game');

  // Pause MYRAA animations/particles & release GPU compositor surfaces when minimized/hidden behind a game
  let isNativeWindowIdle = false;
  let lastIdleState = null;
  const forceRepaint = () => {
    try {
      // Touch layout and opacity to make Chromium rebuild the composited layers
      // after the window is restored from a minimized/in-game state.
      void document.body.offsetHeight;
      document.body.style.transform = 'translateZ(0)';
      requestAnimationFrame(() => {
        try { document.body.style.transform = ''; } catch (e) {}
      });
    } catch (e) {}
  };
  const syncIdleClass = (forceIdle = false) => {
    const isWindowHidden = Boolean(document.hidden || isNativeWindowIdle);
    const shouldIdle = Boolean(forceIdle || document.hidden || isGameRunning);
    document.body.classList.toggle('game-boost-idle', shouldIdle);
    // Only engage VRAM-save hiding when the document is actually hidden/minimized, never while visible.
    document.body.classList.toggle('window-hidden-vram-save', Boolean(shouldIdle && document.hidden && isWindowHidden));
    if (lastIdleState === true && !shouldIdle) forceRepaint();
    lastIdleState = shouldIdle;
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      isNativeWindowIdle = false;
    }
    syncIdleClass(false);
  });
  window.addEventListener('focus', () => {
    isNativeWindowIdle = false;
    syncIdleClass(false);
  });
  window.addEventListener('pageshow', () => {
    isNativeWindowIdle = false;
    syncIdleClass(false);
  });
  if (window.electronAPI?.onWindowIdleState) {
    window.electronAPI.onWindowIdleState((isIdle) => {
      isNativeWindowIdle = Boolean(isIdle);
      syncIdleClass(isIdle);
    });
  }
  if (window.electronAPI?.onBoostStateChanged) {
    window.electronAPI.onBoostStateChanged((st) => {
      syncIdleClass(Boolean(st?.active));
      window.dispatchEvent(new CustomEvent('ps5-boost-state-changed', { detail: st }));
    });
  }

  // Listen for native OS process termination to reset running state and restore Game Boost
  if (window.electronAPI?.onGameProcessExited) {
    window.electronAPI.onGameProcessExited((data) => {
      console.log('[Game Launcher] Game process exited event received from Electron:', data);
      cancelPendingBoostMinimize();
      if (launchTransitionTimer) clearTimeout(launchTransitionTimer);
      modal?.classList.remove('active');
      isGameRunning = false;
      syncIdleClass(false);
      ps5Audio.resumeFromGameplay?.();
      const closedTitle = currentGame?.title || data?.title || 'Game';
      currentGame = null;
      const summary = consumeGameSessionSummary();
      if (data?.launchTimedOut) {
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: `Launch Cancelled or Timed Out`,
            subtitle: `${closedTitle} did not finish launching • Returned to PS5 Home.`
          }
        }));
      } else {
        const summaryParts = [closedTitle];
        if (summary?.durationLabel) summaryParts.push(summary.durationLabel);
        if (summary?.boostLabel) summaryParts.push(`Boost: ${summary.boostLabel}`);
        summaryParts.push(summary?.boostMode === 'off' ? 'Returned to PS5 Home' : 'System Performance restored');
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: `Game Session Ended`,
            subtitle: summaryParts.join(' • ')
          }
        }));
      }
    });
  }

  // Real-time launch lifecycle sync: Play tapped -> waiting -> game responded -> MYRAA minimized & game window active
  if (window.electronAPI?.onGameLaunchStatus) {
    window.electronAPI.onGameLaunchStatus((status) => {
      if (!status || !status.phase) return;
      const title = status.title || currentGame?.title || 'Game';
      const gameStatus = document.getElementById('game-hud-status');

      if (status.phase === 'waiting_window') {
        if (gameStatus && isGameRunning) {
          gameStatus.textContent = `Starting ${title} • Waiting for game window to respond...`;
        }
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            key: 'game-launch-sync',
            immediate: true,
            playSound: false,
            displayTime: '8s',
            title: `Starting ${title}`,
            subtitle: 'Waiting for game window to open and respond...'
          }
        }));
      } else if (status.phase === 'game_responding') {
        const resInfo = status.width && status.height ? ` (${status.width}×${status.height})` : '';
        if (gameStatus && isGameRunning) {
          gameStatus.textContent = `${title} responded${resInfo} • Switching to game window...`;
        }
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            key: 'game-launch-sync',
            immediate: true,
            playSound: false,
            displayTime: '6s',
            title: `${title} Responded`,
            subtitle: `Game window opened${resInfo} • Bringing game to front...`
          }
        }));
      } else if (status.phase === 'game_ready') {
        if (gameStatus && isGameRunning) {
          gameStatus.textContent = currentGame?.liveStatus || 'Running in 4K 60FPS HDR';
        }
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            key: 'game-launch-sync',
            immediate: true,
            playSound: false,
            displayTime: '3s',
            title: `Now Playing: ${title}`,
            subtitle: status.minimized !== false
              ? 'Game window active • MYRAA minimized smoothly'
              : 'Game window active'
          }
        }));
      }
    });
  }

  // Update launching HUD status once Electron detects the game window has properly loaded
  if (window.electronAPI?.onGameLaunchReady) {
    window.electronAPI.onGameLaunchReady(() => {
      const gameStatus = document.getElementById('game-hud-status');
      if (gameStatus && isGameRunning) {
        gameStatus.textContent = currentGame?.liveStatus || 'Running in 4K 60FPS HDR';
      }
    });
  }

  // Trigger from Play Button (guard against duplicate wiring with carousel.js)
  if (playBtn && !playBtn.dataset.wiredLaunch) {
    playBtn.dataset.wiredLaunch = 'true';
    playBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('ps5-request-launch'));
    });
  }

  // Listen for launch events
  window.addEventListener('ps5-launch-game', (e) => {
    launchGame(e.detail);
  });

  window.addEventListener('ps5-request-launch', async (e) => {
    // Control Centre / console Resume explicitly asks for the running session.
    // If the currently focused card is the same game, treat Play as Resume too.
    const wantsResume = Boolean(e?.detail?.resume);
    const item = getCurrentItem();
    if (isGameRunning && currentGame) {
      const sameGame = item && (
        item.id === currentGame.id ||
        (item.appId && currentGame.appId && String(item.appId) === String(currentGame.appId))
      );
      if (wantsResume || !item || sameGame) {
        resumeGameplay();
        return;
      }
    }
    if (item) {
      if (item.isExplore) {
        window.ps5OpenExploreHub?.();
        return;
      }
      if (item.isStore) {
        window.ps5OpenStore?.();
        return;
      }
      if (item.isLibrary) {
        window.ps5OpenLibrary?.();
        return;
      }
      // In-App PS5 Media Launch (YouTube, Spotify, YouTube Music, Netflix, Discord, etc.)
      if (getCurrentTab() === 'media' || item.genre?.includes('Streaming') || item.genre?.includes('Music') || item.id === 'youtube' || item.id === 'youtube-music' || item.id === 'spotify' || item.id === 'netflix' || item.id === 'discord' || item.id === 'twitch' || item.id === 'appletv' || item.id === 'crunchyroll' || item.id === 'vlc') {
        if (!item.installed) {
          try { ps5Audio.playSelectChime(); } catch (e) {}
          window.dispatchEvent(new CustomEvent('ps5-show-notification', {
            detail: {
              title: `📥 Downloading ${item.title}...`,
              subtitle: `Adding ${item.title} to your PS5 Media Library (${item.installSize || '2.1 GB'})`
            }
          }));
          setTimeout(() => {
            const installedApp = setMediaInstalled(item.id, true);
            if (!installedApp) {
              item.installed = true;
              item.badge = 'Installed';
              item.liveStatus = 'Installed • Ready to Launch';
            }
            window.dispatchEvent(new CustomEvent('ps5-show-notification', {
              detail: {
                title: `✅ ${item.title} Installed`,
                subtitle: 'Ready to stream in 4K on PlayStation 5.'
              }
            }));
            window.dispatchEvent(new CustomEvent('ps5-media-installed', { detail: item }));
          }, 1400);
          return;
        }
        openMediaApp(item, e?.detail?.url || '');
        return;
      }
      const dlState = item.appId ? getSteamDownload(item.appId) : null;
      if (dlState) {
        if (dlState.status === 'Paused') {
          try { ps5Audio.play?.('select'); } catch (err) {}
          const playBtnEl = document.getElementById('ps5-play-btn');
          const statusEl = playBtnEl?.querySelector('.ps5-dl-pill-status');
          const prevStatusText = statusEl ? statusEl.textContent : '';
          if (statusEl) statusEl.textContent = 'Resuming...';
          const res = await resumeSteamDownload(item.appId);
          if (res?.success) {
            playBtnEl?.classList.remove('ps5-pill-paused');
            const fillEl = playBtnEl?.querySelector('.ps5-dl-pill-bar-fill');
            if (fillEl) fillEl.classList.remove('paused');
            window.dispatchEvent(new CustomEvent('ps5-show-notification', {
              detail: {
                title: `📥 Download Resumed: ${item.title}`,
                subtitle: 'Steam confirmed download resumed.'
              }
            }));
          } else {
            if (statusEl && prevStatusText) statusEl.textContent = prevStatusText;
            window.dispatchEvent(new CustomEvent('ps5-show-notification', {
              detail: {
                title: `Could not resume download`,
                subtitle: res?.error || 'Steam did not accept the resume command.'
              }
            }));
          }
          return;
        } else {
          try { ps5Audio.play?.('select'); } catch (err) {}
          const playBtnEl = document.getElementById('ps5-play-btn');
          const statusEl = playBtnEl?.querySelector('.ps5-dl-pill-status');
          const prevStatusText = statusEl ? statusEl.textContent : '';
          if (statusEl) statusEl.textContent = 'Pausing...';
          const res = await pauseSteamDownload(item.appId);
          if (res?.success) {
            playBtnEl?.classList.add('ps5-pill-paused');
            const fillEl = playBtnEl?.querySelector('.ps5-dl-pill-bar-fill');
            if (fillEl) fillEl.classList.add('paused');
            window.dispatchEvent(new CustomEvent('ps5-show-notification', {
              detail: {
                title: `⏸ Download Paused: ${item.title}`,
                subtitle: 'Steam confirmed download paused.'
              }
            }));
          } else {
            if (statusEl && prevStatusText) statusEl.textContent = prevStatusText;
            window.dispatchEvent(new CustomEvent('ps5-show-notification', {
              detail: {
                title: `Could not pause download`,
                subtitle: res?.error || 'Steam did not accept the pause command.'
              }
            }));
          }
          return;
        }
      }
      if (!item.installed && isSteamCatalogEntry(item) && item.appId) {
        if (window.electronAPI?.launchGame) {
          window.electronAPI.launchGame({ uri: `steam://install/${item.appId}`, title: item.title });
        } else {
          try {
            window.location.href = `steam://install/${item.appId}`;
          } catch (e) {}
        }
        window.dispatchEvent(new CustomEvent('ps5-show-notification', {
          detail: {
            title: `📥 Download Started: ${item.title}`,
            subtitle: "Opening Steam to begin downloading on your PC."
          }
        }));
        return;
      }
      showLaunchCinematic({
        title: item.title,
        logoUrl: resolveAssetUrl(item.logoImg, item.appId, 'logo'),
        heroUrl: resolveAssetUrl(item.heroBg, item.appId, 'hero')
      });
      if (item.execPath || item.launchUri) {
        launchPCApp(item);
      } else {
        launchGame(item);
      }
    }
  });

  // Listen for external close requests
  window.addEventListener('ps5-request-close', () => {
    exitGame();
  });
  window.addEventListener('ps5-request-close-game', () => {
    exitGame();
  });

  if (exitBtn) {
    exitBtn.addEventListener('click', () => {
      exitGame();
    });
  }

  if (ccCloseBtn) {
    ccCloseBtn.addEventListener('click', () => {
      exitGame();
    });
  }

  if (optCloseBtn) {
    optCloseBtn.addEventListener('click', () => {
      const menu = document.getElementById('ps5-options-menu');
      menu?.classList.remove('active');
      exitGame();
    });
  }

  // Resume Gameplay: Dismiss the overlay and yield focus to the running game window
  if (resumeBtn) {
    resumeBtn.addEventListener('click', () => {
      resumeGameplay();
    });
  }
}

export function resumeGameplay() {
  if (!isGameRunning && !currentGame) return false;
  ps5Audio.playSelectChime();
  if (launchTransitionTimer) clearTimeout(launchTransitionTimer);
  const modal = document.getElementById('ps5-running-game-modal');
  modal?.classList.remove('active');
  // In desktop Electron mode, bring the actual game window forward. If the
  // backend cannot find it, minimize MYRAA so Windows hands focus to the game.
  if (window.electronAPI?.focusRunningGame) {
    window.electronAPI.focusRunningGame({
      pid: currentGame?.pid,
      appId: currentGame?.appId,
      execPath: currentGame?.execPath,
      title: currentGame?.title
    }).catch(() => {
      window.electronAPI?.minimizeWindow?.();
    });
  } else if (window.electronAPI?.minimizeWindow) {
    window.electronAPI.minimizeWindow();
  }
  window.dispatchEvent(new CustomEvent('ps5-show-notification', {
    detail: {
      title: `🎮 Resumed: ${currentGame?.title || 'Game'}`,
      subtitle: "Direct gameplay active • Press PS Button (P) for Control Centre"
    }
  }));
  return true;
}

export function isRunning() {
  return isGameRunning;
}

export function getCurrentRunningGame() {
  return currentGame;
}

export function launchGame(game) {
  if (!game) return;
  showLaunchCinematic({
    title: game.title,
    logoUrl: resolveAssetUrl(game.logoImg, game.appId, 'logo'),
    heroUrl: resolveAssetUrl(game.heroBg, game.appId, 'hero')
  });
  currentGame = game;
  isGameRunning = true;

  // Always auto-enable Game Boost on any direct game launch path too (deduplicated within 1.5s)
  ensureAutoGameBoost(game).catch(() => {});

  if (launchTransitionTimer) clearTimeout(launchTransitionTimer);

  // 1. Play Authentic PS5 Launch Boot Sound, then suspend Web Audio engine while gaming
  ps5Audio.playBootChord();
  setTimeout(() => {
    if (isGameRunning || document.body.classList.contains('game-boost-idle')) {
      ps5Audio.suspendForGameplay?.();
    }
  }, 850);

  const modal = document.getElementById('ps5-running-game-modal');
  const gameBg = document.getElementById('game-live-bg');
  const gameLogo = document.getElementById('game-hud-logo');
  const gameTitle = document.getElementById('game-hud-title');
  const gameStatus = document.getElementById('game-hud-status');
  const studioBadge = document.getElementById('game-hud-studio');

  // Fix: Resolve 4K background artwork URL so it NEVER shows an empty black screen
  const resolvedHero = resolveAssetUrl(game.heroBg, game.appId, 'hero');
  const activeBg = document.getElementById('ps5-bg-layer-a')?.style.backgroundImage ||
                   document.getElementById('ps5-bg-layer-b')?.style.backgroundImage;

  if (gameBg) {
    if (resolvedHero) {
      gameBg.style.backgroundImage = `url('${resolvedHero}')`;
    } else if (activeBg && activeBg !== 'none') {
      gameBg.style.backgroundImage = activeBg;
    } else if (game.heroBg) {
      gameBg.style.backgroundImage = `url('${game.heroBg}')`;
    } else {
      // Never leave the fullscreen launch HUD on a flat black surface.
      gameBg.style.backgroundImage = 'radial-gradient(ellipse at 30% 20%, #1e3a8a 0%, #0f172a 45%, #020617 100%)';
    }
    gameBg.style.backgroundSize = game.heroBgSize || 'cover';
    gameBg.style.backgroundPosition = game.heroBgPos || 'center center';
  }
  document.body.classList.remove('window-hidden-vram-save');

  // Show official game logo if available, or crisp title
  const resolvedLogo = resolveAssetUrl(game.logoImg, game.appId, 'logo');
  if (gameLogo && resolvedLogo) {
    gameLogo.src = resolvedLogo;
    gameLogo.alt = game.title || 'Game Logo';
    gameLogo.style.display = 'block';
    if (gameTitle) gameTitle.style.display = 'none';
  } else {
    if (gameLogo) gameLogo.style.display = 'none';
    if (gameTitle) {
      gameTitle.style.display = 'block';
      gameTitle.textContent = game.title;
    }
  }

  if (gameStatus) {
    gameStatus.textContent = window.electronAPI?.launchGame
      ? `Launching ${game.title || 'game'} • Waiting for game window to load...`
      : (game.liveStatus || 'Running in 4K 60FPS HDR');
  }
  if (studioBadge) studioBadge.textContent = game.studio || 'PlayStation Studios';

  // 2. Zoom & Flash Animation — Keep running game screen active
  modal?.classList.add('active');

  // Focus primary action button for immediate controller/keyboard navigation
  setTimeout(() => {
    const resumeBtn = document.getElementById('btn-resume-game');
    resumeBtn?.focus();
  }, 80);
}

export async function exitGame() {
  cancelPendingBoostMinimize();
  if (launchTransitionTimer) clearTimeout(launchTransitionTimer);
  if (isMediaAppOpen()) {
    closeMediaApp();
    return;
  }

  const gameToClose = currentGame || getCurrentItem();
  ps5Audio.playBackCancel();

  const modal = document.getElementById('ps5-running-game-modal');
  modal?.classList.remove('active');
  isGameRunning = false;
  currentGame = null;
  document.body.classList.remove('game-boost-idle');
  ps5Audio.resumeFromGameplay?.();

  // Terminate actual Windows game process via backend
  if (gameToClose) {
    console.log(`[Game Launcher] Closing game process on Windows: ${gameToClose.title}`);
    await closePCApp(gameToClose);
  }

  if (window.electronAPI?.disableGameBoost) {
    const boostCfg = typeof getGameBoostSettings === 'function' ? getGameBoostSettings() : {};
    await window.electronAPI.disableGameBoost({ restoreClosedApps: Boolean(boostCfg?.boostRestoreClosedApps) }).catch(() => {});
  }
}

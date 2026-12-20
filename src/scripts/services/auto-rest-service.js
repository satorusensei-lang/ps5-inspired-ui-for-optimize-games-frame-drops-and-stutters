/* ==========================================================================
   MYRAA Auto Rest Mode
   - Enters Rest Mode when MYRAA is focused and gets no input for the saved time.
   - Pauses while hidden, minimized, playing games/media, or when a modal is open.
   - Any mouse, keyboard, wheel, touch, or controller input resets the timer.
   ========================================================================== */

import { enterRestMode, isRestModeActive, isBootScreenActive } from '../components/boot-screen.js';
import { isRunning } from '../components/game-launcher.js';
import { getAutoRestDelayMs } from './rest-mode-settings.js';

const TICK_MS = 250;
const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'mousedown', 'keydown', 'wheel', 'touchstart', 'ps5-user-activity'];

let lastActivityAt = Date.now();
let tickTimer = null;
let initialized = false;

function markActivity() {
  lastActivityAt = Date.now();
}

function isOverlayOpen() {
  try {
    if (document.querySelector('.ps5-modal-overlay.active, .ps5-picker-overlay, #ps5-control-center.active, #ps5-control-center.open, #ps5-library-modal.active')) {
      return true;
    }
    const setupScreen = document.getElementById('ps5-setup-screen');
    if (setupScreen && setupScreen.style.display !== 'none' && window.getComputedStyle(setupScreen).display !== 'none') {
      return true;
    }
    const startupOverlay = document.getElementById('ps5-startup-overlay');
    if (startupOverlay && startupOverlay.style.display !== 'none') {
      return true;
    }
  } catch (e) {}
  return false;
}

function isBusy() {
  if (typeof document === 'undefined' || !document.body) return true;
  if (document.hidden) return true;
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) return true;
  const body = document.body;
  if (body.classList.contains('game-boost-idle') || body.classList.contains('rest-mode-active')) return true;
  if (isRestModeActive() || isBootScreenActive()) return true;
  try {
    if (isRunning()) return true;
  } catch (e) {}
  return isOverlayOpen();
}

function tick() {
  if (!initialized) return;
  if (isBusy()) {
    markActivity();
    return;
  }

  const delayMs = getAutoRestDelayMs();
  if (!delayMs) {
    markActivity();
    return;
  }

  if (Date.now() - lastActivityAt >= delayMs) {
    markActivity();
    try {
      enterRestMode();
    } catch (e) {
      console.error('[MYRAA] Auto Rest Mode failed:', e);
    }
  }
}

export function initAutoRestService() {
  if (initialized) return;
  initialized = true;
  markActivity();

  for (const eventName of ACTIVITY_EVENTS) {
    window.addEventListener(eventName, markActivity, { capture: true, passive: true });
  }
  window.addEventListener('focus', markActivity);
  window.addEventListener('blur', markActivity);
  window.addEventListener('storage', markActivity);
  window.addEventListener('ps5-settings-changed', markActivity);
  document.addEventListener('visibilitychange', markActivity);

  tickTimer = setInterval(tick, TICK_MS);
}

export function stopAutoRestService() {
  initialized = false;
  if (tickTimer !== null) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

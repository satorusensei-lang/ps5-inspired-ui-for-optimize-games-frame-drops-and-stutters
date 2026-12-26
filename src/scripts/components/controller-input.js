/* ==========================================================================
   PlayStation 5 Controller & Keyboard Input Dispatcher (Ultra-Low Latency)
   - Zero-Allocation HUD Dirty-Checking (60–120 FPS Optimized)
   - Vertical Navigation: Carousel <-> Game Hub (Activities)
   - DualSense, Xbox & DirectInput Gamepad API Support
   - Seamless Modal Overlay Integration (Overlays, CC, Store, Library)
   ========================================================================== */

import { 
  navigateCarousel, 
  getCurrentTab, 
  switchTab, 
  getCurrentItem, 
  isLibraryOpen, 
  closeLibraryModal, 
  openLibraryModal,
  switchLibraryTab,
  enterGameHub,
  exitGameHub,
  isHubActive,
  navigateGameHub,
  triggerActiveActivity,
  handleItemSelect,
  selectIndex
} from './carousel.js';
import { focusCurrentGameHubCard, clearGameHubCardFocus } from './game-hub.js';

import { isRunning, exitGame } from './game-launcher.js';
import { isControlCenterOpen, toggleControlCenter, closeControlCenter } from './control-center.js';
import { hasActiveOverlay, closeActiveOverlay, openOverlay, getActiveOverlayId, showPS5Notification, triggerTrophyNotification } from './overlays.js';
import { ps5Audio } from '../audio/ps5-audio.js';
import { isMediaAppOpen, closeMediaApp } from './media-launcher.js';
import { isRestModeActive, exitRestMode, isBootScreenActive, skipBootScreen } from './boot-screen.js';
import { isSettingsSubmenuActive, goBackSettings } from './settings-manager.js';
import { isStartupOverlayActive, navigateStartupOverlay, activateStartupOverlay, backStartupOverlay, squareStartupOverlay } from './startup-flow.js';

let gamepadPollRaf = null;
let gamepadIdleTimer = null;
let gamepadPollStarted = false;
let lastButtonStates = {};
let lastKeyNavTime = 0;

// Normal console-style stick pacing: one move per flick, then wait before
// auto-repeat. A short stick push must not jump across many cards.
const STICK_NAV_THRESHOLD = 0.5;
const STICK_NAV_HOLD_DELAY_MS = 420;
const STICK_NAV_REPEAT_MS = 220;
let stickHoldDir = '';
let stickHoldStart = 0;
let stickHoldMovedAt = 0;

// Controller bridge for external media app windows
const MEDIA_MOVE_INTERVAL_MS = 33;
let mediaBridgeWasActive = false;
let mediaLastButtons = {};
let mediaNavHoldDir = '';
let mediaNavHoldStart = 0;
let mediaNavLastAt = 0;
let mediaMoveSentAt = 0;
let mediaMoveAccX = 0;
let mediaMoveAccY = 0;
let lastGamepadActivityAt = 0;
let lastParallaxStickX = 0;
let lastParallaxStickY = 0;
let connectedControllerName = null;

// Virtual PS5 Cursor (Right Joystick + LT single-click / RT double-click)
let virtualCursorEl = null;
let virtualCursorX = typeof window !== 'undefined' ? window.innerWidth * 0.5 : 960;
let virtualCursorY = typeof window !== 'undefined' ? window.innerHeight * 0.5 : 540;
let virtualCursorVisible = false;
let virtualCursorHideTimer = null;
let lastCursorFrameTime = 0;
let lastHoveredTarget = null;

function ensureVirtualCursor() {
  if (virtualCursorEl && document.body.contains(virtualCursorEl)) return virtualCursorEl;
  const el = document.createElement('div');
  el.id = 'ps5-virtual-cursor';
  el.className = 'ps5-virtual-cursor';
  el.setAttribute('aria-hidden', 'true');
  el.style.left = `${virtualCursorX}px`;
  el.style.top = `${virtualCursorY}px`;
  document.body.appendChild(el);
  virtualCursorEl = el;
  return el;
}

function showVirtualCursor() {
  const el = ensureVirtualCursor();
  el.style.left = `${virtualCursorX}px`;
  el.style.top = `${virtualCursorY}px`;
  if (!virtualCursorVisible) {
    virtualCursorVisible = true;
    el.classList.add('visible');
  }
  clearTimeout(virtualCursorHideTimer);
  virtualCursorHideTimer = setTimeout(() => {
    hideVirtualCursor();
  }, 8000);
}

function hideVirtualCursor() {
  clearTimeout(virtualCursorHideTimer);
  virtualCursorVisible = false;
  if (virtualCursorEl) {
    virtualCursorEl.classList.remove('visible', 'is-clicking');
  }
}

function getCursorTarget() {
  if (virtualCursorEl) virtualCursorEl.style.display = 'none';
  const target = document.elementFromPoint(virtualCursorX, virtualCursorY);
  if (virtualCursorEl) virtualCursorEl.style.display = '';
  return target;
}

function dispatchCursorMove() {
  const target = getCursorTarget();
  if (!target) return;

  if (lastHoveredTarget && lastHoveredTarget !== target) {
    lastHoveredTarget.dispatchEvent(new MouseEvent('mouseout', {
      bubbles: true, cancelable: true, clientX: virtualCursorX, clientY: virtualCursorY, relatedTarget: target
    }));
  }
  if (target !== lastHoveredTarget) {
    target.dispatchEvent(new MouseEvent('mouseover', {
      bubbles: true, cancelable: true, clientX: virtualCursorX, clientY: virtualCursorY, relatedTarget: lastHoveredTarget
    }));
    lastHoveredTarget = target;
  }

  target.dispatchEvent(new MouseEvent('mousemove', {
    bubbles: true, cancelable: true, clientX: virtualCursorX, clientY: virtualCursorY
  }));
}

function dispatchCursorClick({ doubleClick = false } = {}) {
  showVirtualCursor();
  const el = ensureVirtualCursor();
  el.classList.remove('is-clicking');
  void el.offsetWidth;
  el.classList.add('is-clicking');
  setTimeout(() => el.classList.remove('is-clicking'), 180);

  const target = getCursorTarget();
  if (!target) return;

  const opts = {
    bubbles: true,
    cancelable: true,
    view: window,
    button: 0,
    buttons: 1,
    clientX: virtualCursorX,
    clientY: virtualCursorY,
    detail: doubleClick ? 2 : 1
  };

  const fireSingle = (detail) => {
    const o = { ...opts, detail };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...o, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    target.dispatchEvent(new MouseEvent('mousedown', o));
    target.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    target.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0 }));
  };

  if (typeof target.focus === 'function' && target.tabIndex >= 0) {
    target.focus({ preventScroll: true });
  }

  fireSingle(1);
  if (doubleClick) {
    fireSingle(2);
    target.dispatchEvent(new MouseEvent('dblclick', { ...opts, buttons: 0, detail: 2 }));
  }
}

// Cached HUD elements & states
let hudElements = null;
let lastHudStates = {};

export function initControllerInput() {
  // 1. Keyboard Navigation
  window.addEventListener('keydown', handleKeyboard);
  window.addEventListener('pointerdown', () => {
    document.body.classList.remove('ps5-gamepad-active');
  });
  window.addEventListener('mousemove', (e) => {
    if (e.isTrusted && virtualCursorVisible) {
      hideVirtualCursor();
    }
  });

  // 2. HTML5 Gamepad API Events
  window.addEventListener('gamepadconnected', (e) => {
    handleGamepadConnected(e.gamepad);
    startGamepadPolling();
  });

  window.addEventListener('gamepaddisconnected', (e) => {
    handleGamepadDisconnected(e.gamepad);
    startGamepadPolling();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) startGamepadPolling();
  });
  window.addEventListener('focus', () => startGamepadPolling());
  window.addEventListener('ps5-media-bridge-resume', () => startGamepadPolling());
  if (typeof MutationObserver === 'function' && document.body) {
    const idleObserver = new MutationObserver(() => {
      if (!document.body.classList.contains('game-boost-idle')) {
        startGamepadPolling();
      }
    });
    idleObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  // Start adaptive polling (vsync rAF when connected, low-frequency idle check otherwise)
  startGamepadPolling();

  // 3. Virtual Controller Button Triggers
  setupVirtualGamepadButtons();

  // 4. Custom PS5 Notification Bus
  window.addEventListener('ps5-show-notification', (e) => {
    if (e.detail) {
      showPS5Notification(e.detail.title, e.detail.subtitle, {
        key: e.detail.key,
        displayTime: e.detail.displayTime,
        playSound: e.detail.playSound,
        immediate: e.detail.immediate
      });
    }
  });

  // 5. Status Badge Click Guide
  const statusBadge = document.getElementById('controller-status-badge');
  if (statusBadge) {
    statusBadge.addEventListener('click', () => {
      if (connectedControllerName) {
        showPS5Notification(`🎮 ${connectedControllerName}`, "Analog Controls & Rumble Vibration Active • 4K 60FPS");
        triggerHapticRumble(0.4, 0.2, 100);
      } else {
        showPS5Notification("🎮 Controller Ready", "Press any button on your DualSense, Xbox or PC controller to pair, or use Arrow Keys + Enter.");
      }
    });
  }

  // 6. Header Search Button Wire
  document.getElementById('btn-header-search')?.addEventListener('click', () => {
    openLibraryModal('all');
  });

  // 7. Transient dialogs (delete confirm, option pickers, etc.) are created
  // outside the overlay registry. Track them so Cross/Circle always target the
  // topmost dialog and focus returns to the row that opened it.
  observeTransientDialogs();
}

function handleGamepadConnected(gp) {
  let name = "Wireless Controller";
  const idLower = gp.id.toLowerCase();

  if (idLower.includes("dualsense") || idLower.includes("054c") || idLower.includes("playstation")) {
    name = "DualSense Wireless Controller";
  } else if (idLower.includes("xbox") || idLower.includes("x-box") || idLower.includes("045e")) {
    name = "Xbox Wireless Controller";
  } else {
    name = gp.id.split("(")[0].trim() || "Gamepad Controller";
  }

  connectedControllerName = name;
  updateControllerStatusUI(name, true);
  showPS5Notification(`🎮 ${name} Connected`, "Analog Controls & Rumble Vibration Ready");
  triggerHapticRumble(0.5, 0.3, 180);
  ps5Audio.playSelectChime();
}

function handleGamepadDisconnected() {
  connectedControllerName = null;
  updateControllerStatusUI("No Controller Connected", false);
  showPS5Notification("⚠️ Controller Disconnected", "Switched to Keyboard & Mouse");
  ps5Audio.playBackCancel();
}

function clearScheduledGamepadPoll() {
  if (gamepadPollRaf !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(gamepadPollRaf);
    gamepadPollRaf = null;
  }
  if (gamepadIdleTimer !== null) {
    clearTimeout(gamepadIdleTimer);
    gamepadIdleTimer = null;
  }
}

function runGamepadTick() {
  gamepadPollRaf = null;
  gamepadIdleTimer = null;

  // Pause Chromium HID gamepad polling while minimized or running a launched game so controller input never contends with the game.
  // Keep polling while a media app (including Discord Desktop) owns the controller bridge.
  if (isGamepadPollingPaused()) {
    return;
  }

  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  let activeGp = null;
  for (const gp of gamepads) {
    if (gp) {
      activeGp = gp;
      break;
    }
  }

  if (activeGp) {
    if (!connectedControllerName) {
      handleGamepadConnected(activeGp);
    }
    pollGamepad(activeGp);
    if (isRestModeActive()) {
      // Slow controller polling while in Rest Mode (only checks for a wake press).
      gamepadIdleTimer = setTimeout(runGamepadTick, 250);
    } else if (typeof requestAnimationFrame === 'function') {
      gamepadPollRaf = requestAnimationFrame(runGamepadTick);
    } else {
      gamepadIdleTimer = setTimeout(runGamepadTick, 16);
    }
  } else {
    if (connectedControllerName) {
      handleGamepadDisconnected();
    }
    gamepadIdleTimer = setTimeout(runGamepadTick, 500);
  }
}

function isMediaBridgePossible() {
  return isMediaAppOpen() && Boolean(window.electronAPI?.mediaInput);
}

function isGamepadPollingPaused() {
  const idle = document.body.classList.contains('game-boost-idle');
  return isRunning() || document.hidden || (idle && !isMediaBridgePossible());
}

function startGamepadPolling() {
  if (isGamepadPollingPaused()) {
    clearScheduledGamepadPoll();
    return;
  }
  if (gamepadPollStarted && (gamepadPollRaf !== null || gamepadIdleTimer !== null)) {
    // If a controller just connected while waiting on the 500ms idle timer, wake up immediately
    if (connectedControllerName && gamepadIdleTimer !== null) {
      clearScheduledGamepadPoll();
    } else {
      return;
    }
  }
  gamepadPollStarted = true;
  runGamepadTick();
}

function pollGamepad(gp) {
  if (isRestModeActive()) {
    const anyPressed = gp.buttons.some(b => b?.pressed);
    if (anyPressed) {
      exitRestMode();
      triggerHapticRumble(0.5, 0.3, 140);
    }
    return;
  }

  if (isBootScreenActive()) {
    const anyPressed = gp.buttons.some(b => b?.pressed) ||
      Math.abs(gp.axes[0] || 0) > 0.45 || Math.abs(gp.axes[1] || 0) > 0.45;
    if (anyPressed) {
      if (skipBootScreen()) {
        triggerHapticRumble(0.3, 0.15, 60);
      }
    }
    return;
  }

  // Tell Auto Rest Mode that the controller is in use (buttons or sticks).
  const padActivity = gp.buttons.some(b => b?.pressed) ||
    Math.abs(gp.axes[0] || 0) > 0.35 || Math.abs(gp.axes[1] || 0) > 0.35 ||
    Math.abs(gp.axes[2] || 0) > 0.35 || Math.abs(gp.axes[3] || 0) > 0.35;
  if (padActivity) {
    const activityNow = Date.now();
    if (activityNow - lastGamepadActivityAt > 250) {
      lastGamepadActivityAt = activityNow;
      window.dispatchEvent(new CustomEvent('ps5-user-activity', { detail: { source: 'gamepad' } }));
    }
  }

  const now = Date.now();

  const leftStickX = gp.axes[0] || 0;
  const leftStickY = gp.axes[1] || 0;

  // Feed the Home background parallax when the left stick moves.
  if (Math.abs(leftStickX - lastParallaxStickX) > 0.08 || Math.abs(leftStickY - lastParallaxStickY) > 0.08) {
    lastParallaxStickX = leftStickX;
    lastParallaxStickY = leftStickY;
    window.dispatchEvent(new CustomEvent('ps5-parallax', { detail: { x: leftStickX, y: leftStickY } }));
  }

  const dpadUp = gp.buttons[12]?.pressed;
  const dpadDown = gp.buttons[13]?.pressed;
  const dpadLeft = gp.buttons[14]?.pressed;
  const dpadRight = gp.buttons[15]?.pressed;

  highlightGamepadHUD({
    cross: gp.buttons[0]?.pressed,
    circle: gp.buttons[1]?.pressed,
    square: gp.buttons[2]?.pressed,
    triangle: gp.buttons[3]?.pressed
  });

  const stickDir = (dpadLeft || leftStickX < -STICK_NAV_THRESHOLD) ? 'left'
    : (dpadRight || leftStickX > STICK_NAV_THRESHOLD) ? 'right'
    : (dpadUp || leftStickY < -STICK_NAV_THRESHOLD) ? 'up'
    : (dpadDown || leftStickY > STICK_NAV_THRESHOLD) ? 'down'
    : '';
  const stickActive = Boolean(stickDir);
  const anyFaceOrShoulder = gp.buttons[0]?.pressed || gp.buttons[1]?.pressed || gp.buttons[2]?.pressed ||
    gp.buttons[3]?.pressed || gp.buttons[4]?.pressed || gp.buttons[5]?.pressed ||
    gp.buttons[8]?.pressed || gp.buttons[16]?.pressed;

  if (stickActive || anyFaceOrShoulder) {
    document.body.classList.add('ps5-gamepad-active');
  }

  // While a media app window has focus, send the controller to that app
  // instead of moving the dashboard behind it.
  const mediaBridgeActive = isMediaAppOpen() && !document.hasFocus() && Boolean(window.electronAPI?.mediaInput);
  if (mediaBridgeActive) {
    if (!mediaBridgeWasActive) {
      mediaLastButtons = {};
      mediaNavHoldDir = '';
      mediaMoveAccX = 0;
      mediaMoveAccY = 0;
    }
    mediaBridgeWasActive = true;
    pollMediaBridge(gp, now, stickDir);
    for (let i = 0; i < 17; i++) lastButtonStates[i] = Boolean(gp.buttons[i]?.pressed);
    return;
  }
  if (mediaBridgeWasActive) {
    mediaBridgeWasActive = false;
    mediaLastButtons = {};
    for (let i = 0; i < 17; i++) lastButtonStates[i] = Boolean(gp.buttons[i]?.pressed);
  }

  if (stickDir) {
    const isNewPress = stickDir !== stickHoldDir;
    let fire = false;
    if (isNewPress) {
      stickHoldDir = stickDir;
      stickHoldStart = now;
      stickHoldMovedAt = now;
      fire = true;
    } else if (now - stickHoldStart >= STICK_NAV_HOLD_DELAY_MS && now - stickHoldMovedAt >= STICK_NAV_REPEAT_MS) {
      stickHoldMovedAt = now;
      fire = true;
    }
    if (fire) {
      if (stickDir === 'left') handleNavLeft();
      else if (stickDir === 'right') handleNavRight();
      else if (stickDir === 'up') handleNavUp();
      else if (stickDir === 'down') handleNavDown();
      triggerHapticRumble(0.2, 0.1, 30);
    }
  } else {
    stickHoldDir = '';
    stickHoldStart = 0;
    stickHoldMovedAt = 0;
  }

  // Right Joystick (Axes 2 & 3) -> Virtual PS5 Cursor
  const rightStickX = gp.axes[2] || 0;
  const rightStickY = gp.axes[3] || 0;
  const rightDeadzone = 0.14;
  const rxMag = Math.abs(rightStickX) > rightDeadzone ? rightStickX : 0;
  const ryMag = Math.abs(rightStickY) > rightDeadzone ? rightStickY : 0;

  if (rxMag !== 0 || ryMag !== 0) {
    const dt = lastCursorFrameTime ? Math.min(40, now - lastCursorFrameTime) : 16;
    lastCursorFrameTime = now;

    // Smooth non-linear acceleration curve (precise for small tilts, fast across 1080p/4K)
    const maxSpeedPxPerSec = Math.max(950, window.innerWidth * 0.72);
    const normX = rxMag === 0 ? 0 : Math.sign(rxMag) * ((Math.abs(rxMag) - rightDeadzone) / (1 - rightDeadzone));
    const normY = ryMag === 0 ? 0 : Math.sign(ryMag) * ((Math.abs(ryMag) - rightDeadzone) / (1 - rightDeadzone));
    const accelX = Math.sign(normX) * Math.pow(Math.abs(normX), 1.45);
    const accelY = Math.sign(normY) * Math.pow(Math.abs(normY), 1.45);

    virtualCursorX = Math.max(4, Math.min(window.innerWidth - 4, virtualCursorX + accelX * maxSpeedPxPerSec * (dt / 1000)));
    virtualCursorY = Math.max(4, Math.min(window.innerHeight - 4, virtualCursorY + accelY * maxSpeedPxPerSec * (dt / 1000)));

    // Auto-scroll scrollable panels when pushing near top/bottom edge or holding R3 (gp.buttons[11])
    const r3Held = Boolean(gp.buttons[11]?.pressed);
    if (ryMag !== 0 && (r3Held || virtualCursorY <= 44 || virtualCursorY >= window.innerHeight - 44)) {
      let node = getCursorTarget();
      while (node && node !== document.documentElement) {
        if (node.scrollHeight > node.clientHeight + 4) {
          const ovY = getComputedStyle(node).overflowY;
          if (ovY === 'auto' || ovY === 'scroll') {
            node.scrollTop += accelY * 900 * (dt / 1000);
            break;
          }
        }
        node = node.parentElement;
      }
    }

    showVirtualCursor();
    dispatchCursorMove();
  } else {
    lastCursorFrameTime = 0;
  }

  // Left Trigger (Button 6: LT / L2) -> Single Click at Virtual Cursor
  const btnLT = Boolean(gp.buttons[6]?.pressed || (gp.buttons[6]?.value ?? 0) > 0.45);
  if (btnLT && !lastButtonStates[6]) {
    dispatchCursorClick({ doubleClick: false });
    triggerHapticRumble(0.28, 0.12, 45);
  }
  lastButtonStates[6] = btnLT;

  // Right Trigger (Button 7: RT / R2) -> Double Click at Virtual Cursor
  const btnRT = Boolean(gp.buttons[7]?.pressed || (gp.buttons[7]?.value ?? 0) > 0.45);
  if (btnRT && !lastButtonStates[7]) {
    dispatchCursorClick({ doubleClick: true });
    triggerHapticRumble(0.42, 0.22, 85);
  }
  lastButtonStates[7] = btnRT;

  // Face Buttons
  // Button 0: Cross ✕ (Enter / Action)
  const btnCross = gp.buttons[0]?.pressed;
  if (btnCross && !lastButtonStates[0]) {
    handleButtonCross();
    triggerHapticRumble(0.4, 0.2, 100);
  }
  lastButtonStates[0] = btnCross;

  // Button 1: Circle ○ (Back / Cancel)
  const btnCircle = gp.buttons[1]?.pressed;
  if (btnCircle && !lastButtonStates[1]) {
    handleButtonCircle();
    triggerHapticRumble(0.3, 0.15, 80);
  }
  lastButtonStates[1] = btnCircle;

  // Button 2: Square □ (Options)
  const btnSquare = gp.buttons[2]?.pressed;
  if (btnSquare && !lastButtonStates[2]) {
    handleButtonSquare();
  }
  lastButtonStates[2] = btnSquare;

  // Button 3: Triangle △ (Search / Library)
  const btnTriangle = gp.buttons[3]?.pressed;
  if (btnTriangle && !lastButtonStates[3]) {
    handleButtonTriangle();
  }
  lastButtonStates[3] = btnTriangle;

  // Bumpers: L1 / R1 — Toggle between Games and Media
  const btnL1 = gp.buttons[4]?.pressed;
  if (btnL1 && !lastButtonStates[4]) {
    switchTab('games');
    triggerHapticRumble(0.3, 0.2, 50);
  }
  lastButtonStates[4] = btnL1;

  const btnR1 = gp.buttons[5]?.pressed;
  if (btnR1 && !lastButtonStates[5]) {
    switchTab('media');
    triggerHapticRumble(0.3, 0.2, 50);
  }
  lastButtonStates[5] = btnR1;

  // Button 16 or 8/9: PS Button (Control Center)
  const btnPS = gp.buttons[16]?.pressed || gp.buttons[8]?.pressed;
  if (btnPS && !lastButtonStates[16]) {
    toggleControlCenter();
    triggerHapticRumble(0.5, 0.3, 140);
  }
  lastButtonStates[16] = btnPS;
}

function sendMediaBridgeInput(payload) {
  try {
    const task = window.electronAPI?.mediaInput?.(payload);
    if (task && typeof task.catch === 'function') task.catch(() => {});
  } catch (e) {}
}

function pollMediaBridge(gp, now, stickDir) {
  // D-pad / left stick: move focus forward or backward in the media app.
  if (stickDir) {
    const isNewPress = stickDir !== mediaNavHoldDir;
    let fire = false;
    if (isNewPress) {
      mediaNavHoldDir = stickDir;
      mediaNavHoldStart = now;
      mediaNavLastAt = now;
      fire = true;
    } else if (now - mediaNavHoldStart >= STICK_NAV_HOLD_DELAY_MS && now - mediaNavLastAt >= STICK_NAV_REPEAT_MS) {
      mediaNavLastAt = now;
      fire = true;
    }
    if (fire) {
      const forward = stickDir === 'right' || stickDir === 'down';
      sendMediaBridgeInput({ type: 'key', key: forward ? 'tab' : 'backtab' });
      triggerHapticRumble(0.16, 0.08, 24);
    }
  } else {
    mediaNavHoldDir = '';
    mediaNavHoldStart = 0;
    mediaNavLastAt = 0;
  }

  // Right stick: move the real mouse pointer inside the media app.
  const rx = gp.axes[2] || 0;
  const ry = gp.axes[3] || 0;
  const deadzone = 0.14;
  const rxNorm = Math.abs(rx) > deadzone ? Math.sign(rx) * ((Math.abs(rx) - deadzone) / (1 - deadzone)) : 0;
  const ryNorm = Math.abs(ry) > deadzone ? Math.sign(ry) * ((Math.abs(ry) - deadzone) / (1 - deadzone)) : 0;
  if (rxNorm !== 0 || ryNorm !== 0) {
    const dt = lastCursorFrameTime ? Math.min(40, now - lastCursorFrameTime) : 16;
    lastCursorFrameTime = now;
    const maxSpeed = Math.max(720, Math.min(1300, window.innerWidth * 0.62));
    const ax = Math.sign(rxNorm) * Math.pow(Math.abs(rxNorm), 1.45);
    const ay = Math.sign(ryNorm) * Math.pow(Math.abs(ryNorm), 1.45);
    mediaMoveAccX += ax * maxSpeed * (dt / 1000);
    mediaMoveAccY += ay * maxSpeed * (dt / 1000);
    if (now - mediaMoveSentAt >= MEDIA_MOVE_INTERVAL_MS) {
      const dx = Math.round(mediaMoveAccX);
      const dy = Math.round(mediaMoveAccY);
      if (dx !== 0 || dy !== 0) {
        mediaMoveAccX -= dx;
        mediaMoveAccY -= dy;
        sendMediaBridgeInput({ type: 'pointer-move', dx, dy });
      }
      mediaMoveSentAt = now;
    }
  } else {
    lastCursorFrameTime = 0;
    mediaMoveAccX = 0;
    mediaMoveAccY = 0;
  }

  // L2 / R2: click / double-click at the pointer.
  const btnLT = Boolean(gp.buttons[6]?.pressed || (gp.buttons[6]?.value ?? 0) > 0.45);
  if (btnLT && !mediaLastButtons[6]) {
    sendMediaBridgeInput({ type: 'click', double: false });
    triggerHapticRumble(0.24, 0.1, 40);
  }
  mediaLastButtons[6] = btnLT;

  const btnRT = Boolean(gp.buttons[7]?.pressed || (gp.buttons[7]?.value ?? 0) > 0.45);
  if (btnRT && !mediaLastButtons[7]) {
    sendMediaBridgeInput({ type: 'click', double: true });
    triggerHapticRumble(0.36, 0.18, 70);
  }
  mediaLastButtons[7] = btnRT;

  // Cross: Enter / open the focused item.
  const btnCross = Boolean(gp.buttons[0]?.pressed);
  if (btnCross && !mediaLastButtons[0]) {
    sendMediaBridgeInput({ type: 'key', key: 'enter' });
    triggerHapticRumble(0.3, 0.15, 70);
  }
  mediaLastButtons[0] = btnCross;

  // Circle: return to the MYRAA dashboard.
  const btnCircle = Boolean(gp.buttons[1]?.pressed);
  if (btnCircle && !mediaLastButtons[1]) {
    closeMediaApp();
    triggerHapticRumble(0.28, 0.14, 70);
  }
  mediaLastButtons[1] = btnCircle;

  // Square: Alt+Left (go back inside the media app).
  const btnSquare = Boolean(gp.buttons[2]?.pressed);
  if (btnSquare && !mediaLastButtons[2]) {
    sendMediaBridgeInput({ type: 'key', key: 'back' });
  }
  mediaLastButtons[2] = btnSquare;

  // Triangle: Play / Pause.
  const btnTriangle = Boolean(gp.buttons[3]?.pressed);
  if (btnTriangle && !mediaLastButtons[3]) {
    sendMediaBridgeInput({ type: 'key', key: 'playpause' });
    triggerHapticRumble(0.24, 0.1, 50);
  }
  mediaLastButtons[3] = btnTriangle;

  // L1 / R1: previous / next track.
  const btnL1 = Boolean(gp.buttons[4]?.pressed);
  if (btnL1 && !mediaLastButtons[4]) {
    sendMediaBridgeInput({ type: 'key', key: 'prev' });
    triggerHapticRumble(0.22, 0.1, 40);
  }
  mediaLastButtons[4] = btnL1;

  const btnR1 = Boolean(gp.buttons[5]?.pressed);
  if (btnR1 && !mediaLastButtons[5]) {
    sendMediaBridgeInput({ type: 'key', key: 'next' });
    triggerHapticRumble(0.22, 0.1, 40);
  }
  mediaLastButtons[5] = btnR1;
}

/* --------------------------------------------------------------------------
   Directional & Button Handlers
   -------------------------------------------------------------------------- */
function getHeaderFocusables() {
  const selectors = ['#tab-games', '#tab-media', '#btn-header-search', '#btn-header-settings', '#btn-header-profile'];
  return selectors
    .map(sel => document.querySelector(sel))
    .filter(el => el && el.offsetParent !== null && window.getComputedStyle(el).display !== 'none');
}

function navigateHeader(dir) {
  const items = getHeaderFocusables();
  if (!items.length) return;
  const idx = items.findIndex(el => el === document.activeElement || el.contains(document.activeElement));
  const current = idx === -1 ? 0 : idx;
  const nextIdx = dir === 'left'
    ? (current - 1 + items.length) % items.length
    : (current + 1) % items.length;
  items[nextIdx]?.focus();
  ps5Audio.playNavTick();
}

function handleNavLeft() {
  if (isStartupOverlayActive()) {
    navigateStartupOverlay('left');
    return;
  }
  const runningModal = document.getElementById('ps5-running-game-modal');
  if (runningModal && runningModal.classList.contains('active')) {
    const resumeBtn = document.getElementById('btn-resume-game');
    if (resumeBtn) {
      resumeBtn.focus();
      try { ps5Audio.playCursorTick(); } catch (e) {}
    }
    return;
  }

  if (hasOpenModal()) {
    navigateActiveOverlay('left');
  } else if (isControlCenterOpen()) {
    navigateControlCenter('left');
  } else if (isLibraryOpen()) {
    navigateLibraryModal('left');
  } else if (document.activeElement?.closest('.ps5-header')) {
    navigateHeader('left');
  } else if (isHubActive() && document.activeElement?.id === 'ps5-btn-trigger') {
    focusCurrentGameHubCard();
    ps5Audio.playNavTick();
  } else {
    navigateCarousel('left');
  }
}

function handleNavRight() {
  if (isStartupOverlayActive()) {
    navigateStartupOverlay('right');
    return;
  }
  const runningModal = document.getElementById('ps5-running-game-modal');
  if (runningModal && runningModal.classList.contains('active')) {
    const exitBtn = document.getElementById('btn-exit-game');
    if (exitBtn) {
      exitBtn.focus();
      try { ps5Audio.playCursorTick(); } catch (e) {}
    }
    return;
  }

  if (hasOpenModal()) {
    navigateActiveOverlay('right');
  } else if (isControlCenterOpen()) {
    navigateControlCenter('right');
  } else if (isLibraryOpen()) {
    navigateLibraryModal('right');
  } else if (document.activeElement?.closest('.ps5-header')) {
    navigateHeader('right');
  } else if (isHubActive() && document.activeElement?.id === 'ps5-btn-trigger') {
    focusCurrentGameHubCard();
    ps5Audio.playNavTick();
  } else {
    navigateCarousel('right');
  }
}

function handleNavDown() {
  if (isStartupOverlayActive()) {
    navigateStartupOverlay('down');
    return;
  }
  if (isRunning()) return;

  if (hasOpenModal()) {
    navigateActiveOverlay('down');
  } else if (isControlCenterOpen()) {
    navigateControlCenter('down');
  } else if (isLibraryOpen()) {
    navigateLibraryModal('down');
  } else if (document.activeElement?.classList.contains('ps5-tab') || document.activeElement?.closest('.ps5-header')) {
    ps5Audio.playNavTick();
    const activeTile = document.querySelector('.ps5-tile.active') || document.querySelector('.ps5-tile');
    activeTile?.focus();
  } else if (isHubActive()) {
    if (document.activeElement?.id === 'ps5-btn-trigger') return;
    if (!navigateGameHub('down')) {
      const ccTrigger = document.getElementById('ps5-btn-trigger');
      if (ccTrigger && ccTrigger.offsetParent !== null) {
        clearGameHubCardFocus();
        ccTrigger.focus();
        ps5Audio.playNavTick();
      }
    }
  } else if (!isHubActive()) {
    enterGameHub();
  }
}

function handleNavUp() {
  if (isStartupOverlayActive()) {
    navigateStartupOverlay('up');
    return;
  }
  if (isRunning()) return;

  if (hasOpenModal()) {
    navigateActiveOverlay('up');
  } else if (isControlCenterOpen()) {
    navigateControlCenter('up');
  } else if (isLibraryOpen()) {
    navigateLibraryModal('up');
  } else if (isHubActive()) {
    if (document.activeElement?.id === 'ps5-btn-trigger') {
      focusCurrentGameHubCard();
      ps5Audio.playNavTick();
    } else if (!navigateGameHub('up')) {
      exitGameHub();
      const activeTile = document.querySelector('.ps5-tile.active') || document.querySelector('.ps5-tile');
      activeTile?.focus();
    }
  } else {
    ps5Audio.playNavTick();
    const activeTab = document.querySelector('.ps5-header-left .ps5-tab.active') || document.getElementById('tab-games');
    activeTab?.focus();
  }
}

function handleButtonCross() {
  if (isStartupOverlayActive()) {
    activateStartupOverlay();
    return;
  }
  if (hasOpenModal()) {
    const modal = getActiveModalElement();
    if (!modal) return;

    const active = document.activeElement;
    if (active && modal.contains(active)) {
      if (typeof active.click === 'function') {
        active.click();
        return;
      }
    }

    const focused = modal.querySelector('button:focus, [tabindex="0"]:focus, input:focus, .clickable:focus');
    if (focused) {
      focused.click();
      return;
    }

    // Nothing focused yet: focus the first actionable control so the next
    // Cross press activates it instead of silently doing nothing.
    const first = getModalFocusables(modal)[0];
    if (first) first.focus();
    return;
  }

  if (isLibraryOpen()) {
    const modal = document.getElementById('ps5-library-modal');
    const active = document.activeElement;
    if (active && modal && modal.contains(active)) {
      const card = active.closest('.lib-card');
      if (card) {
        const playBtn = card.querySelector('.lib-btn-play');
        const dlBtn = card.querySelector('.lib-btn-download');
        if (playBtn) {
          playBtn.click();
          return;
        }
        if (dlBtn) {
          dlBtn.click();
          return;
        }
        const gameId = card.getAttribute('data-game-id');
        if (gameId && window.ps5LaunchFromLib) {
          window.ps5LaunchFromLib(gameId);
          return;
        }
      }
      if (typeof active.click === 'function') {
        active.click();
        return;
      }
    }
    const focused = modal?.querySelector('button:focus, .lib-card:focus');
    if (focused) focused.click();
    return;
  }

  if (isRunning()) {
    const runningModal = document.getElementById('ps5-running-game-modal');
    if (runningModal && runningModal.classList.contains('active')) {
      const active = document.activeElement;
      if (active && (active.id === 'btn-exit-game' || active.id === 'btn-resume-game')) {
        active.click();
        return;
      }
    }
    document.getElementById('btn-resume-game')?.click();
    return;
  }

  if (isControlCenterOpen()) {
    const active = document.activeElement;
    if (active && typeof active.click === 'function') {
      active.click();
      return;
    }
    const activeCC = document.querySelector('.cc-dock-icon:focus, .cc-card:focus, .cc-btn-primary:focus, .cc-btn-secondary:focus');
    if (activeCC) activeCC.click();
    return;
  }

  if (isHubActive()) {
    if (document.activeElement?.id === 'ps5-btn-trigger') {
      document.getElementById('ps5-btn-trigger')?.click();
      return;
    }
    triggerActiveActivity();
    return;
  }

  if (document.activeElement?.closest('.ps5-header') && typeof document.activeElement.click === 'function') {
    document.activeElement.click();
    return;
  }

  handleItemSelect(getCurrentItem());
}

function handleButtonCircle() {
  if (isStartupOverlayActive()) {
    backStartupOverlay();
    return true;
  }
  if (isMediaAppOpen()) {
    closeMediaApp();
    return;
  }

  // Circle exits text entry first, matching PS5 on-screen keyboard behavior,
  // instead of closing the whole dialog underneath the field.
  const activeEl = document.activeElement;
  if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
    activeEl.blur();
    try { ps5Audio.playBackCancel(); } catch (e) {}
    return true;
  }

  // Confirmation dialogs and option pickers sit above the registered overlay.
  if (closeTopmostDialogIfOpen()) return true;

  if (hasOpenModal()) {
    if (getActiveOverlayId() === 'ps5-settings-modal' && typeof isSettingsSubmenuActive === 'function' && isSettingsSubmenuActive()) {
      goBackSettings();
      return;
    }
    closeActiveOverlay();
    return;
  }

  if (isLibraryOpen()) {
    closeLibraryModal();
    return;
  }

  if (isRunning()) {
    exitGame();
    return;
  }

  if (isControlCenterOpen()) {
    closeControlCenter();
    return;
  }

  if (isHubActive()) {
    exitGameHub();
    return;
  }

  ps5Audio.playBackCancel();
}

function handleButtonSquare() {
  if (isStartupOverlayActive()) {
    squareStartupOverlay();
    return;
  }
  if (isLibraryOpen() || hasOpenModal() || isMediaAppOpen()) return;
  openOverlay('ps5-options-menu');
}

function handleButtonTriangle() {
  if (isLibraryOpen()) {
    closeLibraryModal();
    return;
  }
  if (hasOpenModal() || isMediaAppOpen()) return;
  openLibraryModal('all');
}

/* --------------------------------------------------------------------------
   Modal & Control Center Spatial Navigation
   -------------------------------------------------------------------------- */
function navigateControlCenter(dir) {
  const dockBtns = Array.from(document.querySelectorAll('#ps5-control-center .cc-dock-icon'));
  const cardBtns = Array.from(document.querySelectorAll('#ps5-control-center .cc-floating-cards button:not([disabled])'));

  const activeEl = document.activeElement;
  const isCardFocused = cardBtns.some(b => b === activeEl || b.contains(activeEl));
  const isDockFocused = dockBtns.some(b => b === activeEl || b.contains(activeEl));

  if (isCardFocused) {
    let idx = cardBtns.findIndex(b => b === activeEl || b.contains(activeEl));
    if (idx === -1) idx = 0;

    if (dir === 'down') {
      dockBtns[0]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'left') {
      const nextIdx = (idx - 1 + cardBtns.length) % cardBtns.length;
      cardBtns[nextIdx]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'right') {
      const nextIdx = (idx + 1) % cardBtns.length;
      cardBtns[nextIdx]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    return;
  }

  if (isDockFocused) {
    let idx = dockBtns.findIndex(b => b === activeEl || b.contains(activeEl));
    if (idx === -1) idx = 0;

    if (dir === 'up') {
      if (cardBtns.length > 0) {
        cardBtns[0]?.focus();
        ps5Audio.playNavTick();
      }
      return;
    }
    if (dir === 'left') {
      const nextIdx = (idx - 1 + dockBtns.length) % dockBtns.length;
      dockBtns[nextIdx]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'right') {
      const nextIdx = (idx + 1) % dockBtns.length;
      dockBtns[nextIdx]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    return;
  }

  dockBtns[0]?.focus();
  ps5Audio.playNavTick();
}

/* --------------------------------------------------------------------------
   Transient Dialog Routing (delete confirmations, option pickers, wizards)
   -------------------------------------------------------------------------- */
function getTopmostDialog() {
  const dialogs = document.querySelectorAll('.ps5-dialog-overlay, .ps5-picker-overlay');
  return dialogs.length ? dialogs[dialogs.length - 1] : null;
}

function getTopmostActiveOverlay() {
  const dialog = getTopmostDialog();
  if (dialog) return dialog;

  const overlayId = getActiveOverlayId();
  if (overlayId) {
    const el = document.getElementById(overlayId);
    if (el && el.classList.contains('active')) return el;
  }

  const active = Array.from(document.querySelectorAll('.ps5-modal-overlay.active'));
  return active.length ? active[active.length - 1] : null;
}

function hasOpenModal() {
  return !!getTopmostActiveOverlay() || hasActiveOverlay();
}

function closeTopmostDialogIfOpen() {
  const dialog = getTopmostDialog();
  if (!dialog) return false;

  if (dialog.classList.contains('ps5-picker-overlay')) {
    // Close directly so the same Escape keydown does not bubble into the
    // settings back-navigation handler a second time.
    const returnFocus = dialog.__ps5ReturnFocus;
    dialog.remove();
    try { ps5Audio.playBackCancel(); } catch (e) {}
    if (returnFocus && document.contains(returnFocus) && typeof returnFocus.focus === 'function') {
      returnFocus.focus({ preventScroll: true });
    }
    return true;
  }

  const closeBtn = dialog.querySelector(
    '#btn-dialog-cancel, #btn-display-cancel, #btn-cancel-rename, #btn-cancel-passcode, #btn-cancel-wifi, [id^="btn-close-"], [id*="-cancel"], [data-close-overlay]'
  );
  if (closeBtn && typeof closeBtn.click === 'function') {
    closeBtn.click();
  } else {
    dialog.remove();
  }
  return true;
}

function observeTransientDialogs() {
  if (typeof MutationObserver === 'undefined' || !document.body) return;

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.matches?.('.ps5-dialog-overlay, .ps5-picker-overlay')) {
          node.__ps5ReturnFocus = document.activeElement;
          setTimeout(() => {
            if (!document.contains(node)) return;
            if (!node.contains(document.activeElement)) {
              const first = getModalFocusables(node)[0];
              first?.focus({ preventScroll: true });
            }
          }, 45);
        }
      }
      for (const node of mutation.removedNodes) {
        if (node.nodeType !== 1) continue;
        if (!node.matches?.('.ps5-dialog-overlay, .ps5-picker-overlay')) continue;
        const target = node.__ps5ReturnFocus;
        if (target && document.contains(target) && typeof target.focus === 'function') {
          target.focus({ preventScroll: true });
        }
      }
    }
  });

  observer.observe(document.body, { childList: true });
}

function getActiveModalElement() {
  return getTopmostActiveOverlay();
}

function getModalFocusables(modal) {
  if (!modal) return [];
  const selector = [
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    '[tabindex="0"]',
    '.settings-item.clickable',
    '.power-option-btn',
    '.btn-switcher-action',
    '.theme-card',
    '.opt-action-btn',
    '.store-item-card',
    '.explore-news-card'
  ].join(',');

  const all = Array.from(modal.querySelectorAll(selector));
  return all.filter(el => {
    return el.offsetParent !== null &&
           window.getComputedStyle(el).display !== 'none' &&
           window.getComputedStyle(el).visibility !== 'hidden';
  });
}

function navigateActiveOverlay(dir) {
  const modal = getActiveModalElement();
  if (!modal) return;

  const activeEl = document.activeElement;
  if (activeEl && activeEl.tagName === 'INPUT' && activeEl.type === 'range' && (dir === 'left' || dir === 'right')) {
    const step = Number(activeEl.step) || 5;
    const min = activeEl.min !== '' ? Number(activeEl.min) : 0;
    const max = activeEl.max !== '' ? Number(activeEl.max) : 100;
    const current = Number(activeEl.value) || 0;
    const next = dir === 'right' ? Math.min(max, current + step) : Math.max(min, current - step);
    if (next !== current) {
      activeEl.value = String(next);
      activeEl.dispatchEvent(new Event('input', { bubbles: true }));
      activeEl.dispatchEvent(new Event('change', { bubbles: true }));
      ps5Audio.playNavTick();
    }
    return;
  }

  const focusables = getModalFocusables(modal);
  if (!focusables.length) return;

  let currentIdx = focusables.indexOf(document.activeElement);
  if (currentIdx === -1) {
    currentIdx = focusables.findIndex(el => el.contains(document.activeElement));
  }

  if (currentIdx === -1) {
    focusables[0]?.focus();
    ps5Audio.playNavTick();
    return;
  }

  const currentRect = focusables[currentIdx].getBoundingClientRect();
  let bestIdx = -1;
  let bestDist = Infinity;

  for (let i = 0; i < focusables.length; i++) {
    if (i === currentIdx) continue;
    const r = focusables[i].getBoundingClientRect();
    const dx = (r.left + r.width / 2) - (currentRect.left + currentRect.width / 2);
    const dy = (r.top + r.height / 2) - (currentRect.top + currentRect.height / 2);

    let isValid = false;
    if (dir === 'down' && dy > 12) isValid = true;
    else if (dir === 'up' && dy < -12) isValid = true;
    else if (dir === 'right' && dx > 12) isValid = true;
    else if (dir === 'left' && dx < -12) isValid = true;

    if (isValid) {
      const dist = (dir === 'up' || dir === 'down')
        ? Math.abs(dy) + Math.abs(dx) * 1.4
        : Math.abs(dx) + Math.abs(dy) * 1.4;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }

  let nextIdx = bestIdx;
  if (nextIdx === -1) {
    if (dir === 'down' || dir === 'right') {
      nextIdx = (currentIdx + 1) % focusables.length;
    } else {
      nextIdx = (currentIdx - 1 + focusables.length) % focusables.length;
    }
  }

  const target = focusables[nextIdx];
  if (target) {
    target.focus();
    ps5Audio.playNavTick();
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function navigateLibraryModal(dir) {
  const modal = document.getElementById('ps5-library-modal');
  if (!modal) return;

  // Hidden store tabs are omitted so controller/keyboard navigation never
  // lands on an unfocusable element when browsing media apps.
  const tabs = Array.from(modal.querySelectorAll('.lib-tab')).filter(t => !t.hidden);
  const headerActions = Array.from(modal.querySelectorAll('#btn-sync-pc-games, #btn-store-diagnostics, #library-btn-close'));
  const cards = Array.from(modal.querySelectorAll('.lib-card'));

  const activeEl = document.activeElement;
  const isHeaderFocused = headerActions.some(h => h === activeEl || h.contains(activeEl));
  const isTabFocused = tabs.some(t => t === activeEl || t.contains(activeEl));
  const currentCard = activeEl ? activeEl.closest('.lib-card') : null;

  if (isHeaderFocused) {
    let idx = headerActions.indexOf(activeEl);
    if (idx === -1) idx = 0;
    if (dir === 'left' || dir === 'right') {
      const nextIdx = (idx + 1) % headerActions.length;
      headerActions[nextIdx]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'down') {
      const activeTab = tabs.find(t => t.classList.contains('active')) || tabs[0];
      activeTab?.focus();
      ps5Audio.playNavTick();
      return;
    }
    return;
  }

  if (isTabFocused) {
    let idx = tabs.findIndex(t => t === activeEl || t.contains(activeEl));
    if (idx === -1) idx = 0;

    if (dir === 'left') {
      if (idx > 0) {
        tabs[idx - 1]?.click();
        tabs[idx - 1]?.focus();
        ps5Audio.playNavTick();
      }
      return;
    }
    if (dir === 'right') {
      if (idx < tabs.length - 1) {
        tabs[idx + 1]?.click();
        tabs[idx + 1]?.focus();
        ps5Audio.playNavTick();
      }
      return;
    }
    if (dir === 'up') {
      headerActions[0]?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'down') {
      if (cards.length > 0) {
        cards[0]?.focus();
        ps5Audio.playNavTick();
        cards[0]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      return;
    }
    return;
  }

  if (currentCard && cards.length > 0) {
    let idx = cards.indexOf(currentCard);
    if (idx === -1) idx = 0;

    const currentRect = currentCard.getBoundingClientRect();
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < cards.length; i++) {
      if (i === idx) continue;
      const r = cards[i].getBoundingClientRect();
      const dx = (r.left + r.width / 2) - (currentRect.left + currentRect.width / 2);
      const dy = (r.top + r.height / 2) - (currentRect.top + currentRect.height / 2);

      let isValid = false;
      if (dir === 'down' && dy > 20) isValid = true;
      else if (dir === 'up' && dy < -20) isValid = true;
      else if (dir === 'right' && dx > 20 && Math.abs(dy) < 50) isValid = true;
      else if (dir === 'left' && dx < -20 && Math.abs(dy) < 50) isValid = true;

      if (isValid) {
        const dist = (dir === 'up' || dir === 'down')
          ? Math.abs(dy) + Math.abs(dx) * 1.5
          : Math.abs(dx) + Math.abs(dy) * 1.5;
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
    }

    if (bestIdx !== -1) {
      cards[bestIdx]?.focus();
      ps5Audio.playNavTick();
      cards[bestIdx]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (dir === 'up') {
      const activeTab = tabs.find(t => t.classList.contains('active')) || tabs[0];
      activeTab?.focus();
      ps5Audio.playNavTick();
      return;
    }
    if (dir === 'left' && idx > 0) {
      cards[idx - 1]?.focus();
      ps5Audio.playNavTick();
      cards[idx - 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (dir === 'right' && idx < cards.length - 1) {
      cards[idx + 1]?.focus();
      ps5Audio.playNavTick();
      cards[idx + 1]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    return;
  }

  const activeTab = tabs.find(t => t.classList.contains('active')) || tabs[0];
  activeTab?.focus();
  ps5Audio.playNavTick();
}

/* --------------------------------------------------------------------------
   Keyboard Fallback
   -------------------------------------------------------------------------- */
// Some remotes, controller bridges and synthetic key events only populate
// KeyboardEvent.key. Normalize those to the code values the handler expects.
function normalizeKeyCode(key) {
  if (!key) return '';
  if (key === ' ' || key === 'Spacebar') return 'Space';
  if (['Escape', 'Backspace', 'Enter', 'Home', 'End', 'Tab'].includes(key)) return key;
  if (key.length === 1) return `Key${key.toUpperCase()}`;
  return key;
}

function handleKeyboard(e) {
  const code = e.code || normalizeKeyCode(e.key);

  if (isRestModeActive()) {
    e.preventDefault();
    exitRestMode();
    return;
  }

  if (isBootScreenActive()) {
    if (!['F11', 'F12', 'Escape'].includes(code)) {
      if (skipBootScreen()) {
        e.preventDefault();
        ps5Audio.playNavTick();
        return;
      }
    }
  }

  // If typing in search or input fields, do not intercept navigation keys
  if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) {
    if (code === 'Escape') {
      document.activeElement.blur();
    }
    return;
  }

  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Home', 'End'].includes(code)) {
    e.preventDefault();
  }

  // Ctrl/Alt + Left/Right to quickly rearrange game cards
  if (e.ctrlKey || e.altKey) {
    if (code === 'ArrowLeft') {
      const item = getCurrentItem();
      if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
        window.moveGameInOrder?.(item.id, 'left');
        return;
      }
    } else if (code === 'ArrowRight') {
      const item = getCurrentItem();
      if (item && !item.isExplore && !item.isStore && !item.isLibrary) {
        window.moveGameInOrder?.(item.id, 'right');
        return;
      }
    }
  }

  const keyLower = typeof e.key === 'string' ? e.key.toLowerCase() : '';
  let normalizedNav = '';
  if (code === 'ArrowLeft' || e.key === 'ArrowLeft' || code === 'KeyA' || keyLower === 'a') {
    normalizedNav = 'left';
  } else if (code === 'ArrowRight' || e.key === 'ArrowRight' || code === 'KeyD' || keyLower === 'd') {
    normalizedNav = 'right';
  } else if (code === 'ArrowUp' || e.key === 'ArrowUp' || code === 'KeyW' || keyLower === 'w') {
    normalizedNav = 'up';
  } else if (code === 'ArrowDown' || e.key === 'ArrowDown' || code === 'KeyS' || keyLower === 's') {
    normalizedNav = 'down';
  }

  // Smooth console navigation throttle: prevent rapid event queuing when keys are held down
  if (normalizedNav && !e.ctrlKey && !e.altKey && !e.metaKey) {
    const now = Date.now();
    if (e.repeat && (now - lastKeyNavTime < 95)) {
      return;
    }
    lastKeyNavTime = now;

    if (normalizedNav === 'left') handleNavLeft();
    else if (normalizedNav === 'right') handleNavRight();
    else if (normalizedNav === 'up') handleNavUp();
    else if (normalizedNav === 'down') handleNavDown();

    if ((normalizedNav === 'left' || normalizedNav === 'right') &&
        !isStartupOverlayActive() && !isControlCenterOpen() && !hasOpenModal() && !isLibraryOpen() && !isMediaAppOpen() && !isHubActive() &&
        !document.activeElement?.closest('.ps5-header')) {
      document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
    }
    return;
  }

  if (code === 'Home' && !hasOpenModal() && !isControlCenterOpen() && !isLibraryOpen() && !isMediaAppOpen()) {
    if (isHubActive()) exitGameHub();
    selectIndex(0);
    document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
    return;
  }

  if (code === 'End' && !hasOpenModal() && !isControlCenterOpen() && !isLibraryOpen() && !isMediaAppOpen()) {
    if (isHubActive()) exitGameHub();
    const tiles = document.querySelectorAll('.ps5-tile');
    if (tiles.length > 0) selectIndex(tiles.length - 1);
    document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
    return;
  }

  switch (code) {

    case 'Enter':
    case 'NumpadEnter':
    case 'Space':
      e.preventDefault();
      handleButtonCross();
      break;

    case 'Escape':
    case 'Backspace':
      if (handleButtonCircle()) {
        // A transient dialog/picker consumed this key. Stop it here so the
        // settings screen does not also navigate back one level.
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      break;

    case 'KeyP':
      toggleControlCenter();
      break;

    case 'KeyO':
      if (isStartupOverlayActive()) return;
      if (!hasOpenModal() && !isLibraryOpen() && !isMediaAppOpen()) {
        openOverlay('ps5-options-menu');
      }
      break;

    case 'Delete':
      if (isStartupOverlayActive() && squareStartupOverlay()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      break;

    case 'KeyF':
      handleButtonTriangle();
      break;

    case 'KeyL':
      if (!hasOpenModal() && !isMediaAppOpen()) {
        if (isLibraryOpen()) closeLibraryModal();
        else openLibraryModal();
      }
      break;

    case 'KeyM':
      const isMuted = ps5Audio.toggleMute();
      showPS5Notification(isMuted ? "🔇 UI Audio Muted" : "🔊 UI Audio Unmuted", "Press M to toggle");
      break;

    case 'Digit1':
    case 'KeyQ':
    case 'PageUp':
    case 'BracketLeft':
      if (!hasOpenModal() && !isLibraryOpen() && !isMediaAppOpen()) {
        if (isHubActive()) exitGameHub();
        switchTab('games');
        const activeGameTile = document.querySelector('.ps5-tile.active') || document.querySelector('.ps5-tile');
        activeGameTile?.focus();
      }
      break;

    case 'Digit2':
    case 'KeyE':
    case 'PageDown':
    case 'BracketRight':
      if (!hasOpenModal() && !isLibraryOpen() && !isMediaAppOpen()) {
        if (isHubActive()) exitGameHub();
        switchTab('media');
        const activeMediaTile = document.querySelector('.ps5-tile.active') || document.querySelector('.ps5-tile');
        activeMediaTile?.focus();
      }
      break;
  }
}

/* --------------------------------------------------------------------------
   Haptic Rumble & HUD UI
   -------------------------------------------------------------------------- */
function triggerHapticRumble(strongMag, weakMag, duration) {
  const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of gamepads) {
    if (gp?.vibrationActuator) {
      try {
        gp.vibrationActuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: duration,
          weakMagnitude: weakMag,
          strongMagnitude: strongMag
        });
      } catch (err) {}
    }
  }

  if ('vibrate' in navigator) {
    try {
      navigator.vibrate(duration / 2);
    } catch (e) {}
  }
}

function updateControllerStatusUI(name, isConnected) {
  const badge = document.getElementById('controller-status-badge');
  const label = document.getElementById('controller-status-label');
  const dot = document.getElementById('controller-status-dot');

  if (badge && label && dot) {
    label.textContent = name;
    dot.style.background = isConnected ? '#10b981' : '#64748b';
    badge.title = isConnected ? `${name} Active • Analog Controls & Vibration Ready` : 'Connect a USB / Bluetooth Gamepad';
  }
}

function highlightGamepadHUD(buttons) {
  if (!hudElements) {
    hudElements = {
      cross: document.getElementById('hud-btn-cross'),
      circle: document.getElementById('hud-btn-circle'),
      square: document.getElementById('hud-btn-square'),
      triangle: document.getElementById('hud-btn-triangle')
    };
  }

  for (const key of ['cross', 'circle', 'square', 'triangle']) {
    const isDown = !!buttons[key];
    if (isDown !== lastHudStates[key]) {
      lastHudStates[key] = isDown;
      const el = hudElements[key];
      if (el) {
        if (isDown) el.classList.add('pressed');
        else el.classList.remove('pressed');
      }
    }
  }
}

function setupVirtualGamepadButtons() {
  document.querySelectorAll('[data-virtual-btn]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (isRestModeActive()) {
        exitRestMode();
        return;
      }
      const action = btn.getAttribute('data-virtual-btn');
      switch (action) {
        case 'cross': handleButtonCross(); break;
        case 'circle': handleButtonCircle(); break;
        case 'square': handleButtonSquare(); break;
        case 'triangle': handleButtonTriangle(); break;
        case 'left': handleNavLeft(); break;
        case 'right': handleNavRight(); break;
        case 'up': handleNavUp(); break;
        case 'down': handleNavDown(); break;
        case 'ps': toggleControlCenter(); break;
      }
    });
  });
}

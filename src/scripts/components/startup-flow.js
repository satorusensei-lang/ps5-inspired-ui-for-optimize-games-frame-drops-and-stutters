/* ==========================================================================
   MYRAA Two-Stage Startup State Machine & Full-Screen PS5 Console UI
   - Stage A (First Launch): FIRST_INSTALL -> INITIAL_SETUP -> SETUP_COMPLETED -> HOME_SCREEN
   - Stage B (Subsequent): NORMAL_STARTUP -> ACCOUNT_SELECTION -> WELCOME_BACK -> HOME_SCREEN
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';
import { syncPCGames } from './carousel.js';
import {
  PS5_PRESET_AVATARS,
  sanitizeProfileAvatar,
  getProfiles,
  getActiveProfile,
  getActiveProfileId,
  createProfile,
  deleteProfile,
  selectProfile,
  enterGuestProfile,
  getStartupPrefs,
  setStartupPrefs,
  isSetupCompleted,
  setSetupCompleted,
  getIncompleteSetupStep,
  setIncompleteSetupStep
} from './profile-manager.js';

export const STARTUP_STATES = {
  FIRST_INSTALL: 'FIRST_INSTALL',
  INITIAL_SETUP: 'INITIAL_SETUP',
  SETUP_COMPLETED: 'SETUP_COMPLETED',
  NORMAL_STARTUP: 'NORMAL_STARTUP',
  ACCOUNT_SELECTION: 'ACCOUNT_SELECTION',
  WELCOME_BACK: 'WELCOME_BACK',
  HOME_SCREEN: 'HOME_SCREEN'
};

let currentState = STARTUP_STATES.HOME_SCREEN;
let overlayEl = null;
let wizardStep = 0;
let wizardDraft = null;
let controllerPollTimer = null;
let welcomeTimer = null;
let addUserMode = false;
let pendingDeleteProfile = null;
let pendingExitConfirm = false;
let lastFocusedProfileId = null;
let accountIntroPending = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LANGUAGES = [
  { id: 'English (United States)', label: 'English (United States)', sub: 'Default System Language' },
  { id: 'English (United Kingdom)', label: 'English (United Kingdom)', sub: 'UK English' }
];

const REGIONS = [
  'United States',
  'India',
  'United Kingdom',
  'Canada',
  'Japan',
  'Germany',
  'France',
  'Australia',
  'Brazil'
];

export function getStartupState() {
  return currentState;
}

export function isStartupOverlayActive() {
  return Boolean(overlayEl && overlayEl.style.display !== 'none' && currentState !== STARTUP_STATES.HOME_SCREEN);
}

function ensureOverlayElement() {
  if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
  const existing = document.getElementById('ps5-startup-overlay');
  if (existing) {
    overlayEl = existing;
    return overlayEl;
  }
  overlayEl = document.createElement('div');
  overlayEl.id = 'ps5-startup-overlay';
  overlayEl.className = 'ps5-startup-overlay';
  document.body.appendChild(overlayEl);
  return overlayEl;
}

function hideStartupOverlay() {
  if (controllerPollTimer) {
    clearInterval(controllerPollTimer);
    controllerPollTimer = null;
  }
  if (welcomeTimer) {
    clearTimeout(welcomeTimer);
    welcomeTimer = null;
  }
  currentState = STARTUP_STATES.HOME_SCREEN;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ps5-home-ready'));
  }
  if (!overlayEl) return;
  // Cinematic handoff: the home layers rise in while the overlay dissolves.
  if (document.body.classList.contains('cinematics-on')) {
    document.body.classList.remove('home-enter');
    void document.body.offsetWidth;
    document.body.classList.add('home-enter');
    setTimeout(() => document.body.classList.remove('home-enter'), 1400);
  }
  overlayEl.classList.add('fade-out');
  setTimeout(() => {
    if (overlayEl) {
      overlayEl.style.display = 'none';
      overlayEl.classList.remove('fade-out', 'myra-account-select', 'myra-account-intro');
      overlayEl.replaceChildren();
    }
    try { ps5Audio.startAmbientDrone(); } catch (e) {}
    document.querySelector('.ps5-tile.active')?.focus({ preventScroll: true });
  }, 420);
}

const PS5_GLYPH_SVGS = {
  cross: '<span class="ps5-glyph ps5-glyph-svg glyph-cross" aria-hidden="true"><svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M4 4l10 10M14 4L4 14"/></svg></span>',
  square: '<span class="ps5-glyph ps5-glyph-svg glyph-square" aria-hidden="true"><svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3.2" y="3.2" width="11.6" height="11.6" rx="1.6"/></svg></span>',
  circle: '<span class="ps5-glyph ps5-glyph-svg glyph-circle" aria-hidden="true"><svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="9" r="6.2"/></svg></span>',
  triangle: '<span class="ps5-glyph ps5-glyph-svg glyph-triangle" aria-hidden="true"><svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 3.2L15.4 14.4H2.6Z"/></svg></span>'
};

function renderBottomHints({ showBack = true, selectLabel = 'Select', backLabel = 'Back', showSquare = false, squareLabel = 'Remove Profile', squareActive = true } = {}) {
  return `
    <div class="myra-console-hints">
      <button type="button" class="myra-hint-item myra-hint-btn" id="myra-hint-cross" tabindex="-1">${PS5_GLYPH_SVGS.cross} <span>${selectLabel}</span></button>
      ${showSquare ? `<button type="button" class="myra-hint-item myra-hint-btn myra-hint-square${squareActive ? '' : ' is-dim'}" id="myra-hint-remove-profile" tabindex="-1">${PS5_GLYPH_SVGS.square} <span>${squareLabel}</span></button>` : ''}
      ${showBack ? `<button type="button" class="myra-hint-item myra-hint-btn" id="myra-hint-circle" tabindex="-1">${PS5_GLYPH_SVGS.circle} <span>${backLabel}</span></button>` : ''}
    </div>
  `;
}

function wireBottomHintButtons({ isConfirmScreen = false } = {}) {
  if (!overlayEl) return;
  const preventBlur = (e) => e.preventDefault();

  const crossBtn = overlayEl.querySelector('#myra-hint-cross');
  if (crossBtn) {
    crossBtn.addEventListener('mousedown', preventBlur);
    crossBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isConfirmScreen) {
        const confirmBtn = overlayEl.querySelector('#myra-delete-confirm, #myra-exit-confirm');
        confirmBtn?.click();
      } else {
        activateStartupOverlay();
      }
    });
  }

  const removeHintBtn = overlayEl.querySelector('#myra-hint-remove-profile');
  if (removeHintBtn) {
    removeHintBtn.addEventListener('mousedown', preventBlur);
    removeHintBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      squareStartupOverlay({ allowFallback: true });
    });
  }

  const circleBtn = overlayEl.querySelector('#myra-hint-circle');
  if (circleBtn) {
    circleBtn.addEventListener('mousedown', preventBlur);
    circleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      backStartupOverlay();
    });
  }
}

/* ==========================================================================
   STAGE A: FULL-SCREEN PS5 FIRST-TIME SETUP
   ========================================================================== */
export function startFirstTimeSetupFlow() {
  currentState = STARTUP_STATES.INITIAL_SETUP;
  const prefs = getStartupPrefs();
  const savedStep = getIncompleteSetupStep();
  wizardStep = savedStep > 0 && savedStep <= 7 ? savedStep : 0;

  wizardDraft = {
    language: prefs.language || 'English (United States)',
    region: prefs.region || 'United States',
    displayMode: prefs.displayMode || 'borderless',
    username: '',
    avatar: PS5_PRESET_AVATARS[0].url,
    enableStartupSound: prefs.enableStartupSound !== false,
    enableStartupAnimation: prefs.enableStartupAnimation !== false,
    controllerNavigation: prefs.controllerNavigation !== false,
    autoSelectLastProfile: Boolean(prefs.autoSelectLastProfile),
    fullscreenStartup: Boolean(prefs.fullscreenStartup)
  };

  if (typeof window !== 'undefined' && window.electronAPI?.getSystemInfo) {
    window.electronAPI.getSystemInfo().then(info => {
      if (info?.user && !wizardDraft.username) {
        wizardDraft.username = info.user;
        const input = overlayEl?.querySelector('#myra-setup-username');
        if (input && !input.value) input.value = info.user;
      }
    }).catch(() => {});
  }

  ensureOverlayElement();
  overlayEl.style.display = 'flex';
  overlayEl.classList.remove('fade-out', 'myra-account-select');
  renderWizardStep();
}

function setWizardStep(nextStep) {
  wizardStep = Math.max(0, Math.min(7, nextStep));
  setIncompleteSetupStep(wizardStep);
  try { ps5Audio.playNavTick(); } catch (e) {}
  renderWizardStep();
}

function getDetectedControllerSummary() {
  const gamepads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
  if (!gamepads.length) {
    return {
      connected: false,
      label: 'No controller detected yet',
      detail: 'Connect a DualSense, Xbox, or XInput controller via USB or Bluetooth, or continue with Keyboard & Mouse.'
    };
  }
  const gp = gamepads[0];
  const idLower = (gp.id || '').toLowerCase();
  let kind = 'Standard XInput / PC Controller';
  if (idLower.includes('dualsense') || idLower.includes('054c') || idLower.includes('playstation')) {
    kind = 'PlayStation DualSense / DualShock Controller';
  } else if (idLower.includes('xbox') || idLower.includes('045e')) {
    kind = 'Xbox Wireless / XInput Controller';
  }
  return { connected: true, label: kind, detail: gp.id };
}

function renderWizardStep() {
  if (!overlayEl) return;
  if (controllerPollTimer) {
    clearInterval(controllerPollTimer);
    controllerPollTimer = null;
  }

  let screenHtml = '';

  if (wizardStep === 0) {
    // SCREEN 2: WELCOME
    screenHtml = `
      <div class="myra-fs-center">
        <div class="myra-fs-eyebrow">MYRAA CONSOLE EXPERIENCE</div>
        <h1 class="myra-fs-hero-title">WELCOME TO MYRAA</h1>
        <p class="myra-fs-hero-sub">Your gaming experience starts here.</p>
        <div class="myra-fs-actions-center">
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Continue</button>
        </div>
      </div>
      ${renderBottomHints({ showBack: false, selectLabel: 'Continue' })}
    `;
  } else if (wizardStep === 1) {
    // SCREEN 3: LANGUAGE SELECTION
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">Select Your Language</h1>
          <p class="myra-fs-subtitle">Choose your preferred interface language for MYRAA.</p>
        </div>
        <div class="myra-console-list">
          ${LANGUAGES.map(l => `
            <button class="myra-console-row myra-setup-focusable ${wizardDraft.language === l.id ? 'selected' : ''}" data-lang="${l.id}">
              <div class="myra-row-text">
                <span class="myra-row-title">${l.label}</span>
                <span class="myra-row-sub">${l.sub}</span>
              </div>
              <span class="myra-row-check">${wizardDraft.language === l.id ? '✓' : ''}</span>
            </button>
          `).join('')}
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Next</button>
        </div>
      </div>
      ${renderBottomHints()}
    `;
  } else if (wizardStep === 2) {
    // SCREEN 4: REGION SELECTION
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">Select Country or Region</h1>
          <p class="myra-fs-subtitle">Select your current country or region of residence.</p>
        </div>
        <div class="myra-console-grid">
          ${REGIONS.map(r => `
            <button class="myra-console-row myra-setup-focusable ${wizardDraft.region === r ? 'selected' : ''}" data-region="${r}">
              <span class="myra-row-title">${r}</span>
              <span class="myra-row-check">${wizardDraft.region === r ? '✓' : ''}</span>
            </button>
          `).join('')}
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Next</button>
        </div>
      </div>
      ${renderBottomHints()}
    `;
  } else if (wizardStep === 3) {
    // SCREEN 5: DISPLAY CONFIGURATION
    const res = `${window.screen?.width || 1920} × ${window.screen?.height || 1080}`;
    const modes = [
      { id: 'windowed', label: 'Windowed Mode', sub: 'Resizable desktop window' },
      { id: 'borderless', label: 'Borderless Fullscreen', sub: 'Maximized edge-to-edge console view (Recommended)' },
      { id: 'fullscreen', label: 'Fullscreen Mode', sub: 'Exclusive full-screen immersion' }
    ];
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">Display Settings</h1>
          <p class="myra-fs-subtitle">Detected Display Resolution: <strong>${res}</strong></p>
        </div>
        <div class="myra-console-list">
          ${modes.map(m => `
            <button class="myra-console-row myra-setup-focusable ${wizardDraft.displayMode === m.id ? 'selected' : ''}" data-display-mode="${m.id}">
              <div class="myra-row-text">
                <span class="myra-row-title">${m.label}</span>
                <span class="myra-row-sub">${m.sub}</span>
              </div>
              <span class="myra-row-check">${wizardDraft.displayMode === m.id ? '✓' : ''}</span>
            </button>
          `).join('')}
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Confirm Display</button>
        </div>
      </div>
      ${renderBottomHints()}
    `;
  } else if (wizardStep === 4) {
    // SCREEN 6: CONTROLLER SETUP
    const ctrl = getDetectedControllerSummary();
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">Controller Setup</h1>
          <p class="myra-fs-subtitle">Supports PlayStation DualSense, Xbox, and standard XInput controllers.</p>
        </div>
        <div class="myra-console-status-row">
          <span class="myra-ctrl-dot ${ctrl.connected ? 'connected' : ''}"></span>
          <div>
            <div class="myra-row-title" id="myra-ctrl-label">${ctrl.label}</div>
            <div class="myra-row-sub" id="myra-ctrl-detail">${ctrl.detail}</div>
          </div>
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-skip">Skip</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Continue</button>
        </div>
      </div>
      ${renderBottomHints()}
    `;
  } else if (wizardStep === 5) {
    // SCREEN 7: CREATE USER PROFILE (Dedicated User Avatars — never game artwork)
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">Create Your MYRAA Profile</h1>
          <p class="myra-fs-subtitle">Choose an avatar and enter your local profile name.</p>
        </div>
        <div class="myra-avatar-strip">
          ${PS5_PRESET_AVATARS.map(av => `
            <button class="myra-avatar-circle myra-setup-focusable ${wizardDraft.avatar === av.url ? 'selected' : ''}" data-avatar="${av.url}" title="${av.name}">
              <img src="${av.url}" alt="${av.name}" loading="lazy" decoding="async" />
            </button>
          `).join('')}
        </div>
        <div class="myra-underline-field">
          <label for="myra-setup-username">Username</label>
          <input id="myra-setup-username" class="myra-console-input myra-setup-focusable" type="text" maxlength="24" value="${(wizardDraft.username || '').replace(/"/g, '&quot;')}" placeholder="Enter player name..." autocomplete="off" />
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Continue</button>
        </div>
      </div>
      ${renderBottomHints()}
    `;
  } else if (wizardStep === 6) {
    // SCREEN 8: BASIC PREFERENCES
    const prefItems = [
      { key: 'enableStartupSound', label: 'Startup Sound', sub: 'Play PS5-inspired chime on launch' },
      { key: 'enableStartupAnimation', label: 'Startup Animations', sub: 'Show animated PS5 boot sequence' },
      { key: 'controllerNavigation', label: 'Controller Navigation', sub: 'Enable DualSense / Xbox / XInput UI control' },
      { key: 'autoSelectLastProfile', label: 'Default Startup Profile', sub: 'Automatically sign into last-used profile on launch' },
      { key: 'fullscreenStartup', label: 'Fullscreen Startup', sub: 'Launch MYRAA in fullscreen automatically' }
    ];
    screenHtml = `
      <div class="myra-fs-stage">
        <div class="myra-fs-header">
          <h1 class="myra-fs-title">BASIC PREFERENCES</h1>
          <p class="myra-fs-subtitle">You can change these settings later.</p>
        </div>
        <div class="myra-console-list">
          ${prefItems.map(p => `
            <button class="myra-console-row myra-setup-focusable" data-pref-key="${p.key}" role="switch" aria-checked="${Boolean(wizardDraft[p.key])}">
              <div class="myra-row-text">
                <span class="myra-row-title">${p.label}</span>
                <span class="myra-row-sub">${p.sub}</span>
              </div>
              <span class="ps5-toggle-pill ${wizardDraft[p.key] ? 'active' : ''}"><span class="ps5-toggle-thumb"></span></span>
            </button>
          `).join('')}
        </div>
        <div class="myra-fs-footer-actions">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-next">Continue</button>
        </div>
      </div>
      ${renderBottomHints({ selectLabel: 'Toggle / Continue' })}
    `;
  } else if (wizardStep === 7) {
    // SCREEN 9: SETUP COMPLETE
    const displayUser = (wizardDraft.username || '').trim() || 'PlayStation Player';
    const safeAvatar = sanitizeProfileAvatar(wizardDraft.avatar);
    screenHtml = `
      <div class="myra-fs-center">
        <div class="myra-complete-ring">
          <img src="${safeAvatar}" alt="${displayUser}" loading="lazy" decoding="async" />
        </div>
        <div class="myra-fs-eyebrow">MYRAA • SETUP COMPLETE</div>
        <h1 class="myra-fs-hero-title">YOU'RE ALL SET!</h1>
        <p class="myra-fs-hero-sub">Welcome to MYRAA, <strong>${displayUser}</strong>.</p>
        <div class="myra-fs-actions-center">
          <button class="myra-pill-secondary myra-setup-focusable" id="myra-step-back">Back</button>
          <button class="myra-pill-primary myra-setup-focusable" id="myra-step-finish">Start Gaming</button>
        </div>
      </div>
      ${renderBottomHints({ selectLabel: 'Start Gaming' })}
    `;
  }

  overlayEl.innerHTML = `
    <div class="myra-startup-backdrop"></div>
    <div class="myra-fs-shell">${screenHtml}</div>
  `;

  wireWizardStepEvents();
}

function wireWizardStepEvents() {
  if (!overlayEl) return;

  const updateSelectableGroup = (selector, attr, activeVal) => {
    overlayEl.querySelectorAll(selector).forEach(el => {
      const isSelected = el.getAttribute(attr) === activeVal;
      el.classList.toggle('selected', isSelected);
      const check = el.querySelector('.myra-row-check');
      if (check) check.textContent = isSelected ? '✓' : '';
    });
  };

  overlayEl.querySelectorAll('[data-lang]').forEach(btn => {
    btn.addEventListener('click', () => {
      wizardDraft.language = btn.getAttribute('data-lang');
      updateSelectableGroup('[data-lang]', 'data-lang', wizardDraft.language);
      try { ps5Audio.playNavTick(); } catch (e) {}
    });
  });

  overlayEl.querySelectorAll('[data-region]').forEach(btn => {
    btn.addEventListener('click', () => {
      wizardDraft.region = btn.getAttribute('data-region');
      updateSelectableGroup('[data-region]', 'data-region', wizardDraft.region);
      try { ps5Audio.playNavTick(); } catch (e) {}
    });
  });

  overlayEl.querySelectorAll('[data-display-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      wizardDraft.displayMode = btn.getAttribute('data-display-mode');
      wizardDraft.fullscreenStartup = wizardDraft.displayMode === 'fullscreen';
      updateSelectableGroup('[data-display-mode]', 'data-display-mode', wizardDraft.displayMode);
      window.electronAPI?.setDisplayMode?.(wizardDraft.displayMode);
      try { ps5Audio.playNavTick(); } catch (e) {}
    });
  });

  overlayEl.querySelectorAll('[data-avatar]').forEach(btn => {
    btn.addEventListener('click', () => {
      wizardDraft.avatar = btn.getAttribute('data-avatar');
      overlayEl.querySelectorAll('[data-avatar]').forEach(b => {
        b.classList.toggle('selected', b.getAttribute('data-avatar') === wizardDraft.avatar);
      });
      try { ps5Audio.playNavTick(); } catch (e) {}
    });
  });

  const userInput = overlayEl.querySelector('#myra-setup-username');
  if (userInput) {
    userInput.addEventListener('input', () => {
      wizardDraft.username = userInput.value;
    });
  }

  overlayEl.querySelectorAll('[data-pref-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-pref-key');
      const nextVal = !wizardDraft[key];
      wizardDraft[key] = nextVal;
      btn.setAttribute('aria-checked', String(nextVal));
      const pill = btn.querySelector('.ps5-toggle-pill');
      if (pill) pill.classList.toggle('active', nextVal);
      try { ps5Audio.playNavTick(); } catch (e) {}
    });
  });

  if (wizardStep === 4) {
    let lastCtrlSig = '';
    controllerPollTimer = setInterval(() => {
      const ctrl = getDetectedControllerSummary();
      const sig = `${ctrl.connected}|${ctrl.label}|${ctrl.detail}`;
      if (sig === lastCtrlSig) return;
      lastCtrlSig = sig;
      const label = overlayEl?.querySelector('#myra-ctrl-label');
      const detail = overlayEl?.querySelector('#myra-ctrl-detail');
      const dot = overlayEl?.querySelector('.myra-ctrl-dot');
      if (label) label.textContent = ctrl.label;
      if (detail) detail.textContent = ctrl.detail;
      if (dot) dot.classList.toggle('connected', ctrl.connected);
    }, 350);
  }

  overlayEl.querySelector('#myra-step-back')?.addEventListener('click', () => {
    if (wizardStep > 0) setWizardStep(wizardStep - 1);
  });

  overlayEl.querySelector('#myra-step-skip')?.addEventListener('click', () => {
    setWizardStep(wizardStep + 1);
  });

  overlayEl.querySelector('#myra-step-next')?.addEventListener('click', () => {
    if (wizardStep === 5) {
      const nameVal = (overlayEl.querySelector('#myra-setup-username')?.value || wizardDraft.username || '').trim();
      wizardDraft.username = nameVal.length >= 2 ? nameVal : 'PlayStation Player';
    }
    setWizardStep(wizardStep + 1);
  });

  overlayEl.querySelector('#myra-step-finish')?.addEventListener('click', () => {
    completeInitialSetup();
  });

  setTimeout(() => {
    const focusTarget = overlayEl?.querySelector('#myra-step-finish, #myra-step-next, .myra-console-row.selected, .myra-setup-focusable');
    focusTarget?.focus({ preventScroll: true });
  }, 40);
}

function completeInitialSetup() {
  const finalName = (wizardDraft.username || '').trim() || 'PlayStation Player';
  const safeAvatar = sanitizeProfileAvatar(wizardDraft.avatar);
  setStartupPrefs({
    language: wizardDraft.language,
    region: wizardDraft.region,
    displayMode: wizardDraft.displayMode,
    enableStartupSound: wizardDraft.enableStartupSound,
    enableStartupAnimation: wizardDraft.enableStartupAnimation,
    controllerNavigation: wizardDraft.controllerNavigation,
    autoSelectLastProfile: wizardDraft.autoSelectLastProfile,
    fullscreenStartup: wizardDraft.fullscreenStartup
  });

  const existingProfiles = getProfiles();
  if (existingProfiles.length === 0) {
    createProfile({
      username: finalName,
      avatar: safeAvatar
    });
  } else {
    const active = getActiveProfile();
    if (active) {
      selectProfile(active.id);
    }
  }

  setSetupCompleted(true);
  currentState = STARTUP_STATES.SETUP_COMPLETED;
  try { ps5Audio.playSelectChime(); } catch (e) {}

  syncPCGames(false).catch(() => {});
  hideStartupOverlay();

  window.dispatchEvent(new CustomEvent('ps5-show-notification', {
    detail: {
      title: `👋 Welcome to MYRAA, ${finalName}!`,
      subtitle: 'Initial setup complete. Your games and preferences are ready.'
    }
  }));
}

/* ==========================================================================
   STAGE B: FULL-SCREEN ACCOUNT SELECTION & WELCOME BACK
   ========================================================================== */
function syncStartupAccentFromBoot() {
  if (!overlayEl) return;
  const bootScreen = document.getElementById('ps5-boot-screen');
  const accentRgb = bootScreen?.style.getPropertyValue('--boot-accent-rgb')?.trim();
  if (accentRgb) overlayEl.style.setProperty('--boot-accent-rgb', accentRgb);
}

export function startNormalPostBootFlow() {
  if (!isSetupCompleted()) {
    startFirstTimeSetupFlow();
    return;
  }

  const prefs = getStartupPrefs();
  if (prefs.fullscreenStartup) {
    window.electronAPI?.setDisplayMode?.('fullscreen');
  }

  // Carry the boot screen cosmos and accent into the profile selection UI.
  ensureOverlayElement();
  overlayEl.classList.add('myra-account-select');
  syncStartupAccentFromBoot();

  const profiles = getProfiles();
  if (prefs.autoSelectLastProfile && !prefs.alwaysShowAccountSelection && profiles.length > 0) {
    const active = getActiveProfile() || profiles[0];
    selectProfile(active.id);
    showWelcomeBackScreen(active);
    return;
  }

  showAccountSelectionScreen();
}

export function openAccountSwitcher() {
  if (!isSetupCompleted()) return false;
  if (controllerPollTimer) {
    clearInterval(controllerPollTimer);
    controllerPollTimer = null;
  }
  if (welcomeTimer) {
    clearTimeout(welcomeTimer);
    welcomeTimer = null;
  }
  ensureOverlayElement();
  overlayEl.classList.add('myra-account-select');
  syncStartupAccentFromBoot();
  overlayEl.style.display = 'flex';
  overlayEl.classList.remove('fade-out');
  lastFocusedProfileId = getActiveProfileId() || null;
  showAccountSelectionScreen();
  try { ps5Audio.playNavTick(); } catch (e) {}
  return true;
}

function showAccountSelectionScreen() {
  currentState = STARTUP_STATES.ACCOUNT_SELECTION;
  addUserMode = false;
  pendingDeleteProfile = null;
  pendingExitConfirm = false;
  accountIntroPending = true;
  ensureOverlayElement();
  overlayEl.style.display = 'flex';
  overlayEl.classList.remove('fade-out');
  renderAccountSelection();
}

function getFocusedAccountProfile(profiles = getProfiles(), { allowFallback = false } = {}) {
  if (!overlayEl) return null;
  const active = document.activeElement;
  if (active && overlayEl.contains(active) && active !== overlayEl) {
    const slot = active.closest('[data-profile-id]');
    if (slot) {
      const id = slot.getAttribute('data-profile-id');
      return profiles.find(p => p.id === id) || null;
    }
    // User explicitly focused a non-profile slot (Add User / Guest User)
    if (active.matches('#myra-btn-add-user, #myra-btn-guest-user')) {
      return null;
    }
  }
  if (!allowFallback) return null;
  if (lastFocusedProfileId) {
    const hit = profiles.find(p => p.id === lastFocusedProfileId);
    if (hit) return hit;
  }
  const activeId = getActiveProfileId();
  return profiles.find(p => p.id === activeId) || profiles[0] || null;
}

function updateAccountSquareHint() {
  if (!overlayEl) return;
  const hint = overlayEl.querySelector('.myra-hint-square');
  if (!hint) return;
  const hasProfileTarget = Boolean(getFocusedAccountProfile(getProfiles(), { allowFallback: true }));
  hint.classList.toggle('is-dim', !hasProfileTarget);
}

function applyAccountIntroFlag() {
  if (!overlayEl) return;
  if (accountIntroPending) {
    overlayEl.classList.add('myra-account-intro');
    accountIntroPending = false;
  } else {
    overlayEl.classList.remove('myra-account-intro');
  }
}

function renderAccountSelection() {
  if (!overlayEl) return;
  applyAccountIntroFlag();
  const profiles = getProfiles();
  const activeId = getActiveProfileId();
  const canDelete = profiles.length > 1;

  if (pendingExitConfirm) {
    overlayEl.innerHTML = `
      <div class="myra-startup-backdrop"></div>
      <div class="myra-fs-shell">
        <div class="myra-fs-center">
          <div class="myra-fs-eyebrow">EXIT MYRAA</div>
          <h1 class="myra-fs-hero-title" style="font-size: 2.2rem; margin-top: 8px;">Exit MYRAA?</h1>
          <p class="myra-fs-hero-sub" style="margin-bottom: 32px;">Close MYRAA on this PC?</p>
          <div class="myra-fs-footer-actions" style="justify-content: center;">
            <button type="button" class="myra-pill-secondary myra-setup-focusable" id="myra-exit-cancel">Cancel</button>
            <button type="button" class="myra-pill-danger myra-setup-focusable" id="myra-exit-confirm">Exit MYRAA</button>
          </div>
        </div>
        ${renderBottomHints({ showBack: true, selectLabel: 'Confirm', backLabel: 'Cancel' })}
      </div>
    `;

    overlayEl.querySelector('#myra-exit-cancel')?.addEventListener('click', (e) => {
      e.stopPropagation();
      pendingExitConfirm = false;
      try { ps5Audio.playBackCancel(); } catch (err) {}
      renderAccountSelection();
    });

    overlayEl.querySelector('#myra-exit-confirm')?.addEventListener('click', (e) => {
      e.stopPropagation();
      try { ps5Audio.playBackCancel(); } catch (err) {}
      if (typeof window !== 'undefined' && typeof window.electronAPI?.closeWindow === 'function') {
        window.electronAPI.closeWindow();
      } else {
        try { window.close(); } catch (err) {}
        const sub = overlayEl?.querySelector('.myra-fs-hero-sub');
        if (sub) sub.textContent = 'Close this browser tab to exit MYRAA.';
      }
    });

    wireBottomHintButtons({ isConfirmScreen: true });
    setTimeout(() => overlayEl?.querySelector('#myra-exit-cancel')?.focus({ preventScroll: true }), 20);
    return;
  }

  if (pendingDeleteProfile) {
    const target = profiles.find(p => p.id === pendingDeleteProfile.id);
    if (!target || !canDelete) {
      pendingDeleteProfile = null;
    } else {
      const safeName = escapeHtml(target.username || 'Player');
      const safeAvatar = escapeHtml(sanitizeProfileAvatar(target.avatar));
      overlayEl.innerHTML = `
        <div class="myra-startup-backdrop"></div>
        <div class="myra-fs-shell">
          <div class="myra-fs-center">
            <div class="myra-fs-eyebrow">REMOVE PROFILE</div>
            <div class="myra-complete-ring myra-delete-ring">
              <img src="${safeAvatar}" alt="${safeName}" loading="lazy" decoding="async" />
            </div>
            <h1 class="myra-fs-hero-title" style="font-size: 2.1rem; margin-top: 10px;">Remove ${safeName}?</h1>
            <p class="myra-fs-hero-sub" style="margin-bottom: 32px;">This removes this profile from MYRAA on this PC. Your games and saves stay safe.</p>
            <div class="myra-fs-footer-actions" style="justify-content: center;">
              <button type="button" class="myra-pill-secondary myra-setup-focusable" id="myra-delete-cancel">Cancel</button>
              <button type="button" class="myra-pill-danger myra-setup-focusable" id="myra-delete-confirm">Remove Profile</button>
            </div>
          </div>
          ${renderBottomHints({ showBack: true, selectLabel: 'Confirm', backLabel: 'Cancel' })}
        </div>
      `;

      overlayEl.querySelector('#myra-delete-cancel')?.addEventListener('click', (e) => {
        e.stopPropagation();
        pendingDeleteProfile = null;
        try { ps5Audio.playBackCancel(); } catch (err) {}
        renderAccountSelection();
      });

      overlayEl.querySelector('#myra-delete-confirm')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const result = deleteProfile(target.id);
        pendingDeleteProfile = null;
        lastFocusedProfileId = result?.nextActive?.id || null;
        if (result.deleted) {
          try { ps5Audio.playBackCancel(); } catch (err) {}
        }
        renderAccountSelection();
      });

      wireBottomHintButtons({ isConfirmScreen: true });
      setTimeout(() => overlayEl?.querySelector('#myra-delete-cancel')?.focus({ preventScroll: true }), 20);
      return;
    }
  }

  if (addUserMode) {
    let selectedAvatar = PS5_PRESET_AVATARS[0].url;
    overlayEl.innerHTML = `
      <div class="myra-startup-backdrop"></div>
      <div class="myra-fs-shell">
        <div class="myra-fs-stage">
          <div class="myra-fs-header">
            <h1 class="myra-fs-title">Add User</h1>
            <p class="myra-fs-subtitle">Create a new local MYRAA profile.</p>
          </div>
          <div class="myra-avatar-strip">
            ${PS5_PRESET_AVATARS.map((av, idx) => `
              <button class="myra-avatar-circle myra-setup-focusable ${idx === 0 ? 'selected' : ''}" data-new-avatar="${av.url}" title="${av.name}">
                <img src="${av.url}" alt="${av.name}" loading="lazy" decoding="async" />
              </button>
            `).join('')}
          </div>
          <div class="myra-underline-field">
            <label for="myra-new-username">Username</label>
            <input id="myra-new-username" class="myra-console-input myra-setup-focusable" type="text" maxlength="24" placeholder="Enter username..." autocomplete="off" />
          </div>
          <div class="myra-fs-footer-actions">
            <button class="myra-pill-secondary myra-setup-focusable" id="myra-add-cancel">Cancel</button>
            <button class="myra-pill-primary myra-setup-focusable" id="myra-add-confirm">Create & Sign In</button>
          </div>
        </div>
        ${renderBottomHints()}
      </div>
    `;

    overlayEl.querySelectorAll('[data-new-avatar]').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedAvatar = btn.getAttribute('data-new-avatar');
        overlayEl.querySelectorAll('[data-new-avatar]').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        try { ps5Audio.playNavTick(); } catch (e) {}
      });
    });

    overlayEl.querySelector('#myra-add-cancel')?.addEventListener('click', () => {
      addUserMode = false;
      renderAccountSelection();
    });

    overlayEl.querySelector('#myra-add-confirm')?.addEventListener('click', () => {
      const name = (overlayEl.querySelector('#myra-new-username')?.value || '').trim();
      if (name.length < 2) {
        overlayEl.querySelector('#myra-new-username')?.focus();
        return;
      }
      const created = createProfile({ username: name, avatar: selectedAvatar });
      try { ps5Audio.playSelectChime(); } catch (e) {}
      showWelcomeBackScreen(created);
    });

    wireBottomHintButtons();
    setTimeout(() => overlayEl.querySelector('#myra-new-username')?.focus(), 40);
    return;
  }

  overlayEl.innerHTML = `
    <div class="myra-startup-backdrop"></div>
    <div class="myra-fs-shell">
      <div class="myra-fs-center">
        <div class="myra-fs-eyebrow">WELCOME BACK TO MYRAA</div>
        <h1 class="myra-fs-title" style="margin-bottom: 42px;">Who's using this controller?</h1>
        <div class="myra-ps5-user-row">
          <button class="myra-ps5-user-slot myra-setup-focusable" id="myra-btn-add-user">
            <div class="myra-ps5-user-ring utility">+</div>
            <div class="myra-ps5-user-name">Add User</div>
          </button>
          ${profiles.map(p => {
            const safeId = escapeHtml(p.id);
            const safeName = escapeHtml(p.username || 'Player');
            const safeAvatar = escapeHtml(sanitizeProfileAvatar(p.avatar));
            return `
            <button type="button" class="myra-ps5-user-slot myra-setup-focusable ${p.id === activeId ? 'last-used' : ''}" data-profile-id="${safeId}">
              <div class="myra-ps5-user-ring">
                <img src="${safeAvatar}" alt="${safeName}" loading="lazy" decoding="async" />
              </div>
              <div class="myra-ps5-user-name">${safeName}</div>
              ${p.id === activeId ? '<div class="myra-ps5-user-badge">Last Used</div>' : ''}
            </button>
          `;
          }).join('')}
          <button class="myra-ps5-user-slot myra-setup-focusable" id="myra-btn-guest-user">
            <div class="myra-ps5-user-ring utility">👤</div>
            <div class="myra-ps5-user-name">Guest User</div>
          </button>
        </div>
      </div>
      ${renderBottomHints({ showBack: true, selectLabel: 'Select Profile', backLabel: 'Exit', showSquare: canDelete, squareLabel: 'Remove Profile', squareActive: true })}
    </div>
  `;

  overlayEl.querySelectorAll('[data-profile-id]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-profile-id');
      const profile = selectProfile(id);
      try { ps5Audio.playSelectChime(); } catch (err) {}
      if (profile) showWelcomeBackScreen(profile);
    });
  });

  // Keep active profile focused when clicking empty background space
  overlayEl.querySelector('.myra-fs-shell')?.addEventListener('mousedown', (e) => {
    if (e.target.closest('button, input, textarea, [data-profile-id]')) return;
    e.preventDefault();
  });

  wireBottomHintButtons();

  // Sync focus when hovering profile slots so Square / Remove Profile targets the hovered profile
  overlayEl.querySelectorAll('.myra-ps5-user-slot').forEach(slot => {
    slot.addEventListener('pointerenter', () => {
      slot.focus({ preventScroll: true });
      const id = slot.getAttribute('data-profile-id');
      if (id) lastFocusedProfileId = id;
      updateAccountSquareHint();
    });
  });

  overlayEl.querySelectorAll('.myra-setup-focusable').forEach(el => {
    el.addEventListener('focus', () => {
      const focusedProfile = getFocusedAccountProfile(profiles);
      if (focusedProfile) lastFocusedProfileId = focusedProfile.id;
      updateAccountSquareHint();
    });
  });

  overlayEl.querySelector('#myra-btn-add-user')?.addEventListener('click', (e) => {
    e.stopPropagation();
    addUserMode = true;
    try { ps5Audio.playNavTick(); } catch (err) {}
    renderAccountSelection();
  });

  overlayEl.querySelector('#myra-btn-guest-user')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const guest = enterGuestProfile();
    try { ps5Audio.playSelectChime(); } catch (err) {}
    showWelcomeBackScreen(guest);
  });

  setTimeout(() => {
    const restore = lastFocusedProfileId
      ? Array.from(overlayEl?.querySelectorAll('[data-profile-id]') || []).find(el => el.getAttribute('data-profile-id') === lastFocusedProfileId)
      : null;
    const target = restore
      || overlayEl?.querySelector('.myra-ps5-user-slot.last-used')
      || overlayEl?.querySelector('[data-profile-id]')
      || overlayEl?.querySelector('.myra-ps5-user-slot');
    target?.focus({ preventScroll: true });
    updateAccountSquareHint();
  }, 40);
}

function showWelcomeBackScreen(profile) {
  const prefs = getStartupPrefs();
  if (prefs.skipAnimations || !prefs.enableWelcomeAnimation) {
    hideStartupOverlay();
    return;
  }

  currentState = STARTUP_STATES.WELCOME_BACK;
  ensureOverlayElement();
  overlayEl.style.display = 'flex';
  const safeAvatar = sanitizeProfileAvatar(profile.avatar);
  overlayEl.innerHTML = `
    <div class="myra-startup-backdrop"></div>
    <div class="myra-fs-shell">
      <div class="myra-fs-center">
        <div class="myra-complete-ring">
          <img src="${safeAvatar}" alt="${profile.username}" loading="lazy" decoding="async" />
        </div>
        <h1 class="myra-fs-hero-title" style="font-size: 2.35rem;">WELCOME BACK, ${String(profile.username || 'Player').toUpperCase()}</h1>
        <p class="myra-fs-hero-sub">Entering MYRAA Home...</p>
      </div>
      ${renderBottomHints({ showBack: false, selectLabel: 'Skip' })}
    </div>
  `;

  setTimeout(() => {
    if (!overlayEl || currentState !== STARTUP_STATES.WELCOME_BACK) return;
    overlayEl.addEventListener('click', hideStartupOverlay, { once: true });
  }, 180);

  welcomeTimer = setTimeout(() => {
    hideStartupOverlay();
  }, 1500);
}

/* ==========================================================================
   CONTROLLER & KEYBOARD NAVIGATION FOR STARTUP OVERLAY
   ========================================================================== */
export function navigateStartupOverlay(dir) {
  if (!isStartupOverlayActive() || !overlayEl) return;
  const focusables = Array.from(overlayEl.querySelectorAll('.myra-setup-focusable, button:not([disabled]), input:not([disabled])'))
    .filter(el => el.offsetParent !== null);
  if (!focusables.length) return;

  const currentIdx = focusables.indexOf(document.activeElement);
  if (currentIdx === -1) {
    focusables[0]?.focus({ preventScroll: true });
    try { ps5Audio.playNavTick(); } catch (e) {}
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
    let valid = false;
    if (dir === 'down' && dy > 10) valid = true;
    else if (dir === 'up' && dy < -10) valid = true;
    else if (dir === 'right' && dx > 10) valid = true;
    else if (dir === 'left' && dx < -10) valid = true;
    if (valid) {
      const dist = (dir === 'up' || dir === 'down') ? Math.abs(dy) + Math.abs(dx) * 1.4 : Math.abs(dx) + Math.abs(dy) * 1.4;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
  }

  if (bestIdx === -1) {
    bestIdx = (dir === 'down' || dir === 'right')
      ? (currentIdx + 1) % focusables.length
      : (currentIdx - 1 + focusables.length) % focusables.length;
  }

  focusables[bestIdx]?.focus({ preventScroll: true });
  updateAccountSquareHint();
  const reduceMotion = document.body.classList.contains('ps5-accessibility-reduced-motion') ||
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  focusables[bestIdx]?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  try { ps5Audio.playNavTick(); } catch (e) {}
}

export function activateStartupOverlay() {
  if (!isStartupOverlayActive() || !overlayEl) return;
  if (currentState === STARTUP_STATES.WELCOME_BACK) {
    hideStartupOverlay();
    return;
  }
  const active = document.activeElement;
  if (active && overlayEl.contains(active) && active !== overlayEl && typeof active.click === 'function') {
    active.click();
    return;
  }
  if (currentState === STARTUP_STATES.ACCOUNT_SELECTION) {
    if (pendingExitConfirm) {
      overlayEl.querySelector('#myra-exit-cancel')?.click();
      return;
    }
    if (pendingDeleteProfile) {
      overlayEl.querySelector('#myra-delete-cancel')?.click();
      return;
    }
    const target = getFocusedAccountProfile(getProfiles(), { allowFallback: true });
    if (target) {
      const slot = Array.from(overlayEl.querySelectorAll('[data-profile-id]')).find(el => el.getAttribute('data-profile-id') === target.id);
      slot?.click();
      return;
    }
    overlayEl.querySelector('.myra-ps5-user-slot.last-used, [data-profile-id]')?.click();
  }
}

export function squareStartupOverlay({ allowFallback = false } = {}) {
  if (!isStartupOverlayActive() || !overlayEl) return false;
  if (currentState !== STARTUP_STATES.ACCOUNT_SELECTION || addUserMode || pendingDeleteProfile || pendingExitConfirm) {
    return false;
  }
  const profiles = getProfiles();
  if (profiles.length <= 1) return false;
  const target = getFocusedAccountProfile(profiles, { allowFallback });
  if (!target) return false;
  lastFocusedProfileId = target.id;
  pendingDeleteProfile = target;
  try { ps5Audio.playNavTick(); } catch (err) {}
  renderAccountSelection();
  return true;
}

export function backStartupOverlay() {
  if (!isStartupOverlayActive()) return;
  if (currentState === STARTUP_STATES.WELCOME_BACK) {
    hideStartupOverlay();
    return;
  }
  if (currentState === STARTUP_STATES.ACCOUNT_SELECTION && pendingExitConfirm) {
    pendingExitConfirm = false;
    try { ps5Audio.playBackCancel(); } catch (err) {}
    renderAccountSelection();
    return;
  }
  if (currentState === STARTUP_STATES.ACCOUNT_SELECTION && pendingDeleteProfile) {
    pendingDeleteProfile = null;
    try { ps5Audio.playBackCancel(); } catch (err) {}
    renderAccountSelection();
    return;
  }
  if (currentState === STARTUP_STATES.ACCOUNT_SELECTION && addUserMode) {
    addUserMode = false;
    renderAccountSelection();
    return;
  }
  if (currentState === STARTUP_STATES.ACCOUNT_SELECTION) {
    pendingExitConfirm = true;
    try { ps5Audio.playNavTick(); } catch (err) {}
    renderAccountSelection();
    return;
  }
  if (currentState === STARTUP_STATES.INITIAL_SETUP && wizardStep > 0) {
    setWizardStep(wizardStep - 1);
  }
}

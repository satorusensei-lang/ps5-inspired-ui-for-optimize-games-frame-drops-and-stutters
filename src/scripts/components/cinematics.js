/* ==========================================================================
   MYRAA Cinematic Moments
   - Shared switch (Settings > Accessibility > Cinematic Effects)
   - Home background parallax (pointer + controller stick)
   - Hero "game switch" moment (logo rise, info row slide, soft whoosh)
   - Launch cinematic (darken, big logo, light sweep, skip on input, fade out)
   All animations use only transform / translate / opacity.
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';

let heroMomentTimer = null;

export function isCinematicsEnabled() {
  if (typeof document === 'undefined' || !document.body) return false;
  return document.body.classList.contains('cinematics-on');
}

function isReducedMotion() {
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch (e) {
    return false;
  }
}

/* ---- Home parallax: moves the hero background a few pixels against the pointer/stick ---- */
let parallaxBound = false;
let parallaxRaf = 0;
let parallaxX = 0;
let parallaxY = 0;

function canUseParallax() {
  if (typeof document === 'undefined' || !document.body) return false;
  if (!isCinematicsEnabled() || isReducedMotion()) return false;
  if (document.body.classList.contains('rest-mode-active')) return false;
  return true;
}

function applyParallax(x, y) {
  try {
    const root = document.documentElement;
    if (!canUseParallax()) {
      root.style.setProperty('--myraa-par-x', '0');
      root.style.setProperty('--myraa-par-y', '0');
      return;
    }
    const cx = Math.max(-1, Math.min(1, Number(x) || 0));
    const cy = Math.max(-1, Math.min(1, Number(y) || 0));
    root.style.setProperty('--myraa-par-x', cx.toFixed(3));
    root.style.setProperty('--myraa-par-y', cy.toFixed(3));
  } catch (e) {}
}

export function initHomeParallax() {
  if (parallaxBound || typeof window === 'undefined') return;
  parallaxBound = true;

  const queue = (x, y) => {
    parallaxX = x;
    parallaxY = y;
    if (parallaxRaf) return;
    parallaxRaf = requestAnimationFrame(() => {
      parallaxRaf = 0;
      applyParallax(parallaxX, parallaxY);
    });
  };

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    queue((e.clientX / w - 0.5) * 2, (e.clientY / h - 0.5) * 2);
  }, { passive: true });

  window.addEventListener('pointerleave', () => queue(0, 0));
  window.addEventListener('blur', () => queue(0, 0));
  window.addEventListener('ps5-rest-mode-changed', () => queue(0, 0));

  // Controller left-stick parallax (dispatched by controller-input.js).
  window.addEventListener('ps5-parallax', (e) => {
    const d = e.detail || {};
    queue(Number(d.x) || 0, Number(d.y) || 0);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) queue(0, 0);
  });
}

// Small hero moment when the settled selection changes to a new game.
export function triggerHeroMoment() {
  if (!isCinematicsEnabled() || isReducedMotion()) return;
  const hero = document.querySelector('.ps5-hero-details');
  const banner = document.getElementById('ps5-active-title-banner');
  [hero, banner].forEach((el) => {
    if (!el) return;
    el.classList.remove('hero-moment');
    void el.offsetWidth;
    el.classList.add('hero-moment');
  });
  if (heroMomentTimer) clearTimeout(heroMomentTimer);
  heroMomentTimer = setTimeout(() => {
    heroMomentTimer = null;
    hero?.classList.remove('hero-moment');
    banner?.classList.remove('hero-moment');
  }, 950);
  try { ps5Audio.playSwoosh(); } catch (e) {}
}

// Short full-screen launch intro. It never blocks input or the real launch.
export function showLaunchCinematic(game) {
  if (!isCinematicsEnabled() || isReducedMotion() || typeof document === 'undefined' || !game) return;
  if (document.querySelector('.myraa-launch-cine')) return;

  const overlay = document.createElement('div');
  overlay.className = 'myraa-launch-cine';
  overlay.setAttribute('aria-hidden', 'true');

  const bg = document.createElement('div');
  bg.className = 'myraa-launch-cine-bg';
  if (game.heroUrl) bg.style.backgroundImage = `url('${game.heroUrl}')`;
  overlay.appendChild(bg);

  const content = document.createElement('div');
  content.className = 'myraa-launch-cine-content';

  if (game.logoUrl) {
    const logo = document.createElement('img');
    logo.className = 'myraa-launch-cine-logo';
    logo.src = game.logoUrl;
    logo.alt = '';
    logo.decoding = 'async';
    content.appendChild(logo);
  } else {
    const title = document.createElement('div');
    title.className = 'myraa-launch-cine-title';
    title.textContent = game.title || 'Launching';
    content.appendChild(title);
  }

  const line = document.createElement('div');
  line.className = 'myraa-launch-cine-line';
  content.appendChild(line);

  const sub = document.createElement('div');
  sub.className = 'myraa-launch-cine-sub';
  sub.textContent = 'Launching';
  content.appendChild(sub);

  overlay.appendChild(content);
  document.body.appendChild(overlay);

  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('show')));

  let closed = false;
  let hideTimer = null;
  let removeTimer = null;

  const cleanup = () => {
    if (hideTimer) clearTimeout(hideTimer);
    if (removeTimer) clearTimeout(removeTimer);
    hideTimer = null;
    removeTimer = null;
    window.removeEventListener('keydown', onSkip);
    window.removeEventListener('pointerdown', onSkip, true);
    overlay.remove();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    overlay.classList.add('skip');
    window.removeEventListener('keydown', onSkip);
    window.removeEventListener('pointerdown', onSkip, true);
    removeTimer = setTimeout(cleanup, 140);
  };

  const onSkip = (e) => {
    if (e.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return;
    close();
  };

  window.addEventListener('keydown', onSkip);
  window.addEventListener('pointerdown', onSkip, true);

  hideTimer = setTimeout(close, 1300);
  removeTimer = setTimeout(cleanup, 1850);
}

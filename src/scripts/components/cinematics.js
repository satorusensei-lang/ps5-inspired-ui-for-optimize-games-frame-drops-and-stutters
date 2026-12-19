/* ==========================================================================
   MYRAA Cinematic Moments
   - Shared switch (Settings > Accessibility > Cinematic Effects)
   - Hero "game switch" moment (logo rise, info row slide, soft whoosh)
   - Launch cinematic (darken, big logo, light sweep, fade out)
   All animations use only transform / translate / opacity.
   ========================================================================== */

import { ps5Audio } from '../audio/ps5-audio.js';

let heroMomentTimer = null;

export function isCinematicsEnabled() {
  if (typeof document === 'undefined' || !document.body) return false;
  return document.body.classList.contains('cinematics-on');
}

// Small hero moment when the settled selection changes to a new game.
export function triggerHeroMoment() {
  if (!isCinematicsEnabled()) return;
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
  if (!isCinematicsEnabled() || typeof document === 'undefined' || !game) return;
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
  overlay.appendChild(content);
  document.body.appendChild(overlay);

  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('show')));

  setTimeout(() => overlay.classList.add('hide'), 1150);
  setTimeout(() => overlay.remove(), 1700);
}

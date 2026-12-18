/* ==========================================================================
   PS5LogoEngine — Universal Game Logo Normalization Engine
   - 100% automated optical logo normalization for EVERY game in the library
   - Detects real visible bounding box (alpha threshold > 14) using offscreen canvas
   - Automatically eliminates excessive transparent margins & padding (>8%)
   - Preserves 1:1 original logo aspect ratio without distortion or stretching
   - Enforces a uniform optical area (~28,000 px² at 1080p, scaled by viewport)
     with explicit width/height so wide and compact wordmarks look the same
     visual size, clamped by a max-width and max-height box.
   - Anchors firmly at bottom-left in the PS5 brand slot above play actions
   - In-memory bounds caching for instant 0ms switching
   - High-resolution rendering with smooth hardware-accelerated transitions
   ========================================================================== */

const boundsCache = new Map();
const croppedUrlCache = new Map();

/* --------------------------------------------------------------------------
   Logo prewarming
   - Decodes logos ahead of time so switching cards never waits on disk/GPU
   - Keeps a small LRU of decoded bitmaps for instant, same-frame logo swaps
   - Computes optical bounds/crop off the interaction path (idle time)
   -------------------------------------------------------------------------- */
const prewarmedLogos = new Map(); // url -> decoded HTMLImageElement
const prewarmingUrls = new Set();
const MAX_PREWARMED_LOGOS = 8;

function trimPrewarmedLogos() {
  while (prewarmedLogos.size > MAX_PREWARMED_LOGOS) {
    const oldestUrl = prewarmedLogos.keys().next().value;
    prewarmedLogos.delete(oldestUrl);
  }
}

/**
 * Returns an already decoded logo for the given URL, if one is cached.
 * Lets the carousel paint a game logo in the same frame as the card switch.
 */
export function getPrewarmedLogo(url) {
  if (!url) return null;
  const img = prewarmedLogos.get(url);
  if (!img) return null;
  // Refresh LRU position: logos currently on screen must never be evicted first.
  prewarmedLogos.delete(url);
  prewarmedLogos.set(url, img);
  return img;
}

/**
 * True when a prewarmed logo can be painted without any canvas/crop work.
 * Keeps heavy optical processing off the navigation path.
 */
export function isLogoOpticalReady(url) {
  const img = url ? prewarmedLogos.get(url) : null;
  if (!img || !img.naturalWidth) return false;
  const key = img.src || img.currentSrc;
  const bounds = key ? boundsCache.get(key) : null;
  if (!bounds) return false;
  if (bounds.isClean) return true;
  return croppedUrlCache.has(key);
}

/**
 * Registers an image the carousel already loaded so later switches reuse it.
 */
export function cachePrewarmedLogo(url, img) {
  if (!url || !img || !img.naturalWidth) return;
  prewarmedLogos.delete(url);
  prewarmedLogos.set(url, img);
  trimPrewarmedLogos();
}

/**
 * Fetches + decodes a game logo and prepares its optical data in idle time.
 * Safe to call repeatedly: each URL is processed once while cached.
 */
export function prewarmLogo(url, { eager = false } = {}) {
  if (!url || typeof Image === 'undefined') return;
  if (url.startsWith('data:') || url.startsWith('blob:')) return;
  const existing = prewarmedLogos.get(url);
  if (existing && existing.naturalWidth > 0) {
    // Already decoded. Finish the optical bounds/crop work so the next selection
    // can paint without running a canvas crop on the interaction path.
    const key = existing.src || existing.currentSrc;
    const bounds = key ? boundsCache.get(key) : null;
    if (bounds && (bounds.isClean || croppedUrlCache.has(key))) return;
    if (prewarmingUrls.has(url)) return;
    prewarmingUrls.add(url);
    const finishOptical = () => {
      prewarmingUrls.delete(url);
      try {
        const b = detectVisibleBounds(existing);
        if (b && !b.isClean) getCroppedLogoUrl(existing, b);
      } catch (err) {}
    };
    if (eager) {
      finishOptical();
    } else if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(finishOptical, { timeout: 800 });
    } else {
      setTimeout(finishOptical, 60);
    }
    return;
  }
  if (prewarmedLogos.has(url) || prewarmingUrls.has(url)) return;
  prewarmingUrls.add(url);

  const img = new Image();
  img.decoding = 'async';
  img.src = url;

  const settle = () => {
    prewarmingUrls.delete(url);
    if (!img.naturalWidth) return;
    cachePrewarmedLogo(url, img);

    // Canvas bounds/crop work is only needed for optical sizing: keep it idle unless eager.
    const runOptical = () => {
      try {
        const bounds = detectVisibleBounds(img);
        if (bounds && !bounds.isClean) getCroppedLogoUrl(img, bounds);
      } catch (err) {}
    };
    if (eager) {
      runOptical();
    } else if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runOptical, { timeout: 1200 });
    } else {
      setTimeout(runOptical, 60);
    }
  };

  if (typeof img.decode === 'function') {
    img.decode().then(settle, () => prewarmingUrls.delete(url));
  } else {
    img.onload = settle;
    img.onerror = () => prewarmingUrls.delete(url);
  }
}

/**
 * Detects the actual non-transparent visible bounds of an image.
 * Samples using a fast offscreen canvas (alpha threshold > 14).
 */
export function detectVisibleBounds(img) {
  if (!img) return null;
  const srcKey = img.src || img.currentSrc;
  if (!srcKey) return null;

  if (boundsCache.has(srcKey)) {
    return boundsCache.get(srcKey);
  }

  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) {
    return null;
  }

  // Fast-path: SVG logos generally have vector viewbox or clean geometry
  if (srcKey.endsWith('.svg') || srcKey.startsWith('data:image/svg+xml')) {
    const res = {
      minX: 0,
      minY: 0,
      maxX: nw,
      maxY: nh,
      visibleWidth: nw,
      visibleHeight: nh,
      aspect: nw / nh,
      paddingRatioX: 1,
      paddingRatioY: 1,
      isClean: true
    };
    boundsCache.set(srcKey, res);
    return res;
  }

  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    const maxSample = 400;
    const ratio = Math.min(1, maxSample / Math.max(nw, nh));
    const sw = Math.max(1, Math.round(nw * ratio));
    const sh = Math.max(1, Math.round(nh * ratio));
    canvas.width = sw;
    canvas.height = sh;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, sw, sh);
    const imgData = ctx.getImageData(0, 0, sw, sh);
    const data = imgData.data;

    let minX = sw, minY = sh, maxX = 0, maxY = 0;
    let nonTransparentCount = 0;

    for (let y = 0; y < sh; y++) {
      const rowOffset = y * sw * 4;
      for (let x = 0; x < sw; x++) {
        const alpha = data[rowOffset + x * 4 + 3];
        if (alpha > 14) {
          nonTransparentCount++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (nonTransparentCount === 0) {
      const fallback = {
        minX: 0,
        minY: 0,
        maxX: nw,
        maxY: nh,
        visibleWidth: nw,
        visibleHeight: nh,
        aspect: nw / nh,
        paddingRatioX: 1,
        paddingRatioY: 1,
        isClean: true
      };
      boundsCache.set(srcKey, fallback);
      return fallback;
    }

    const visibleWidth = Math.max(1, maxX - minX + 1);
    const visibleHeight = Math.max(1, maxY - minY + 1);
    const paddingRatioX = visibleWidth / sw;
    const paddingRatioY = visibleHeight / sh;

    const result = {
      minX: Math.round(minX / ratio),
      minY: Math.round(minY / ratio),
      maxX: Math.round(maxX / ratio),
      maxY: Math.round(maxY / ratio),
      visibleWidth: Math.round(visibleWidth / ratio),
      visibleHeight: Math.round(visibleHeight / ratio),
      aspect: visibleWidth / visibleHeight,
      paddingRatioX,
      paddingRatioY,
      isClean: paddingRatioX >= 0.90 && paddingRatioY >= 0.90
    };

    boundsCache.set(srcKey, result);
    return result;
  } catch (err) {
    // If CORS or tainted canvas prevents reading, gracefully fallback to natural dimensions
    const fallback = {
      minX: 0,
      minY: 0,
      maxX: nw,
      maxY: nh,
      visibleWidth: nw,
      visibleHeight: nw > 0 && nh > 0 ? nh : 1,
      aspect: nw > 0 && nh > 0 ? nw / nh : 2.5,
      paddingRatioX: 1,
      paddingRatioY: 1,
      isClean: true
    };
    boundsCache.set(srcKey, fallback);
    return fallback;
  }
}

/**
 * Generates a tightly-cropped DataURL of the visible logo area if excess padding is found.
 */
export function getCroppedLogoUrl(img, bounds) {
  if (!img || !bounds || bounds.isClean) {
    return img?.src || '';
  }
  const srcKey = img.src || img.currentSrc;
  if (!srcKey || srcKey.startsWith('data:image/svg')) {
    return srcKey;
  }
  if (croppedUrlCache.has(srcKey)) {
    return croppedUrlCache.get(srcKey);
  }

  try {
    if (typeof document === 'undefined') return srcKey;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = bounds.visibleWidth;
    cropCanvas.height = bounds.visibleHeight;
    const ctx = cropCanvas.getContext('2d');
    if (!ctx) return srcKey;

    ctx.drawImage(
      img,
      bounds.minX, bounds.minY, bounds.visibleWidth, bounds.visibleHeight,
      0, 0, bounds.visibleWidth, bounds.visibleHeight
    );

    const croppedDataUrl = cropCanvas.toDataURL('image/png');
    croppedUrlCache.set(srcKey, croppedDataUrl);
    return croppedDataUrl;
  } catch (err) {
    return srcKey;
  }
}

/**
 * Calculates authentic PS5 optical dimensions for any aspect ratio.
 * Uses a uniform optical AREA (not just height) plus explicit pixel size so a
 * compact stacked logo (aspect ~1) and a wide wordmark (aspect ~6) read as the
 * same visual size. Clamped into a max-width / max-height box.
 */
export function getOpticalDimensions(aspect, viewportHeight = 1080, boost = 1) {
  const vh = viewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 1080);
  const scale = vh < 740 ? 0.84 : vh < 900 ? 0.92 : 1.0;
  const safeBoost = Number.isFinite(Number(boost)) ? Math.max(0.75, Math.min(1.25, Number(boost))) : 1;
  const safeAspect = Math.max(0.45, Math.min(16, Number(aspect) > 0 ? Number(aspect) : 3.2));

  const maxHeight = Math.round(136 * scale * safeBoost);
  const maxWidth = Math.round(520 * scale * safeBoost);
  const targetArea = 28000 * scale * scale * safeBoost * safeBoost;

  // Fit the logo to the uniform optical area, then clamp into the box.
  let height = Math.sqrt(targetArea / safeAspect);
  let width = height * safeAspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * safeAspect;
  }
  if (width > maxWidth) {
    width = maxWidth;
    height = width / safeAspect;
  }

  return {
    width: `${Math.max(1, Math.round(width))}px`,
    height: `${Math.max(1, Math.round(height))}px`,
    maxHeight: `${maxHeight}px`,
    maxWidth: `${maxWidth}px`,
    scale
  };
}

/**
 * Centralized universal normalization function.
 * Called automatically whenever any game logo loads or the window resizes.
 */
export function normalizeGameLogo(logoEl, img, options = {}) {
  if (!logoEl) return null;

  const targetImg = img || logoEl;
  if (!targetImg || !targetImg.naturalWidth || !targetImg.naturalHeight) {
    const fallbackDim = getOpticalDimensions(2.5);
    logoEl.style.maxHeight = fallbackDim.maxHeight;
    logoEl.style.maxWidth = fallbackDim.maxWidth;
    logoEl.style.width = fallbackDim.width;
    logoEl.style.height = fallbackDim.height;
    logoEl.style.objectFit = 'contain';
    logoEl.style.objectPosition = 'left bottom';
    return fallbackDim;
  }

  // 1. Detect actual visible bounds (excluding transparent padding)
  const bounds = detectVisibleBounds(targetImg);
  const aspect = bounds ? bounds.aspect : (targetImg.naturalWidth / targetImg.naturalHeight);

  // 2. If the image has >10% transparent padding and is not yet cropped, crop it for tight optical rendering
  const origSrc = targetImg.src || targetImg.currentSrc || logoEl.src;
  if (bounds && !bounds.isClean && options.autoCrop !== false && !origSrc.startsWith('data:image/png;base64')) {
    const croppedUrl = getCroppedLogoUrl(targetImg, bounds);
    if (croppedUrl && croppedUrl !== logoEl.src && logoEl.dataset.croppedFor !== origSrc) {
      logoEl.dataset.croppedFor = origSrc;
      logoEl.src = croppedUrl;
    }
  }

  // 3. Compute authentic optical dimensions
  const dims = getOpticalDimensions(aspect, options.viewportHeight, options.logoBoost || 1);

  // 4. Apply clean styles to container & element (explicit size = uniform optical weight,
  //    even when the source logo file has a small native pixel size)
  logoEl.style.maxHeight = dims.maxHeight;
  logoEl.style.maxWidth = dims.maxWidth;
  logoEl.style.width = dims.width;
  logoEl.style.height = dims.height;
  logoEl.style.objectFit = 'contain';
  logoEl.style.objectPosition = 'left bottom';
  logoEl.style.filter = 'drop-shadow(0 6px 20px rgba(0, 0, 0, 0.75))';

  return {
    bounds,
    aspect,
    dimensions: dims
  };
}

export const PS5LogoEngine = {
  detectVisibleBounds,
  getCroppedLogoUrl,
  getOpticalDimensions,
  normalizeGameLogo,
  prewarmLogo,
  getPrewarmedLogo,
  isLogoOpticalReady,
  cachePrewarmedLogo
};

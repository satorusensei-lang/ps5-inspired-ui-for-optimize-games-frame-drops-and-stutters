# Release Notes — MYRAA

## Release Template

> Replace placeholders (`<version>`, `<date>`, `<commit>`) when preparing an ad-hoc release notes entry; [`.github/workflows/release.yml`](./.github/workflows/release.yml) and [`scripts/publish-github.mjs`](./scripts/publish-github.mjs) also publish release notes automatically.

```markdown
## MYRAA v<version> (<date>) — Commit `<commit>`

### What's New
- <Feature or improvement>
- <Bug fix>

### Distribution Packages
- `MYRAA-PS5-Setup-<version>.exe` (Windows 10/11 x64 per-user NSIS installer)
- `MYRAA-Setup.exe` (Latest Windows 10/11 x64 installer alias)
- `MYRAA-Portable.zip` (Portable x64 folder containing `MYRAA.exe` and runtime libraries)
- `MYRAA-MSIX.msix` (Unsigned MSIX package with least-privilege Store manifest placeholders)
- `SHA256SUMS.txt` (SHA-256 verification checksums for all release artifacts)

### Verification & Signature Notice
- Verify integrity before running: `certutil -hashfile MYRAA-PS5-Setup-<version>.exe SHA256` (compare with `SHA256SUMS.txt`).
- **Digital Signature Status**: Unsigned public OSS build (unless signed via Microsoft Store ingestion or an externally trusted code-signing certificate). See `WINDOWS_INSTALLATION_GUIDE.md` for Windows SmartScreen guidance.
```

---

## Current Release: v1.1.21 (Fortune Seller Artwork and Card Repair)

### Highlights
- **Fortune Seller Logo and Card**: Fortune Seller now uses its official key art, a clean transparent "FORTUNE —SELLER—" logo, and a 600×600 card that shows the complete logo instead of a cut card.
- **Cards Without a Logo**: If a game has no transparent logo file (the title is painted into the background art), the new card keeps the whole background on a blurred square fill, so the logo is not cut off.
- **Automatic Card Repair for All Games**: Existing cached cards are rebuilt once, including logo-less cards and cards that are not square (for example, a 300×450 card). Curated official cards are never overwritten.
- **Previous Release (v1.1.20)**: Controller bridge fixes in the Discord desktop app.

---

## Previous Release: v1.1.20 (Controller in Discord Desktop — fix)

### Highlights
- **Controller in Discord Desktop (fix)**: Discord takes longer to open than MYRAA's focus wait, so the controller bridge was never connected to Discord and no button or stick worked there. MYRAA now connects the bridge as soon as Discord opens, even before its window appears, and sends input to the front Discord window by app name. Circle now closes the real Discord window (not the short update splash window) and returns to MYRAA. The same app-name match also stops a stale window handle from dropping input in the other media apps.
- **Previous Release (v1.1.19)**: Controller support for the Discord desktop app opened the window to the media bridge, but the bridge did not connect when Discord took longer than 7 seconds to show its window.

---

## Previous Release: v1.1.19 (Controller in Discord Desktop)

### Highlights
- **Controller in Discord Desktop**: The controller now works inside the Discord desktop app, the same way it works in YouTube, Spotify, and the other media apps. D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA. Discord opened from Media and from the Discord Messages card in Game Hub both use the bridge.
- **Previous Release (v1.1.18)**: The controller works in media app windows, left stick moves one card per push, and the Games and Media tabs no longer draw a white box.

---

## Previous Release: v1.1.18 (Controller in Media Apps, Stick Speed, Tab Outline)

### Highlights
- **Controller in Media Apps**: The controller now works inside media app windows (YouTube, YouTube Music, Spotify, Netflix, Twitch, Apple TV, Crunchyroll, VLC, Plex). D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA.
- **Normal Stick Speed**: A short push on the left stick or D-pad now moves one card. Auto-repeat waits 0.42 s, then repeats every 0.22 s, instead of every 0.11 s. The stick deadzone is higher too (0.5 instead of 0.38).
- **No Box on Games and Media Tabs**: Navigating up to the Games and Media tabs no longer draws a white rectangle outline around the tab.
- **Previous Release (v1.1.17)**: All interface sounds use the Crystal Glass style.

---

## Previous Release: v1.1.17 (Crystal Glass UI Sounds)

### Highlights
- **New Crystal Glass Sound Style**: All interface sounds now use clean glass-bell tones with soft shimmer tails — navigation ticks, select and back chimes, error beep, notifications, trophy fanfare, Control Center, panel opens, hover motif, startup chime, and boot chord for every theme.
- **Softer Home Ambience**: The background home drone is softer and brighter.
- **Previous Release (v1.1.16)**: The focused profile on the profile selection screen shows the round ring highlight again.

---

## Previous Release: v1.1.16 (Round Profile Selection Focus)

### Highlights
- **Round Profile Ring**: The focused profile on the "Who's using this controller?" screen shows the round ring highlight again. The square white focus box around the avatar and name is gone.

---

## Previous Release: v1.1.15 (Uncut Game Cards)

### Highlights
- **Full Game Card Art**: New store games now get a square card made from the wide background art plus the complete title logo. The old card was a square cut from the tall portrait cover, so the logo and characters were cut.
- **Automatic Repair for Existing Cards**: Cards already saved from tall covers are rebuilt once from the game's background and logo, saved to the cache, and updated live on Home and Library.
- **Previous Release (v1.1.14)**: Bigger PS5-style cards that scale with window height, a wider gap, a cleaner card look, tighter corners, and larger badges and download bars.

---

## Previous Release: v1.1.14 (Bigger & Cleaner Game Cards)

### Highlights
- **Bigger PS5-Style Game Cards**: Home game cards now scale with window height: `clamp(112px, 12.4vh, 146px)` for normal cards and `clamp(168px, 18.4vh, 216px)` for the active card, with a 16px gap. On a 1080p screen cards grow from 106/154 px to about 134/199 px. Carousel spacing, track offset, and active-card drop follow the real size from CSS tokens.
- **Cleaner Card Look**: Inactive cards are less dark (brightness 0.9 instead of 0.78) and lift slightly on hover. Cards get a thin inner rim and a soft bottom shade so mixed downloaded art looks consistent. Corners are tighter (12px normal, 15px active), the active ring sits 4px outside, and the platform badge and download bar match the larger size.
- **Previous Release (v1.1.13)**: Removed the last repaint-heavy animations, added Home parallax, launch intro skip and subtitle, Game Hub drift, Settings slide-in, Store card stagger, boot skip hint, shared motion tokens, focus ring, SVG close icons, and a download card glow.

---

## Previous Release: v1.1.13 (UI, Animation & Cinematic Polish)

### Highlights
- **Smoother Motion**: Removed the last repaint-heavy animations. The last-used profile ring now pulses with transform and opacity, the Play button sheen slides with `translateX`, and the trophy banner uses one light sweep instead of an endless glow pulse.
- **Home Parallax**: The Home background shifts slightly against the mouse or controller left stick. It turns off when Cinematic Effects is off, Reduce Motion is on, or Rest Mode is active.
- **Launch Intro Skip and Subtitle**: The launch intro shows a `Launching` line with animated dots, holds the game logo slightly longer, and closes at once on any key press or click. Reduce Motion skips it fully.
- **Cinematic Polish**: Slow Game Hub background drift, Settings submenu slide-in with staggered rows, Store card stagger on first open, a `Press any button to skip` boot hint, and longer stagger lists.
- **UI Cleanup**: Shared motion and glass tokens, 49 `transition: all` rules replaced with named properties, a shared focus ring, SVG close icons in Art Studio and Game Hub, and a soft glow on the Control Centre download card.
- **Previous Release (v1.1.12)**: Rest Mode Power saver scheme fix, Auto Rest Mode media pause, lighter Rest Mode download polling with a subtle indicator, and safer release uploads with accurate signature status.

---

## Previous Release: v1.1.12 (Rest Mode Fixes & Release Pipeline Hardening)

### Highlights
- **No Hidden Power Scheme Leak**: Rest Mode now uses the built-in `Power saver` plan GUID directly (or reuses one cached GUID) instead of creating duplicate hidden schemes on OEM laptops.
- **Auto Rest Mode Media Pause**: Auto Rest Mode pauses while in-page or external Windows media playback is active.
- **Lighter Rest Mode Downloads**: Steam download polling slows to `2000ms` while resting and resumes immediately on wake, with a subtle bottom-left progress line shown only during active downloads.
- **Safer Releases & Accurate Signatures**: CI uploads new binaries before flipping notes and deleting old assets, local signing repackages `MYRAA-Portable.zip` after signing, and release notes report real Authenticode signature status.

---

## Previous Release: v1.1.11 (Rest Mode Redesign, Auto Rest Mode & Instant Notifications)

### Highlights
- **Rest Mode Redesign**: Clock top-left, profile wallpaper or game artwork, game logo bottom-right, and a wake hint bottom-left. Any key, click, or controller button wakes MYRAA.
- **Auto Rest Mode (No Input)**: New setting in Settings > System > Power Saving. Enter Rest Mode after 15, 20, 25, 30, or 35 seconds without input, or set it to Off (default 15 seconds). The timer pauses while MYRAA is unfocused, a game runs, or an overlay is open.
- **Rest Mode Artwork Slideshow**: All game backgrounds and game logos rotate in a random order with no repeat until the full cycle ends, starting with the profile wallpaper. Interval options are 5, 10, 15, or 20 seconds (default 10). The cycle position is saved across sessions.
- **Rest Mode Power Saving**: Windows switches to the Power saver plan, the process priority drops, sound mutes, and UI polling and animations pause. Everything is restored on wake, quit, or the next startup.
- **Downloads In Rest Mode**: Steam download tracking and progress updates keep running in Rest Mode.
- **Instant Notifications**: PS5 notifications now show at once, with no 1-3 second delay.
- **Previous Release (v1.1.10)**: Redesigned MYRAA Profile with game avatars and custom uploads, connected Game Wall and trophy totals, and Cinematic Effects.

---

## Previous Release: v1.1.3 (Artwork Fixes, Faster Download Sync & Carousel Smoothness)

### Highlights
- **Corrected Game Artwork**:
  - GTA V now uses the Grand Theft Auto V poster and logo instead of GTA Online artwork.
  - Call of Duty has a clean square card (no cut wordmark) and a tighter, larger hero logo.
  - Added the missing Wuthering Waves transparent logo, clean square card, and hero art (Steam app `3513350`).
- **Faster Steam Download Sync**: Active polling runs every 200 ms and idle checks every 1.2 s with a shorter Steam CDP wait, so new downloads and progress changes appear faster. Tile and download-pill updates are skipped when progress has not changed.
- **Smoother Carousel (Anti-Stutter)**: Neighbor hero backgrounds are decoded before the crossfade, neighbor logos and tile thumbnails are prewarmed, logo optical cropping is prepared off the interaction path, and ambient/focus animations pause while the carousel glides.

---

## Previous Release: v1.1.2 (Cinematic Boot Screen & Lower GPU Cost)

### Highlights
- **Cinematic PS5 Boot Screen**:
  - New layered boot animation: slow camera pull-back on the P counter, PS emblem outline draw then fill ignite, soft vertical light beam, breathing halo and vignette, faint film grain, fewer larger bokeh lights, and a smooth zoom-blend into Home.
  - Tagline uses the bundled `Michroma` display font with a silver-white gradient, theme-colored glint sweep, and accent underline. Added a soft 2-second startup chime synchronized with the logo glow.
  - Removed the wave ribbons and boot welcome line. Profile selection after boot now matches the boot theme color, glow, stars, and display font.
- **Faster, Lighter UI**:
  - Bundled artwork compressed from about 81 MB to about 29 MB, lazy loading for off-screen tiles, lighter startup/carousel preloads.
  - Backdrop blur reduced from 32 rules to 4, blocked heavy blurred focus glows in favor of light gradient opacity, ambient motion paused while the window is unfocused to reduce GPU load and stutter.
- **Content & Flow Updates**: Refreshed official artwork and catalog data, artwork validation, media app integration, and startup/profile flow polish.

---

## Previous Release: v1.0.3 (Maximum-Performance Boost & Steam UX Fixes)

### Highlights
- **Hardware-Adaptive Maximum Performance Boost**:
  - Adds reversible foreground scheduler tuning (`Win32PrioritySeparation=26`) and disables Windows power throttling (`PowerThrottlingOff=1`) so game threads are not demoted to EcoQoS on Intel hybrid and AMD Ryzen systems.
  - Sets processor performance boost policy to `100` (Intel Speed Shift / AMD CPPC ceiling) alongside the existing `Aggressive` boost mode, and unparks Class-1 heterogenous cores on Intel P/E-core and Ryzen plans.
  - Detects Intel hybrid (P+E), AMD Ryzen / Ryzen X3D, and NVIDIA/AMD/Intel hybrid GPUs and adapts power, core-unparking, and GPU-preference behavior; per-app DirectX preference now preserves unrelated tokens.
  - Disables Nagle-style TCP ack coalescing on active IPv4 adapters while a game runs, then restores every prior value. All HKLM tweaks remain journaled, best-effort, and skipped cleanly when MYRAA is not elevated.
- **Steam Pause/Resume Status Fix**:
  - Paused downloads now always show **Paused** instead of an indefinite "Syncing with Steam", keeping the last confirmed bytes/percent while Steam's Overview catches up.
  - Pause/Resume applies an immediate local state so the dashboard reacts instantly; the next authoritative Steam snapshot still wins.
  - Transiently missing downloads are retained with their real status rather than being remapped to `syncing`.
- **Instant Card-Moved Notifications**:
  - Rapid "Move Card Right/Left" presses now refresh a single keyed banner in place instead of queueing several 5-second banners that appeared long after the user stopped.

---

## Previous Release: v1.0.2 (Windows Distribution & Security Hardening)

### Highlights
- **Windows Security Hardening**:
  - Removed dropped `launch_guard.ps1` script creation in `%APPDATA%` and removed `-ExecutionPolicy Bypass` and `-EncodedCommand` flags in `electron/main.cjs` and `electron/game-boost.cjs`.
  - Replaced shell-wrapped `exec` (`cmd.exe`) calls for `taskkill`, `reg`, `powercfg`, and `netsh` with direct `execFile` invocations and strict argument/URI/executable validation.
  - Restricted IPC to the main window, blocked non-allowlisted external protocols, and limited PID termination to processes MYRAA launched (or known media-host browser images).
  - Enabled Electron `sandbox: true`, `webSecurity: true`, navigation guards (`will-navigate`), external popup restrictions (`setWindowOpenHandler`), and least-privilege session permission denial (`setPermissionRequestHandler`).
  - Canonicalized Windows identity to `MYRAA` (`productName`, `MYRAA.exe`, `com.myraa.ps5`) and excluded frontend-only bundle sources (`motion` / sourcemaps) from `app.asar`.
- **Multi-Format Windows Distribution**:
  - Added per-user NSIS wizard (`MYRAA-PS5-Setup-<version>.exe` / `MYRAA-Setup.exe`) requiring zero administrator privileges by default (`asInvoker`, `%LOCALAPPDATA%\Programs\MYRAA`).
  - Added `MYRAA-Portable.zip` (x64 portable archive containing `MYRAA.exe`), unsigned `MYRAA-MSIX.msix` Store-ready package + icons, and `SHA256SUMS.txt`.
- **Carousel Card Reordering Fix**:
  - "Move Card Left / Move Card Right" now swaps with the visually adjacent card and persists after restart. Previously the success toast appeared but non-installed cards were silently re-sorted back by favorites/last-played, so the card never appeared to move.
- **Previously Included Launcher & Anti-Stutter Fixes**:
  - Owned-only Xbox/Microsoft Store game entitlement verification (`PersistentEntitlementsCache.json` + `AsyncCache.db`), strict Steam Favorites-only sync, Nixxes pre-launcher foreground focus handoff (`Spider-Man Remastered`, `Ghost of Tsushima`), 120 FPS carousel gliding, and reversible Windows Game Boost.

### Known Security Notes
- MYRAA still uses `powershell.exe -NoProfile -NonInteractive -Command -` for read-only storage queries and the launch-readiness window watcher (inline `Add-Type` P/Invoke). No execution-policy bypass, encoded command, obfuscation, or downloaded script is used, but heuristic antivirus engines may still flag this behavior. See `WINDOWS_INSTALLATION_GUIDE.md` for false-positive reporting.
- Standalone installers remain unsigned unless a publicly trusted code-signing certificate or Microsoft Store ingestion is used. SHA-256 checksums are published with every release.

### System Requirements
- Windows 10 (64-bit, build `19041` or newer) or Windows 11 (64-bit)
- 64-bit (`x64`) processor

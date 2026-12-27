# Changelog

All notable changes to MYRAA are documented here.

The release pipeline includes the section matching the version being built in the GitHub Release body (or `## [1.1.0] - 2026-12-11` / the newest entry when CI auto-bumps).

## [1.1.25] - 2026-12-27

### Changed

- **In-App Updater Verification Release**: Published `v1.1.25` so installations on `v1.1.24` can verify the complete end-to-end **`MYRAA Setup`** in-place upgrade, progress dialog, `update.log`, and automatic relaunch flow. No functional regressions or asset changes from `v1.1.24`.

## [1.1.24] - 2026-12-27

### Fixed

- **Windows Updater Silent Exit (`DETACHED_PROCESS` Bug)**: Fixed the root cause preventing `MYRAA Setup` from launching after clicking **Install Update & Restart**. Node's `detached: true` flag caused Windows PowerShell 5.1 on Windows 11 to exit immediately with code `0` before running line 1 of `apply-update.ps1`. The updater now launches through a `detached: false` hidden trampoline using `Start-Process -PassThru`, properly quotes paths containing spaces and apostrophes, confirms the updater PID started before MYRAA quits, and rotates `update.log` cleanly.
- **In-Place Upgrades Instead of New Installations**: Added `!macro customInit` in `electron/installer.nsh` to lock `$INSTDIR` to the existing installation directory (`$perUserInstallationFolder` / `$perMachineInstallationFolder`) so both in-app and manual installer runs update MYRAA in place rather than creating a second copy. Changed `nsis.uninstallDisplayName` from `"MYRAA ${version}"` to `"MYRAA"` for one clean Windows Apps & Features entry.
- **Accurate Release Date on Rolling Tag**: `electron/update-checker.cjs` now uses the newest installer asset's `updated_at` timestamp (falling back to `release.published_at`) instead of staying stuck on the original tag creation date, and exposes `downloadSizeBytes` for upfront package size display.

### Improved

- **Professional Update Dialog & Release Notes**: Widened the update modal (`min(680px, 92vw)`), added a `vCurrent → vLatest` version pill row with package size and real release date, color-coded section badges (`FIXED`, `IMPROVED`, `ADDED`, `CHANGED`, `SECURITY`), bold lead-in bullet titles (`Title — Description`), a clean `"View full release notes on GitHub ↗"` link, SHA-256 verification status text, `Escape` dismissal, and a single-row non-wrapping action bar (no wrapped **View Release** button).

## [1.1.23] - 2026-12-26

### Fixed

- **Blurry Stretched `1920×620` Hero Backgrounds**: Replaced stretched `3.1:1` Steam banners with razor-sharp `1920×1080` (`16:9`) official hero art across bundled titles (`rdr1`, `rdr2`, `plateup`, `wallpaper`, `spiderman2`, `spidermanremastered` — up to **+551%** sharpness measured by Laplacian edge variance) and switched `wukong/steam_library_hero.jpg` references to `wukong/hero.jpg`. Zero game cards (`tile.*`) or logos (`logo.*`) were modified.
- **CSS Overscan, Zoom Blur & Slow Crossfade**: Removed `.ps5-background-layer` `inset: -12px` overscan, the 9-second `heroBgPush` (`1.085→1`) zoom, `homeBgIn` (`1.05→1`) zoom, continuous `hubBgDrift` (`1.045↔1.085`) drift, and sub-pixel parallax shifts so hero artwork stays locked to native viewport pixels. Tightened the hero crossfade from `1050ms` to `260ms` to eliminate muddy double-exposure during rapid switching.

### Improved

- **Automatic Sharp `1920×1080` Steam Hero Pipeline**: New Steam games added to the library now prefer official `3840×1240` `library_hero_2x.jpg` artwork cropped and downscaled cleanly to `1920×1080` (quality `92`, never upscaled), with safe fallback to `library_hero.jpg` and Store artwork so new games always display a background. Previously cached `1920×620` heroes automatically upgrade in place without touching tiles or logos.
- **Ultra-Wide Hero Validation**: `validateArtworkUrl` now flags `hero-ultrawide-banner` (`aspect > 2.2`) when checking image dimensions, with a matching regression test in `scripts/verify-ipc-and-ui.mjs`.

## [1.1.22] - 2026-12-26

### Fixed

- **In-App Update Installer**: Clicking **Install Update & Restart** previously ran a completely hidden silent PowerShell script that swallowed errors, omitted NSIS upgrade flags (`--updated`, `/currentuser`/`/allusers`, `/D=<installDir>`), and marked the update as seen before the installer succeeded. MYRAA now shows a compact, centered native **`MYRAA Setup`** progress window with the app icon, `Installing, please wait...`, and a smooth green progress bar, waits for all MYRAA processes in the install directory to exit, installs cleanly with proper upgrade flags, logs to `%TEMP%\MYRAA-Updates\update.log`, checks the exit code, clears inherited `ELECTRON_RUN_AS_NODE`/`NODE_OPTIONS` before relaunching `MYRAA.exe --updated`, and offers a manual fallback dialog if anything fails.
- **No Certificate Prompt During Upgrades**: The NSIS installer now skips the optional self-signed certificate prompt during `--updated` in-place upgrades and upgrade uninstall steps while keeping `MYRAA.cer` bundled and pinned to `LocalMachine\TrustedPeople`.
- **Update Verification Reliability**: SHA-256 verification now streams the installer in 4 MB chunks instead of loading the entire executable into memory, Authenticode verification has a 20s timeout, cached downloaded installers must exceed 1 MB, and `checksumsUrl` is passed through from the renderer.

### Improved

- **SST WOFF2 Fonts & UI Polish**: Switched local PS5 SST `@font-face` declarations to bundled `.woff2` files, replaced hardcoded placeholder stats/titles in Game Hub and Home promo defaults with clean neutral placeholders, refined background zoom/parallax CSS tokens and transitions, and skipped hidden store tabs during Library controller/keyboard navigation.

## [1.1.21] - 2026-12-24

### Fixed

- **Fortune Seller Logo and Card**: Fortune Seller had no transparent logo, and its square card was cut from the key art, so the "FORTUNE —SELLER—" title was cut off. The game now uses the official key art, a clean transparent logo taken from that art, and a 600×600 card that shows the full logo.
- **Cards Without a Logo**: When a game has no transparent logo file and the title is painted into the background art, the new card keeps the complete background on a blurred square fill instead of cutting the logo off.
- **Automatic Card Repair for All Games**: The one-time card repair now also rebuilds logo-less cards and cards that are not square (for example, a 300×450 card). Curated official cards are never overwritten.

## [1.1.20] - 2026-12-24

### Fixed

- **Controller in Discord Desktop (fix)**: Discord takes longer to open than MYRAA's focus wait, so the controller bridge was never connected to Discord and no button or stick worked there. MYRAA now connects the bridge as soon as Discord opens, even before its window appears, and sends input to the front Discord window by app name. Circle now closes the real Discord window (not the short update splash window) and returns to MYRAA. The same app-name match also stops a stale window handle from dropping input in the other media apps.

## [1.1.19] - 2026-12-24

### Fixed

- **Controller in Discord Desktop**: The controller now works inside the Discord desktop app, the same way it works in YouTube, Spotify, and the other media apps. MYRAA now hands the Discord window to the media controller bridge when Discord opens: D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA. This covers Discord opened from Media and from the Discord Messages card in Game Hub.

## [1.1.18] - 2026-12-24

### Fixed

- **Controller in Media Apps**: The controller now works inside media app windows (YouTube, YouTube Music, Spotify, Netflix, Twitch, Apple TV, Crunchyroll, VLC, Plex). D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA.
- **Normal Stick Speed**: A short push on the left stick or D-pad now moves one card. Auto-repeat starts after 0.42 s of holding and then repeats every 0.22 s, instead of every 0.11 s. The stick deadzone is higher too (0.5 instead of 0.38).
- **No Box on Games and Media Tabs**: Navigating up to the Games and Media tabs no longer draws a white rectangle outline around the tab. The active tab still shows in bold white.

## [1.1.17] - 2026-12-22

### Changed

- **New UI Sound Style: Crystal Glass**: All PS5 interface sounds now use a clean, bright glass-bell style with soft shimmer tails. This covers navigation ticks, select and back chimes, error beep, notification pop, trophy fanfare, Control Center chime, panel open chime, hover motif, and the startup chime and boot chord for every theme. The ambient home music is softer and brighter.

## [1.1.16] - 2026-12-22

### Fixed

- **Round Profile Selection Focus**: The focused profile on the "Who's using this controller?" screen no longer gets a square white box around the avatar and name. It now shows the round ring highlight again, like the other profiles.

## [1.1.15] - 2026-12-22

### Fixed

- **Uncut Game Cards**: New store games now get a full square card built from their wide background art plus the complete title logo. Before, the app cut a square from the tall portrait cover art, which cut off the logo and the characters. The full logo is drawn inside the card over a soft bottom and side shade.
- **Automatic Card Repair**: Cards already saved from tall covers are rebuilt once from each game's own background and logo. The new card is saved to the cache and the Home and Library cards update at once.

## [1.1.14] - 2026-12-22

### Improved

- **Bigger PS5-Style Game Cards**: Home game cards now scale with window height: `clamp(112px, 12.4vh, 146px)` for normal cards and `clamp(168px, 18.4vh, 216px)` for the active card, with a 16px gap. On a 1080p screen cards grow from 106/154 px to about 134/199 px. Carousel spacing, track offset, and active-card drop now read the real size from CSS tokens instead of fixed numbers.
- **Cleaner Card Look**: Inactive cards are less dark (brightness 0.9 instead of 0.78) and lift slightly on hover. Cards gained a thin inner rim and a soft bottom shade so mixed downloaded art looks consistent. Tile corners are tighter (12px normal, 15px active), the active ring sits 4px outside, and the platform badge and download bar match the larger card size.

## [1.1.13] - 2026-12-22

### Improved

- **Smoother Motion**: Removed the last repaint-heavy animations. The last-used profile ring now pulses with `transform` and `opacity`, the Play button sheen slides with `translateX`, and the trophy banner uses one light sweep instead of an endless glow pulse.
- **Home Parallax**: The Home background now shifts a few pixels against the mouse or controller left stick. It uses only `translate`, and turns off when Cinematic Effects is off, Reduce Motion is on, or Rest Mode is active.
- **Launch Intro Skip and Subtitle**: The launch intro now shows a `Launching` line with animated dots, holds the game logo slightly longer, and closes at once on any key press or click. Reduce Motion skips it fully.
- **Cinematic Polish**: The Game Hub background drifts slowly while open, Settings submenu pages slide in with staggered rows on section change, Store cards stagger in on first open, the boot screen fades in a `Press any button to skip` hint, and longer stagger lists now continue past item 8.
- **UI Cleanup**: Added shared motion and glass tokens, replaced 49 `transition: all` rules with named properties, added a shared keyboard focus ring, swapped text `✕` close icons in Art Studio and Game Hub for inline SVG icons, and gave the Control Centre download card a soft accent glow.

### Fixed

- **Trophy Banner Repaint**: The trophy notification no longer runs an infinite `box-shadow` animation. It shows a static gold glow and one composited sweep.
- **Launch Intro Exit**: The launch intro no longer uses fixed timers with no way out; input closes it at once.

## [1.1.12] - 2026-12-21

### Fixed

- **Rest Mode Power Scheme Leak**: On Windows laptops that hide the built-in `Power saver` plan from `powercfg /list`, Rest Mode now activates the built-in plan GUID (`a1841308-3541-4fab-bc81-f71556f20b4a`) directly or reuses one cached scheme instead of creating a new hidden duplicate scheme on every Rest Mode entry.
- **Auto Rest Mode Media Pause**: Auto Rest Mode now pauses while in-page audio/video or external Windows media playback (SMTC) is active, matching the documented behavior.
- **Safer Release Publishing**: GitHub Actions now uploads new binaries before updating the release notes and removing old assets, so failed uploads never leave the `ps5` release without a working installer.

### Improved

- **Lighter Rest Mode Download Polling**: Active Steam download polling drops from `200ms` to `2000ms` while in Rest Mode and resumes immediately on wake.
- **Subtle Rest Mode Download Indicator**: Shows a quiet bottom-left download line and hairline progress bar above the wake hint only when a Steam download or update is actively running.
- **Signed Portable Archive & Accurate Release Notes**: Local signing now repackages `MYRAA-Portable.zip` from the signed `win-unpacked` directory, and `scripts/release-notes.mjs` reports actual Authenticode signature status instead of always labeling builds unsigned.

## [1.1.11] - 2026-12-20

### Added

- **Rest Mode Redesign**: New full-screen Rest Mode screen. The clock sits at top-left, the active profile wallpaper (with a small MYRAA mark) or the current game artwork fills the screen, the game logo sits at bottom-right, and a wake hint sits at bottom-left. The old "Rest Mode" pill and wallpaper title text are gone. Any key, click, or controller button wakes MYRAA.
- **Rest Mode Power Saving**: When Rest Mode starts, MYRAA switches Windows to the Power saver plan, lowers its own process priority, mutes sound, and pauses UI polling, animations, update checks, and the Discord gateway. Everything is saved in `rest_mode_journal.json` and restored on wake, quit, or the next startup, so the PC never stays on Power saver.
- **Auto Rest Mode (No Input)**: New setting in Settings > System > Power Saving. MYRAA enters Rest Mode after 15, 20, 25, 30, or 35 seconds without input, or set it to Off. Default is 15 seconds. The timer pauses while MYRAA is unfocused, a game runs, or a dialog, picker, control centre, library, or Game Hub is open. Pointer, keyboard, wheel, touch, and controller input reset it.
- **Rest Mode Artwork Slideshow**: Rest Mode shows all game backgrounds and game logos, with the profile wallpaper first in the cycle. Change it after 5, 10, 15, or 20 seconds (default 10) in Settings > System > Power Saving. The order is random and does not repeat an item until the full cycle ends. The cycle position is saved, so the next Rest Mode session continues where it left off. A missing logo falls back to the game title.
- **Downloads In Rest Mode**: Steam download tracking and progress updates keep running in Rest Mode, so downloads finish while MYRAA rests.
- **Cinematic Effects**: Hero moment on game switch (slow background push-in, logo and info row rise, soft whoosh sound), short launch intro with the game logo and light sweep, Control Centre slide-up with dimmed backdrop and staggered cards, pulsing ring on the last-used profile, smooth boot to Home handoff, Game Hub zoom-in, smoother toasts, download bar sheen and a light sheen on the Play button on focus. The boot screen also shows "Welcome back, <name>" near the end. All motion is off when Settings > Accessibility > Reduce Motion is on, and can be switched with the new **Cinematic Effects** toggle in Settings > Accessibility.

### Fixed

- **Instant Notifications**: PS5 notifications now show at once, with no 1-3 second delay. A new toast replaces the old one immediately.
- **Broken-Link Notifications**: Fixed broken store-hub calls that could break notification actions.
- **Selected Game Info Row**: The store badge and game name now sit to the lower-right of the selected card, under the next card. They stay below the whole card row, so they no longer overlap the next game card.
- **Aniimo Card**: New clean 600x600 card from the full key art with the Aniimo logo in view. The old cropped art and cut-off logo are gone.
- **GTA V Card**: New clean 600x600 card from the Enhanced key art with the GTA V logo. It matches the V Enhanced title and logo.
- **PlateUp! Card & Logo**: New local PlateUp! card, hero art and logo (Steam app 1599600), mapped for Steam sync so the logo and card are always shown.

## [1.1.9] - 2026-12-19

### Fixed

- **Selected Game Info Row**: The store badge and game name now sit on their own line below the selected card, left-aligned with it. They no longer cover the next card.
- **Clean Game Cards**: New 600x600 hero and logo cards for God of War, God of War Ragnarök, PRAGMATA, Red Dead Redemption 2, Red Dead Redemption, Vampir, My Time at Sandrock Multiplayer and Wuthering Waves. Old banner text, cropped logos and vertical Steam cover art are gone. Verified cards now win over unversioned Steam cache art, while user custom artwork is kept.

## [1.1.6] - 2026-12-18

### Fixed

- **PS5-Style Game Cards**: All game cards are now clean 600x600 square cards with the full key art and logo in view. Fixed cropped cards for Black Myth: Wukong, Counter-Strike 2, EA SPORTS FC 27, Fortnite, Ghost of Tsushima, GTA V, Halo Infinite, Sea of Thieves, Skull and Bones, My Time at Sandrock, The Last of Us Part II, Starfield and other titles.
- **Card Row Alignment**: The selected card now grows around its center, so it stays aligned with the other cards in the top row.
- **Automatic Card Guard**: New and downloaded card art is cropped to a square 600x600 card automatically. Card validation rejects non-square art, so the app re-fetches and repairs a bad card instead of showing a cropped one.
- **Automatic Logo Guard**: Every added game is checked for a real horizontal wordmark logo. A missing or square icon logo is downloaded automatically from the official store art. The build now tests every bundled card and logo.

## [1.1.5] - 2026-12-18

### Fixed

- **Uniform Game Logo Sizes**: Every hero logo now gets an explicit pixel size from one optical area, so compact logos (GTA V, Dragon Ball Sparking! ZERO, Rocket League) and wide wordmarks (Elden Ring, Call of Duty) look the same visual size. Removed the per-game Call of Duty size boost.
- **Updates From Older Versions**: The release publisher now uploads all new installers before it changes the release version, removes old files only after the new ones are live, and uploads `SHA256SUMS.txt` last. Apps on older versions never see a new version without a working installer. The update check also rechecks quickly while a release upload is in progress, the startup prompt waits for the download link, and the publisher no longer leaves a broken release during an upload.

## [1.1.4] - 2026-12-18

### Added & Improved

- **Redesigned Setup & Settings Switches**: New glossy glass toggle track with a spring-animated thumb, glowing blue active state with a pulse on switch-on, and a clear focus ring. Setup preference rows now show the real thumb and a matching ON/OFF look.
- **Upgraded Setup Rows & Buttons**: Setup choices are now rounded glass cards with a blue accent bar, lift on hover/focus, and a soft shadow. **Continue / Start Gaming** and **Back** buttons have layered gradients, a light sweep on hover, spring lift, glow, and press feedback.

## [1.1.3] - 2026-12-18

### Fixed & Improved

- **Corrected Game Artwork**: GTA V now shows the Grand Theft Auto V poster and logo instead of GTA Online artwork. Call of Duty has a clean square card without the cut wordmark and a tighter, slightly larger hero logo. Added the missing Wuthering Waves transparent logo, clean square card, and hero art (Steam app `3513350`).
- **Faster Steam Download Sync**: Active polling runs every 200 ms and idle checks every 1.2 s, with a shorter Steam CDP wait, so a new Steam download and its progress show up faster. Tile and download-pill updates are skipped when progress has not changed.
- **Smoother Carousel (Anti-Stutter)**: Neighbor hero backgrounds are decoded before the crossfade, neighbor logos and tile thumbnails are prewarmed, logo optical cropping is prepared off the interaction path, and ambient/focus animations pause during carousel movement. The promo card image is no longer re-assigned on every selection.

## [1.1.2] - 2026-12-18

### Added & Improved

- **Cinematic PS5 Boot Screen**: Rebuilt the boot opening with a slow camera pull-back on the P counter, a PS emblem outline that draws itself before the filled logo ignites, a soft vertical light beam, breathing halo and vignette, faint film grain, fewer large bokeh lights, and a slow zoom-blend into Home. Tagline uses the bundled `Michroma` display font with a silver-white gradient, theme-colored glint sweep, and accent underline.
- **Startup Chime & Synced Profile Screen**: Added a soft 2-second theme-tuned startup chime (`playBootChime`) timed to the logo glow. Removed the wave ribbons and boot welcome text. The post-boot profile selection now carries the boot theme accent, cosmic glow, star field, and display typography.
- **Lower GPU Cost & Faster Loading**: Compressed bundled artwork from about 81 MB to about 29 MB, added lazy loading for off-screen tiles, cut carousel/startup preload work, reduced backdrop blur rules from 32 to 4, replaced blurred focus glows with gradient opacity, and paused ambient background motion while the MYRAA window is unfocused.
- **Content & Flow Updates**: Refreshed official artwork and catalog data, artwork validation, media app integration, and startup/profile flow polish.

## [1.1.0] - 2026-12-11

### Added & Improved

- **Self-Signed Code Signing & TrustedPeople Installer Flow**: Bundled the public `MYRAA.cer` certificate (`CN=MYRAA Software`) in `electron/certs/MYRAA.cer`, added optional Administrator-approved certificate pinning into `LocalMachine\TrustedPeople` with uninstall cleanup (`electron/installer.nsh`), and automated local PE signing + `SHA256SUMS.txt` generation (`npm run sign:win`, `scripts/sign-release.mjs`) plus optional CI signing in `.github/workflows/release.yml`.
- **In-App Update Integrity & Signature Verification**: `electron/update-checker.cjs` and `electron/main.cjs` now verify downloaded installers against `SHA256SUMS.txt` and check Authenticode signatures before launching silent updates.
- **Real-Time Multi-Store Playtime & PS5 Trophy Sync**: Added `electron/store-stats-sync.cjs` to sync live playtime and achievements from Steam (Web API / Community XML / CDP), Xbox (`AsyncCache.db` stats & Gamerscore), and session playtime across Epic, Riot, GOG, Ubisoft, EA, and standalone PC titles, converting achievements into PS5 Trophy tiers (`Platinum`, `Gold`, `Silver`, `Bronze`).
- **Interactive PS5 Trophies & Playtime Breakdown Modal**: Clicking **Trophies** in Game Hub now opens a PS5-style modal with store filters, live **Sync All Stores**, completion progress bars, and per-game trophy tiers.
- **Media Gallery Artworks, Screen Recordings & `myra-media://` Streaming**: Upgraded `media:list-screenshots` and Media Gallery to display Windows/NVIDIA/AMD/Xbox/Steam screenshots, `.mp4`/`.webm`/`.mkv`/`.mov` screen recordings with an in-app video lightbox, and game artworks via a secure `myra-media://` protocol.
- **Discord Foreground & Tray Restoration Fix**: Fixed `discord:open` to restore tray-minimized Discord windows via `discord://` before minimizing MYRAA, eliminating modal/toast timing mismatches and compositor stutters.
- **PS5 UI Polish, Game Hub Navigation & Faster Startup**: Added PS5 focus aura & hero parallax drift, customizable Welcome Hub widget reordering/resizing, bottom-docked frosted Control Center snapping, Game Hub edge-looping joystick navigation with Control Center focus, default **Welcome** tab selection when switching from Media → Games, offline-first local `SST` font loading, deferred Settings initialization, and overlap-free Game Hub / bottom-right card spacing.
- **Automated IPC, Certificate & Store-Stats Tests**: Added `npm test` (`scripts/verify-ipc-and-ui.mjs`) and unified `Test_MYRAA.bat` for one-click verification and desktop testing.
- **PS5 Welcome Card & Ambient Owned-Game Slideshow**: Replaced the old Explore tile with the official PlayStation 4-symbol Welcome card; staying on the Welcome screen for 5 seconds crossfades the full-screen backdrop randomly through your owned games' artworks.
- **Welcome Hub Customization & Real Media Gallery**: Added an **Edit Widgets** toggle on the Welcome Hub (hide/show individual widgets and toggle the artwork slideshow), and wired **Media Gallery** to scan local Windows (`Videos\Captures`, `Pictures\Screenshots`) and Steam screenshots with a full-screen lightbox viewer.
- **Controller Virtual Cursor & Scrolling**: Added Right-Joystick virtual cursor control (`LT` single-click, `RT` double-click) with smooth edge/R3 scrolling on long panels and modals.
- **Discord Live Friends & Foreground Launch**: Added live Discord Gateway friends status in the Welcome Hub and fixed Discord foreground launching from both Messages and Media.
- **Smart Standby RAM Guard & Smoother 120Hz UI**: Added a `< 2.5 GB` free-RAM threshold guard before purging the Windows standby list during Game Boost, plus GPU-composited transitions and a zero-warning Vite build.
- **Authentic PS5 Home / Game Hub Widget Grid**: Press **Down** on the carousel to open a PS5-style translucent widget grid with Online Friends, Friend Activity, Media Gallery, live **M.2 SSD Storage** free space (from Windows drives), Messages, New to PlayStation Plus, DualSense controller status, trophy totals, Friends Who Play, and a Wishlist rail. D-pad/keyboard navigation is 2D (nearest-cell), Storage opens Settings → Storage, Plus/Wishlist open the Store, and the grid returns focus cleanly after closing overlays (`src/scripts/components/game-hub.js`, `src/styles/ps5-components.css`).
- **Console-Style Silent Update & Auto-Relaunch**: **Install Update & Restart** now runs the downloaded NSIS installer silently (`/S`), waits for installation to finish, and automatically relaunches MYRAA like a PS5 system software update.
- **View What's New in Settings**: Added a **View What's New** action in **Settings → System → System Software** so you can re-read release notes anytime after dismissing the one-time startup popup.
- **Faster Startup via Code Splitting**: Splits heavy settings, catalog data, and overlay chunks (`vite.config.js`) out of the main renderer entry bundle (`535.77 kB` → `25.26 kB` entry chunk).
- **Authentic Sony PS5 Home Screen Polish**: Added the gapped white outer focus ring with breathing glow on the active tile, solid white pill `Play` button, live Progress & Play Time card (replacing static pricing), header profile Online dot, hero readability scrim, Game Hub parallax dim, auto-hidden window controls in fullscreen console mode, and Welcome Hub tile branding.
- **Zero-Overhead Gameplay Mode & 1 ms Timer Lock**: Throttles MYRAA's own Electron/renderer process priorities, freezes CSS animations/polling (`game-boost-idle`), and locks Windows system timer resolution (`timeBeginPeriod(1)`) while a game is running, restoring normal state on exit.
- **Real-Time Installed PC Store Hub (PlayStation Store)**: Detects installed PC storefronts (Steam, Xbox, Epic, EA App, Ubisoft, Riot, GOG) live on open and lets you launch or sync them directly from a PS5 Store carousel and hero spotlight.
- **PS5-Native Store Sync in Settings**: Restyled Store Sync Diagnostics with clean PS5 storefront rows, status dots, and `ps5-connecting-spinner` progress indicators.
- **CI-Proof Changelog Resolution**: `release-notes.mjs` and the offline What's New reader now support `## [1.1.0] - 2026-12-11` and latest-entry fallback for auto-bumped releases.

## [1.0.7] - 2026-12-09

### Added & Improved

- **Startup Update Notification**: Automatically checks GitHub Releases on launch and shows a PS5 **Update Available** popup on the starting screen with version comparison, parsed release notes, clickable GitHub Releases link, **Remind Me Later**, and **Skip This Version**.
- **In-App Parallel Update Downloader & Installer**: Clicking **Download Update** downloads the Windows installer directly inside MYRAA using 64-stream parallel HTTP Range transfers (`curl.exe -Z --http1.1`) with live speed (`MB/s`) and progress bar, then switches to **Install Update & Restart**.
- **One-Time What's New Popup**: Shows a **What's New** dialog once on the starting screen whenever you launch a newly installed or updated version of MYRAA.
- **Games Carousel Grouping & Separators**: Orders tiles cleanly as `PlayStation Store | Installed Games | [Downloads |] Remaining Owned Games` with visual separators between each active group.

## [1.0.4] - 2026-11-27

### Added

- Genuine owned Xbox / Microsoft Store game entitlement verification (removes unowned Game Pass catalog titles, DLC/add-ons, trials, and duplicate platform/launcher cards).
- Strict Steam Favorites-only sync with download progress and pause/resume controls.
- Nixxes / multi-stage pre-launcher window readiness and foreground handoff (`Spider-Man Remastered`, `Ghost of Tsushima`, and similar titles).
- Smooth 120 FPS carousel gliding with unified keyboard (`A`/`D`, arrow keys, `Home`/`End`) and controller navigation.
- Reversible Game Boost and anti-stutter tuning with hardware-aware safe, opt-in, and blocked actions.

## [1.0.3] - Earlier release

- Previous public distribution. See the GitHub release history for details.

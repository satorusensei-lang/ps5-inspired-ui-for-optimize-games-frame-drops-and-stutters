# MYRAA — PS5-Inspired PC Game Launcher & Performance Optimizer

A PlayStation 5-inspired Windows desktop launcher built with **Electron 44**, **Vite 8**, and vanilla ES modules/CSS. MYRAA combines a console-style home carousel, game hub, media launcher, and audio/visual shell with multi-store game discovery and launch-time Windows optimization designed to reduce background contention and frame-time stutters.

> [!NOTE]
> MYRAA is an independent PC project inspired by the PlayStation 5 interface and is not affiliated with or endorsed by Sony Interactive Entertainment.

## What's New in v1.1.25

- **In-App Updater Verification Release**: Published `v1.1.25` to verify live **`v1.1.24 → v1.1.25`** in-place updates through the native **`MYRAA Setup`** progress window, `update.log`, and automatic relaunch.

## What's New in v1.1.24

- **Fixed In-App Self-Updater Launch**: Replaced `detached: true` PowerShell spawning (which caused Windows PowerShell 5.1 to silently exit with code `0` before starting `MYRAA Setup`) with a `detached: false` hidden trampoline that confirms the updater PID started before closing MYRAA.
- **True In-Place Upgrades**: The NSIS installer now locks `$INSTDIR` to your existing installation folder on upgrades and keeps a single `"MYRAA"` entry in Windows Apps & Features.
- **Professional Update Dialog & Notes**: Added `vCurrent → vLatest` version pills, accurate release date (from the installer asset timestamp) and package size, color-coded changelog section badges, bold lead-in titles, clean single-row action buttons, SHA-256 verified ready status, `Escape` dismissal, and rotated `update.log`.

## What's New in v1.1.23

- **Sharp `1920×1080` Hero Artwork**: Upgraded stretched `1920×620` bundled backgrounds (`rdr1`, `rdr2`, `plateup`, `wallpaper`, `spiderman2`, `spidermanremastered`) to crisp `1920×1080` official art (up to **+551%** measured sharpness), with zero tile/logo changes.
- **Zero-Blur Native 1:1 Rendering**: Removed background overscan (`inset: -12px`), `heroBgPush`/`homeBgIn`/`hubBgDrift` zooming, and sub-pixel parallax drift; tightened crossfades from `1050ms` to `260ms` so switches stay razor sharp.
- **Auto-Upgrading `library_hero_2x.jpg` Pipeline**: New Steam games fetch `3840×1240` `library_hero_2x.jpg` downscaled to crisp `1920×1080` (with safe fallbacks so no new game shows blank), and previously cached `1920×620` heroes auto-upgrade in place.

## What's New in v1.1.22

- **Reliable In-App Setup Updater**: Clicking **Install Update & Restart** now launches a compact, centered native **`MYRAA Setup`** progress window (app icon, `Installing, please wait...`, and smooth green progress bar), waits for all MYRAA processes to exit, passes proper NSIS upgrade flags (`--updated`, `/currentuser`/`/allusers`, `/D=<installDir>`), logs to `%TEMP%\MYRAA-Updates\update.log`, verifies the exit code, relaunches `MYRAA.exe --updated` cleanly, and surfaces a manual installer prompt on failure instead of failing silently.
- **Upgrade Polish & Verification**: Skips the certificate prompt during `--updated` upgrades, streams SHA-256 verification in 4 MB chunks, adds a 20s Authenticode timeout, and avoids prematurely marking failed updates as seen.
- **SST WOFF2 Fonts & UI Polish**: Bundled local `.woff2` SST fonts, removed hardcoded placeholder stats/titles in Game Hub, refined background/carousel transitions, and skipped hidden store tabs during Library navigation.

## What's New in v1.1.21

- **Fortune Seller Logo and Card**: Fortune Seller now has its official key art, a clean transparent "FORTUNE —SELLER—" logo, and a 600×600 card that shows the complete logo instead of a cut card.
- **Cards Without a Logo**: If a game has no transparent logo file (the title is painted into the background art), the new card keeps the whole background on a blurred square fill, so the logo is not cut off.
- **Automatic Card Repair for All Games**: Existing cached cards are rebuilt once — including logo-less cards and cards that are not square — and curated official cards are never overwritten.

## What's New in v1.1.20

- **Controller in Discord Desktop (fix)**: Discord takes longer to open than MYRAA's focus wait, so the controller bridge was never connected to Discord and no button or stick worked there. MYRAA now connects the bridge as soon as Discord opens, even before its window appears, and sends input to the front Discord window by app name. Circle now closes the real Discord window (not the short update splash window) and returns to MYRAA.

## What's New in v1.1.19

- **Controller in Discord Desktop**: The controller now works inside the Discord desktop app, the same way it works in YouTube, Spotify, and the other media apps. MYRAA hands the Discord window to the media controller bridge when Discord opens from Media or from the Discord Messages card in Game Hub. Circle returns to MYRAA.

## What's New in v1.1.18

- **Controller in Media Apps**: The controller now works inside media app windows (YouTube, YouTube Music, Spotify, Netflix, Twitch, Apple TV, Crunchyroll, VLC, Plex). D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA.
- **Normal Stick Speed**: A short push on the left stick or D-pad now moves one card. Auto-repeat waits 0.42 s, then repeats every 0.22 s, instead of every 0.11 s. The stick deadzone is higher too (0.5 instead of 0.38).
- **No Box on Games and Media Tabs**: Navigating up to the Games and Media tabs no longer draws a white rectangle outline around the tab.

## What's New in v1.1.17

- **New Crystal Glass UI Sounds**: All interface sounds now use clean glass-bell tones with soft shimmer tails — navigation ticks, select and back chimes, error beep, notifications, trophy fanfare, Control Center, panel opens, hover motif, startup chime, and boot chord for every theme. Home background music is softer and brighter.

## What's New in v1.1.16

- **Round Profile Focus**: The focused profile on the profile selection screen shows the round ring highlight again instead of a square white focus box.

## What's New in v1.1.15

- **Uncut Game Cards**: New store games get a square card built from their wide background art plus the complete title logo, so the logo and characters are no longer cut.
- **Automatic Card Repair**: Cards already saved from tall covers are rebuilt once from the game's own background and logo and update live.

## What's New in v1.1.14

- **Bigger PS5-Style Game Cards**: Home cards now scale with window height (about 134 px normal and 199 px active at 1080p, up from 106/154 px) with a wider 16 px gap. Carousel spacing and the active card drop follow the real card size.
- **Cleaner Card Look**: Inactive cards are less dark, lift slightly on hover, and get a thin inner rim plus a soft bottom shade so mixed downloaded artwork looks consistent. Tighter corners, a 4 px active ring, and larger badges and download bars match the new size.

## What's New in v1.1.13

- **Smoother Motion**: The last-used profile ring pulses with transform and opacity, the Play button sheen slides with `translateX`, and the trophy banner uses one light sweep instead of an endless glow pulse.
- **Home Parallax**: The Home background moves slightly against the mouse or controller left stick. It turns off when Cinematic Effects is off, Reduce Motion is on, or Rest Mode is active.
- **Launch Intro Skip**: The launch intro shows a `Launching` line with animated dots and closes at once on any key press or click. Reduce Motion skips it.
- **Cinematic Polish**: Slow Game Hub background drift, Settings submenu slide-in with staggered rows, Store card stagger on first open, a `Press any button to skip` boot hint, and longer stagger lists.
- **UI Cleanup**: Shared motion and glass tokens, 49 `transition: all` rules replaced with named properties, a shared focus ring, SVG close icons in Art Studio and Game Hub, and a soft glow on the Control Centre download card.

## What's New in v1.1.12

- **Rest Mode Power Scheme Fix**: Stops creating duplicate hidden `Power saver` schemes on Windows laptops that hide the built-in plan from `powercfg /list`.
- **Auto Rest Mode Media Guard**: Pauses Auto Rest Mode while in-page or external Windows media playback (SMTC) is active.
- **Lighter Rest Mode Downloads**: Slows Steam download polling to `2000ms` in Rest Mode (resuming immediately on wake) and shows a subtle bottom-left progress line only when a download or update is running.
- **Hardened Release Pipeline**: CI uploads new binaries before updating release notes and removing old assets, local signing rebuilds `MYRAA-Portable.zip` from signed binaries, and release notes detect real Authenticode signature status.

## What's New in v1.1.11

- **Rest Mode Redesign**: A new full-screen Rest Mode screen. The clock sits at top-left, the active profile wallpaper (with a small MYRAA mark) or the current game artwork fills the screen, the game logo sits at bottom-right, and a wake hint sits at bottom-left. Any key, click, or controller button wakes MYRAA.
- **Auto Rest Mode (No Input)**: New setting in Settings > System > Power Saving. MYRAA enters Rest Mode after 15, 20, 25, 30, or 35 seconds without input, or set it to Off (default 15 seconds). The timer pauses while MYRAA is unfocused, a game runs, or an overlay is open, and any pointer, keyboard, or controller input resets it.
- **Rest Mode Power Saving**: On enter, MYRAA switches Windows to the Power saver plan, lowers its process priority, mutes sound, and pauses UI polling and animations. Everything is recorded in `rest_mode_journal.json` and restored on wake, quit, or the next startup.
- **Rest Mode Artwork Slideshow**: All game backgrounds and game logos rotate in a random order with no repeat until the full cycle ends, starting with the profile wallpaper. Interval options are 5, 10, 15, or 20 seconds (default 10), in Settings > System > Power Saving. The cycle position is saved across sessions.
- **Downloads In Rest Mode**: Steam download tracking and progress updates keep running in Rest Mode, so downloads finish while MYRAA rests.
- **Instant Notifications**: PS5 notifications now show at once with no 1-3 second delay, and a new toast replaces the old one immediately.
- **Previous Release (v1.1.10)**: Redesigned MYRAA Profile with game avatars and custom uploads, connected Game Wall and trophy totals, and Cinematic Effects.

## Features

- **PS5 Home Carousel, Game Hub & Media Shelf**
  - Smooth GPU-composited tile carousel with custom/curated 4K hero backgrounds, logos, activity cards, trophies & friends widgets, profile switcher, control center, and synthesized UI sound effects (`src/scripts/`).
  - Authentic PS5 Home / Game Hub widget grid (press Down on the carousel): Online Friends, Friend Activity, Media Gallery, live M.2/SSD storage free-space bar, Messages, New to PlayStation Plus, DualSense/Wireless controller status, trophy totals (Platinum/Gold/Silver/Bronze), Friends Who Play, and a Wishlist rail. The grid supports 2D D-pad/keyboard navigation and opens Settings → Storage or the PlayStation Store from the matching cards (`src/scripts/components/game-hub.js`).
  - Full keyboard (`A`/`D` or Left/Right Arrow, `W`/`S` or Up/Down Arrow, `Home`/`End`, `Enter`/`Esc`, `P` Control Center, `O` Options, `L` Library, `M` Mute) and controller (DualSense / Xbox via HTML5 Gamepad API) navigation, with normal console stick pacing (one card per push, then auto-repeat on hold).
  - Controller bridge for open media app windows, including the Discord desktop app: D-pad or left stick moves between items, Cross selects, right stick moves the pointer, L2 clicks, R2 double-clicks, Square goes back, Triangle plays or pauses, L1/R1 skips tracks, and Circle returns to MYRAA.
  - Built-in Media App Launcher (`YouTube`, `YouTube Music`, `Spotify`, `Netflix`, `Discord`, `Twitch`, `Apple TV`, `Crunchyroll`) launching in frameless app windows. Installed/uninstalled media app states persist across restarts and stay synced with Settings → Storage → Games and Apps.
- **Strict, Verified Multi-Store Discovery**
  - **Steam**: Syncs **only your Steam Favorites** using live Steam client CDP data plus local Steam `userdata` collections (`cloudstorage`, `localconfig.vdf`, `sharedconfig.vdf`), with live download progress, pause/resume controls, and real-time watcher updates.
  - **Xbox / Microsoft Store**: Verifies genuinely owned PC game entitlements from Windows Store `PersistentEntitlementsCache.json` enriched with Xbox App `AsyncCache.db` artwork/metadata (`electron/xbox-sync.cjs`), filtering out unowned Game Pass catalog suggestions, DLC/add-ons, trials, mobile/console-only SKUs, square/small non-wordmark `LOGO` icon marks, and `Minecraft Launcher`, and deduplicating local Xbox folders cleanly.
  - **Epic Games**: Detects the launcher independently of install order and reads both legacy `Data\Manifests\*.item` files and the modern `com.epicgames.eglv2` catalog/library caches, so owned titles sync even when no game is currently installed; owned-only titles are listed as installable.
  - **Ubisoft Connect, GOG Galaxy, EA App & Riot Games**: Discovers locally installed PC games across Windows drives using live registry/folder probes on every sync (no cached first-run detection).
- **Rest Mode & Auto Rest Mode (`electron/rest-mode.cjs`, `src/scripts/services/auto-rest-service.js`)**
  - Press **Rest Mode** or wait for the **Auto Rest Mode (No Input)** timer to enter Rest Mode. The timer is set in Settings → System → Power Saving (15, 20, 25, 30, 35 seconds, or Off; default 15 seconds) and pauses while MYRAA is unfocused, a game runs, or an overlay is open. Any pointer, keyboard, or controller input resets it.
  - The Rest screen shows the clock top-left, the profile wallpaper (with a small MYRAA mark) or the current game artwork, the game logo bottom-right, and a wake hint bottom-left. Any key, click, or controller input wakes MYRAA.
  - The Rest Mode artwork slideshow rotates all game backgrounds and game logos in a random order with no repeat until the full cycle ends. The interval is set in Settings → System → Power Saving (5, 10, 15, or 20 seconds; default 10 seconds). The cycle position is saved across sessions.
  - On enter, MYRAA switches Windows to the Power saver plan, lowers its process priority, mutes sound, and pauses UI polling, animations, update checks, and the Discord gateway. All changes are saved in `rest_mode_journal.json` and restored on wake, quit, or the next startup. Steam download tracking keeps running in Rest Mode.
- **Launch Readiness Guard (`electron/main.cjs`)**
  - Holds MYRAA cleanly until the launched game window or pre-game launcher dialog (including compact launcher windows such as *Marvel's Spider-Man Remastered* and *Ghost of Tsushima*) appears, transfers foreground focus, tracks multi-stage process handoffs, and restores MYRAA when the game closes.
  - Resume brings the running game window forward instead of navigating back to Home, and restoring MYRAA during gameplay rebuilds the composited background so the UI never stays black.
- **In-App Update Notifications & Release Notes (`electron/update-checker.cjs`)**
  - On startup, MYRAA checks the latest public GitHub Release and compares it with the installed version.
  - When a newer build exists, a PS5-style dialog appears after the boot/profile screens finish, showing the new version, release date, and the changes/improvements from the GitHub release body, with **View Release**, **Download Update**, **Remind Me Later**, and **Skip This Version** actions.
  - **Download Update** transfers the installer inside MYRAA with live progress, then **Install Update & Restart** opens a compact native **`MYRAA Setup`** progress window (`Installing, please wait...` with green progress bar), runs the NSIS upgrade cleanly with `--updated`, logs to `%TEMP%\MYRAA-Updates\update.log`, and relaunches MYRAA automatically.
  - **Remind Me Later** is session-only; **Skip This Version** is persisted so the same release does not prompt again. Settings → System → **System Software Update and Settings** performs a real forced check and shows the same notes, and **What's New in This Version** re-opens the installed version's release notes at any time.
  - Release notes are generated by `scripts/release-notes.mjs` from the matching `CHANGELOG.md` section, or from commits since the previous release when no changelog entry exists. The in-app **What's New** reader falls back to the `Unreleased`/newest changelog section only when the installed version is the newest one.
- **Game Boost & Anti-Stutter Engine (`electron/game-boost.cjs`)**
  - Suspends MYRAA UI background throttling, Chromium GPU animations, and gamepad polling while in-game (`setBackgroundThrottling`, `window:idle-state`).
  - Optionally switches Windows Power Plan (`High Performance` / `Ultimate Performance` or `Best Performance` overlay), unparks CPU cores (`CPMINCORES` / `CPMINCORES1`) and sets processor performance boost mode to `Aggressive` plus boost policy to `100` when the active plan and driver expose them, enables Windows Game Mode (`AllowAutoGameMode` / `AutoGameModeEnabled`), sets Windows High-Performance GPU preference per executable while preserving other DirectX per-app tokens, disables Windows Game DVR/background capture and fullscreen optimizations (`DISABLEDXMAXIMIZEDWINDOWEDMODE`) per game executable, disables EcoQoS power throttling (and raises I/O priority when elevated), applies foreground scheduler quantization (`Win32PrioritySeparation=26`) and disables power throttling (`PowerThrottlingOff=1`) when elevated, turns off Nagle-style TCP ack coalescing on active IPv4 adapters when elevated, purges the standby memory list while trimming only background helpers, applies the MMCSS `Games` task profile and removes network throttling when MYRAA is elevated, sets `ABOVE_NORMAL` CPU priority on game processes, suppresses Windows notification toasts, throttles background OS indexers, and closes user-configured background browsers/chat apps/unused launchers with exclusion controls. Hardware detection adapts the tuning for Intel hybrid P/E-core CPUs, AMD Ryzen (including X3D), and NVIDIA/AMD/Intel hybrid GPU laptops.
  - Automatically records applied state to `game_boost_journal.json` in Electron `userData` and restores every prior Windows power/registry/toast setting on game exit (and recovers leftover journal state on next startup).
  - **All of the above is now driven by the resolved hardware plan**: at launch MYRAA detects the running title's anti-cheat/engine hints, resolves the CPU/GPU/RAM/storage/display/battery-aware plan, and only applies actions that plan explicitly allows. On battery it skips power-plan/clock changes (while keeping the safe laptop cooling policy), anti-cheat titles lose aggressive scheduler/affinity actions, and opt-in tweaks stay off until enabled in Settings.
  - **Opt-in actions (Settings → System → Performance Boost & Hardware Optimization)** are journaled and restored too: HAGS (`HwSchMode=2`, reboot-gated), 1 ms timer resolution for the game session, P-core / 3D V-Cache CCD / CCD0 affinity (never for anti-cheat titles), HIGH process priority (blocked for anti-cheat titles), and a desktop-only NVIDIA power-limit raise. The same screen shows the automatic/blocked actions and audit findings for this exact PC.
- **Read-Only Hardware Audit & Capability Graph (`electron/hardware-profile.cjs`, `electron/perf-profiles.cjs`)**
  - Inventories the exact CPU topology (Intel P/E cores via `GetLogicalProcessorInformationEx`, AMD CCD/L3 groups and 3D V-Cache), GPU adapters/VRAM/driver, RAM rated vs configured speed and channels, storage media/bus type, display refresh, power plan, Game Mode, HAGS and VBS/HVCI.
  - Resolves a hardware-class-aware plan split into **safe** (automatic, reversible), **opt-in** (explicit consent, some need elevation/reboot), **blocked** (unsupported by the active plan/build or unsafe for the title) and **guidance** (vendor/driver/BIOS actions). It never changes system state and never guesses aggressively when hardware is unknown.
  - `electron/vendor-telemetry.cjs` adds a read-only diagnostic sample: Windows CPU performance/thermal/memory/disk counters, GPU engine counters, WHEA/bugcheck events, and NVIDIA NVML data via `nvidia-smi` (temperature, clocks, power draw, P-state). It never writes clocks, voltages, fan curves or driver profiles.
  - `electron/hardware-profile.cjs` also detects best-effort engine/API/anti-cheat hints for a game executable. Anti-cheat titles automatically lose HIGH-priority and CPU-affinity opt-ins.
  - Run `npm run audit:hardware` for a human report, `npm run audit:hardware -- --json` for machine-readable output, `--no-telemetry` to skip live sampling, or `--game="C:\path\Game.exe"` for per-title hints. The same data is available to the renderer through `getHardwareProfile()`, `getPerformancePlan()` and `getHardwareAudit()`, and the packaged shell supports `MYRAA.exe --hardware-audit`.

## Repository Structure

```text
.
├── .github/workflows/release.yml   # Auto-builds & uploads Windows .exe on pushes to main
├── .agents/rules/                  # Grounded project context rules
├── electron/
│   ├── main.cjs                    # Electron main process, store scanners, Launch Guard & IPC
│   ├── preload.cjs                 # Context-isolated renderer IPC bridge
│   ├── update-checker.cjs          # GitHub Release version check + release-note parser
│   ├── update-installer.cjs        # Native Windows "MYRAA Setup" progress dialog & upgrade runner
│   ├── game-boost.cjs              # Reversible Windows Game Boost & journal recovery
│   ├── win-utils.cjs               # Shared read-only PowerShell/registry/power query helpers
│   ├── hardware-profile.cjs        # Read-only CPU/GPU/RAM/storage inventory + capability graph
│   ├── vendor-telemetry.cjs        # Read-only CIM/NVIDIA/event-log telemetry sampling
│   ├── perf-profiles.cjs           # Hardware-class-aware safe/opt-in/blocked/guidance resolver
│   ├── steam-download-sync.cjs     # Paused/active Steam progress reconciliation
│   ├── rest-mode.cjs               # Rest Mode power plan/mute/priority control + journal restore
│   └── xbox-sync.cjs               # Store entitlement verification & Xbox record merge helpers
├── public/assets/                  # Bundled icons, game art, and media assets
├── public/fonts/                   # Bundled offline fonts (SST, Michroma display)
├── scripts/
│   ├── bump-version.mjs            # Auto-bumps patch version (1.0.1 -> 1.0.2...) across local & CI
│   ├── publish-github.mjs          # One-command build + git push + GitHub Release uploader
│   ├── release-notes.mjs           # Builds GitHub release notes from CHANGELOG/commits
│   ├── verify-agent-grounding.mjs  # Verifies required files, local imports, and static assets
│   ├── verify-hardware-profile.mjs # Synthetic CPU-topology / plan-resolver regression tests
│   ├── hardware-audit.mjs          # Read-only hardware audit + resolved plan CLI
│   └── verify-steam-download-snapshot.mjs
├── src/
│   ├── scripts/
│   │   ├── main.js                 # App initialization & Steam watcher wiring
│   │   ├── components/             # Carousel, input, launcher, overlays, settings, boot screen
│   │   ├── data/                   # Preloaded metadata, catalogs, media & PC app definitions
│   │   └── services/               # Artwork caching, store sync, Steam downloads, Auto Rest Mode and Rest Mode settings
│   └── styles/                     # PS5 CSS tokens, main layout, and components
├── index.html                      # Vite entry HTML shell
├── CHANGELOG.md                    # Versioned release notes shown in-app
├── package.json                    # Scripts & electron-builder NSIS configuration
└── vite.config.js                  # Vite dev server & local multi-store middleware
```

## Installation

### Installation Notes (Current Release: v1.1.11)

- **System requirements**: Windows 10 (64-bit, build 19041 or newer) or Windows 11 (64-bit), x64 processor, and about 500 MB of free disk space. Internet access is only needed for store sync and optional GitHub update checks.
- **Fresh install**: download `MYRAA-PS5-Setup-1.1.11.exe` (about 140 MB) from the [GitHub Releases page](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5) and run it. The NSIS installer is per-user (`%LOCALAPPDATA%\Programs\MYRAA`) and needs no administrator rights by default.
- **Updating from an older build**: close MYRAA, then run the new installer. Your game library, profiles, and settings in `%APPDATA%\MYRAA` are kept. You can also use **Download Update** inside MYRAA.
- **Portable build**: `MYRAA-Portable.zip` is the same build without an installer. Extract the whole ZIP and keep `MYRAA.exe` inside its folder.
- **First launch**: the new cinematic boot plays once, then the PS5-style profile screen opens. If setup is not complete, the first-time setup starts automatically.
- **Verify the download**: compare the file hash with `SHA256SUMS.txt` on the Releases page:
  ```powershell
  Get-FileHash .\MYRAA-PS5-Setup-1.1.11.exe -Algorithm SHA256
  ```
- **SmartScreen**: builds are unsigned unless signed with a trusted certificate, so Windows may show "Unknown publisher". Choose **More info → Run anyway** only after you check the hash against the official Releases page. During setup you can optionally trust the bundled public `MYRAA.cer` certificate (`CN=MYRAA Software`, thumbprint `51AFB60A7529C109809FC4E08C9117B606ACC8E7`) in `LocalMachine\TrustedPeople` (removed on uninstall). See `WINDOWS_INSTALLATION_GUIDE.md` for details.

### Option 1: Windows Installer (Quick Steps)
1. Download `MYRAA-PS5-Setup-1.1.11.exe` (or `MYRAA-Setup.exe`) from the [GitHub Releases page](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5).
2. Run the NSIS installer (`x64`) and follow the wizard.
3. Launch **MYRAA** from your Desktop or Start Menu shortcut.

### Option 2: Run or Build from Source
Requirements: Windows 10/11 (x64) and Node.js 20+.

```powershell
# 1. Install dependencies
npm install

# 2. Run Vite + Electron desktop app in development mode
npm run desktop

# 3. Verify imports, scripts & assets
npm run verify:agent

# 3a. Run IPC, certificate, and update-verification tests
npm test

# 3a. Read-only hardware audit + resolved performance plan (no changes applied)
npm run audit:hardware

# Audit JSON / skip live telemetry / inspect a specific game
node scripts/hardware-audit.mjs --json
node scripts/hardware-audit.mjs --no-telemetry
node scripts/hardware-audit.mjs --game="C:\Games\Example\Game.exe"

# 3b. Synthetic hardware/resolver/anti-cheat regression tests
npm run verify:hardware

# 4. Build Vite production bundle (dist/)
npm run build

# 5. Preview built Electron desktop app
npm run build:desktop

# 6. Build Windows installer, portable ZIP & MSIX (release/MYRAA-PS5-Setup-<version>.exe, MYRAA-Portable.zip, MYRAA-MSIX.msix)
npm run dist:all

# Installer + portable ZIP only (automatically signs locally if MYRAA cert is installed)
npm run dist:win

# Sign already-built release binaries & refresh SHA256SUMS.txt
npm run sign:win

# MSIX only
npm run dist:msix
```

## Automatic GitHub Sync & Releases

- **CI Automation (`.github/workflows/release.yml`)**: Every push to `main` touching app or build files automatically runs `scripts/bump-version.mjs --ci` (auto-incrementing the patch version `1.0.1` -> `1.0.2` -> `1.0.3`... unless the pushed commit already bumped it), runs `npm run verify:agent`, builds `MYRAA-PS5-Setup-<version>.exe`, `MYRAA-Portable.zip`, `MYRAA-MSIX.msix`, and `SHA256SUMS.txt` via `npm run dist:all` on `windows-latest`, and updates the [`ps5` GitHub Release](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5).
- **Local One-Command Publish (`npm run release:github`)**: Syncs with `origin/main`, auto-bumps the patch version (unless `--no-bump` or `--version <x.y.z>` is passed), runs verification checks, builds the fresh installer, portable ZIP, and MSIX via `npm run dist:all`, commits & pushes to `origin main`, and replaces the Windows assets on the `ps5` Release.

## Safety, Recovery & Disclaimers

- **Reversible System Changes**: Power plan, core parking (`CPMINCORES`), processor performance boost mode, Windows Game Mode, Game DVR/background capture, per-exe fullscreen-optimization flags, MMCSS/network-throttling registry values (only when writable), toast suppression, and closed background apps are tracked in `game_boost_journal.json` inside `%APPDATA%\MYRAA` and restored on game exit or next app startup (`recoverLeftoverBoostOnStartup`). Standby memory purging is not a persisted setting and needs no restore.
- **Read-Only Audit First**: `npm run audit:hardware` only reads WMI/CIM, the registry, `powercfg`, event logs, `nvidia-smi`, and the documented CPU topology API. It applies nothing, writes nothing, and never changes clocks, voltages, fan curves or driver profiles. Unknown hardware falls back to the safe baseline instead of an aggressive guess, and settings the active power plan or Windows build does not expose are reported as blocked rather than attempted.
- **Configurable Boost Toggles**: You can disable individual boost actions or add excluded apps in Settings (`ps5-settings-modal`), and always create a Windows Restore Point if testing system-level tuning on a primary workstation.
- **No Universal FPS Guarantee**: Stutter and frame-time improvements come from reducing MYRAA's own GPU/CPU footprint and stopping background app contention during gameplay; actual results vary by hardware, drivers, Windows settings, and the specific game.

---

- **Repository**: [satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters)
- **Latest Release**: [GitHub Releases (`ps5`)](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5)

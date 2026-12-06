# MYRAA — PS5-Inspired PC Game Launcher & Performance Optimizer

A PlayStation 5-inspired Windows desktop launcher built with **Electron 44**, **Vite 8**, and vanilla ES modules/CSS. MYRAA combines a console-style home carousel, game hub, media launcher, and audio/visual shell with multi-store game discovery and launch-time Windows optimization designed to reduce background contention and frame-time stutters.

> [!NOTE]
> MYRAA is an independent PC project inspired by the PlayStation 5 interface and is not affiliated with or endorsed by Sony Interactive Entertainment.

## What's New in v1.0.4

- **Two-Stage PS5 Startup & Multi-Profile System**:
  - **First-Time Console Setup**: Full-screen PS5-inspired initial setup (Welcome, Language, Country/Region, Display Mode configuration, Live Controller detection, Local Profile & Avatar creation, Basic Preferences, and Setup Complete) with safe resume if interrupted.
  - **Normal Startup & Account Selection**: Subsequent launches skip setup and present a full-screen horizontal PS5 profile switcher (`Add User`, saved local profiles with `Last Used` badge, and `Guest User`) followed by a smooth `WELCOME BACK` transition into the Home Screen.
  - **Startup & System Settings**: Added toggles for startup animation, startup sound, welcome animation, auto-select last profile, always show account selection, fullscreen startup, skip animations, and **Reset First-Time Setup** (preserves all games, profiles, and integrations).
  - **Dedicated Profile Avatars**: Separated user profile avatars (`public/assets/avatars/`) from game artwork so game covers never appear as profile pictures.
- **Controller & Settings Navigation Fixes**:
  - Fixed Control Center hijacking D-pad/stick input while Settings or overlays were open, added gamepad focus-ring visibility (`ps5-gamepad-active`), enabled header navigation to Search/Settings/Profile, added `NumpadEnter` activation, fixed `Delete` → `Left` navigation in Storage → Games and Apps, fixed `A`/`D` navigation in Profile Selection, and added Left/Right slider adjustment.
- **Logo & Tile Visual Polish**:
  - Normalized hero game logos to a uniform PS5 medium footprint (including trimmed *Forza Horizon 5* & balanced *Spider-Man* logos), enabled immediate eager logo loading on launch, and moved storefront badges exclusively to the info bar below game tiles.
- **Real-Time Windows Hardware & Media Sync**:
  - **Media Apps**: Automatically detects installed Windows media apps (`YouTube`, `YouTube Music`, `Spotify`, `Netflix`, `Discord`, `Twitch`) on startup and focus, with edge-to-edge tile cards, unclipped logos, and brand-matched hero backgrounds.
  - **Live Windows Wi-Fi & Bluetooth**: Real-time sync in Settings for in-range Ready-to-Connect Wi-Fi networks (`Windows.Devices.WiFi` + `netsh`) and live Windows Bluetooth Connected/Available devices (`DEVPKEY_Device_IsConnected`).

## Features

- **PS5 Home Carousel, Game Hub & Media Shelf**
  - Smooth GPU-composited tile carousel with custom/curated 4K hero backgrounds, logos, activity cards, trophies & friends widgets, profile switcher, control center, and synthesized UI sound effects (`src/scripts/`).
  - Full keyboard (`A`/`D` or Left/Right Arrow, `W`/`S` or Up/Down Arrow, `Home`/`End`, `Enter`/`Esc`, `P` Control Center, `O` Options, `L` Library, `M` Mute) and controller (DualSense / Xbox via HTML5 Gamepad API) navigation.
  - Built-in Media App Launcher (`YouTube`, `YouTube Music`, `Spotify`, `Netflix`, `Discord`, `Twitch`, `Apple TV`, `Crunchyroll`) launching in frameless app windows. Installed/uninstalled media app states persist across restarts and stay synced with Settings → Storage → Games and Apps.
- **Strict, Verified Multi-Store Discovery**
  - **Steam**: Syncs **only your Steam Favorites** using live Steam client CDP data plus local Steam `userdata` collections (`cloudstorage`, `localconfig.vdf`, `sharedconfig.vdf`), with live download progress, pause/resume controls, and real-time watcher updates.
  - **Xbox / Microsoft Store**: Verifies genuinely owned PC game entitlements from Windows Store `PersistentEntitlementsCache.json` enriched with Xbox App `AsyncCache.db` artwork/metadata (`electron/xbox-sync.cjs`), filtering out unowned Game Pass catalog suggestions, DLC/add-ons, trials, mobile/console-only SKUs, and `Minecraft Launcher`, and deduplicating local Xbox folders cleanly.
  - **Epic Games, Ubisoft Connect, GOG Galaxy, EA App & Riot Games**: Discovers locally installed PC games across Windows drives.
- **Launch Readiness Guard (`electron/main.cjs`)**
  - Holds MYRAA cleanly until the launched game window or pre-game launcher dialog (including compact launcher windows such as *Marvel's Spider-Man Remastered* and *Ghost of Tsushima*) appears, transfers foreground focus, tracks multi-stage process handoffs, and restores MYRAA when the game closes.
- **Game Boost & Anti-Stutter Engine (`electron/game-boost.cjs`)**
  - Suspends MYRAA UI background throttling, Chromium GPU animations, and gamepad polling while in-game (`setBackgroundThrottling`, `window:idle-state`).
  - Optionally switches Windows Power Plan (`High Performance` / `Ultimate Performance` or `Best Performance` overlay), unparks CPU cores (`CPMINCORES` / `CPMINCORES1`) and sets processor performance boost mode to `Aggressive` plus boost policy to `100` when the active plan and driver expose them, enables Windows Game Mode (`AllowAutoGameMode` / `AutoGameModeEnabled`), sets Windows High-Performance GPU preference per executable while preserving other DirectX per-app tokens, disables Windows Game DVR/background capture and fullscreen optimizations (`DISABLEDXMAXIMIZEDWINDOWEDMODE`) per game executable, disables EcoQoS power throttling (and raises I/O priority when elevated), applies foreground scheduler quantization (`Win32PrioritySeparation=26`) and disables power throttling (`PowerThrottlingOff=1`) when elevated, turns off Nagle-style TCP ack coalescing on active IPv4 adapters when elevated, purges the standby memory list while trimming only background helpers, applies the MMCSS `Games` task profile and removes network throttling when MYRAA is elevated, sets `ABOVE_NORMAL` CPU priority on game processes, suppresses Windows notification toasts, throttles background OS indexers, and closes user-configured background browsers/chat apps/unused launchers with exclusion controls. Hardware detection adapts the tuning for Intel hybrid P/E-core CPUs, AMD Ryzen (including X3D), and NVIDIA/AMD/Intel hybrid GPU laptops.
  - Automatically records applied state to `game_boost_journal.json` in Electron `userData` and restores every prior Windows power/registry/toast setting on game exit (and recovers leftover journal state on next startup).
- **Read-Only Hardware Audit & Capability Graph (`electron/hardware-profile.cjs`, `electron/perf-profiles.cjs`)**
  - Inventories the exact CPU topology (Intel P/E cores via `GetLogicalProcessorInformationEx`, AMD CCD/L3 groups and 3D V-Cache), GPU adapters/VRAM/driver, RAM rated vs configured speed and channels, storage media/bus type, display refresh, power plan, Game Mode, HAGS and VBS/HVCI.
  - Resolves a hardware-class-aware plan split into **safe** (automatic, reversible), **opt-in** (explicit consent, some need elevation/reboot) and **guidance** (vendor/driver/BIOS actions). It never changes system state and never guesses aggressively when hardware is unknown.
  - Run `npm run audit:hardware` for a human report or `npm run audit:hardware -- --json` for machine-readable output. The same report is available to the renderer through `getHardwareProfile()` / `getPerformancePlan()`.

## Repository Structure

```text
.
├── .github/workflows/release.yml   # Auto-builds & uploads Windows .exe on pushes to main
├── .agents/rules/                  # Grounded project context rules
├── electron/
│   ├── main.cjs                    # Electron main process, store scanners, Launch Guard & IPC
│   ├── preload.cjs                 # Context-isolated renderer IPC bridge
│   ├── game-boost.cjs              # Reversible Windows Game Boost & journal recovery
│   ├── hardware-profile.cjs        # Read-only CPU/GPU/RAM/storage inventory + capability graph
│   ├── perf-profiles.cjs           # Hardware-class-aware safe/opt-in/guidance plan resolver
│   ├── steam-download-sync.cjs     # Paused/active Steam progress reconciliation
│   └── xbox-sync.cjs               # Store entitlement verification & Xbox record merge helpers
├── public/assets/                  # Bundled icons, fonts, game art, and media assets
├── scripts/
│   ├── bump-version.mjs            # Auto-bumps patch version (1.0.1 -> 1.0.2...) across local & CI
│   ├── publish-github.mjs          # One-command build + git push + GitHub Release uploader
│   ├── verify-agent-grounding.mjs  # Verifies required files, local imports, and static assets
│   ├── verify-hardware-profile.mjs # Synthetic CPU-topology / plan-resolver regression tests
│   ├── hardware-audit.mjs          # Read-only hardware audit + resolved plan CLI
│   └── verify-steam-download-snapshot.mjs
├── src/
│   ├── scripts/
│   │   ├── main.js                 # App initialization & Steam watcher wiring
│   │   ├── components/             # Carousel, input, launcher, overlays, settings, boot screen
│   │   ├── data/                   # Preloaded metadata, catalogs, media & PC app definitions
│   │   └── services/               # Artwork caching, store sync, and Steam downloads
│   └── styles/                     # PS5 CSS tokens, main layout, and components
├── index.html                      # Vite entry HTML shell
├── package.json                    # Scripts & electron-builder NSIS configuration
└── vite.config.js                  # Vite dev server & local multi-store middleware
```

## Installation

### Option 1: Windows Installer (Recommended)
1. Download the latest `MYRAA-PS5-Setup-<version>.exe` from the [GitHub Releases page](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5).
2. Run the NSIS installer (`x64`). If Windows SmartScreen prompts because the installer is self-published without a paid EV code-signing certificate, verify you downloaded it directly from this repository's official Releases page before proceeding.
3. Launch **PlayStation 5** from your Desktop or Start Menu shortcut.

### Option 2: Run or Build from Source
Requirements: Windows 10/11 (x64) and Node.js 20+.

```powershell
# 1. Install dependencies
npm install

# 2. Run Vite + Electron desktop app in development mode
npm run desktop

# 3. Verify imports, scripts & assets
npm run verify:agent

# 3a. Read-only hardware audit + resolved performance plan (no changes applied)
npm run audit:hardware

# 3b. Synthetic hardware/resolver regression tests
npm run verify:hardware

# 4. Build Vite production bundle (dist/)
npm run build

# 5. Preview built Electron desktop app
npm run build:desktop

# 6. Build Windows installer, portable ZIP & MSIX (release/MYRAA-PS5-Setup-<version>.exe, MYRAA-Portable.zip, MYRAA-MSIX.msix)
npm run dist:all

# Installer + portable ZIP only
npm run dist:win

# MSIX only
npm run dist:msix
```

## Automatic GitHub Sync & Releases

- **CI Automation (`.github/workflows/release.yml`)**: Every push to `main` touching app or build files automatically runs `scripts/bump-version.mjs --ci` (auto-incrementing the patch version `1.0.1` -> `1.0.2` -> `1.0.3`... unless the pushed commit already bumped it), runs `npm run verify:agent`, builds `MYRAA-PS5-Setup-<version>.exe`, `MYRAA-Portable.zip`, `MYRAA-MSIX.msix`, and `SHA256SUMS.txt` via `npm run dist:all` on `windows-latest`, and updates the [`ps5` GitHub Release](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5).
- **Local One-Command Publish (`npm run release:github`)**: Syncs with `origin/main`, auto-bumps the patch version (unless `--no-bump` or `--version <x.y.z>` is passed), runs verification checks, builds the fresh installer, portable ZIP, and MSIX via `npm run dist:all`, commits & pushes to `origin main`, and replaces the Windows assets on the `ps5` Release.

## Safety, Recovery & Disclaimers

- **Reversible System Changes**: Power plan, core parking (`CPMINCORES`), processor performance boost mode, Windows Game Mode, Game DVR/background capture, per-exe fullscreen-optimization flags, MMCSS/network-throttling registry values (only when writable), toast suppression, and closed background apps are tracked in `game_boost_journal.json` inside `%APPDATA%\MYRAA` and restored on game exit or next app startup (`recoverLeftoverBoostOnStartup`). Standby memory purging is not a persisted setting and needs no restore.
- **Read-Only Audit First**: `npm run audit:hardware` only reads WMI/CIM, the registry, `powercfg`, and the documented CPU topology API. It applies nothing and writes nothing. Unknown hardware falls back to the safe baseline instead of an aggressive guess.
- **Configurable Boost Toggles**: You can disable individual boost actions or add excluded apps in Settings (`ps5-settings-modal`), and always create a Windows Restore Point if testing system-level tuning on a primary workstation.
- **No Universal FPS Guarantee**: Stutter and frame-time improvements come from reducing MYRAA's own GPU/CPU footprint and stopping background app contention during gameplay; actual results vary by hardware, drivers, Windows settings, and the specific game.

---

- **Repository**: [satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters)
- **Latest Release**: [GitHub Releases (`ps5`)](https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5)

# Changelog

All notable changes to MYRAA are documented here.

The release pipeline includes the section matching the version being built in the GitHub Release body. If no section exists for that version, it falls back to a summary of commits since the previous release, so the in-app update notification always has useful notes.

## [1.0.6] - 2026-12-09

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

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

## Current Release: v1.0.2 (Windows Distribution & Security Hardening)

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

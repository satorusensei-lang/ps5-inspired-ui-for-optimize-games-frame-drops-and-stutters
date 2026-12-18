# MYRAA Windows Installation, Verification & Security Guide

This guide explains how to install, verify, uninstall, and troubleshoot MYRAA safely on **Windows 10 (64-bit, 2004+ / build 19041+)** and **Windows 11 (64-bit)**.

> **Current release: v1.1.5 (December 18, 2026).** The latest installer is `MYRAA-PS5-Setup-1.1.5.exe` (about 140 MB), with `MYRAA-Portable.zip` (about 177 MB) and `SHA256SUMS.txt` on the same GitHub Release. Close any older MYRAA window before installing; your profiles, library, and settings in `%APPDATA%\MYRAA` are kept. This release makes all hero logos look the same visual size and makes updates from older versions reliable during and after an upload. It also includes the v1.1.4 switch and button redesign and the v1.1.3 artwork, download sync, and carousel fixes.

---

## 1. Which Download Should You Choose?

Download files **only** from the official GitHub Releases page:
`https://github.com/satorusensei-lang/ps5-inspired-ui-for-optimize-games-frame-drops-and-stutters/releases/tag/ps5`

| Package | Best For | Privileges Required | Notes |
| --- | --- | --- | --- |
| **`MYRAA-PS5-Setup-<version>.exe`** (or `MYRAA-Setup.exe`) | Most users (recommended) | Standard user (no admin UAC by default) | Wizard with install folder selection, optional Desktop/Start Menu shortcuts, and clean Windows uninstaller. |
| **`MYRAA-Portable.zip`** | Running without an installer | Standard user | Extract the entire ZIP folder and double-click `MYRAA.exe`. Do **not** move `MYRAA.exe` out of its folder without `resources/`, `.dll`, and `.pak` files. |
| **`MYRAA-MSIX.msix`** | Microsoft Store preparation / inspection | Signed via Store (see Section 5) | Unsigned developer Store artifact; Windows blocks sideloading unsigned `.msix` packages unless published & signed through Microsoft Store. |

---

## 2. Verify File Integrity (SHA-256 Checksum)

Before running any downloaded executable, verify its SHA-256 hash matches `SHA256SUMS.txt` on the same GitHub Release:

```powershell
# PowerShell (Windows 10 / 11)
Get-FileHash .\MYRAA-PS5-Setup-<version>.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Or using Command Prompt (`certutil`):

```cmd
certutil -hashfile MYRAA-PS5-Setup-<version>.exe SHA256
```

If the hash does not match `SHA256SUMS.txt`, delete the file and re-download it from GitHub Releases.

---

## 3. Installing & Uninstalling MYRAA

### Installing (`MYRAA-PS5-Setup-<version>.exe`)
1. Download `MYRAA-PS5-Setup-<version>.exe` and `SHA256SUMS.txt`, and verify the SHA-256 checksum above.
2. Double-click `MYRAA-PS5-Setup-<version>.exe`.
3. Choose your preferred install folder (default: `%LOCALAPPDATA%\Programs\MYRAA`, which requires no administrator privileges).
4. Complete the wizard and launch **MYRAA** from the Start Menu or Desktop shortcut.

### Installing (`MYRAA-Portable.zip`)
1. Right-click `MYRAA-Portable.zip` → **Extract All...** into a folder such as `C:\Games\MYRAA`.
2. Open the extracted folder and run `MYRAA.exe`.

### Uninstalling
- **If installed via `MYRAA-PS5-Setup-<version>.exe`**:
  1. Open **Windows Settings → Apps → Installed apps** (or **Control Panel → Programs and Features**).
  2. Select **MYRAA** and click **Uninstall**.
  3. Optional: If you also want to clear saved local library/artwork caches and settings, manually delete `%APPDATA%\MYRAA`. (Normal uninstall leaves `%APPDATA%\MYRAA` untouched so upgrades preserve your library and settings.)
- **If using `MYRAA-Portable.zip`**:
  - Close MYRAA and delete the extracted folder.

---

## 4. Digital Signature & Windows SmartScreen Notice (Honest Status)

> [!IMPORTANT]
> **Current Digital Signature Status:** The standalone installers (`MYRAA-PS5-Setup-<version>.exe`, `MYRAA.exe`) distributed directly via GitHub Releases are currently **unsigned** unless built with an externally trusted code-signing certificate or published via Microsoft Store.

Because the `.exe` is unsigned (or uses a brand-new signing identity with low download reputation), Windows may display **"Windows protected your PC"** (Microsoft Defender SmartScreen — *Unknown publisher*).

- **Why this happens**: Windows SmartScreen warns users about any executable that lacks an established reputation from a publicly trusted Certificate Authority (such as Azure Artifact Signing, DigiCert/Sectigo OV/EV, or SignPath Foundation). It does **not** automatically mean the file was tampered with, provided its SHA-256 hash matches `SHA256SUMS.txt` from the official GitHub Release.
- **How to proceed safely**:
  1. Never disable Windows Defender, SmartScreen, or your antivirus software.
  2. Confirm the file came directly from `satorusensei-lang` GitHub Releases and verify its SHA-256 hash against `SHA256SUMS.txt`.
  3. If you trust the verified release, click **More info** → **Run anyway** in SmartScreen (or wait until MYRAA is signed via SignPath Foundation / Microsoft Store).
- **Self-signing vs. Publicly Trusted Signing**:
  - A self-signed certificate is **not** trusted by other users' computers and does **not** remove SmartScreen warnings for friends. Never install self-signed root certificates on another user's PC.
  - Legitimate free/low-cost options to eliminate Unknown Publisher warnings for all users:
    1. **Microsoft Store (`MYRAA-MSIX.msix`)**: Microsoft signs approved packages with its Store certificate. Individual developer registration currently has no listed signup fee (government ID + selfie verification required; confirm regional requirements and any future fees at `storedeveloper.microsoft.com` before relying on this route).
    2. **SignPath Foundation** (`https://signpath.org`): Free HSM code signing for qualifying public open-source repositories built through verified CI/CD pipelines (certificate shows `SignPath Foundation`). Eligibility requires an existing public release history and review; it is not guaranteed.
    3. **Azure Artifact Signing** (formerly Trusted Signing): subscription-based cloud HSM signing (listed around $9.99/month at the time of writing, with country/region eligibility limits). Verify current pricing and identity requirements with Microsoft.

### Maintainer signing setup (optional)

- **PFX/OV certificate**: Store the certificate as the GitHub Actions secret `WIN_CSC_LINK` (base64-encoded PFX or a secure URL) and its password as `WIN_CSC_KEY_PASSWORD`. `electron-builder` reads these automatically. Never commit a `.pfx`, password, or private key to the repository.
- **Azure Artifact Signing**: Configure `build.win.azureSignOptions` in `package.json` with your `publisherName`, `endpoint`, `certificateProfileName`, and `codeSigningAccountName`; authenticate the CI job through Microsoft Entra ID / OIDC. No signing private key is stored in the repo.
- **Microsoft Store**: Do not self-sign the MSIX for Store ingestion; Microsoft signs approved packages during publishing.
- After signing, `Get-AuthenticodeSignature .\MYRAA-PS5-Setup-<version>.exe` should report `Valid`. Unsigned local builds report `NotSigned`, which is expected.

---

## 5. Reporting Potential Antivirus False Positives

If you scan a clean build from GitHub Releases and an antivirus vendor flags a heuristic detection (for example due to unsigned Electron executables or launcher process monitoring):

1. **Do NOT turn off Windows Defender or add blind folder exclusions.**
2. **Submit to Microsoft Security Intelligence (WDSI)**:
   - Visit https://www.microsoft.com/en-us/wdsi/filesubmission
   - Choose **Home user** or **Software developer**, select the product (**Microsoft Defender Antivirus**), attach `MYRAA-PS5-Setup-<version>.exe` (or the flagged file), select **Incorrectly detected as malware/malicious (false positive)**, and note the SHA-256 hash and open-source GitHub repository URL.
3. **Report to Other Antivirus Vendors / VirusTotal**:
   - Check the SHA-256 hash on https://www.virustotal.com to see if only 1–2 heuristic engines alert.
   - Submit false-positive reports directly through vendor portals (e.g. Malwarebytes, Bitdefender, Avast/AVG, ESET, Kaspersky) linking the VirusTotal analysis URL and GitHub Release URL.

---

## 6. Microsoft Store (MSIX) Preparation Notes

`MYRAA-MSIX.msix` is packaged using `electron-builder`'s `appx`/`makeappx.exe` pipeline with least-privilege `runFullTrust` capability and placeholder identity values (`CN=00000000-0000-0000-0000-000000000000`). See [`build/store/STORE_SUBMISSION.md`](./build/store/STORE_SUBMISSION.md) for the exact Partner Center submission steps before uploading to the Microsoft Store.

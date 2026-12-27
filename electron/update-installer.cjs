/* ==========================================================================
   MYRAA Native Setup Update Installer (main process, win32)
   - Displays a compact native Windows "MYRAA Setup" progress dialog
     ("Installing, please wait..." with icon + smooth green progress bar),
     matching standard Windows desktop app updaters (e.g. Antigravity / Inno).
   - Waits for MYRAA and any lingering child processes inside $installDir
     to exit cleanly before invoking the NSIS installer.
   - Invokes NSIS with exact upgrade flags (--updated, /currentuser|/allusers,
     /S, and unquoted trailing /D=<installDir>).
   - Verifies exit code + relaunch target, logs to update.log, relaunches
     MYRAA cleanly with --updated, and offers a manual fallback dialog if
     anything fails (never fails silently).
   ========================================================================== */

const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const UNINSTALL_KEY_REL = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

function escapePsSingle(value) {
  return String(value ?? '').replace(/'/g, "''");
}

function resolvePowerShellPath() {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  const candidate = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try {
    if (fs.existsSync(candidate)) return candidate;
  } catch (e) {}
  return 'powershell.exe';
}

function normalizeDirPath(dirPath) {
  const trimmed = String(dirPath || '').trim().replace(/[\\/]+$/, '');
  return trimmed || '';
}

function detectInstallScope(installDir, { execFileSyncFn = childProcess.execFileSync } = {}) {
  const normalized = normalizeDirPath(installDir).toLowerCase();
  if (process.platform === 'win32') {
    const checkHive = (hive) => {
      try {
        const out = execFileSyncFn(
          'reg.exe',
          ['query', `${hive}\\${UNINSTALL_KEY_REL}`, '/s', '/v', 'InstallLocation'],
          { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: 4000 }
        );
        const lines = String(out || '').split(/\r?\n/);
        for (const line of lines) {
          if (!/InstallLocation\s+REG_/i.test(line)) continue;
          const match = line.match(/InstallLocation\s+REG_[A-Z_]+\s+(.+)$/i);
          if (!match) continue;
          const val = normalizeDirPath(match[1]).toLowerCase();
          if (val && normalized && val === normalized) return true;
        }
      } catch (e) {}
      return false;
    };

    if (checkHive('HKCU')) return 'currentuser';
    if (checkHive('HKLM')) return 'allusers';
  }

  const pfCandidates = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.ProgramW6432
  ]
    .filter(Boolean)
    .map((p) => normalizeDirPath(p).toLowerCase());

  if (normalized && pfCandidates.some((pf) => normalized.startsWith(`${pf}\\`) || normalized === pf)) {
    return 'allusers';
  }

  return 'currentuser';
}

function buildNsisUpdateArgs({ installDir = '', installScope = 'currentuser' } = {}) {
  const scopeFlag = installScope === 'allusers' ? '/allusers' : '/currentuser';
  const args = ['--updated', scopeFlag, '/S'];
  const cleanDir = normalizeDirPath(installDir);
  if (cleanDir) {
    // Per NSIS specification, /D= must be the final parameter and unquoted,
    // even when the path contains spaces.
    args.push(`/D=${cleanDir}`);
  }
  return args;
}

function buildUpdateInstallerScript({
  installerPath,
  relaunchExe,
  installDir,
  installScope = 'currentuser',
  parentPid = process.pid,
  helperScriptPath,
  logPath,
  version = '',
  appName = 'MYRAA'
} = {}) {
  const cleanInstallDir = normalizeDirPath(installDir || (relaunchExe ? path.dirname(relaunchExe) : ''));
  const nsisArgs = buildNsisUpdateArgs({ installDir: cleanInstallDir, installScope }).join(' ');
  const safeAppName = String(appName || 'MYRAA').trim() || 'MYRAA';
  const safePid = Number.isInteger(Number(parentPid)) && Number(parentPid) > 0 ? Number(parentPid) : 0;

  return [
    '$ErrorActionPreference = "Continue"',
    `$appName = '${escapePsSingle(safeAppName)}'`,
    `$version = '${escapePsSingle(version)}'`,
    `$installer = '${escapePsSingle(installerPath)}'`,
    `$relaunch = '${escapePsSingle(relaunchExe)}'`,
    `$installDir = '${escapePsSingle(cleanInstallDir)}'`,
    `$nsisArgs = '${escapePsSingle(nsisArgs)}'`,
    `$helperScript = '${escapePsSingle(helperScriptPath)}'`,
    `$logPath = '${escapePsSingle(logPath)}'`,
    `$parentPid = ${safePid}`,
    '',
    'function Write-UpdateLog([string]$message) {',
    '  try {',
    '    if ((Test-Path -LiteralPath $logPath) -and ((Get-Item -LiteralPath $logPath).Length -gt 262144)) {',
    '      $tail = Get-Content -LiteralPath $logPath -Tail 200 -ErrorAction SilentlyContinue',
    '      Set-Content -LiteralPath $logPath -Value $tail -Encoding UTF8 -ErrorAction SilentlyContinue',
    '    }',
    '    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss.fff")',
    '    Add-Content -LiteralPath $logPath -Value "[$ts] $message" -Encoding UTF8 -ErrorAction SilentlyContinue',
    '  } catch {}',
    '}',
    '',
    'function Find-InstalledExe {',
    '  if ($relaunch -and (Test-Path -LiteralPath $relaunch)) { return $relaunch }',
    '  if ($installDir) {',
    '    $cand = Join-Path $installDir "$appName.exe"',
    '    if (Test-Path -LiteralPath $cand) { return $cand }',
    '  }',
    '  foreach ($root in @("HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*", "HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*")) {',
    '    try {',
    '      $entry = Get-ItemProperty $root -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match "^MYRAA\\b" -and $_.InstallLocation } | Select-Object -First 1',
    '      if ($entry) {',
    '        $cand = Join-Path $entry.InstallLocation "$appName.exe"',
    '        if (Test-Path -LiteralPath $cand) { return $cand }',
    '      }',
    '    } catch {}',
    '  }',
    '  return ""',
    '}',
    '',
    'function Get-DirProcesses {',
    '  if (-not $installDir) { return @() }',
    '  $prefix = ($installDir.TrimEnd("\\") + "\\").ToLowerInvariant()',
    '  $selfPid = $PID',
    '  $installerLower = if ($installer) { $installer.ToLowerInvariant() } else { "" }',
    '  try {',
    '    return @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {',
    '      $_.ProcessId -ne $selfPid -and $_.ExecutablePath -and',
    '      $_.ExecutablePath.ToLowerInvariant().StartsWith($prefix) -and',
    '      $_.ExecutablePath.ToLowerInvariant() -ne $installerLower',
    '    })',
    '  } catch {',
    '    return @()',
    '  }',
    '}',
    '',
    'function Show-UpdateFailure([string]$reason) {',
    '  Write-UpdateLog "FAILURE: $reason"',
    '  try {',
    '    $text = "$reason`r`n`r`nThe downloaded installer is saved at:`r`n$installer`r`n`r`nLog file:`r`n$logPath`r`n`r`nWould you like to run the installer manually?"',
    '    $choice = [System.Windows.Forms.MessageBox]::Show($text, "$appName Setup", [System.Windows.Forms.MessageBoxButtons]::YesNo, [System.Windows.Forms.MessageBoxIcon]::Error)',
    '    if ($choice -eq [System.Windows.Forms.DialogResult]::Yes -and (Test-Path -LiteralPath $installer)) {',
    '      Start-Process -FilePath $installer -ArgumentList "--updated" | Out-Null',
    '    }',
    '  } catch {}',
    '}',
    '',
    'function Start-AppClean([string]$exePath) {',
    '  try {',
    '    Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue',
    '    Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue',
    '    $workDir = Split-Path -Parent $exePath',
    '    Write-UpdateLog "Relaunching: $exePath --updated"',
    '    Start-Process -FilePath $exePath -ArgumentList "--updated" -WorkingDirectory $workDir | Out-Null',
    '  } catch {',
    '    Write-UpdateLog "Relaunch failed: $($_.Exception.Message)"',
    '  }',
    '}',
    '',
    'Write-UpdateLog "=== Starting $appName update (target=$version, parentPid=$parentPid) ==="',
    'Write-UpdateLog "Installer: $installer"',
    'Write-UpdateLog "InstallDir: $installDir"',
    'Write-UpdateLog "Args: $nsisArgs"',
    '',
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '',
    '$form = New-Object System.Windows.Forms.Form',
    '$form.Text = "$appName Setup"',
    '$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog',
    '$form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen',
    '$form.MaximizeBox = $false',
    '$form.MinimizeBox = $false',
    '$form.ControlBox = $false',
    '$form.TopMost = $true',
    '$form.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::Font',
    '$form.ClientSize = New-Object System.Drawing.Size(344, 102)',
    '$form.BackColor = [System.Drawing.SystemColors]::Control',
    '',
    '$appIcon = $null',
    'try {',
    '  $iconSource = if ($relaunch -and (Test-Path -LiteralPath $relaunch)) { $relaunch } elseif (Test-Path -LiteralPath $installer) { $installer } else { "" }',
    '  if ($iconSource) {',
    '    $appIcon = [System.Drawing.Icon]::ExtractAssociatedIcon($iconSource)',
    '    if ($appIcon) { $form.Icon = $appIcon }',
    '  }',
    '} catch {}',
    '',
    '$iconBox = New-Object System.Windows.Forms.PictureBox',
    '$iconBox.Location = New-Object System.Drawing.Point(18, 16)',
    '$iconBox.Size = New-Object System.Drawing.Size(34, 34)',
    '$iconBox.SizeMode = [System.Windows.Forms.PictureBoxSizeMode]::StretchImage',
    'if ($appIcon) { try { $iconBox.Image = $appIcon.ToBitmap() } catch {} }',
    '$form.Controls.Add($iconBox)',
    '',
    '$statusLabel = New-Object System.Windows.Forms.Label',
    '$statusLabel.Location = New-Object System.Drawing.Point(64, 24)',
    '$statusLabel.Size = New-Object System.Drawing.Size(262, 22)',
    '$statusLabel.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Regular)',
    '$statusLabel.Text = "Closing $appName..."',
    '$form.Controls.Add($statusLabel)',
    '',
    '$progressBar = New-Object System.Windows.Forms.ProgressBar',
    '$progressBar.Location = New-Object System.Drawing.Point(18, 64)',
    '$progressBar.Size = New-Object System.Drawing.Size(308, 18)',
    '$progressBar.Style = [System.Windows.Forms.ProgressBarStyle]::Continuous',
    '$progressBar.Minimum = 0',
    '$progressBar.Maximum = 100',
    '$progressBar.Value = 2',
    '$form.Controls.Add($progressBar)',
    '',
    '$script:phase = "waiting_exit"',
    '$script:phaseStartedAt = Get-Date',
    '$script:installProc = $null',
    '$script:finishStartedAt = $null',
    '$script:forceKilled = $false',
    '$script:launchTarget = ""',
    '$script:failureMessage = ""',
    '',
    '$timer = New-Object System.Windows.Forms.Timer',
    '$timer.Interval = 120',
    '',
    '$timer.Add_Tick({',
    '  try {',
    '    $elapsed = ((Get-Date) - $script:phaseStartedAt).TotalSeconds',
    '    switch ($script:phase) {',
    '      "waiting_exit" {',
    '        $parentRunning = $false',
    '        if ($parentPid -gt 0) {',
    '          $p = Get-Process -Id $parentPid -ErrorAction SilentlyContinue',
    '          if ($p) { $parentRunning = $true }',
    '        }',
    '        $dirProcs = Get-DirProcesses',
    '        if (-not $parentRunning -and $dirProcs.Count -eq 0) {',
    '          Write-UpdateLog "All $appName processes exited after $([math]::Round($elapsed, 2))s."',
    '          Start-Sleep -Milliseconds 350',
    '          if (-not (Test-Path -LiteralPath $installer)) {',
    '            $script:failureMessage = "The downloaded update installer could not be found."',
    '            $timer.Stop()',
    '            $form.Close()',
    '            return',
    '          }',
    '          $statusLabel.Text = "Installing, please wait..."',
    '          $progressBar.Value = 12',
    '          $psi = New-Object System.Diagnostics.ProcessStartInfo',
    '          $psi.FileName = $installer',
    '          $psi.Arguments = $nsisArgs',
    '          $psi.UseShellExecute = $false',
    '          $psi.CreateNoWindow = $true',
    '          $psi.WorkingDirectory = Split-Path -Parent $installer',
    '          Write-UpdateLog "Spawning installer: $($psi.FileName) $($psi.Arguments)"',
    '          $script:installProc = [System.Diagnostics.Process]::Start($psi)',
    '          if (-not $script:installProc) {',
    '            $script:failureMessage = "Failed to start the update installer."',
    '            $timer.Stop()',
    '            $form.Close()',
    '            return',
    '          }',
    '          $script:phase = "installing"',
    '          $script:phaseStartedAt = Get-Date',
    '          return',
    '        }',
    '        if ($elapsed -ge 8 -and -not $script:forceKilled) {',
    '          $script:forceKilled = $true',
    '          Write-UpdateLog "Force-stopping remaining processes in $installDir"',
    '          if ($parentRunning) { Stop-Process -Id $parentPid -Force -ErrorAction SilentlyContinue }',
    '          foreach ($dp in $dirProcs) {',
    '            Stop-Process -Id $dp.ProcessId -Force -ErrorAction SilentlyContinue',
    '          }',
    '        }',
    '        if ($elapsed -ge 20) {',
    '          $script:failureMessage = "Timed out waiting for $appName to close. Please close $appName and try again."',
    '          $timer.Stop()',
    '          $form.Close()',
    '          return',
    '        }',
    '        $pct = [math]::Min(10, [int](2 + ($elapsed / 8.0) * 8))',
    '        if ($pct -gt $progressBar.Value) { $progressBar.Value = $pct }',
    '      }',
    '      "installing" {',
    '        if ($script:installProc -and $script:installProc.HasExited) {',
    '          $code = $script:installProc.ExitCode',
    '          Write-UpdateLog "Installer exited with code $code after $([math]::Round($elapsed, 2))s."',
    '          if ($code -ne 0) {',
    '            $script:failureMessage = "The update could not be installed automatically (exit code $code)."',
    '            $timer.Stop()',
    '            $form.Close()',
    '            return',
    '          }',
    '          $statusLabel.Text = "Finishing up..."',
    '          $progressBar.Value = 96',
    '          $script:phase = "finishing"',
    '          $script:finishStartedAt = Get-Date',
    '          return',
    '        }',
    '        $targetPct = 12 + [int](82 * (1 - [math]::Exp(-$elapsed / 10.0)))',
    '        if ($targetPct -gt 94) { $targetPct = 94 }',
    '        if ($targetPct -gt $progressBar.Value) { $progressBar.Value = $targetPct }',
    '      }',
    '      "finishing" {',
    '        $finElapsed = ((Get-Date) - $script:finishStartedAt).TotalMilliseconds',
    '        if ($finElapsed -ge 250) {',
    '          $exe = Find-InstalledExe',
    '          if (-not $exe) {',
    '            $script:failureMessage = "The update finished, but $appName.exe could not be located to relaunch."',
    '            $timer.Stop()',
    '            $form.Close()',
    '            return',
    '          }',
    '          $script:launchTarget = $exe',
    '          $statusLabel.Text = "Launching $appName..."',
    '          $progressBar.Value = 100',
    '          $script:phase = "closing"',
    '          $script:finishStartedAt = Get-Date',
    '        }',
    '      }',
    '      "closing" {',
    '        if (((Get-Date) - $script:finishStartedAt).TotalMilliseconds -ge 320) {',
    '          $timer.Stop()',
    '          $form.Close()',
    '        }',
    '      }',
    '    }',
    '  } catch {',
    '    $script:failureMessage = "Unexpected update error: $($_.Exception.Message)"',
    '    $timer.Stop()',
    '    $form.Close()',
    '  }',
    '})',
    '',
    '$form.Add_Shown({',
    '  $form.Activate()',
    '  $timer.Start()',
    '})',
    '',
    'try {',
    '  [void]$form.ShowDialog()',
    '} finally {',
    '  try { $timer.Dispose() } catch {}',
    '  try { $form.Dispose() } catch {}',
    '  if ($appIcon) { try { $appIcon.Dispose() } catch {} }',
    '}',
    '',
    'if ($script:failureMessage) {',
    '  Show-UpdateFailure $script:failureMessage',
    '  exit 1',
    '}',
    '',
    'if ($script:launchTarget) {',
    '  Start-AppClean $script:launchTarget',
    '}',
    '',
    'try {',
    '  if (Test-Path -LiteralPath $installer) {',
    '    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue',
    '  }',
    '} catch {}',
    'try {',
    '  if (Test-Path -LiteralPath $helperScript) {',
    '    Remove-Item -LiteralPath $helperScript -Force -ErrorAction SilentlyContinue',
    '  }',
    '} catch {}',
    'Write-UpdateLog "=== Update complete ==="',
    'exit 0',
    ''
  ].join('\r\n');
}

function launchUpdateInstaller({
  installerPath,
  relaunchExe = process.execPath,
  installDir = path.dirname(relaunchExe || process.execPath),
  tempDir,
  parentPid = process.pid,
  version = '',
  appName = 'MYRAA',
  installScope = null
} = {}) {
  return new Promise((resolve, reject) => {
    try {
      const targetDir = path.resolve(tempDir || path.dirname(installerPath));
      fs.mkdirSync(targetDir, { recursive: true });
      const helperScriptPath = path.join(targetDir, 'apply-update.ps1');
      const logPath = path.join(targetDir, 'update.log');
      const resolvedScope = installScope || detectInstallScope(installDir);
      const script = buildUpdateInstallerScript({
        installerPath,
        relaunchExe,
        installDir,
        installScope: resolvedScope,
        parentPid,
        helperScriptPath,
        logPath,
        version,
        appName
      });

      // UTF-8 BOM guarantees Windows PowerShell 5.1 reads non-ASCII user paths safely.
      fs.writeFileSync(helperScriptPath, `\uFEFF${script}`, 'utf8');

      // IMPORTANT (Windows PowerShell 5.1 / libuv bug):
      // Passing `detached: true` sets Win32 DETACHED_PROCESS, which causes
      // Windows PowerShell 5.1 on Windows 11 to silently exit with code 0
      // BEFORE executing a single line of the `-File` script.
      // Instead, run a non-detached hidden trampoline that uses PowerShell's
      // Start-Process to launch the independent WinForms updater process cleanly,
      // and wait for the trampoline to confirm the child PID started.
      const psExe = resolvePowerShellPath();
      const quotedHelperForPs = `"${String(helperScriptPath).replace(/"/g, '`"')}"`;
      const argListPs = [
        "'-NoProfile'",
        "'-ExecutionPolicy'",
        "'Bypass'",
        "'-STA'",
        "'-WindowStyle'",
        "'Hidden'",
        "'-File'",
        `'${escapePsSingle(quotedHelperForPs)}'`
      ].join(',');
      const launcherCmd = [
        "$ErrorActionPreference = 'Stop'",
        `$p = Start-Process -FilePath '${escapePsSingle(psExe)}' -ArgumentList @(${argListPs}) -WindowStyle Hidden -PassThru`,
        'if (-not $p) { throw "Failed to spawn updater process." }',
        'Write-Output $p.Id'
      ].join('; ');

      const trampoline = childProcess.spawn(
        psExe,
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', launcherCmd],
        {
          detached: false,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true
        }
      );

      let stdout = '';
      let stderr = '';
      trampoline.stdout?.on('data', (chunk) => { stdout += String(chunk); });
      trampoline.stderr?.on('data', (chunk) => { stderr += String(chunk); });

      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      trampoline.once('error', fail);
      trampoline.once('close', (code) => {
        if (settled) return;
        const childPid = Number(String(stdout || '').trim().split(/\r?\n/).pop() || 0);
        if (code !== 0 || !Number.isInteger(childPid) || childPid <= 0) {
          const detail = stderr.trim() || `Updater launcher exited with code ${code}.`;
          fail(new Error(detail));
          return;
        }
        settled = true;
        resolve({
          helperScriptPath,
          logPath,
          installScope: resolvedScope,
          pid: childPid
        });
      });
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = {
  buildNsisUpdateArgs,
  buildUpdateInstallerScript,
  detectInstallScope,
  escapePsSingle,
  launchUpdateInstaller,
  normalizeDirPath,
  resolvePowerShellPath
};

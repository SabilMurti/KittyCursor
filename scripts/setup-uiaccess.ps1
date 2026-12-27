<#
.SYNOPSIS
  Opt-in setup/uninstall helper for self-signed uiAccess="true" installation on Windows 10/11.
.DESCRIPTION
  Windows strictly requires three things for uiAccess="true" binaries:
    1. Embedded manifest with level="asInvoker" uiAccess="true".
    2. Trusted Authenticode signature (cert in LocalMachine\Root AND LocalMachine\TrustedPublisher).
    3. Installed inside a secure directory (C:\Program Files\KittyCursor\).

  Important Windows 11 note:
    Even with uiAccess="true", standard Win32 HWND_TOPMOST overlays sit above elevated desktop
    apps (Task Manager, Admin terminals), while Windows Immersive Shell surfaces (Alt+Tab, Win+V)
    still use protected bands unless created inside ZBID_UIACCESS. KittyCursor's automatic
    cursor restore remains enabled as a seamless safeguard.

.EXAMPLE
  # Run from an elevated (Administrator) PowerShell:
  .\scripts\setup-uiaccess.ps1 -Install
  .\scripts\setup-uiaccess.ps1 -Uninstall
  .\scripts\setup-uiaccess.ps1 -DryRun
#>
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$DryRun,
  [switch]$LaunchAfter,
  [string]$SourceExe = '',
  [string]$Manifest = ''
)

$ErrorActionPreference = 'Stop'

$CertSubject = 'CN=KittyCursor Local UIAccess'
$InstallDir  = Join-Path $env:ProgramFiles 'KittyCursor'
$TargetExe   = Join-Path $InstallDir 'kitty-cursor.exe'
$ShortcutPath = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\KittyCursor (UIAccess).lnk'

$RepoRoot    = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { '' }
if (-not $SourceExe -and $RepoRoot) { $SourceExe = Join-Path $RepoRoot 'src-tauri\target\release\kitty-cursor.exe' }
if (-not $Manifest -and $RepoRoot)  { $Manifest  = Join-Path $RepoRoot 'src-tauri\app-uiaccess.manifest' }

function Find-SdkTool([string]$Name) {
  $found = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Recurse -Filter $Name -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -like '*\x64\*' } |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
  if (-not $found) {
    throw "Windows SDK tool '$Name' not found. Install Windows 10/11 SDK."
  }
  return $found
}

function Assert-Admin {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script from an Administrator PowerShell window.'
  }
}

if ($DryRun) {
  $mt = Find-SdkTool 'mt.exe'
  $signtool = Find-SdkTool 'signtool.exe'
  Write-Host "Source exe : $SourceExe (exists: $(Test-Path $SourceExe))"
  Write-Host "Manifest   : $Manifest (exists: $(Test-Path $Manifest))"
  Write-Host "mt.exe     : $mt"
  Write-Host "signtool   : $signtool"
  Write-Host "Install dir: $InstallDir"
  Write-Host "Cert subj  : $CertSubject"
  exit 0
}

if ($Uninstall) {
  Assert-Admin
  Get-Process -Name 'kitty-cursor' -ErrorAction SilentlyContinue | Stop-Process -Force
  if (Test-Path $ShortcutPath) { Remove-Item $ShortcutPath -Force }
  if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
  foreach ($store in @('Cert:\LocalMachine\My', 'Cert:\LocalMachine\Root', 'Cert:\LocalMachine\TrustedPublisher')) {
    Get-ChildItem $store | Where-Object { $_.Subject -eq $CertSubject } | Remove-Item -Force
  }
  Write-Host 'Uninstalled KittyCursor UIAccess build and removed local certificate.'
  exit 0
}

if (-not $Install) {
  Write-Host 'Specify -Install, -Uninstall, or -DryRun.'
  exit 1
}

Assert-Admin
if (-not (Test-Path $SourceExe)) { throw "Build release exe first: $SourceExe" }
if (-not (Test-Path $Manifest))  { throw "Missing manifest: $Manifest" }

$mt = Find-SdkTool 'mt.exe'
$signtool = Find-SdkTool 'signtool.exe'

# 1. Stop running instance cleanly and restore default OS cursor
$running = Get-Process -Name 'kitty-cursor' -ErrorAction SilentlyContinue
if ($running) {
  $running | Stop-Process -Force
  Start-Sleep -Milliseconds 350
}

# 2. Reuse or create self-signed local code-signing cert (NO hardcoded passwords)
$cert = Get-ChildItem 'Cert:\LocalMachine\My' | Where-Object { $_.Subject -eq $CertSubject -and $_.HasPrivateKey } | Select-Object -First 1
if (-not $cert) {
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $CertSubject `
    -CertStoreLocation 'Cert:\LocalMachine\My' `
    -NotAfter (Get-Date).AddYears(3)
}

$tmpDir = Join-Path $env:TEMP ('kittycursor-uiaccess-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
try {
  $cerPath = Join-Path $tmpDir 'kittycursor-uiaccess.cer'
  Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null

  # Trust cert in LocalMachine\Root & LocalMachine\TrustedPublisher
  foreach ($storePath in @('Cert:\LocalMachine\Root', 'Cert:\LocalMachine\TrustedPublisher')) {
    $exists = Get-ChildItem $storePath | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }
    if (-not $exists) {
      Import-Certificate -FilePath $cerPath -CertStoreLocation $storePath | Out-Null
    }
  }

  # 3. Copy exe to temp, embed uiAccess="true" manifest, and sign SHA-256
  $stagedExe = Join-Path $tmpDir 'kitty-cursor.exe'
  Copy-Item $SourceExe $stagedExe -Force

  & $mt -nologo -manifest $Manifest "-outputresource:$stagedExe;#1"
  if ($LASTEXITCODE -ne 0) { throw "mt.exe failed with exit $LASTEXITCODE" }

  & $signtool sign /fd SHA256 /s My /sm /sha1 $cert.Thumbprint $stagedExe
  if ($LASTEXITCODE -ne 0) { throw "signtool.exe failed with exit $LASTEXITCODE" }

  # 4. Install into C:\Program Files\KittyCursor\ & create Start Menu shortcut
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  Copy-Item $stagedExe $TargetExe -Force

  $wsh = New-Object -ComObject WScript.Shell
  $sc = $wsh.CreateShortcut($ShortcutPath)
  $sc.TargetPath = $TargetExe
  $sc.WorkingDirectory = $InstallDir
  $sc.Description = 'KittyCursor (UIAccess local signed)'
  $sc.Save()

  Write-Host "Installed signed UIAccess build to: $TargetExe"
  Write-Host "Start Menu shortcut created at    : $ShortcutPath"
  Write-Host "Cert thumbprint                   : $($cert.Thumbprint)"
  if ($LaunchAfter) {
    $proc = Start-Process -FilePath $TargetExe -WorkingDirectory $InstallDir -PassThru
    Start-Sleep -Seconds 3
    if ($proc.HasExited) {
      Write-Host "ERROR: KittyCursor (UIAccess) exited immediately (exit code $($proc.ExitCode))." -ForegroundColor Red
      $logFile = Join-Path $env:APPDATA 'KittyCursor\last-error.log'
      if (Test-Path $logFile) {
        Write-Host "--- last-error.log ---" -ForegroundColor Yellow
        Get-Content $logFile
      }
      Read-Host 'Press Enter to close'
      exit 1
    }
    Write-Host "SUCCESS: KittyCursor (UIAccess) is running (PID $($proc.Id))." -ForegroundColor Green
  }
}
finally {
  if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
}

<#
.SYNOPSIS
  Installs/uninstalls the tiny pure-Win32 UIAccess overlay helper (kitty-overlay-uiaccess.exe)
  into C:\Program Files\KittyCursor\ with a self-signed local Authenticode certificate.
.DESCRIPTION
  Only the tiny pure-Win32 helper (ZERO WebView2, ZERO Tauri) receives uiAccess="true".
  The main kitty-cursor.exe stays in %LOCALAPPDATA%\KittyCursor with full Chromium sandboxing ON.
#>
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$DryRun,
  [string]$SourceExe = '',
  [string]$Manifest = ''
)

$ErrorActionPreference = 'Stop'

$CertSubject  = 'CN=KittyCursor Local UIAccess'
$InstallDir   = Join-Path $env:ProgramFiles 'KittyCursor'
$TargetHelper = Join-Path $InstallDir 'kitty-overlay-uiaccess.exe'
$LegacyExe    = Join-Path $InstallDir 'kitty-cursor.exe'
$LegacyLnk    = Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs\KittyCursor (UIAccess).lnk'

$RepoRoot     = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { '' }
if (-not $SourceExe -and $RepoRoot) { $SourceExe = Join-Path $RepoRoot 'src-tauri\uiaccess-helper\target\release\kitty-overlay-uiaccess.exe' }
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
  Write-Host "Source helper: $SourceExe (exists: $(Test-Path $SourceExe))"
  Write-Host "Manifest     : $Manifest (exists: $(Test-Path $Manifest))"
  Write-Host "mt.exe       : $mt"
  Write-Host "signtool     : $signtool"
  Write-Host "Install dir  : $InstallDir"
  Write-Host "Target helper: $TargetHelper"
  exit 0
}

if ($Uninstall) {
  Assert-Admin
  Get-Process -Name 'kitty-overlay-uiaccess' -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Milliseconds 200
  if (Test-Path $LegacyLnk) { Remove-Item $LegacyLnk -Force -ErrorAction SilentlyContinue }
  if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force -ErrorAction SilentlyContinue }
  foreach ($store in @('Cert:\LocalMachine\My', 'Cert:\LocalMachine\Root', 'Cert:\LocalMachine\TrustedPublisher')) {
    Get-ChildItem $store | Where-Object { $_.Subject -eq $CertSubject } | Remove-Item -Force -ErrorAction SilentlyContinue
  }
  Write-Host 'Uninstalled KittyCursor UIAccess helper and removed local certificate.'
  exit 0
}

if (-not $Install) {
  Write-Host 'Specify -Install, -Uninstall, or -DryRun.'
  exit 1
}

Assert-Admin
if (-not (Test-Path $SourceExe)) { throw "Helper binary not found: $SourceExe" }
if (-not (Test-Path $Manifest))  { throw "Missing manifest: $Manifest" }

$mt = Find-SdkTool 'mt.exe'
$signtool = Find-SdkTool 'signtool.exe'

# 1. Stop any old helper instance and remove legacy v2.0/v2.1 UIAccess main exe if present
Get-Process -Name 'kitty-overlay-uiaccess' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 200
if (Test-Path $LegacyLnk) { Remove-Item $LegacyLnk -Force -ErrorAction SilentlyContinue }
if (Test-Path $LegacyExe) { Remove-Item $LegacyExe -Force -ErrorAction SilentlyContinue }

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

  foreach ($storePath in @('Cert:\LocalMachine\Root', 'Cert:\LocalMachine\TrustedPublisher')) {
    $exists = Get-ChildItem $storePath | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }
    if (-not $exists) {
      Import-Certificate -FilePath $cerPath -CertStoreLocation $storePath | Out-Null
    }
  }

  # 3. Embed uiAccess="true" manifest into the tiny pure-Win32 helper and sign SHA-256
  $stagedHelper = Join-Path $tmpDir 'kitty-overlay-uiaccess.exe'
  Copy-Item $SourceExe $stagedHelper -Force

  & $mt -nologo -manifest $Manifest "-outputresource:$stagedHelper;#1"
  if ($LASTEXITCODE -ne 0) { throw "mt.exe failed with exit $LASTEXITCODE" }

  & $signtool sign /fd SHA256 /s My /sm /sha1 $cert.Thumbprint $stagedHelper
  if ($LASTEXITCODE -ne 0) { throw "signtool.exe failed with exit $LASTEXITCODE" }

  # 4. Install into C:\Program Files\KittyCursor\kitty-overlay-uiaccess.exe
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  Copy-Item $stagedHelper $TargetHelper -Force

  Write-Host "Installed signed UIAccess helper: $TargetHelper" -ForegroundColor Green
  Write-Host "Cert thumbprint                 : $($cert.Thumbprint)"
  Write-Host "Return to KittyCursor Settings — it will launch automatically!" -ForegroundColor Cyan
  Start-Sleep -Seconds 2
}
finally {
  if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
}

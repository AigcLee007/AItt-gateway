$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$codex = $env:AW_APP -eq 'codex'
if ($codex) {
  $name = 'OpenAI.Codex'
  $family = 'OpenAI.Codex_2p2nqsd0c76g0'
  $appId = 'App'
  $publisher = 'CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B'
} elseif ($env:AW_APP -eq 'claude-desktop') {
  $name = 'Claude'
  $family = 'Claude_pzs8sxrjxfjjc'
  $appId = 'Claude'
  $publisher = 'CN="Anthropic, PBC", O="Anthropic, PBC", L=San Francisco, S=California, C=US, SERIALNUMBER=4860621, OID.2.5.4.15=Private Organization, OID.1.3.6.1.4.1.311.60.2.1.2=Delaware, OID.1.3.6.1.4.1.311.60.2.1.3=US'
} else { throw 'client' }

function Get-DesktopPackage {
  Get-AppxPackage -Name $name | Where-Object { $_.PackageFamilyName -eq $family } | Select-Object -First 1
}
function Get-DesktopProcess {
  Get-Process -Name $processName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe -and $_.SessionId -eq $session }
}
function Write-Result($message) {
  @{version=$pkg.Version; running=[bool](Get-DesktopProcess); message=$message} | ConvertTo-Json -Compress
}
$session = (Get-Process -Id $PID).SessionId
$pkg = Get-DesktopPackage
$processName = if ($codex) { 'ChatGPT' } else { 'Claude' }
if ($pkg) {
  $entry = (Get-AppxPackageManifest $pkg).Package.Applications.Application | Where-Object Id -eq $appId
  if (!$entry.Executable) { throw 'entry' }
  $exe = Join-Path $pkg.InstallLocation $entry.Executable
  $processName = [IO.Path]::GetFileNameWithoutExtension($exe)
}
if ($env:AW_ACTION -eq 'status') { Write-Result ''; exit 0 }
if ($env:AW_ACTION -in 'install','verify') {
  $file = $env:AW_FILE
  if ((Get-AuthenticodeSignature -LiteralPath $file).Status -ne 'Valid') { throw 'signature' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead($file)
  try {
    $xml = [xml]::new()
    $xml.XmlResolver = $null
    $xml.Load($zip.GetEntry('AppxManifest.xml').Open())
    $id = $xml.Package.Identity
    if ($id.Name -cne $name -or $id.Publisher -cne $publisher -or $id.ProcessorArchitecture -ne $env:AW_ARCH) { throw 'identity' }
    $version = [version]$id.Version
  } finally { $zip.Dispose() }
  if ($env:AW_ACTION -eq 'verify') { Write-Result "verified $version"; exit 0 }
  if ($pkg -and [version]$pkg.Version -ge $version) { Write-Result 'current'; exit 0 }
  if ($pkg -and (Get-DesktopProcess)) { throw 'running' }
  Add-AppxPackage -Path $file
  $pkg = Get-DesktopPackage
  if (!$pkg -or [version]$pkg.Version -lt $version) { throw 'install' }
  Write-Result 'installed'
  exit 0
}
if (!$pkg) { throw 'missing' }
if ($env:AW_ACTION -eq 'close') {
  foreach ($p in (Get-DesktopProcess)) {
    if ($p.MainWindowHandle -ne 0) { [void]$p.CloseMainWindow() }
  }
  for ($i=0; $i -lt 40 -and (Get-DesktopProcess); $i++) { Start-Sleep -Milliseconds 250 }
  if (Get-DesktopProcess) { throw 'running' }
} elseif ($env:AW_ACTION -eq 'launch') {
  Start-Process -FilePath "$env:SystemRoot\explorer.exe" -ArgumentList "shell:AppsFolder\$family!$appId"
  for ($i=0; $i -lt 60 -and !(Get-DesktopProcess); $i++) { Start-Sleep -Milliseconds 250 }
  Start-Sleep -Milliseconds 700
  if (!(Get-DesktopProcess)) { throw 'launch' }
} else { throw 'action' }
Write-Result ''

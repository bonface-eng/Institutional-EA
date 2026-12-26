param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]*$')]
  [string]$Tag,

  [string]$InstallerPath = "C:\Users\Gackstone_Baraka\Downloads\BM Institutional EA\Setup.exe"
)

$ErrorActionPreference = "Stop"
$Repository = "bonface-eng/Institutional-EA"
$AssetName = "Institutional-EA-Setup.exe"

if (-not (Test-Path -LiteralPath $InstallerPath -PathType Leaf)) {
  throw "Installer not found: $InstallerPath"
}
$signature = Get-AuthenticodeSignature -FilePath $InstallerPath
if ($signature.Status -ne [System.Management.Automation.SignatureStatus]::Valid -or -not $signature.SignerCertificate) {
  throw "Refusing to publish an unsigned or invalidly signed installer. Authenticode status: $($signature.Status)"
}
gh auth status --hostname github.com
if ($LASTEXITCODE -ne 0) { throw "GitHub CLI is not authenticated. Run 'gh auth login' and retry." }

$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("iea-release-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tempDir | Out-Null
try {
  $assetPath = Join-Path $tempDir $AssetName
  $checksumPath = Join-Path $tempDir "SHA256SUMS.txt"
  Copy-Item -LiteralPath $InstallerPath -Destination $assetPath
  $hash = (Get-FileHash -LiteralPath $assetPath -Algorithm SHA256).Hash.ToLowerInvariant()
  Set-Content -LiteralPath $checksumPath -Value "$hash  $AssetName" -Encoding ascii
  $notesPath = Join-Path $tempDir "release-notes.md"
  @"
Institutional EA Windows desktop installer.

- Publisher: $($signature.SignerCertificate.Subject)
- Signature status: $($signature.Status)
- SHA-256: $hash
- Architecture: Windows x64

Local execution requires the Windows PC and MetaTrader 5 terminal to remain running and connected. The web dashboard is separate; this installer does not provision cloud trading infrastructure.

Trading involves risk. Start with a practice account. No profits are guaranteed.
"@ | Set-Content -LiteralPath $notesPath -Encoding utf8
  gh release create $Tag "$assetPath#$AssetName" "$checksumPath#SHA256SUMS.txt" --repo $Repository --title "Institutional EA Windows $Tag" --notes-file $notesPath
  if ($LASTEXITCODE -ne 0) { throw "GitHub release creation failed." }
}
finally {
  Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}

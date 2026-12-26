# Institutional EA Windows desktop release

## Candidate installer

- Asset name: `Institutional-EA-Setup.exe`
- Candidate size: 190,659,072 bytes (181.83 MiB)
- Candidate SHA-256: `42b48da5cf8c0c689bdc8d2f98770df19c9355a9657d4c97e1b2eb6cfeef4f38`
- PE format: Windows PE32+, x86-64
- Authenticode: **not present** in the supplied candidate.

## Publication gate

Do not publish this candidate as the production installer. The supplied executable has no embedded Authenticode signature. Obtain a freshly built installer signed with the organization's trusted code-signing certificate, verify `Get-AuthenticodeSignature` returns `Valid`, then calculate a new SHA-256 checksum and publish that signed file. The checksum above identifies only the currently supplied unsigned candidate and must not be reused for a replacement build.

## Release contents

Publish the signed installer as `Institutional-EA-Setup.exe` and attach a matching `SHA256SUMS.txt`. Release notes should identify the exact app version, signing publisher, supported Windows architecture, required MetaTrader 5 installation, and any prerequisite runtime dependencies.

## Local and cloud operating model

The Windows companion supervises local engine and bridge processes and discovers MetaTrader 5 terminal installations on the Windows host. It therefore requires the host PC and local MT5 terminal to remain running for local execution. The web dashboard and cloud authentication/synchronization are separate services. Installing this desktop package does not provision a cloud trading runtime.

## Publish from the release operator's Windows workstation

After obtaining the signed installer, use the checked-in PowerShell helper:

```powershell
./scripts/publish-windows-release.ps1 -Tag <approved-version-tag> -InstallerPath "C:\path\to\signed\Institutional-EA-Setup.exe"
```

The helper refuses to publish unless Windows reports a valid Authenticode signature. It requires GitHub CLI (`gh`) to be installed and authenticated for `bonface-eng/Institutional-EA`. Never commit the installer, signing certificate, private key, or credentials to the repository.

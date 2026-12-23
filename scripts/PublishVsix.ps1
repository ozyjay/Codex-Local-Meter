param(
    [ValidateSet('none', 'patch', 'minor', 'major')]
    [string]$VersionBump = 'none',

    [switch]$Help
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Show-Usage {
    Write-Host 'Usage: pwsh -NoProfile -ExecutionPolicy Bypass -File ./scripts/PublishVsix.ps1 [-VersionBump none|patch|minor|major]'
    Write-Host ''
    Write-Host 'Builds a release VSIX using the existing packaging flow, publishes the newest'
    Write-Host 'generated package to the VS Code Marketplace, then verifies the Marketplace item.'
    Write-Host ''
    Write-Host 'VSCE authenticates with Microsoft Entra ID. For local publishing, run'
    Write-Host '`az login --allow-no-subscriptions` with an account that can publish for CrunchyCodes.'
}

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$FilePath,

        [Parameter(Mandatory = $true)]
        [string[]]$Arguments
    )

    & $FilePath @Arguments
    $exitCode = if (Test-Path variable:global:LASTEXITCODE) {
        $global:LASTEXITCODE
    } else {
        0
    }

    if ($exitCode -ne 0) {
        throw "Command failed with exit code $exitCode`: $FilePath $($Arguments -join ' ')"
    }
}

if ($Help) {
    Show-Usage
    exit 0
}

$scriptDir = Split-Path -Parent $PSCommandPath
$repoRoot = Resolve-Path (Join-Path $scriptDir '..')

Push-Location $repoRoot
try {
    $packageJson = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    $publisher = [string]$packageJson.publisher
    $packageName = [string]$packageJson.name
    $itemName = "$publisher.$packageName"

    Write-Host 'Codex Local Meter Marketplace publish'
    Write-Host "Repository: $repoRoot"
    Write-Host "Marketplace item: $itemName"
    Write-Host "Version bump: $VersionBump"
    Write-Host ''

    if ($VersionBump -eq 'none') {
        Invoke-CheckedCommand npm @('run', 'package:vsix')
    } else {
        Invoke-CheckedCommand npm @('run', "package:$VersionBump")
    }

    $packagePath = Get-ChildItem -LiteralPath $repoRoot -Filter '*.vsix' -File |
        Sort-Object LastWriteTimeUtc -Descending |
        Select-Object -First 1

    if ($null -eq $packagePath) {
        throw 'Packaging completed but no .vsix file was found.'
    }

    Write-Host ''
    Write-Host "Publishing: $($packagePath.FullName)"
    # VSCE checks VSCE_PAT before the Entra ID flag, so omit it for the publish command.
    $previousVscePat = $env:VSCE_PAT
    try {
        $env:VSCE_PAT = $null
        Invoke-CheckedCommand npx @('vsce', 'publish', '--azure-credential', '--packagePath', $packagePath.FullName)
    } finally {
        $env:VSCE_PAT = $previousVscePat
    }

    Write-Host ''
    Write-Host 'Verifying published extension...'
    Invoke-CheckedCommand npx @('vsce', 'show', $itemName)

    Write-Host ''
    Write-Host "Published: $itemName"
} finally {
    Pop-Location
}

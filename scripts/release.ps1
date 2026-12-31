<#
.SYNOPSIS
    Automated local release and distribution pipeline for Win11-AIO-Troubleshooter.

.DESCRIPTION
    Validates pre-flight conditions, synchronizes versions across package.json,
    src-tauri/Cargo.toml, and src-tauri/tauri.conf.json, executes quality verification
    gates (tests, typecheck, cargo check, cargo test), compiles native release binaries, packages
    installers and portable zip archives, generates SHA-256 checksums, and optionally
    creates git commits and tags.

.PARAMETER TargetVersion
    Specific version to release (e.g., '2.3.1'). Mutually exclusive with -Bump.

.PARAMETER Bump
    Automated semantic version bump: 'patch', 'minor', or 'major'.

.PARAMETER SkipTests
    Skip running automated tests and compilation verification gates.

.PARAMETER SkipBuild
    Skip executing tauri build (useful for updating version files only).

.PARAMETER DryRun
    Simulate release steps without modifying files, running builds, or creating tags.

.PARAMETER CreateTag
    Commit version changes and create annotated git tag (vX.Y.Z).

.PARAMETER Push
    Push the release commit and tags to the git remote.

.EXAMPLE
    .\scripts\release.ps1 -Bump patch
    .\scripts\release.ps1 -TargetVersion 2.4.0 -CreateTag
    .\scripts\release.ps1 -Bump minor -DryRun
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $false)]
    [string]$TargetVersion,

    [Parameter(Mandatory = $false)]
    [ValidateSet("patch", "minor", "major")]
    [string]$Bump,

    [switch]$SkipTests,
    [switch]$SkipBuild,
    [switch]$DryRun,
    [switch]$CreateTag,
    [switch]$Push
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# ─── Colors and Formatting Helpers ───
function Write-Step([string]$message) {
    Write-Host "`n=== $message ===" -ForegroundColor Cyan
}

function Write-Success([string]$message) {
    Write-Host "[OK] $message" -ForegroundColor Green
}

function Write-Warn([string]$message) {
    Write-Host "[WARN] $message" -ForegroundColor Yellow
}

function Write-Err([string]$message) {
    Write-Host "[ERROR] $message" -ForegroundColor Red
}

# ─── Project Root Detection ───
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $ScriptDir
Set-Location -Path $ProjectRoot

Write-Step "Win11-AIO-Troubleshooter Release Pipeline"
Write-Host "Working Directory: $ProjectRoot"

# ─── Prerequisite Checks ───
Write-Step "Checking Prerequisites"
$tools = @("git", "node", "npm", "rustc", "cargo")
foreach ($t in $tools) {
    $found = Get-Command $t -ErrorAction SilentlyContinue
    if (-not $found) {
        Write-Err "Required tool '$t' not found in PATH."
        exit 1
    }
}
Write-Success "All required build and packaging tools found in PATH."

# ─── Git Status Check ───
if (-not $DryRun) {
    $gitStatus = git status --porcelain
    if ($gitStatus) {
        Write-Warn "Working tree contains uncommitted changes."
        Write-Host $gitStatus
        $confirm = Read-Host "Proceed anyway? (y/N)"
        if ($confirm -ne 'y' -and $confirm -ne 'Y') {
            Write-Err "Aborted by user due to uncommitted changes."
            exit 1
        }
    }
}

# ─── Version Calculation ───
Write-Step "Determining Release Version"

$packageJsonPath = Join-Path $ProjectRoot "package.json"
$cargoTomlPath    = Join-Path $ProjectRoot "src-tauri\Cargo.toml"
$tauriConfPath   = Join-Path $ProjectRoot "src-tauri\tauri.conf.json"

$packageJson = Get-Content $packageJsonPath -Raw | ConvertFrom-Json
$CurrentVersion = $packageJson.version
Write-Host "Current detected version: v$CurrentVersion"

$NewVersion = ""
if ($TargetVersion) {
    if ($TargetVersion -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') {
        Write-Err "Invalid semantic version format: '$TargetVersion'. Expected format: X.Y.Z (e.g., 2.3.1)"
        exit 1
    }
    $NewVersion = $TargetVersion
} elseif ($Bump) {
    $parts = $CurrentVersion.Split('.')
    if ($parts.Count -lt 3) {
        Write-Err "Current version '$CurrentVersion' is not standard SemVer."
        exit 1
    }
    [int]$major = $parts[0]
    [int]$minor = $parts[1]
    [int]$patch = $parts[2].Split('-')[0]

    switch ($Bump) {
        "major" { $major++; $minor = 0; $patch = 0 }
        "minor" { $minor++; $patch = 0 }
        "patch" { $patch++ }
    }
    $NewVersion = "$major.$minor.$patch"
} else {
    $NewVersion = $CurrentVersion
    Write-Warn "No TargetVersion or Bump specified; rebuilding current version: v$NewVersion"
}

Write-Host "Target Release Version: v$NewVersion" -ForegroundColor Yellow

# ─── Synchronize Version Files ───
if ($NewVersion -ne $CurrentVersion) {
    Write-Step "Synchronizing Version Numbers to v$NewVersion"
    if ($DryRun) {
        Write-Host "[DRY RUN] Would update package.json, src-tauri/Cargo.toml, and src-tauri/tauri.conf.json to v$NewVersion"
    } else {
        $utf8NoBom = [System.Text.UTF8Encoding]::new($false)

        # 1. package.json
        $pkgContent = Get-Content $packageJsonPath -Raw
        $pkgContent = $pkgContent -replace '"version":\s*"[^"]+"', ('"version": "' + $NewVersion + '"')
        [System.IO.File]::WriteAllText($packageJsonPath, $pkgContent, $utf8NoBom)
        Write-Success "Updated package.json"

        # 2. src-tauri/Cargo.toml
        $cargoContent = Get-Content $cargoTomlPath -Raw
        $cargoContent = $cargoContent -replace '(?m)^version\s*=\s*"[^"]+"', ('version = "' + $NewVersion + '"')
        [System.IO.File]::WriteAllText($cargoTomlPath, $cargoContent, $utf8NoBom)
        Write-Success "Updated src-tauri/Cargo.toml"

        # 3. src-tauri/tauri.conf.json
        $tauriContent = Get-Content $tauriConfPath -Raw
        $tauriContent = $tauriContent -replace '"version":\s*"[^"]+"', ('"version": "' + $NewVersion + '"')
        [System.IO.File]::WriteAllText($tauriConfPath, $tauriContent, $utf8NoBom)
        Write-Success "Updated src-tauri/tauri.conf.json"

        # 4. src/config/version.ts (single source of truth for frontend fallback version)
        $versionConfigPath = Join-Path $ProjectRoot "src\config\version.ts"
        if (Test-Path $versionConfigPath) {
            $vcContent = Get-Content $versionConfigPath -Raw
            $vcPattern = '(\bexport\s+const\s+APP_FALLBACK_VERSION\s*=\s*)"[^"]+"'
            if ($vcContent -match $vcPattern) {
                $vcContent = $vcContent -replace $vcPattern, ('${1}"' + $NewVersion + '"')
                [System.IO.File]::WriteAllText($versionConfigPath, $vcContent, $utf8NoBom)
                Write-Success "Updated APP_FALLBACK_VERSION in src/config/version.ts"
            }
        }
    }
}

# ─── Pre-flight Verification Gates ───
if (-not $SkipTests) {
    Write-Step "Executing Pre-flight Verification Gates"

    Write-Host "1/5: Running Frontend Build & Typecheck (tsc && vite build)..."
    if (-not $DryRun) {
        node ".\node_modules\typescript\bin\tsc" --noEmit
        if ($LASTEXITCODE -ne 0) {
            Write-Err "TypeScript check failed. Aborting release."
            exit $LASTEXITCODE
        }
        node ".\node_modules\vite\bin\vite.js" build
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Frontend Vite build failed. Aborting release."
            exit $LASTEXITCODE
        }
    }
    Write-Success "Frontend build passed."

    Write-Host "2/5: Running Full Automated Test Suite (Vitest)..."
    if (-not $DryRun) {
        node ".\node_modules\vitest\vitest.mjs" run --pool=vmThreads --maxWorkers=1
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Vitest test suite failed. Aborting release."
            exit $LASTEXITCODE
        }
    }
    Write-Success "Test suite passed (100% test files green)."

    Write-Host "3/5: Running Rust Backend Check (cargo check)..."
    if (-not $DryRun) {
        cargo check --manifest-path src-tauri/Cargo.toml
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Rust backend verification failed. Aborting release."
            exit $LASTEXITCODE
        }
    }
    Write-Success "Rust backend check passed."

    Write-Host "4/5: Running Rust Backend Clippy (cargo clippy -- -D warnings)..."
    if (-not $DryRun) {
        cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Rust backend Clippy check failed. Aborting release."
            exit $LASTEXITCODE
        }
    }
    Write-Success "Rust backend Clippy passed."

    Write-Host "5/5: Running Rust Backend Unit & Doc Tests (cargo test)..."
    if (-not $DryRun) {
        cargo test --manifest-path src-tauri/Cargo.toml
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Rust backend unit/doc tests failed. Aborting release."
            exit $LASTEXITCODE
        }
    }
    Write-Success "Rust backend tests passed."
} else {
    Write-Warn "Skipping test verification gates (-SkipTests specified)."
}

# ─── Application Packaging & Native Compilation ───
$DistReleaseDir = Join-Path $ProjectRoot "dist-release\v$NewVersion"

if (-not $SkipBuild) {
    Write-Step "Compiling Native Release Binary & Installers (npm run tauri build)"

    if ($DryRun) {
        Write-Host "[DRY RUN] Would execute 'tauri build' and package artifacts into $DistReleaseDir"
    } else {
        if ($SkipTests) {
            node ".\node_modules\typescript\bin\tsc" --noEmit
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
            node ".\node_modules\vite\bin\vite.js" build
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        node ".\node_modules\@tauri-apps\cli\tauri.js" build --config '{\"build\":{\"beforeBuildCommand\":\"\"}}'
        if ($LASTEXITCODE -ne 0) {
            Write-Err "Tauri release compilation failed."
            exit $LASTEXITCODE
        }
        Write-Success "Tauri native release build complete."

        # Prepare dist-release folder
        if (Test-Path $DistReleaseDir) {
            Remove-Item -Path $DistReleaseDir -Recurse -Force
        }
        New-Item -ItemType Directory -Path $DistReleaseDir -Force | Out-Null

        # 1. Collect NSIS Installer
        $nsisBundleDir = Join-Path $ProjectRoot "src-tauri\target\release\bundle\nsis"
        if (Test-Path $nsisBundleDir) {
            $nsisFiles = Get-ChildItem -Path $nsisBundleDir -Filter "*$NewVersion*.exe" -File
            foreach ($f in $nsisFiles) {
                $destName = "AIO-Troubleshooter-v$NewVersion-Setup.exe"
                Copy-Item -Path $f.FullName -Destination (Join-Path $DistReleaseDir $destName) -Force
                Write-Success "Collected NSIS Installer: $destName"
            }
        }

        # 2. Collect MSI Installer (if built)
        $msiBundleDir = Join-Path $ProjectRoot "src-tauri\target\release\bundle\msi"
        if (Test-Path $msiBundleDir) {
            $msiFiles = Get-ChildItem -Path $msiBundleDir -Filter "*$NewVersion*.msi" -File
            foreach ($f in $msiFiles) {
                $destName = "AIO-Troubleshooter-v$NewVersion-x64.msi"
                Copy-Item -Path $f.FullName -Destination (Join-Path $DistReleaseDir $destName) -Force
                Write-Success "Collected MSI Installer: $destName"
            }
        }

        # 3. Create Portable ZIP Package
        Write-Host "Creating Portable ZIP distribution..."
        $tempPortableDir = Join-Path $ProjectRoot "temp-portable"
        if (Test-Path $tempPortableDir) { Remove-Item -Path $tempPortableDir -Recurse -Force }
        New-Item -ItemType Directory -Path $tempPortableDir -Force | Out-Null

        $releaseExe = Join-Path $ProjectRoot "src-tauri\target\release\aio-troubleshooter.exe"
        if (Test-Path $releaseExe) {
            Copy-Item -Path $releaseExe -Destination (Join-Path $tempPortableDir "aio-troubleshooter.exe")
            # Include filtered resources directory (.exe, .dll, .config)
            $resourcesDir = Join-Path $ProjectRoot "src-tauri\resources"
            if (Test-Path $resourcesDir) {
                $destResources = Join-Path $tempPortableDir "resources"
                Get-ChildItem -Path $resourcesDir -Recurse -File | Where-Object { $_.Extension -in @('.exe', '.dll', '.config') } | ForEach-Object {
                    $relPath = $_.FullName.Substring($resourcesDir.Length).TrimStart('\', '/')
                    $destFile = Join-Path $destResources $relPath
                    $destParent = Split-Path $destFile -Parent
                    if (-not (Test-Path $destParent)) {
                        New-Item -ItemType Directory -Path $destParent -Force | Out-Null
                    }
                    Copy-Item -Path $_.FullName -Destination $destFile
                }
            }
            # Include basic readme
            $readmeText = @"
Win11 AIO Troubleshooter v$NewVersion (Portable Edition)
======================================================
Run 'aio-troubleshooter.exe' directly without installation.
For full hardware diagnostics, ensure the 'resources/' folder remains in the same directory.
Administrator privileges recommended for hardware and repair tools.
"@
            Set-Content -Path (Join-Path $tempPortableDir "README.txt") -Value $readmeText

            $zipPath = Join-Path $DistReleaseDir "AIO-Troubleshooter-v$NewVersion-Portable.zip"
            Compress-Archive -Path "$tempPortableDir\*" -DestinationPath $zipPath -Force
            Remove-Item -Path $tempPortableDir -Recurse -Force
            Write-Success "Created Portable ZIP: AIO-Troubleshooter-v$NewVersion-Portable.zip"
        }

        # 4. Generate SHA-256 Checksums
        Write-Step "Generating SHA-256 Checksums"
        $checksumFile = Join-Path $DistReleaseDir "SHA256SUMS.txt"
        $artifacts = Get-ChildItem -Path $DistReleaseDir -File | Where-Object { $_.Name -ne "SHA256SUMS.txt" }
        $checksumLines = @()

        foreach ($art in $artifacts) {
            $hash = (Get-FileHash -Path $art.FullName -Algorithm SHA256).Hash.ToLower()
            $line = "$hash  $($art.Name)"
            $checksumLines += $line
            Write-Host "  $line"
        }

        $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
        [System.IO.File]::WriteAllLines($checksumFile, $checksumLines, $utf8NoBom)
        Write-Success "Generated $checksumFile"
    }
} else {
    Write-Warn "Skipping native binary packaging (-SkipBuild specified)."
}

# ─── Git Commit and Tagging ───
if ($CreateTag -and (-not $DryRun)) {
    Write-Step "Creating Git Release Commit and Tag"

    git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json CHANGELOG.md README.md docs/RELEASE_PROCESS.md scripts/release.ps1 src/config/version.ts src/utils/updateChecker.ts src/utils/updateChecker.test.ts src/components/Sidebar.tsx src/components/Sidebar.test.tsx
    if (Test-Path "package-lock.json") { git add package-lock.json }
    if (Test-Path "src-tauri/Cargo.lock") { git add src-tauri/Cargo.lock }

    $commitMessage = "chore(release): v$NewVersion"
    git commit -m $commitMessage
    Write-Success "Created commit: $commitMessage"

    $tagName = "v$NewVersion"
    git tag -a $tagName -m "Release $tagName"
    Write-Success "Created annotated tag: $tagName"

    if ($Push) {
        Write-Step "Pushing Commit and Tags to Remote"
        git push origin HEAD --tags
        Write-Success "Pushed release to remote repository."
    } else {
        Write-Host "`nTo publish this tag to GitHub, run:" -ForegroundColor Yellow
        Write-Host "  git push origin HEAD --tags" -ForegroundColor Cyan
    }
}

Write-Step "Release Process Completed Successfully!"
Write-Host "Release Artifacts Directory: $DistReleaseDir" -ForegroundColor Green

# Win11 AIO Troubleshooter — Release Process & Distribution Guide

This document defines the complete end-to-end release lifecycle for the **Win11-AIO-Troubleshooter** application. It covers both **local automated releases** via PowerShell and **automated cloud releases** via GitHub Actions.

---

## 1. Versioning Policy

Win11-AIO-Troubleshooter strictly follows [Semantic Versioning 2.0.0](https://semver.org/):

$$\text{MAJOR}.\text{MINOR}.\text{PATCH}$$

- **`MAJOR`**: Breaking architectural changes, significant rewrites, or non-backwards-compatible IPC schema changes.
- **`MINOR`**: New diagnostic views, features, or non-breaking platform enhancements (e.g., adding a new system analyzer).
- **`PATCH`**: Bug fixes, performance optimizations, security patches, and internal refactors.

### Version Synchronization
Whenever a version is bumped, the following three configuration files **must** stay synchronized to the exact same version string:

1. [`package.json`](../package.json) (`"version": "X.Y.Z"`)
2. [`src-tauri/Cargo.toml`](../src-tauri/Cargo.toml) (`version = "X.Y.Z"`)
3. [`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json) (`"version": "X.Y.Z"`)

> [!TIP]
> The automated local release script ([`scripts/release.ps1`](../scripts/release.ps1)) handles this synchronization automatically across all three manifests plus the frontend fallback version module (`src/config/version.ts`).

---

## 2. Release Artifact Taxonomy

Every release generates the following standard distribution assets:

| Artifact Name | Format | Target Audience / Use Case |
| :--- | :--- | :--- |
| `AIO-Troubleshooter-vX.Y.Z-Setup.exe` | NSIS Executable | Standard user installer with Start Menu shortcuts and uninstaller. |
| `AIO-Troubleshooter-vX.Y.Z-x64.msi` | Windows Installer | Enterprise, Active Directory GPO, and MDM / Intune silent deployment. |
| `AIO-Troubleshooter-vX.Y.Z-Portable.zip` | Standalone ZIP | Portable technician edition. Runs directly without installation. Includes `resources/` (LibreHardwareMonitor). |
| `SHA256SUMS.txt` | Text Manifest | Cryptographic SHA-256 checksums of all distribution artifacts for integrity verification. |

---

## 3. Pre-flight Quality Verification Gates

Before any build is packaged or published, it must pass three non-negotiable verification gates:

```mermaid
flowchart LR
    A["1. npm run build"] -->|Typecheck & Vite Bundle| B["2. npm test"]
    B -->|Full Vitest Suite| C["3. cargo check & clippy"]
    C -->|Rust Backend Verification| D["Packaging / Release"]
    style A fill:#1e293b,stroke:#3b82f6,color:#fff
    style B fill:#1e293b,stroke:#22c55e,color:#fff
    style C fill:#1e293b,stroke:#f59e0b,color:#fff
    style D fill:#1e293b,stroke:#8b5cf6,color:#fff
```

1. **Frontend Bundle & Typecheck**: `npm run build` (`tsc && vite build`) must exit with code 0.
2. **Automated Unit Tests**: `npm test` (`npx vitest run`) must pass with 100% test file success.
3. **Rust Backend Health**: `cargo check`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` (`--manifest-path src-tauri/Cargo.toml`) must pass cleanly.

---

## 4. Local Release Process (`scripts/release.ps1`)

The repository includes a dedicated PowerShell release script that automates version calculation, file synchronization, pre-flight verification, native compilation, artifact packaging, hashing, and git tagging.

### Common Usage Commands

#### 1. Dry Run (Preview without modifying files)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch -DryRun
```

#### 2. Automatic Patch Release (e.g., 2.3.0 -> 2.3.1)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch
```

#### 3. Automatic Minor Release (e.g., 2.3.1 -> 2.4.0)
```powershell
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump minor
```

#### 4. Explicit Version Release with Git Tagging
```powershell
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -TargetVersion 2.3.1 -CreateTag
```

#### 5. Full Release and Automatic Push to GitHub
```powershell
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch -CreateTag -Push
```

### Script Execution Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant Script as scripts/release.ps1
    participant Git as Git Repository
    participant Build as Build Pipeline
    participant Out as dist-release/vX.Y.Z/

    Dev->>Script: Run release.ps1 (-Bump / -TargetVersion)
    Script->>Git: Check working tree cleanliness
    Script->>Script: Synchronize package.json, Cargo.toml, tauri.conf.json
    Script->>Build: Run npm run build (TypeScript check)
    Script->>Build: Run npm test (Full Vitest suite)
    Script->>Build: Run cargo check, clippy -D warnings, cargo test
    Script->>Build: Run npm run tauri build (NSIS, MSI, exe)
    Script->>Out: Copy Setup.exe, MSI, and create Portable.zip
    Script->>Out: Calculate SHA-256 -> SHA256SUMS.txt
    Script->>Git: git commit -m "chore(release): vX.Y.Z"
    Script->>Git: git tag -a vX.Y.Z
    Script-->>Dev: Print release summary & next steps
```

---

## 5. Automated GitHub Actions Release Workflow

The project is equipped with [`.github/workflows/release.yml`](../.github/workflows/release.yml).

### Triggering a Release via Git Tag

Pushing a semver tag automatically triggers a full cloud build on `windows-latest`:

```powershell
git tag -a v2.3.1 -m "Release v2.3.1"
git push origin v2.3.1
```

### Triggering a Release via GitHub Web UI (`workflow_dispatch`)

1. Navigate to **Actions** > **Release** in your GitHub repository.
2. Click **Run workflow**.
3. (Optional) Check **Create as draft release** or **Mark as pre-release**.
4. Click **Run workflow**.

### Workflow Stages:
1. Sets up Node.js 20 and stable Rust toolchain with compiler caching.
2. Executes strict pre-flight gates (`npm run build`, `npm test`, `cargo check`).
3. Executes `npm run tauri build` to compile the optimized Windows binaries.
4. Gathers NSIS installer, MSI installer, and bundles the portable ZIP with embedded hardware monitors.
5. Computes SHA-256 hashes into `SHA256SUMS.txt`.
6. Extracts matching notes from [`CHANGELOG.md`](../CHANGELOG.md) for the tagged version.
7. Publishes the formal GitHub Release with all assets attached.

---

## 6. Artifact Verification & Integrity

Users and administrators can verify downloaded files against `SHA256SUMS.txt` using native PowerShell:

```powershell
# Verify an individual downloaded file:
Get-FileHash -Path .\AIO-Troubleshooter-v2.3.0-Setup.exe -Algorithm SHA256

# Verify all files in the release folder:
Get-Content .\SHA256SUMS.txt | ForEach-Object {
    $expectedHash, $fileName = $_ -split '\s+'
    if (Test-Path $fileName) {
        $actualHash = (Get-FileHash $fileName -Algorithm SHA256).Hash.ToLower()
        if ($actualHash -eq $expectedHash.ToLower()) {
            Write-Host "[MATCH] $fileName" -ForegroundColor Green
        } else {
            Write-Host "[FAIL]  $fileName hash mismatch!" -ForegroundColor Red
        }
    }
}
```

---

## 7. Emergency Rollback Protocol

If a critical issue is discovered in a published release:

1. **GitHub Release Revocation**:
   - In GitHub, edit the release and check **Mark as pre-release** or unpublish the release asset.
2. **Git Tag Deletion (if needed)**:
   ```powershell
   git tag -d v2.3.1
   git push origin --delete v2.3.1
   ```
3. **Hotfix Release**:
   - Create a hotfix branch: `git checkout -b hotfix/2.3.2`.
   - Apply fix, add test case covering the regression in `*.test.tsx`.
   - Bump version using `.\scripts\release.ps1 -Bump patch -CreateTag -Push`.
   - Merge back into `main`.

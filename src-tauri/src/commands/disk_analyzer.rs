use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize, Clone)]
pub struct DiskSpaceEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub is_directory: bool,
    pub children: Option<Vec<DiskSpaceEntry>>,
}

/// Scan a directory and return its top-level children with sizes.
/// Uses depth=1 for the initial view, then the user can drill down.
#[tauri::command]
pub async fn scan_directory_sizes(path: String, depth: u32) -> Result<Vec<DiskSpaceEntry>, String> {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return Err(format!("Path does not exist: {}", path));
    }
    if !target.is_dir() {
        return Err(format!("Path is not a directory: {}", path));
    }

    tokio::task::spawn_blocking(move || {
        let mut entries = Vec::new();
        let read_dir = std::fs::read_dir(&target)
            .map_err(|e| format!("Cannot read directory: {}", e))?;

        for entry in read_dir {
            let entry = match entry {
                Ok(e) => e,
                Err(_) => continue,
            };

            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };

            let name = entry.file_name().to_string_lossy().to_string();
            let full_path = entry.path().to_string_lossy().to_string();

            if meta.is_dir() {
                let size = calc_dir_size(&entry.path(), 0, 3); // max 3 levels deep for speed
                let children = if depth > 0 {
                    Some(scan_children(&entry.path(), depth - 1))
                } else {
                    None
                };
                entries.push(DiskSpaceEntry {
                    name,
                    path: full_path,
                    size_bytes: size,
                    is_directory: true,
                    children,
                });
            } else {
                entries.push(DiskSpaceEntry {
                    name,
                    path: full_path,
                    size_bytes: meta.len(),
                    is_directory: false,
                    children: None,
                });
            }
        }

        // Sort by size descending
        entries.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));

        Ok(entries)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get top-level known folders with their sizes for an overview.
#[tauri::command]
pub async fn get_disk_overview(drive: String) -> Result<Vec<DiskSpaceEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let drive_root = if drive.ends_with('\\') || drive.ends_with('/') {
            drive.clone()
        } else {
            format!("{}\\", drive)
        };

        let known_folders = vec![
            ("Windows", format!("{}Windows", drive_root)),
            ("Program Files", format!("{}Program Files", drive_root)),
            ("Program Files (x86)", format!("{}Program Files (x86)", drive_root)),
            ("Users", format!("{}Users", drive_root)),
            ("ProgramData", format!("{}ProgramData", drive_root)),
        ];

        let mut entries = Vec::new();

        for (name, path) in known_folders {
            let p = PathBuf::from(&path);
            if p.exists() && p.is_dir() {
                let size = calc_dir_size(&p, 0, 2);
                entries.push(DiskSpaceEntry {
                    name: name.to_string(),
                    path,
                    size_bytes: size,
                    is_directory: true,
                    children: None,
                });
            }
        }

        // Add "Other" for remainder
        let total_used = entries.iter().map(|e| e.size_bytes).sum::<u64>();

        // Get total used on disk
        let disk_path = PathBuf::from(&drive_root);
        if let Ok(disk_meta) = fs2_total_used(&disk_path) {
            if disk_meta > total_used {
                entries.push(DiskSpaceEntry {
                    name: "Other".to_string(),
                    path: drive_root,
                    size_bytes: disk_meta - total_used,
                    is_directory: true,
                    children: None,
                });
            }
        }

        entries.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));
        Ok(entries)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Calculate directory size recursively, with a depth limit.
fn calc_dir_size(path: &PathBuf, current_depth: u32, max_depth: u32) -> u64 {
    if current_depth > max_depth {
        return 0;
    }

    let read_dir = match std::fs::read_dir(path) {
        Ok(rd) => rd,
        Err(_) => return 0,
    };

    let mut total: u64 = 0;
    for entry in read_dir {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.is_dir() {
            total += calc_dir_size(&entry.path(), current_depth + 1, max_depth);
        } else {
            total += meta.len();
        }
    }
    total
}

fn scan_children(path: &PathBuf, depth: u32) -> Vec<DiskSpaceEntry> {
    let read_dir = match std::fs::read_dir(path) {
        Ok(rd) => rd,
        Err(_) => return Vec::new(),
    };

    let mut entries = Vec::new();
    for entry in read_dir {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().to_string();
        let full_path = entry.path().to_string_lossy().to_string();

        if meta.is_dir() {
            let size = calc_dir_size(&entry.path(), 0, 2);
            let children = if depth > 0 {
                Some(scan_children(&entry.path(), depth - 1))
            } else {
                None
            };
            entries.push(DiskSpaceEntry {
                name,
                path: full_path,
                size_bytes: size,
                is_directory: true,
                children,
            });
        } else {
            entries.push(DiskSpaceEntry {
                name,
                path: full_path,
                size_bytes: meta.len(),
                is_directory: false,
                children: None,
            });
        }
    }

    entries.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));
    entries
}

/// Get total used bytes on a drive using sysinfo Disks API.
fn fs2_total_used(path: &Path) -> Result<u64, String> {
    use sysinfo::Disks;

    let disks = Disks::new_with_refreshed_list();
    let path_str = path.to_string_lossy().to_uppercase();

    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_uppercase();
        if path_str.starts_with(&mount) || mount.starts_with(&path_str) {
            let total = disk.total_space();
            let available = disk.available_space();
            return Ok(total.saturating_sub(available));
        }
    }

    Err("Disk not found".to_string())
}

// ─── Largest Files ───

#[derive(Debug, Serialize, Clone)]
pub struct LargeFileEntry {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub last_modified: String,
    pub extension: String,
}

/// Find the N largest files on a drive, excluding system directories.
#[tauri::command]
pub async fn get_largest_files(drive: String, count: Option<u32>) -> Result<Vec<LargeFileEntry>, String> {
    let limit = count.unwrap_or(50) as usize;

    tokio::task::spawn_blocking(move || {
        let drive_root = if drive.ends_with('\\') || drive.ends_with('/') {
            drive.clone()
        } else {
            format!("{}\\", drive)
        };

        let skip_dirs: Vec<String> = vec![
            format!("{}Windows", drive_root),
            format!("{}$Recycle.Bin", drive_root),
            format!("{}System Volume Information", drive_root),
            format!("{}Recovery", drive_root),
        ];

        let mut files: Vec<LargeFileEntry> = Vec::new();
        collect_large_files(&PathBuf::from(&drive_root), &skip_dirs, &mut files, 0, 8);

        files.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));
        files.truncate(limit);

        Ok(files)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn collect_large_files(
    dir: &PathBuf,
    skip_dirs: &[String],
    results: &mut Vec<LargeFileEntry>,
    depth: u32,
    max_depth: u32,
) {
    if depth > max_depth {
        return;
    }

    let dir_str = dir.to_string_lossy().to_string();
    for skip in skip_dirs {
        if dir_str.eq_ignore_ascii_case(skip) {
            return;
        }
    }

    let read_dir = match std::fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return,
    };

    for entry in read_dir {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        if meta.is_dir() {
            collect_large_files(&entry.path(), skip_dirs, results, depth + 1, max_depth);
        } else if meta.is_file() {
            let size = meta.len();
            if size < 1_048_576 {
                continue; // Skip files < 1 MB
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let path = entry.path().to_string_lossy().to_string();
            let extension = entry
                .path()
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default();
            let last_modified = match meta.modified() {
                Ok(time) => {
                    let datetime: chrono::DateTime<chrono::Local> = time.into();
                    datetime.format("%Y-%m-%d %H:%M").to_string()
                }
                Err(_) => String::new(),
            };

            results.push(LargeFileEntry {
                name,
                path,
                size_bytes: size,
                last_modified,
                extension,
            });
        }
    }
}

// ─── File Type Breakdown ───

#[derive(Debug, Serialize, Clone)]
pub struct FileTypeCategoryBreakdown {
    pub category: String,
    pub total_size_bytes: u64,
    pub file_count: u64,
}

/// Group files by type category, scanning only the Users folder with depth limit.
#[tauri::command]
pub async fn get_file_type_breakdown(drive: String) -> Result<Vec<FileTypeCategoryBreakdown>, String> {
    tokio::task::spawn_blocking(move || {
        let drive_root = if drive.ends_with('\\') || drive.ends_with('/') {
            drive.clone()
        } else {
            format!("{}\\", drive)
        };

        let users_path = PathBuf::from(format!("{}Users", drive_root));
        if !users_path.exists() {
            return Err("Users directory not found".to_string());
        }

        let mut categories: std::collections::HashMap<String, (u64, u64)> =
            std::collections::HashMap::new();
        for cat in &["Video", "Images", "Audio", "Documents", "Archives", "Code", "Other"] {
            categories.insert(cat.to_string(), (0, 0));
        }

        scan_file_types(&users_path, &mut categories, 0, 5);

        let mut results: Vec<FileTypeCategoryBreakdown> = categories
            .into_iter()
            .map(|(category, (total_size_bytes, file_count))| FileTypeCategoryBreakdown {
                category,
                total_size_bytes,
                file_count,
            })
            .collect();

        results.sort_by_key(|b| std::cmp::Reverse(b.total_size_bytes));
        Ok(results)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn categorize_extension(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        ".mp4" | ".avi" | ".mkv" | ".mov" | ".wmv" | ".flv" | ".webm" => "Video",
        ".jpg" | ".jpeg" | ".png" | ".gif" | ".bmp" | ".svg" | ".webp" | ".ico" | ".tiff" | ".raw" => "Images",
        ".mp3" | ".wav" | ".flac" | ".aac" | ".ogg" | ".wma" | ".m4a" => "Audio",
        ".pdf" | ".doc" | ".docx" | ".xls" | ".xlsx" | ".ppt" | ".pptx" | ".txt" | ".csv" | ".rtf" | ".odt" => "Documents",
        ".zip" | ".rar" | ".7z" | ".tar" | ".gz" | ".bz2" | ".xz" | ".iso" => "Archives",
        ".js" | ".ts" | ".py" | ".rs" | ".cpp" | ".c" | ".h" | ".java" | ".cs" | ".go" | ".rb" | ".jsx" | ".tsx" | ".vue" | ".swift" | ".kt" => "Code",
        _ => "Other",
    }
}

fn scan_file_types(
    dir: &PathBuf,
    categories: &mut std::collections::HashMap<String, (u64, u64)>,
    depth: u32,
    max_depth: u32,
) {
    if depth > max_depth {
        return;
    }

    let read_dir = match std::fs::read_dir(dir) {
        Ok(rd) => rd,
        Err(_) => return,
    };

    for entry in read_dir {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };

        if meta.is_dir() {
            scan_file_types(&entry.path(), categories, depth + 1, max_depth);
        } else if meta.is_file() {
            let ext = entry
                .path()
                .extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default();
            let cat = categorize_extension(&ext).to_string();
            let entry_data = categories.entry(cat).or_insert((0, 0));
            entry_data.0 += meta.len();
            entry_data.1 += 1;
        }
    }
}

// ─── Disk Health ───

#[derive(Debug, Serialize, Clone)]
pub struct DiskHealthInfo {
    pub temperature: Option<f64>,
    pub power_on_hours: Option<u64>,
    pub read_errors_total: Option<u64>,
    pub write_errors_total: Option<u64>,
    pub wear: Option<u64>,
    pub device_id: String,
    pub model: String,
    pub media_type: String,
    pub status: String,
}

/// Get SMART-like disk health data via Get-StorageReliabilityCounter.
#[tauri::command]
pub async fn get_disk_health(drive_letter: String) -> Result<DiskHealthInfo, String> {
    let trimmed = drive_letter.trim().trim_end_matches(['\\', '/']);
    let letter_str = trimmed.strip_suffix(':').unwrap_or(trimmed);
    let mut chars = letter_str.chars();
    let letter = match (chars.next(), chars.next()) {
        (Some(c), None) if c.is_ascii_alphabetic() => c.to_ascii_uppercase(),
        _ => {
            return Err(format!(
                "Invalid drive letter '{}': expected an ASCII drive letter A-Z.",
                drive_letter
            ));
        }
    };

    let ps_script = format!(
        r#"
        $disk = Get-PhysicalDisk | Where-Object {{ $_.DeviceID -eq (Get-Partition -DriveLetter '{}' | Select-Object -ExpandProperty DiskNumber) }}
        if (-not $disk) {{ Write-Output '{{"error":"Disk not found"}}'; exit }}
        $counter = $disk | Get-StorageReliabilityCounter
        [PSCustomObject]@{{
            Temperature = $counter.Temperature
            PowerOnHours = $counter.PowerOnHours
            ReadErrorsTotal = $counter.ReadErrorsTotal
            WriteErrorsTotal = $counter.WriteErrorsTotal
            Wear = $counter.Wear
            DeviceId = $disk.DeviceId
            Model = $disk.FriendlyName
            MediaType = $disk.MediaType
            HealthStatus = $disk.HealthStatus
        }} | ConvertTo-Json -Depth 2
        "#,
        letter
    );

    let stdout = tokio::task::spawn_blocking(move || {
        crate::utils::powershell::run_powershell(&ps_script)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))??;

    let json: serde_json::Value = serde_json::from_str(stdout.trim())
        .map_err(|e| format!("Failed to parse health data: {}. Output: {}", e, stdout))?;

    if json.get("error").is_some() {
        return Err(json["error"].as_str().unwrap_or("Unknown error").to_string());
    }

    Ok(DiskHealthInfo {
        temperature: json["Temperature"].as_f64(),
        power_on_hours: json["PowerOnHours"].as_u64(),
        read_errors_total: json["ReadErrorsTotal"].as_u64(),
        write_errors_total: json["WriteErrorsTotal"].as_u64(),
        wear: json["Wear"].as_u64(),
        device_id: json["DeviceId"].as_str().unwrap_or("").to_string(),
        model: json["Model"].as_str().unwrap_or("Unknown").to_string(),
        media_type: json["MediaType"].as_str().unwrap_or("Unknown").to_string(),
        status: json["HealthStatus"].as_str().unwrap_or("Unknown").to_string(),
    })
}

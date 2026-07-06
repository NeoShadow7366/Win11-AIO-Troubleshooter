use serde::Serialize;

use crate::utils::powershell::run_powershell;

/// Escape a string for safe interpolation inside PowerShell single-quoted strings.
/// Escapes: single-quote → '', backtick → ``, dollar sign → `$
fn ps_escape(s: &str) -> String {
    s.replace('`', "``")
     .replace('$', "`$")
     .replace('\'', "''")
}

/// Validate that a registry path starts with a recognised hive prefix.
fn validate_registry_path(path: &str) -> Result<(), String> {
    let lower = path.to_lowercase();
    let valid_prefixes = ["hklm:\\", "hkcu:\\", "hkcr:\\", "hku:\\", "hkcc:\\"];
    if valid_prefixes.iter().any(|p| lower.starts_with(p)) {
        Ok(())
    } else {
        Err(format!(
            "Invalid registry path '{}': must start with HKLM:\\, HKCU:\\, HKCR:\\, HKU:\\, or HKCC:\\",
            path
        ))
    }
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistryKey {
    pub name: String,
    pub path: String,
    pub child_count: u32,
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistryValue {
    pub name: String,
    pub data: String,
    pub reg_type: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistrySearchResult {
    pub path: String,
    pub match_type: String,
    pub name: String,
    pub value: Option<String>,
}

/// Gets child subkeys of a registry path.
#[tauri::command]
pub async fn get_registry_children(path: String) -> Result<Vec<RegistryKey>, String> {
    tokio::task::spawn_blocking(move || {
        let sanitized = path.replace('\'', "''");
        let script = format!(
            r#"
$path = '{}'
try {{
    $children = Get-ChildItem "Registry::$path" -ErrorAction Stop | ForEach-Object {{
        $childCount = 0
        try {{ $childCount = @(Get-ChildItem $_.PSPath -ErrorAction SilentlyContinue).Count }} catch {{}}
        [PSCustomObject]@{{
            name = $_.PSChildName
            path = $_.Name -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
            child_count = $childCount
        }}
    }}
    if ($children) {{ $children | ConvertTo-Json -Depth 3 -Compress }} else {{ '[]' }}
}} catch {{ Write-Error $_.Exception.Message }}
"#,
            sanitized
        );

        let raw = run_powershell(&script)?;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "[]" {
            return Ok(vec![]);
        }

        let parsed: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?;

        let items = match &parsed {
            serde_json::Value::Array(arr) => arr.clone(),
            serde_json::Value::Object(_) => vec![parsed],
            _ => return Ok(vec![]),
        };

        let keys: Vec<RegistryKey> = items
            .iter()
            .filter_map(|v| {
                Some(RegistryKey {
                    name: v.get("name")?.as_str()?.to_string(),
                    path: v.get("path")?.as_str()?.to_string(),
                    child_count: v
                        .get("child_count")
                        .and_then(|c| c.as_u64())
                        .unwrap_or(0) as u32,
                })
            })
            .collect();

        Ok(keys)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Gets all values at a registry path.
#[tauri::command]
pub async fn get_registry_values(path: String) -> Result<Vec<RegistryValue>, String> {
    tokio::task::spawn_blocking(move || {
        let sanitized = path.replace('\'', "''");
        let script = format!(
            r#"
$path = '{}'
try {{
    $key = Get-Item "Registry::$path" -ErrorAction Stop
    $values = @()
    foreach ($name in $key.GetValueNames()) {{
        $kind = $key.GetValueKind($name)
        $rawVal = $key.GetValue($name)
        $data = switch ($kind) {{
            'DWord' {{ '0x{{0:X8}} ({{0}})' -f $rawVal }}
            'QWord' {{ '0x{{0:X16}} ({{0}})' -f $rawVal }}
            'Binary' {{ ($rawVal | ForEach-Object {{ '{{0:X2}}' -f $_ }}) -join ' ' }}
            'MultiString' {{ $rawVal -join "`n" }}
            default {{ [string]$rawVal }}
        }}
        $displayName = if ($name -eq '') {{ '(Default)' }} else {{ $name }}
        $values += [PSCustomObject]@{{
            name = $displayName
            data = $data
            reg_type = $kind.ToString()
        }}
    }}
    if ($values.Count -gt 0) {{ $values | ConvertTo-Json -Depth 3 -Compress }} else {{ '[]' }}
}} catch {{ Write-Error $_.Exception.Message }}
"#,
            sanitized
        );

        let raw = run_powershell(&script)?;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "[]" {
            return Ok(vec![]);
        }

        let parsed: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?;

        let items = match &parsed {
            serde_json::Value::Array(arr) => arr.clone(),
            serde_json::Value::Object(_) => vec![parsed],
            _ => return Ok(vec![]),
        };

        let values: Vec<RegistryValue> = items
            .iter()
            .filter_map(|v| {
                Some(RegistryValue {
                    name: v.get("name")?.as_str()?.to_string(),
                    data: v.get("data")?.as_str().unwrap_or("").to_string(),
                    reg_type: v.get("reg_type")?.as_str()?.to_string(),
                })
            })
            .collect();

        Ok(values)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Sets a registry value. Creates a backup before modifying.
#[tauri::command]
pub async fn set_registry_value(
    path: String,
    name: String,
    value: String,
    reg_type: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        // C1: Validate path prefix before processing
        validate_registry_path(&path)?;

        let sanitized_path = ps_escape(&path);
        let sanitized_name = ps_escape(&name);
        let sanitized_value = ps_escape(&value);

        // Convert short-form path to full registry path for reg export
        let full_path = sanitized_path
            .replace("HKCU:", "HKEY_CURRENT_USER")
            .replace("HKLM:", "HKEY_LOCAL_MACHINE")
            .replace("HKCR:", "HKEY_CLASSES_ROOT")
            .replace("HKU:", "HKEY_USERS")
            .replace("HKCC:", "HKEY_CURRENT_CONFIG");

        let actual_name = if sanitized_name == "(Default)" {
            String::new()
        } else {
            sanitized_name.clone()
        };

        let ps_type = match reg_type.as_str() {
            "DWord" => "DWord",
            "QWord" => "QWord",
            "Binary" => "Binary",
            "MultiString" => "MultiString",
            "ExpandString" => "ExpandString",
            _ => "String",
        };

        // For DWord/QWord, parse the value as numeric
        let value_expr = match reg_type.as_str() {
            "DWord" => format!("([int]'{}')", sanitized_value),
            "QWord" => format!("([long]'{}')", sanitized_value),
            "Binary" => format!(
                "([byte[]]@({}))",
                sanitized_value
            ),
            "MultiString" => format!("@('{}')", sanitized_value.replace('\n', "','")),
            _ => format!("'{}'", sanitized_value),
        };

        let script = format!(
            r#"
# Create backup
$backupPath = "$env:APPDATA\com.tools.aiotroubleshooter\registry_backups"
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item $backupPath -ItemType Directory -Force | Out-Null
reg export '{full_path}' $backupFile /y 2>$null

# Ensure the key exists
if (-not (Test-Path "Registry::{sanitized_path}")) {{
    New-Item -Path "Registry::{sanitized_path}" -Force | Out-Null
}}

# Set value
Set-ItemProperty -Path "Registry::{sanitized_path}" -Name '{actual_name}' -Value {value_expr} -Type {ps_type} -ErrorAction Stop
Write-Output "Value set successfully. Backup saved to $backupFile"
"#,
            full_path = full_path,
            sanitized_path = sanitized_path,
            actual_name = actual_name,
            value_expr = value_expr,
            ps_type = ps_type,
        );

        let result = run_powershell(&script)?;
        Ok(result.trim().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes a registry value. Creates a backup before deleting.
#[tauri::command]
pub async fn delete_registry_value(path: String, name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        // C1: Validate path prefix before processing
        validate_registry_path(&path)?;

        let sanitized_path = ps_escape(&path);
        let sanitized_name = ps_escape(&name);

        let full_path = sanitized_path
            .replace("HKCU:", "HKEY_CURRENT_USER")
            .replace("HKLM:", "HKEY_LOCAL_MACHINE")
            .replace("HKCR:", "HKEY_CLASSES_ROOT")
            .replace("HKU:", "HKEY_USERS")
            .replace("HKCC:", "HKEY_CURRENT_CONFIG");

        let actual_name = if sanitized_name == "(Default)" {
            String::new()
        } else {
            sanitized_name.clone()
        };

        let script = format!(
            r#"
# Create backup
$backupPath = "$env:APPDATA\com.tools.aiotroubleshooter\registry_backups"
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item $backupPath -ItemType Directory -Force | Out-Null
reg export '{full_path}' $backupFile /y 2>$null

# Delete value
Remove-ItemProperty -Path "Registry::{sanitized_path}" -Name '{actual_name}' -ErrorAction Stop
Write-Output "Value deleted successfully. Backup saved to $backupFile"
"#,
            full_path = full_path,
            sanitized_path = sanitized_path,
            actual_name = actual_name,
        );

        let result = run_powershell(&script)?;
        Ok(result.trim().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Searches the registry recursively under a root key.
#[tauri::command]
pub async fn search_registry(
    root: String,
    query: String,
    max_results: Option<u32>,
) -> Result<Vec<RegistrySearchResult>, String> {
    tokio::task::spawn_blocking(move || {
        let sanitized_root = root.replace('\'', "''");
        let sanitized_query = query.replace('\'', "''");
        let max = max_results.unwrap_or(50);

        let script = format!(
            r#"
$results = [System.Collections.ArrayList]@()
$maxResults = {max}
$query = '{sanitized_query}'

function Search-Key($path) {{
    if ($results.Count -ge $maxResults) {{ return }}
    try {{
        $key = Get-Item "Registry::$path" -ErrorAction Stop
        # Check key name
        if ($key.PSChildName -match [regex]::Escape($query)) {{
            $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
            [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='key'; name=$key.PSChildName; value=$null }})
        }}
        # Check values
        foreach ($vname in $key.GetValueNames()) {{
            if ($results.Count -ge $maxResults) {{ return }}
            $displayName = if ($vname -eq '') {{ '(Default)' }} else {{ $vname }}
            $val = try {{ [string]$key.GetValue($vname) }} catch {{ '' }}
            if ($displayName -match [regex]::Escape($query) -or $val -match [regex]::Escape($query)) {{
                $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
                [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='value'; name=$displayName; value=$val }})
            }}
        }}
        # Recurse children
        Get-ChildItem "Registry::$path" -ErrorAction SilentlyContinue | ForEach-Object {{
            if ($results.Count -lt $maxResults) {{ Search-Key $_.Name }}
        }}
    }} catch {{}}
}}

Search-Key '{sanitized_root}'
if ($results.Count -gt 0) {{ $results | ConvertTo-Json -Depth 3 -Compress }} else {{ '[]' }}
"#,
            max = max,
            sanitized_query = sanitized_query,
            sanitized_root = sanitized_root,
        );

        let raw = run_powershell(&script)?;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "[]" {
            return Ok(vec![]);
        }

        let parsed: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?;

        let items = match &parsed {
            serde_json::Value::Array(arr) => arr.clone(),
            serde_json::Value::Object(_) => vec![parsed],
            _ => return Ok(vec![]),
        };

        let results: Vec<RegistrySearchResult> = items
            .iter()
            .filter_map(|v| {
                Some(RegistrySearchResult {
                    path: v.get("path")?.as_str()?.to_string(),
                    match_type: v.get("match_type")?.as_str()?.to_string(),
                    name: v.get("name")?.as_str()?.to_string(),
                    value: v
                        .get("value")
                        .and_then(|val| {
                            if val.is_null() {
                                None
                            } else {
                                Some(val.as_str().unwrap_or("").to_string())
                            }
                        }),
                })
            })
            .collect();

        Ok(results)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

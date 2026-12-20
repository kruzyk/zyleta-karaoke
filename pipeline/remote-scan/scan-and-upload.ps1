# ============================================
# ZYLETA KARAOKE - Scan & Upload Song List
# ============================================
# This script:
# 1. Reads config from scan-config.json (same folder as this script)
# 2. Scans one or more karaoke folders for media files
# 3. Uploads the file list to GitHub (pipeline/input/raw-filelist.json)
# 4. GitHub Actions automatically processes it into the final song list
#
# With -ForceRefresh the script starts one full AI refresh of all songs.
# The upload commit contains [skip ci]. The push trigger stays silent.
# The script then starts update-songs.yml once with force_refresh = true.
# ============================================

param([switch]$ForceRefresh)

$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# --- Logging setup ---
$logFile = Join-Path $scriptDir "scan-log.txt"

function Write-Log {
    param(
        [string]$Message,
        [string]$Level = "INFO"
    )
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $logLine = "[$timestamp] [$Level] $Message"
    Add-Content -Path $logFile -Value $logLine -Encoding UTF8
    switch ($Level) {
        "ERROR"   { Write-Host "  $Message" -ForegroundColor Red }
        "WARN"    { Write-Host "  $Message" -ForegroundColor Yellow }
        "SUCCESS" { Write-Host "  $Message" -ForegroundColor Green }
        "STEP"    { Write-Host "  $Message" -ForegroundColor Cyan }
        default   { Write-Host "  $Message" }
    }
}

# Windows PowerShell 5.1 returns HttpWebResponse. PowerShell 7 returns HttpResponseMessage.
# Both expose StatusCode as an enum. Return $null when the request got no response.
function Get-HttpStatusCode {
    param([Parameter(Mandatory = $true)]$ErrorRecord)
    $response = $ErrorRecord.Exception.Response
    if ($null -eq $response) { return $null }
    try { return [int]$response.StatusCode } catch { return $null }
}

# Read the response body of a failed request in both PowerShell versions.
function Get-HttpErrorBody {
    param([Parameter(Mandatory = $true)]$ErrorRecord)
    if ($ErrorRecord.ErrorDetails -and $ErrorRecord.ErrorDetails.Message) {
        return $ErrorRecord.ErrorDetails.Message
    }
    try {
        $reader = New-Object System.IO.StreamReader($ErrorRecord.Exception.Response.GetResponseStream())
        try { return $reader.ReadToEnd() } finally { $reader.Close() }
    } catch {
        return $null
    }
}

# Start new log session
Add-Content -Path $logFile -Value "" -Encoding UTF8
Add-Content -Path $logFile -Value "============================================" -Encoding UTF8
Write-Log "Rozpoczynam skanowanie i upload"
Write-Log "PowerShell version: $($PSVersionTable.PSVersion)"
Write-Log "OS: $([System.Environment]::OSVersion.VersionString)"

# --- Force TLS 1.2 (older Windows PowerShell defaults to TLS 1.0 which GitHub rejects) ---
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Log "TLS 1.2 wymuszony"
} catch {
    Write-Log "Nie udalo sie wymusic TLS 1.2: $($_.Exception.Message)" "WARN"
}

# --- Load config ---
$configPath = Join-Path $scriptDir "scan-config.json"
if (-not (Test-Path $configPath)) {
    Write-Log "Nie znaleziono pliku konfiguracyjnego: $configPath" "ERROR"
    Write-Log "Skopiuj 'scan-config.example.json' jako 'scan-config.json' i uzupelnij dane." "WARN"
    exit 1
}

try {
    $configRaw = Get-Content $configPath -Raw -Encoding UTF8
    Write-Log "Wczytano config: $configPath"
    $config = $configRaw | ConvertFrom-Json
} catch {
    Write-Log "Blad parsowania scan-config.json: $($_.Exception.Message)" "ERROR"
    Write-Log "Sprawdz czy plik jest poprawnym JSON-em (brak przecinkow na koncu, poprawne cudzyslowy)." "WARN"
    exit 1
}

# --- Resolve folder paths ---
if (-not $config.PSObject.Properties['folderPaths'] -or $config.folderPaths.Count -eq 0) {
    Write-Log "Brak folderPaths w scan-config.json lub tablica jest pusta!" "ERROR"
    Write-Log "Dodaj tablice folderPaths z co najmniej jedna sciezka." "WARN"
    exit 1
}

$folderPaths = @($config.folderPaths)
Write-Log "folderPaths: $($folderPaths.Count) folderow"

$repo = $config.githubRepo
$token = $config.githubToken
$extensions = $config.fileExtensions

foreach ($fp in $folderPaths) {
    Write-Log "  folder: $fp"
}
Write-Log "repo: $repo"
$tokenState = if ([string]::IsNullOrWhiteSpace($token)) { '(pusty)' } else { '(ustawiony)' }
Write-Log "token: $tokenState"
Write-Log "extensions: $($extensions -join ', ')"

# --- Validate config ---
if ([string]::IsNullOrWhiteSpace($repo)) {
    Write-Log "githubRepo jest pusty w scan-config.json!" "ERROR"
    exit 1
}

if ([string]::IsNullOrWhiteSpace($token) -or $token -match "^(ghp_x+|github_pat_x+|ghp_XXX|github_pat_XXX)$") {
    Write-Log "Uzupelnij githubToken w scan-config.json!" "ERROR"
    Write-Log "Utworz token: https://github.com/settings/tokens" "WARN"
    exit 1
}

if (-not $extensions -or $extensions.Count -eq 0) {
    Write-Log "fileExtensions jest puste w scan-config.json!" "ERROR"
    exit 1
}

# Validate each folder path exists
$validFolders = @()
foreach ($fp in $folderPaths) {
    if ([string]::IsNullOrWhiteSpace($fp)) {
        Write-Log "Pusta sciezka w folderPaths -pomijam" "WARN"
        continue
    }
    if (-not (Test-Path $fp)) {
        Write-Log "Folder '$fp' nie istnieje -pomijam" "WARN"
        continue
    }
    $validFolders += $fp
}

if ($validFolders.Count -eq 0) {
    Write-Log "Zaden z podanych folderow nie istnieje!" "ERROR"
    Write-Log "Sprawdz sciezki w scan-config.json. Uzyj podwojnych backslashy: D:\\Karaoke\\Songs" "WARN"
    exit 1
}

Write-Log "Poprawnych folderow: $($validFolders.Count) z $($folderPaths.Count)" "STEP"

# --- Scan all folders ---
# Use List<object> instead of @() += for O(1) append (critical for 9000+ files)
$files = [System.Collections.Generic.List[object]]::new()
$totalAllFiles = 0
# Lowercase the configured extensions once. The filter below compares lowercase names.
$normalizedExtensions = @($extensions | ForEach-Object { $_.ToLowerInvariant() })

foreach ($folder in $validFolders) {
    $folderName = Split-Path -Leaf $folder
    Write-Log "Skanuje folder: $folder" "STEP"

    try {
        $allFiles = Get-ChildItem -Path $folder -Recurse -File -ErrorAction Stop
        $totalAllFiles += $allFiles.Count
        Write-Log "  Wszystkich plikow: $($allFiles.Count)"
    } catch {
        Write-Log "Blad skanowania folderu '$folder': $($_.Exception.Message)" "ERROR"
        continue
    }

    $folderFileCount = 0
    foreach ($f in $allFiles) {
        # Exclude .mp3 on purpose. A CD+G karaoke track is a .cdg file with a paired .mp3 audio file.
        # The .cdg file counts as the song. The .mp3 file would add a duplicate.
        $ext = $f.Extension.ToLowerInvariant()
        if ($ext -in $normalizedExtensions -and $ext -ne '.mp3') {
            $files.Add(@{
                filename     = $f.Name
                sourceFolder = $folderName
            })
            $folderFileCount++
        }
    }

    Write-Log "  Pasujacych plikow muzycznych: $folderFileCount"

    if ($folderFileCount -eq 0) {
        $existingExts = $allFiles | Group-Object { $_.Extension.ToLower() } | Sort-Object Count -Descending | Select-Object -First 5
        foreach ($extGroup in $existingExts) {
            Write-Log "    Znalezione rozszerzenie: $($extGroup.Name) - $($extGroup.Count) plikow"
        }
    }
}

$fileCount = $files.Count

Write-Log "Laczna liczba plikow muzycznych ze wszystkich folderow: $fileCount"

if ($fileCount -eq 0) {
    Write-Log "Nie znaleziono plikow muzycznych w zadnym folderze!" "WARN"
    Write-Log "Sprawdz sciezki i rozszerzenia w scan-config.json" "WARN"
    exit 1
}

Write-Log "Znaleziono $fileCount plikow lacznie" "SUCCESS"

# --- Build JSON payload ---
Write-Log "Buduje JSON payload..." "STEP"

try {
    $payload = @{
        scannedAt    = (Get-Date -Format "o")
        folderPaths  = [array]$validFolders
        totalFiles   = $fileCount
        files        = [array]$files
    } | ConvertTo-Json -Depth 4 -Compress

    $payloadBytes = [System.Text.Encoding]::UTF8.GetBytes($payload)
    $payloadSizeMB = [math]::Round($payloadBytes.Length / 1MB, 2)
    Write-Log "Payload JSON: $payloadSizeMB MB"

    if ($payloadSizeMB -gt 80) {
        Write-Log "Payload za duzy dla GitHub API (limit ~100MB). Za duzo plikow!" "ERROR"
        exit 1
    }

    $base64Content = [Convert]::ToBase64String($payloadBytes)
    $base64SizeMB = [math]::Round($base64Content.Length / 1MB, 2)
    Write-Log "Base64: $base64SizeMB MB"
} catch {
    Write-Log "Blad tworzenia JSON payload: $($_.Exception.Message)" "ERROR"
    Write-Log "Stack trace: $($_.ScriptStackTrace)" "ERROR"
    exit 1
}

# --- Check if file already exists on GitHub (need SHA for update) ---
Write-Log "Lacze z GitHub..." "STEP"

$contentsUrl = "https://api.github.com/repos/$repo/contents/pipeline/input/raw-filelist.json"
# The Git Trees API has no 1 MB limit. The Contents API returns an error for a file over 1 MB.
$treeUrl = "https://api.github.com/repos/$repo/git/trees/master:pipeline/input"
$headers = @{
    "Authorization" = "Bearer $($config.githubToken)"
    "Accept"        = "application/vnd.github.v3+json"
    "User-Agent"    = "ZyletaKaraoke-Scanner/1.0"
}

Write-Log "API URL: $contentsUrl"
Write-Log "Tree URL: $treeUrl"

$existingSha = $null
try {
    $tree = Invoke-RestMethod -Uri $treeUrl -Headers $headers -Method Get -ErrorAction Stop
    $existingEntry = @($tree.tree) | Where-Object { $_.path -eq 'raw-filelist.json' -and $_.type -eq 'blob' } | Select-Object -First 1
    if ($existingEntry) {
        $existingSha = $existingEntry.sha
        Write-Log "Istniejacy plik SHA: $existingSha"
    } else {
        Write-Log "Plik nie istnieje na GitHub - zostanie utworzony"
    }
} catch {
    $statusCode = Get-HttpStatusCode $_
    # Only 404 means the file or its folder is missing. Any other error stops the script.
    if ($statusCode -eq 404) {
        Write-Log "Plik nie istnieje na GitHub (status: $statusCode) - zostanie utworzony"
    } else {
        Write-Log "Nie udalo sie sprawdzic istniejacego pliku na GitHub!" "ERROR"
        Write-Log "HTTP Status: $statusCode" "ERROR"
        Write-Log "Response: $(Get-HttpErrorBody $_)" "ERROR"
        Write-Log "Exception: $($_.Exception.Message)" "ERROR"
        Write-Host ""
        Write-Host "  Sprawdz:" -ForegroundColor Yellow
        Write-Host "  - Czy token jest poprawny i nie wygasl? (401)" -ForegroundColor Yellow
        Write-Host "  - Czy token ma uprawnienie Contents: Read and write? (403)" -ForegroundColor Yellow
        Write-Host "  - Czy GitHub dziala? Przy bledzie 5xx sprobuj ponownie pozniej." -ForegroundColor Yellow
        Write-Host ""
        Write-Host "  Szczegoly bledu w: $logFile" -ForegroundColor Yellow
        exit 1
    }
}

# --- Upload to GitHub ---
Write-Log "Wysylam liste plikow do GitHub..." "STEP"

$commitMessage = "chore: update raw file list [$fileCount files]"
if ($ForceRefresh) {
    # [skip ci] stops the push trigger. The dispatch below starts the one forced run.
    $commitMessage = "$commitMessage [skip ci]"
}

$body = @{
    message = $commitMessage
    content = $base64Content
    branch  = "master"
}

if ($existingSha) {
    $body.sha = $existingSha
}

$jsonBody = $body | ConvertTo-Json -Compress
Write-Log "Request body: $($jsonBody.Length) znakow"

try {
    $response = Invoke-RestMethod -Uri $contentsUrl -Headers $headers -Method Put -Body $jsonBody -ContentType "application/json; charset=utf-8" -ErrorAction Stop
    Write-Log "SUKCES! Lista $fileCount piosenek wyslana do GitHub." "SUCCESS"
    Write-Log "Commit URL: $($response.commit.html_url)"
    Write-Host ""
    Write-Host "  Commit: $($response.commit.html_url)" -ForegroundColor Gray
} catch {
    Write-Log "Nie udalo sie wyslac do GitHub!" "ERROR"
    Write-Log "HTTP Status: $(Get-HttpStatusCode $_)" "ERROR"
    Write-Log "Response: $(Get-HttpErrorBody $_)" "ERROR"
    Write-Log "Exception: $($_.Exception.Message)" "ERROR"
    Write-Log "Stack trace: $($_.ScriptStackTrace)" "ERROR"
    Write-Host ""
    Write-Host "  Sprawdz:" -ForegroundColor Yellow
    Write-Host "  - Czy token jest poprawny i nie wygasl?" -ForegroundColor Yellow
    Write-Host "  - Czy token ma uprawnienie Contents: Read and write?" -ForegroundColor Yellow
    Write-Host "  - Czy repo '$repo' istnieje?" -ForegroundColor Yellow
    Write-Host ""
    Write-Host "  Szczegoly bledu w: $logFile" -ForegroundColor Yellow
    exit 1
}

# --- Start the full AI refresh (only with -ForceRefresh) ---
if ($ForceRefresh) {
    Write-Log "Uruchamiam workflow pelnej aktualizacji (force_refresh)..." "STEP"

    $dispatchBody = @{
        ref    = "master"
        inputs = @{ force_refresh = "true" }
    } | ConvertTo-Json -Depth 3 -Compress

    try {
        Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/actions/workflows/update-songs.yml/dispatches" -Headers $headers -Method Post -Body $dispatchBody -ContentType "application/json; charset=utf-8" -ErrorAction Stop | Out-Null
        Write-Log "Workflow pelnej aktualizacji uruchomiony." "SUCCESS"
        Write-Host ""
        Write-Host "  GitHub Actions przetworzy WSZYSTKIE piosenki ponownie z uzyciem AI." -ForegroundColor Gray
        Write-Host "  Postep: https://github.com/$repo/actions" -ForegroundColor Gray
    } catch {
        Write-Log "Lista zostala wyslana, ale workflow NIE zostal uruchomiony!" "ERROR"
        Write-Log "HTTP Status: $(Get-HttpStatusCode $_)" "ERROR"
        Write-Log "Response: $(Get-HttpErrorBody $_)" "ERROR"
        Write-Log "Exception: $($_.Exception.Message)" "ERROR"
        Write-Host ""
        Write-Host "  Do pelnej aktualizacji token musi miec uprawnienie Actions: Read and write." -ForegroundColor Yellow
        Write-Host "  Commit ma znacznik [skip ci], wiec nic nie uruchomi sie samo." -ForegroundColor Yellow
        Write-Host "  Uruchom workflow 'update-songs' recznie w: https://github.com/$repo/actions" -ForegroundColor Yellow
        Write-Host "  (Run workflow, force_refresh = true)." -ForegroundColor Yellow
        Write-Host ""
        Write-Host "  Szczegoly bledu w: $logFile" -ForegroundColor Yellow
        exit 1
    }
} else {
    Write-Host ""
    Write-Host "  GitHub Actions automatycznie przetworzy liste" -ForegroundColor Gray
    Write-Host "  i zaktualizuje strone w ciagu kilku minut." -ForegroundColor Gray
}

Write-Log "Zakonczono pomyslnie"

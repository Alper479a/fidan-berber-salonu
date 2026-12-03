<#
.SYNOPSIS
    Fidan Berber Salonu - Tam Otomatik Cloudflare Pages + D1 Kurulum ve Yayinlama Betigi
.DESCRIPTION
    Tekrar calistirilabilir (idempotent) sekilde:
      1) Tasinabilir Node.js ve MinGit yollarini PATH'e ekler
      2) Wrangler oturumunu kontrol eder
      3) fidan-berber-db D1 veritabanini bulur veya olusturur
      4) wrangler.toml dosyasindaki database_id alanini gunceller
      5) schema.sql ile uzak D1 tablolarini olusturur
      6) Cloudflare Pages projesini bulur veya olusturur
      7) public/, functions/api/* ve DB baglantisini canliya alir
#>

[CmdletBinding()]
param(
    [string]$ProjectName = "fidan-berber-salonu",
    [string]$DatabaseName = "fidan-berber-db",
    [string]$ProductionBranch = "main"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
} catch {
    # Bazi host ortamlarda OutputEncoding salt okunur olabilir.
}

Set-Location -Path $PSScriptRoot

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Write-Success {
    param([string]$Message)
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-Warn {
    param([string]$Message)
    Write-Host "[UYARI] $Message" -ForegroundColor Yellow
}

function Add-PathIfPresent {
    param([string]$DirPath)
    if ([string]::IsNullOrWhiteSpace($DirPath)) { return }
    if (Test-Path -LiteralPath $DirPath) {
        $currentParts = $env:PATH -split ';'
        if ($currentParts -notcontains $DirPath) {
            $env:PATH = "$DirPath;$env:PATH"
        }
    }
}

function Invoke-WranglerCapture {
    param(
        [string[]]$Arguments
    )
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $outputLines = & npx.cmd --yes wrangler @Arguments 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevPref
    }
    $text = ($outputLines | ForEach-Object { $_.ToString() }) -join [Environment]::NewLine
    return [PSCustomObject]@{
        ExitCode = $exitCode
        Output   = $text
        Lines    = $outputLines
    }
}

# ==============================================================================
# 0. Ortam PATH Ayari (Tasinabilir Node ve MinGit)
# ==============================================================================
Write-Step "Ortam PATH ayarlari ve araclar kontrol ediliyor..."

$candidatePaths = @(
    "C:\Users\engineeralper\AppData\Local\Programs\nodejs",
    (Join-Path $env:LOCALAPPDATA "Programs\nodejs"),
    "C:\Program Files\nodejs",
    "C:\Users\engineeralper\AppData\Local\Microsoft\WinGet\Packages\Git.MinGit_Microsoft.Winget.Source_8wekyb3d8bbwe\cmd",
    "C:\Users\engineeralper\AppData\Local\Programs\MinGit\cmd",
    "C:\Users\engineeralper\AppData\Local\Programs\MinGit\usr\bin",
    (Join-Path $env:LOCALAPPDATA "Programs\MinGit\cmd"),
    (Join-Path $env:LOCALAPPDATA "Programs\MinGit\usr\bin"),
    "C:\Program Files\Git\cmd"
)

foreach ($pathItem in $candidatePaths) {
    Add-PathIfPresent -DirPath $pathItem
}

if (-not (Get-Command "node.exe" -ErrorAction SilentlyContinue) -or -not (Get-Command "npx.cmd" -ErrorAction SilentlyContinue)) {
    Write-Host "[HATA] Node.js veya npx bulunamadi." -ForegroundColor Red
    Write-Host "Beklenen konum: C:\Users\engineeralper\AppData\Local\Programs\nodejs" -ForegroundColor Yellow
    Write-Host "Lutfen Node.js kurulumunu tamamlayip bu betigi yeniden calistirin." -ForegroundColor Yellow
    exit 1
}

Write-Success "Node.js surumu: $(& node -v)"

# ==============================================================================
# 0.1 Wrangler Oturum Kontrolu
# ==============================================================================
Write-Step "Cloudflare Wrangler oturumu kontrol ediliyor..."

$whoamiRes = Invoke-WranglerCapture -Arguments @("whoami")
if ($whoamiRes.ExitCode -ne 0 -or $whoamiRes.Output -match "not authenticated|You are not logged in|OAuth") {
    Write-Host $whoamiRes.Output
    Write-Host ""
    Write-Host "[HATA] Cloudflare hesabina oturum acilmamis gorunuyor." -ForegroundColor Red
    Write-Host "Once su komutu calistirip tarayicidan onay verin:" -ForegroundColor Yellow
    Write-Host "  npx wrangler login" -ForegroundColor White
    exit 1
}

Write-Success "Cloudflare oturumu aktif."

# ==============================================================================
# Adim 1: D1 Veritabani Kontrolu / Olusturma
# ==============================================================================
Write-Step "Adim 1: D1 veritabani ($DatabaseName) kontrol ediliyor..."

$dbUuid = $null
$d1ListRes = Invoke-WranglerCapture -Arguments @("d1", "list", "--json")

if ($d1ListRes.ExitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($d1ListRes.Output)) {
    try {
        # Wrangler JSON oncesinde uyari satiri basarsa ilk '[' veya '{' karakterinden itibaren al
        $jsonStart = $d1ListRes.Output.IndexOf('[')
        if ($jsonStart -ge 0) {
            $jsonText = $d1ListRes.Output.Substring($jsonStart)
            $dbList = $jsonText | ConvertFrom-Json
            $matchedDb = $dbList | Where-Object { $_.name -eq $DatabaseName } | Select-Object -First 1
            if ($matchedDb) {
                $dbUuid = if ($matchedDb.uuid) { $matchedDb.uuid } else { $matchedDb.database_id }
            }
        }
    } catch {
        Write-Warn "d1 list JSON ayristirmasi uyarisi: $($_.Exception.Message)"
    }
}

if (-not [string]::IsNullOrWhiteSpace($dbUuid)) {
    Write-Success "Mevcut D1 veritabani bulundu: $DatabaseName (UUID: $dbUuid)"
} else {
    Write-Host "Veritabani bulunamadi, yeni olusturuluyor: $DatabaseName" -ForegroundColor Gray
    $d1CreateRes = Invoke-WranglerCapture -Arguments @("d1", "create", $DatabaseName)
    Write-Host $d1CreateRes.Output

    if ($d1CreateRes.ExitCode -ne 0) {
        Write-Host "[HATA] D1 veritabani olusturulamadi." -ForegroundColor Red
        exit 1
    }

    $uuidMatch = [regex]::Match($d1CreateRes.Output, 'database_id\s*=\s*"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})"')
    if (-not $uuidMatch.Success) {
        $uuidMatch = [regex]::Match($d1CreateRes.Output, '([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})')
    }

    if ($uuidMatch.Success) {
        $dbUuid = $uuidMatch.Groups[1].Value
    } else {
        # Yedek kontrol: tekrar d1 list --json ile bul
        $retryList = Invoke-WranglerCapture -Arguments @("d1", "list", "--json")
        $jsonStart = $retryList.Output.IndexOf('[')
        if ($jsonStart -ge 0) {
            $dbList = ($retryList.Output.Substring($jsonStart)) | ConvertFrom-Json
            $matchedDb = $dbList | Where-Object { $_.name -eq $DatabaseName } | Select-Object -First 1
            if ($matchedDb) {
                $dbUuid = if ($matchedDb.uuid) { $matchedDb.uuid } else { $matchedDb.database_id }
            }
        }
    }

    if ([string]::IsNullOrWhiteSpace($dbUuid)) {
        Write-Host "[HATA] Olusturulan D1 veritabaninin UUID degeri yakalanamadi." -ForegroundColor Red
        exit 1
    }

    Write-Success "D1 veritabani olusturuldu: $DatabaseName (UUID: $dbUuid)"
}

# ==============================================================================
# Adim 2: wrangler.toml Dosyasini Guncelleme
# ==============================================================================
Write-Step "Adim 2: wrangler.toml guncelleniyor..."

$wranglerPath = Join-Path $PSScriptRoot "wrangler.toml"
if (-not (Test-Path -LiteralPath $wranglerPath)) {
    Write-Host "[HATA] wrangler.toml dosyasi bulunamadi: $wranglerPath" -ForegroundColor Red
    exit 1
}

$tomlContent = Get-Content -LiteralPath $wranglerPath -Raw -Encoding UTF8

# Yorum satirina alinmis [[d1_databases]] blogu varsa aktif hale getir
$tomlContent = [regex]::Replace($tomlContent, '(?m)^\s*#\s*(\[\[d1_databases\]\])', '$1')
$tomlContent = [regex]::Replace($tomlContent, '(?m)^\s*#\s*(binding\s*=\s*"DB")', '$1')
$tomlContent = [regex]::Replace($tomlContent, '(?m)^\s*#\s*(database_name\s*=\s*"[^"]+")', '$1')
$tomlContent = [regex]::Replace($tomlContent, '(?m)^\s*#\s*(database_id\s*=\s*"[^"]+")', '$1')

if ($tomlContent -match '(?m)^\s*database_id\s*=\s*"[^"]*"') {
    $tomlContent = [regex]::Replace(
        $tomlContent,
        '(?m)^(\s*database_id\s*=\s*)"[^"]*"',
        "`$1`"$dbUuid`""
    )
} else {
    $d1Block = @"

[[d1_databases]]
binding = "DB"
database_name = "$DatabaseName"
database_id = "$dbUuid"
"@
    $tomlContent = $tomlContent.TrimEnd() + [Environment]::NewLine + $d1Block + [Environment]::NewLine
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($wranglerPath, $tomlContent, $utf8NoBom)
Write-Success "wrangler.toml icindeki database_id guncellendi: $dbUuid"

# ==============================================================================
# Adim 3: Uzak D1 Tablolarini Olusturma (schema.sql)
# ==============================================================================
Write-Step "Adim 3: schema.sql uzak D1 veritabanina uygulaniyor..."

$schemaPath = Join-Path $PSScriptRoot "schema.sql"
if (-not (Test-Path -LiteralPath $schemaPath)) {
    Write-Host "[HATA] schema.sql dosyasi bulunamadi: $schemaPath" -ForegroundColor Red
    exit 1
}

$execRes = Invoke-WranglerCapture -Arguments @("d1", "execute", $DatabaseName, "--remote", "--file=schema.sql", "-y")
Write-Host $execRes.Output

if ($execRes.ExitCode -ne 0) {
    Write-Host "[HATA] schema.sql uzak D1 veritabanina uygulanamadi." -ForegroundColor Red
    exit 1
}

Write-Success "Tablolar (appointments, blocked_slots) ve indeksler hazir."

# ==============================================================================
# Adim 4: Cloudflare Pages Projesi Kontrolu / Olusturma
# ==============================================================================
Write-Step "Adim 4: Cloudflare Pages projesi ($ProjectName) kontrol ediliyor..."

$projectExists = $false
$projListRes = Invoke-WranglerCapture -Arguments @("pages", "project", "list")

if ($projListRes.ExitCode -eq 0 -and $projListRes.Output -match "(?m)(?:^|\s|\|)$([regex]::Escape($ProjectName))(?:\s|\||$)") {
    $projectExists = $true
}

if ($projectExists) {
    Write-Success "Mevcut Cloudflare Pages projesi kullanilacak: $ProjectName"
} else {
    Write-Host "Pages projesi bulunamadi, olusturuluyor: $ProjectName" -ForegroundColor Gray
    $projCreateRes = Invoke-WranglerCapture -Arguments @("pages", "project", "create", $ProjectName, "--production-branch=$ProductionBranch")
    Write-Host $projCreateRes.Output

    if ($projCreateRes.ExitCode -ne 0) {
        if ($projCreateRes.Output -match "already exists|taken|8000007|in use") {
            $suffix = Get-Random -Minimum 100 -Maximum 999
            $altProjectName = "$ProjectName-$suffix"
            Write-Warn "'$ProjectName' adi baska bir hesapta kullaniliyor olabilir. Alternatif ad deneniyor: $altProjectName"
            $altCreateRes = Invoke-WranglerCapture -Arguments @("pages", "project", "create", $altProjectName, "--production-branch=$ProductionBranch")
            Write-Host $altCreateRes.Output
            if ($altCreateRes.ExitCode -ne 0) {
                Write-Host "[HATA] Cloudflare Pages projesi olusturulamadi." -ForegroundColor Red
                exit 1
            }
            $ProjectName = $altProjectName
            # wrangler.toml icindeki name alanini da yeni proje adiyla esitle
            $tomlUpdated = Get-Content -LiteralPath $wranglerPath -Raw -Encoding UTF8
            $tomlUpdated = [regex]::Replace($tomlUpdated, '(?m)^(\s*name\s*=\s*)"[^"]*"', "`$1`"$ProjectName`"")
            [System.IO.File]::WriteAllText($wranglerPath, $tomlUpdated, $utf8NoBom)
        } else {
            Write-Host "[HATA] Cloudflare Pages projesi olusturulamadi." -ForegroundColor Red
            exit 1
        }
    }

    Write-Success "Cloudflare Pages projesi hazir: $ProjectName"
}

# ==============================================================================
# Adim 5: Canliya Alma (Deploy)
# ==============================================================================
Write-Step "Adim 5: Site, Functions API ve D1 baglantisi canliya aliniyor..."

$deployRes = Invoke-WranglerCapture -Arguments @(
    "pages", "deploy",
    "--project-name=$ProjectName",
    "--branch=$ProductionBranch",
    "--commit-dirty=true"
)
Write-Host $deployRes.Output

if ($deployRes.ExitCode -ne 0) {
    Write-Host "[HATA] Cloudflare Pages yayinlama (deploy) islemi basarisiz oldu." -ForegroundColor Red
    exit 1
}

$urlMatches = [regex]::Matches($deployRes.Output, 'https://[a-zA-Z0-9.-]+\.pages\.dev(?:/[^\s]*)?')
$deployUrl = if ($urlMatches.Count -gt 0) { $urlMatches[0].Value } else { "https://$ProjectName.pages.dev" }
$prodUrl = "https://$ProjectName.pages.dev"

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  FIDAN BERBER SALONU BASARIYLA CANLIYA ALINDI!" -ForegroundColor Green
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  Ana Site Adresi     : $prodUrl" -ForegroundColor White
Write-Host "  Son Dagitim Onizleme: $deployUrl" -ForegroundColor Gray
Write-Host "  D1 Veritabani       : $DatabaseName ($dbUuid)" -ForegroundColor Gray
Write-Host "  API Uclari          : $prodUrl/api/appointments" -ForegroundColor Gray
Write-Host "                        $prodUrl/api/admin" -ForegroundColor Gray
Write-Host "======================================================================" -ForegroundColor Green
Write-Host ""
Write-Host "Hatirlatma: Varsayilan yonetici PIN kodunu (1453) degistirmek icin:" -ForegroundColor Yellow
Write-Host "  npx wrangler pages secret put ADMIN_PIN --project-name=$ProjectName" -ForegroundColor White

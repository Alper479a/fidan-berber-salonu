@echo off
chcp 65001 >nul
title Fidan Berber Salonu - Cloudflare Sunucu Kurulumu
cd /d "%~dp0"

set "PATH=C:\Users\engineeralper\AppData\Local\Programs\nodejs;C:\Users\engineeralper\AppData\Local\Microsoft\WinGet\Packages\Git.MinGit_Microsoft.Winget.Source_8wekyb3d8bbwe\cmd;C:\Users\engineeralper\AppData\Local\Programs\gh\bin;%PATH%"

echo ======================================================================
echo   FIDAN BERBER SALONU - UCRETSIZ CLOUDFLARE SUNUCU KURULUMU
echo ======================================================================
echo.

call npx.cmd wrangler whoami >nul 2>&1
if errorlevel 1 (
    echo [1/2] Tarayicida Cloudflare giris/onay ekrani aciliyor...
    echo       Lutfen acilan sayfada giris yapip "Allow" butonuna tiklayin.
    echo.
    call npx.cmd wrangler login
    if errorlevel 1 (
        echo.
        echo [HATA] Cloudflare oturumu tamamlanamadi. Lutfen tekrar deneyin.
        pause
        exit /b 1
    )
)

echo.
echo [2/2] D1 Veritabani ve ucretsiz pages.dev sunucusu kuruluyor...
powershell -ExecutionPolicy Bypass -File "%~dp0deploy-cloudflare.ps1"
if errorlevel 1 (
    pause
    exit /b 1
)

git add wrangler.toml >nul 2>&1
git commit -m "chore: Cloudflare D1 database_id guncellendi" >nul 2>&1
git push origin main >nul 2>&1

echo.
pause

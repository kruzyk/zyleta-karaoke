@echo off
chcp 65001 >nul
echo.
echo  ======================================
echo    ZYLETA KARAOKE - PELNA AKTUALIZACJA
echo  ======================================
echo.
echo  UWAGA: Ten skrypt wymusza ponowne przetworzenie
echo  danych przez AI dla WSZYSTKICH piosenek
echo  (kraj, jezyk, rok). Przy duzej bazie moze to
echo  potrwac dlugo i zuzyc limity API.
echo.
echo  Uzyj tego skryptu TYLKO jesli chcesz odswiezyc
echo  metadane istniejacych piosenek.
echo.
echo  Do zwyklej aktualizacji uzyj: aktualizuj-liste.bat
echo.

set /p CONFIRM="Czy na pewno chcesz kontynuowac? (T/N): "
if /i not "%CONFIRM%"=="T" (
    echo  Anulowano.
    pause
    exit /b 0
)

echo.

REM Check if PowerShell is available
where powershell >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo  BLAD: PowerShell nie jest zainstalowany!
    pause
    exit /b 1
)

if not exist "%~dp0scan-and-upload.ps1" (
    echo  BLAD: Nie znaleziono pliku scan-and-upload.ps1!
    pause
    exit /b 1
)

if not exist "%~dp0scan-config.json" (
    echo  BLAD: Nie znaleziono pliku scan-config.json!
    pause
    exit /b 1
)

REM Scan, upload, and start the forced workflow. The PowerShell script does all three steps.
powershell -ExecutionPolicy Bypass -File "%~dp0scan-and-upload.ps1" -ForceRefresh

if %ERRORLEVEL% neq 0 (
    echo.
    echo  Pelna aktualizacja nie powiodla sie.
    echo  Szczegoly bledu w pliku: scan-log.txt
    pause
    exit /b 1
)

echo.
echo  Lista plikow wyslana i workflow pelnej aktualizacji uruchomiony.
echo.
pause

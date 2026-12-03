@echo off
setlocal EnableExtensions
title Heavy Moose - Approved Album Tracks Inventory

set "MUSIC_ROOT=C:\Heavy Moose\Approved Album Tracks"
set "REPORT_FOLDER=C:\Heavy Moose\Approved Album Audit"

echo.
echo HEAVY MOOSE / APPROVED ALBUM TRACKS
echo -----------------------------------
echo Approved audio: "%MUSIC_ROOT%"
echo Read-only inventory: "%REPORT_FOLDER%"
echo.
echo Nothing in the source folder will be modified or uploaded.
echo.

if not exist "%MUSIC_ROOT%\" (
  echo ERROR: Approved Album Tracks folder not found.
  echo Please verify the folder exists at the path above.
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not available.
  echo Open a terminal with Node.js installed, or use the existing Heavy Moose development environment.
  pause
  exit /b 1
)

node "%~dp0audit-listen-library.cjs" "%MUSIC_ROOT%" --out "%REPORT_FOLDER%"
if errorlevel 1 (
  echo ERROR: Inventory could not complete. Source recordings were not changed.
  pause
  exit /b 1
)

echo.
echo Reports are ready. Please share summary.md, inventory.csv,
echo and album-suggestions.json for review before publishing.
echo.
if exist "%REPORT_FOLDER%\summary.md" start "" "%REPORT_FOLDER%"
pause

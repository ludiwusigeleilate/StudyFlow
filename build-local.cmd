@echo off
setlocal
cd /d "%~dp0"
call npm.cmd run build:local
set "build_exit=%errorlevel%"
if "%build_exit%"=="0" (
  echo Build completed. Installer is in the release folder.
  start "" "%~dp0release"
) else (
  echo Build failed. See the error above. Packaging stops when tests fail.
)
pause
exit /b %build_exit%

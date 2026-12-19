@echo off
setlocal
cd /d "%~dp0"
call npm.cmd run build:android:local
set "build_exit=%errorlevel%"
if "%build_exit%"=="0" (
  echo APK completed. File: release\StudyFlow-Android.apk
  start "" "%~dp0release"
) else (
  echo Android build failed. See the error above.
)
pause
exit /b %build_exit%

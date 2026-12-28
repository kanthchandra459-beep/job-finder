@echo off
cd /d "%~dp0"
title Job Finder
where node >nul 2>nul || (echo Job Finder needs Node.js. Install the LTS version from https://nodejs.org, then open this file again. & start https://nodejs.org & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo Your Node.js is too old. Install the LTS version from https://nodejs.org, then open this file again. & pause & exit /b 1)
if not exist node_modules\express (echo Setting up. This happens once. & call npm ci --omit=dev || (echo Setup failed. Check your internet connection. & pause & exit /b 1))
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:4310"
echo Keep this window open while you use Job Finder.
node src\server.js
pause

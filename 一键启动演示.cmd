@echo off
chcp 65001 >nul
cd /d "%~dp0"
node "scripts\demo\start-demo.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败，请检查 Node.js、pnpm 和网络后重试。
  pause
)

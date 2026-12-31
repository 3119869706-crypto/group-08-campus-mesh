@echo off
chcp 65001 >nul
cd /d "%~dp0"
title CampusMesh 样例模式演示
node "scripts\demo\stop-demo.mjs" >nul 2>&1
timeout /t 3 /nobreak >nul
node "scripts\demo\start-demo.mjs"
if errorlevel 1 (
  echo.
  echo 启动失败：请检查 Node.js、pnpm 和网络后重试。
  pause
)

@echo off
chcp 65001 >nul
cd /d "%~dp0"
title CampusMesh 真实 API 演示
node "scripts\demo\stop-demo.mjs" >nul 2>&1
timeout /t 3 /nobreak >nul
node "scripts\demo\start-demo.mjs" --real-api --lan
if errorlevel 1 (
  echo.
  echo 启动失败：请检查 Node.js、pnpm、网络，以及 .env 中的 JXMEDIA_TOKEN / LLM_API_KEY。
  pause
)

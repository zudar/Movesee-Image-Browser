@echo off
chcp 65001 >nul
cd /d "%~dp0"
if exist "node_modules\.bin\electron.cmd" (
    call "node_modules\.bin\electron.cmd" .
) else (
    echo.
    echo 依赖未安装。请先在本目录执行：npm install
    echo.
    pause
)

@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto missing_node
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 goto missing_node
if not exist node_modules\ goto install
goto build
:install
echo 正在安装锁定的依赖，首次运行需要联网……
call npm ci
if errorlevel 1 goto failed
:build
echo 正在构建碎片匣……
call npm run build
if errorlevel 1 goto failed
if not defined PORT set PORT=4317
echo 请在浏览器打开 http://127.0.0.1:%PORT%
echo 保持此窗口运行，按 Ctrl+C 停止服务。
call npm start
if errorlevel 1 goto failed
exit /b 0
:missing_node
echo 请先安装 Node.js 24 或更新版本，然后重新运行。
pause
exit /b 1
:failed
echo 启动未完成，请查看上方错误。若端口被占用，可先访问已运行的本地应用。
pause
exit /b 1

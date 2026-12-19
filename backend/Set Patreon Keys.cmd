@echo off
rem Sends the Patreon app's keys straight to Cloudflare. Nothing is saved on this computer.
cd /d "%~dp0"
set WRANGLER_HIDE_BANNER=true
echo Copy each value from the Sbassbear Polls client on Patreon and paste it here.
echo.
echo 1 of 2: Client ID
call npx wrangler secret put PATREON_CLIENT_ID
echo.
echo 2 of 2: Client Secret
call npx wrangler secret put PATREON_CLIENT_SECRET
echo.
pause

@echo off
rem Sends the Google app's keys straight to Cloudflare. Nothing is saved on this computer.
cd /d "%~dp0"
set WRANGLER_HIDE_BANNER=true
echo 1 of 3: Google Client ID
call npx wrangler secret put GOOGLE_CLIENT_ID
echo.
echo 2 of 3: Google Client Secret
call npx wrangler secret put GOOGLE_CLIENT_SECRET
echo.
echo 3 of 3: Google address allowed into the poll admin page (commas between several)
call npx wrangler secret put ADMIN_EMAILS
echo.
pause

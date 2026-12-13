@echo off
echo ======================================================
echo   VERIFY LOCAL - LEDGER EXPRESS PRISMA (GOLDEN REF)
echo ======================================================
echo.

echo [1/3] Generating Prisma Client...
call npx prisma generate
if %errorlevel% neq 0 exit /b 1

echo.
echo [2/3] Building TypeScript...
call npm run build
if %errorlevel% neq 0 exit /b 1

echo.
echo [3/3] Running Unit & Security Tests...
call npm test
if %errorlevel% neq 0 exit /b 1

echo.
echo ======================================================
echo   ALL CHECKS PASSED 100%%!
echo ======================================================

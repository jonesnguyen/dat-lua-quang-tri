@echo off
rem Chay may chu Dat lua Quang Tri va tu khoi dong lai neu may chu dung bat ngo.
rem Tac vu "DatLuaQuangTri" trong Task Scheduler goi tep nay khi Windows khoi dong (xem scripts\cai-dat-vps.ps1).
setlocal
cd /d "%~dp0.."
if not exist logs mkdir logs
:loop
rem Nhat ky qua 10 MB thi doi ten thanh ban cu, giu o dia khong bi day.
if exist logs\may-chu.log for %%F in (logs\may-chu.log) do if %%~zF GTR 10485760 move /y logs\may-chu.log logs\may-chu.cu.log >nul
echo [%date% %time%] Khoi dong may chu >> logs\may-chu.log
node "%~dp0..\server\index.js" >> logs\may-chu.log 2>&1
echo [%date% %time%] May chu dung (ma %errorlevel%), 10 giay nua chay lai >> logs\may-chu.log
rem "timeout" khong chay khi khong co cua so (Task Scheduler), dung ping de cho 10 giay.
ping -n 11 127.0.0.1 >nul
goto loop

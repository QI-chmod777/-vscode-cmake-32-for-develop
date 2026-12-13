@echo off
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%stm32.project.json" (
    echo Not an STM32 Workflow project: %ROOT%
    exit /b 1
)
call :clean_dir "%ROOT%Output"
call :clean_dir "%ROOT%Listing"
rem Locate Keil projects without depending on console code pages.
for /f "delims=" %%P in ('dir /b /s "%ROOT%Project\*.uvprojx" 2^>nul') do (
    call :clean_dir "%%~dpPOutput"
    call :clean_dir "%%~dpPListing"
)
endlocal
exit /b 0

:clean_dir
if not exist "%~1\" exit /b 0
for %%E in (bak ddk edk lst lnp mpf mpj obj omf plg rpt tmp __i crf o d axf tra dep iex htm map) do (
    del /q "%~1\*.%%E" 2>nul
)
del /q "%~1\JLinkLog.txt" 2>nul
exit /b 0

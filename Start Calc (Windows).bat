@echo off
rem Starts the Crystal Noir calc on http://localhost:8124 and opens it.
rem Close this window to stop it.
title Crystal Noir calc
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\serve.ps1" %*
if errorlevel 1 pause

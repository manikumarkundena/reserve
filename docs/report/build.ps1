# Build script for Reserve ABL-2 DBMS Micro Project Report
$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    New-Item -ItemType Directory -Force -Path "build" | Out-Null
    $compiler = if (Get-Command xelatex -ErrorAction SilentlyContinue) { "xelatex" }
                elseif (Test-Path "$env:LOCALAPPDATA\Programs\MiKTeX\miktex\bin\x64\xelatex.exe") { "$env:LOCALAPPDATA\Programs\MiKTeX\miktex\bin\x64\xelatex.exe" }
                elseif (Test-Path "C:\Program Files\MiKTeX\miktex\bin\x64\xelatex.exe") { "C:\Program Files\MiKTeX\miktex\bin\x64\xelatex.exe" }
                else { "pdflatex" }
    Write-Host "Compiling with $compiler (pass 1)..." -ForegroundColor Cyan
    & $compiler -interaction=nonstopmode -output-directory=build main.tex | Out-Null
    Write-Host "Compiling with $compiler (pass 2)..." -ForegroundColor Cyan
    & $compiler -interaction=nonstopmode -output-directory=build main.tex | Out-Null
    Write-Host "Compiling with $compiler (pass 3 for cross-references)..." -ForegroundColor Cyan
    & $compiler -interaction=nonstopmode -output-directory=build main.tex | Out-Null
    Copy-Item "build\main.pdf" "Reserve_ABL2_DBMS_Report.pdf" -Force
    Write-Host "[OK] Built Reserve_ABL2_DBMS_Report.pdf" -ForegroundColor Green
} finally {
    Pop-Location
}

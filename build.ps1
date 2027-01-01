[CmdletBinding()]
param([string]$Build = "$PSScriptRoot/../blood-lens-build", [string]$Out = "$PSScriptRoot/bin")
#Requires -Version 7.3
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$Build = [IO.Path]::GetFullPath($Build)
$Out = [IO.Path]::GetFullPath($Out)
$Native = Join-Path $PSScriptRoot native
New-Item $Build,$Out -ItemType Directory -Force | Out-Null
$env:TMP = $env:TEMP = $env:LOCALAPPDATA = $Build
$env:BLOOD_CACHE_DIR = "$Build/cache"
$env:BLOOD_CPU = "generic"
$env:BLOOD_OFFLINE = "1"
$env:BLOOD_CC = (Get-Command clang-23.exe).Source
Push-Location $Native
try {
    llvm-rc.exe /no-preprocess /fo "$Build/utf8.res" utf8.rc
    llvm-cvtres.exe /machine:x64 "/out:$Build/utf8.o" "$Build/utf8.res"
    clang-23.exe -O3 -Wall -Wextra -c winio.c -o "$Build/io.o"
} finally { Pop-Location }
Push-Location "$PSScriptRoot/src"
try {
    blood check
    $ir = "$Build/ir"
    blood build --release --emit ir -o $ir
    $units = Get-Content "$ir/MANIFEST.txt" | ForEach-Object {
        if ($_ -match '^(\d{4}-\S+\.ll) ') { "$ir/$($Matches[1])" }
    }
    if (!$units) { throw "No Blood LLVM units in $ir" }
    $units | ForEach-Object -Parallel {
        $ErrorActionPreference = 'Stop'
        $PSNativeCommandUseErrorActionPreference = $true
        clang-23.exe -O3 -Wno-override-module -c $_ -o "$_.obj"
    } -ThrottleLimit 6
    $objects = $units | ForEach-Object { "$_.obj" }
    clang-23.exe -O3 @objects "$Build/io.o" "$Build/utf8.o" -o "$Out/blood-lens.exe" -lpsapi -lsynchronization -lws2_32 -lbcrypt -luserenv -lntdll -lshell32 -ladvapi32 -luser32 -liphlpapi "-Wl,--gc-sections" "-Wl,--stack,16777216" -s
} finally { Pop-Location }
Write-Host "Built $Out/blood-lens.exe"

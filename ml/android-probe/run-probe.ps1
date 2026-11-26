# N3: install the probe APK, push the model, start the app and print what it logs.
#   .\run-probe.ps1 -Model C:\path\gemma3-270m-it-q8.litertlm [-ExpectedSha256 <hex>]
# Needs: a phone with USB debugging (adb sees it), the Android SDK in C:\Users\User\Android\Sdk.
param(
    [Parameter(Mandatory = $true)][string]$Model,
    [string]$ExpectedSha256 = "",
    [string]$Adb = "C:\Users\User\Android\Sdk\platform-tools\adb.exe",
    [string]$Apk = "$PSScriptRoot\app\build\outputs\apk\debug\app-debug.apk"
)
$ErrorActionPreference = "Stop"

if (-not (Test-Path $Model)) { throw "model file not found: $Model" }
$size = (Get-Item $Model).Length
$sha = (Get-FileHash $Model -Algorithm SHA256).Hash.ToLower()
"model: $Model, $([math]::Round($size / 1MB, 1)) MB, sha256 $sha"
if ($ExpectedSha256 -and $sha -ne $ExpectedSha256.ToLower()) { throw "SHA-256 does not match the expected value" }

$devices = (& $Adb devices) | Select-Object -Skip 1 | Where-Object { $_ -match "\sdevice$" }
if (-not $devices) { throw "no device: connect the phone, enable USB debugging and allow this computer" }
"device: " + ((& $Adb shell getprop ro.product.manufacturer) + " " + (& $Adb shell getprop ro.product.model) + ", Android " + (& $Adb shell getprop ro.build.version.release) + ", abi " + (& $Adb shell getprop ro.product.cpu.abi))

& $Adb install -r $Apk
& $Adb shell mkdir -p /data/local/tmp/llm
& $Adb push $Model /data/local/tmp/llm/gemma270.litertlm
& $Adb logcat -c
& $Adb shell am start -n kz.sapar.probe/.ProbeActivity | Out-Null
"Probe started on the phone: tap 'Load model', then 'Run 5 samples'. Log (Ctrl+C to stop):"
& $Adb logcat -s SaparProbe:I

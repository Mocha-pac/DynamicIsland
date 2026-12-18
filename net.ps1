# Wi-Fi helper for Dynamic Island (run once per request, prints one JSON line).
#   net.ps1 list            -> {"nets":[{ssid,signal,secure,saved,current}]}
#   net.ps1 connect <name>  -> {"ok":true|false,"msg":...}
param([string]$Action = 'list', [string]$Name = '')
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Netsh([string]$a) { cmd /c "chcp 65001 >nul & netsh $a" }
function Out-Json($o) {
  $j = $o | ConvertTo-Json -Compress -Depth 5
  # keep the output ASCII so names like "muham's iPhone" survive any code page
  $j = [regex]::Replace($j, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  [Console]::Out.WriteLine($j)
}

if ($Action -eq 'connect') {
  $out = (Netsh "wlan connect name=`"$Name`"") -join ' '
  Out-Json @{ ok = ($out -match 'success'); msg = $out.Trim() }
  exit
}

# try a fresh scan first (WinRT); fall back to the cached list if it is not allowed
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Devices.WiFi.WiFiAdapter, Windows.Devices.WiFi, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  $asAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
  $acc = $asTask.MakeGenericMethod([Windows.Devices.WiFi.WiFiAccessStatus]).Invoke($null, @([Windows.Devices.WiFi.WiFiAdapter]::RequestAccessAsync()))
  $null = $acc.Wait(3000)
  if ("$($acc.Result)" -eq 'Allowed') {
    $t = $asTask.MakeGenericMethod([System.Collections.Generic.IReadOnlyList[Windows.Devices.WiFi.WiFiAdapter]]).Invoke($null, @([Windows.Devices.WiFi.WiFiAdapter]::FindAllAdaptersAsync()))
    $null = $t.Wait(3000)
    foreach ($ad in $t.Result) { $null = $asAction.Invoke($null, @($ad.ScanAsync())).Wait(5000) }
  }
} catch {}

$saved = @(Netsh 'wlan show profiles' | ForEach-Object { if ($_ -match 'All User Profile\s*:\s(.*)$') { $Matches[1] } })
$current = ''
Netsh 'wlan show interfaces' | ForEach-Object { if ($_ -match '^\s+SSID\s+:\s(.*)$') { $current = $Matches[1].Trim() } }

$nets = @{}; $cur = $null
foreach ($line in (Netsh 'wlan show networks mode=bssid')) {
  if ($line -match '^SSID \d+\s*:\s?(.*)$') {
    $ssid = $Matches[1].Trim()
    $cur = if ($ssid) { if (-not $nets[$ssid]) { $nets[$ssid] = @{ ssid = $ssid; signal = 0; secure = $true } }; $nets[$ssid] } else { $null }
  } elseif ($cur -and $line -match '^\s+Authentication\s*:\s(.*)$') {
    $cur.secure = $Matches[1].Trim() -ne 'Open'
  } elseif ($cur -and $line -match '^\s+Signal\s*:\s(\d+)%') {
    $cur.signal = [Math]::Max($cur.signal, [int]$Matches[1])
  }
}
$list = @($nets.Values | ForEach-Object {
  $n = $_
  $prof = $saved | Where-Object { $_.Trim() -eq $n.ssid } | Select-Object -First 1
  @{ ssid = $n.ssid; signal = $n.signal; secure = $n.secure; saved = [bool]$prof; profile = "$prof"; current = ($n.ssid -eq $current) }
} | Sort-Object { -not $_.current }, { -$_.signal })
Out-Json @{ nets = $list; current = $current }

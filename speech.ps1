# Robo voice listener (offline, Windows speech recognizer).
# Prints JSON lines: ready | wake | partial{text} | command{text} | timeout | error{message}
# stdin commands: listen | cancel | pause | resume
param([string]$Name = 'Robo', [string]$TestWav = '')
$ErrorActionPreference = 'Stop'
function Send($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

try {
  Add-Type -AssemblyName System.Speech
  $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine([Globalization.CultureInfo]'en-US')
  if ($TestWav) { $eng.SetInputToWaveFile($TestWav) } else { $eng.SetInputToDefaultAudioDevice() }

  $n = $Name.Trim()
  $aliases = @($n)
  if ($n -ieq 'robo') { $aliases += 'robot'; $aliases += 'roboh' }
  $phrases = foreach ($a in $aliases) { "hey $a"; "okay $a"; "hi $a"; $a }
  $wakes = New-Object System.Speech.Recognition.Choices
  foreach ($p in $phrases) { $wakes.Add([string]$p) }

  $g1 = New-Object System.Speech.Recognition.Grammar((New-Object System.Speech.Recognition.GrammarBuilder($wakes)))
  $g1.Name = 'wake'
  $gb2 = New-Object System.Speech.Recognition.GrammarBuilder($wakes); $gb2.AppendDictation()
  $g2 = New-Object System.Speech.Recognition.Grammar($gb2); $g2.Name = 'wakecmd'
  $g3 = New-Object System.Speech.Recognition.DictationGrammar; $g3.Name = 'dict'
  $eng.LoadGrammar($g1); $eng.LoadGrammar($g2); $eng.LoadGrammar($g3)

  $null = Register-ObjectEvent -InputObject $eng -EventName SpeechRecognized -SourceIdentifier rec
  $null = Register-ObjectEvent -InputObject $eng -EventName SpeechHypothesized -SourceIdentifier hyp
  $null = Register-ObjectEvent -InputObject $eng -EventName RecognizeCompleted -SourceIdentifier done
  $eng.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
} catch {
  Send @{ type = 'error'; message = $_.Exception.Message }
  exit 1
}

$aliasRx = ($aliases | ForEach-Object { [regex]::Escape($_) }) -join '|'
$wakeRx = "^\s*(hey|okay|ok|hi)?\s*($aliasRx)\b[\s,.!?]*"
$mode = 'idle'; $until = [datetime]::MinValue; $paused = $false
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
Send @{ type = 'ready'; name = $n }

function StartListen { $script:mode = 'listen'; $script:until = (Get-Date).AddSeconds(8) }

while ($true) {
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($null -eq $cmd -and -not $TestWav) { exit }
    switch (("$cmd").Trim()) {
      'listen' { StartListen; Send @{ type = 'wake'; manual = $true } }
      'cancel' { $mode = 'idle' }
      'pause'  { $paused = $true }
      'resume' { $paused = $false }
    }
    if ($null -ne $cmd) { $pending = $stdin.ReadLineAsync() }
  }

  foreach ($ev in @(Get-Event -ErrorAction SilentlyContinue)) {
    Remove-Event -EventIdentifier $ev.EventIdentifier
    if ($ev.SourceIdentifier -eq 'done') { if ($TestWav) { Send @{ type = 'end' }; exit } ; continue }
    $r = $ev.SourceEventArgs.Result
    if (-not $r -or $paused) { continue }
    $text = $r.Text; $conf = [math]::Round($r.Confidence, 2); $g = $r.Grammar.Name

    if ($ev.SourceIdentifier -eq 'hyp') {
      if ($mode -eq 'listen' -and $g -eq 'dict') { Send @{ type = 'partial'; text = $text } }
      continue
    }

    $isWake = $text -match $wakeRx
    $rest = ($text -replace $wakeRx, '').Trim()
    if ($mode -eq 'listen' -and -not $isWake) {
      if ($conf -ge 0.2 -and $text.Trim()) { Send @{ type = 'command'; text = $text; conf = $conf }; $mode = 'idle' }
    } elseif ($isWake -and (($g -eq 'wake' -and $conf -ge 0.6) -or ($g -ne 'wake' -and $conf -ge 0.35))) {
      if ($rest.Split(' ').Count -ge 1 -and $rest.Length -gt 1) {
        Send @{ type = 'wake' }; Send @{ type = 'command'; text = $rest; conf = $conf }; $mode = 'idle'
      } else {
        Send @{ type = 'wake' }; StartListen
      }
    }
  }

  if ($mode -eq 'listen' -and (Get-Date) -gt $until) { $mode = 'idle'; Send @{ type = 'timeout' } }
  Start-Sleep -Milliseconds 60
}

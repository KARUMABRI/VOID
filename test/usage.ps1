# Average use of whole process trees, as Task Manager counts it.
param([string]$Roots, [int]$Seconds = 15)
$cores = [Environment]::ProcessorCount
function Get-Tree {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, KernelModeTime, UserModeTime
  $trees = @{}
  foreach ($root in $Roots.Split('+')) {
    $ids = [Collections.Generic.HashSet[int]]::new(); [void]$ids.Add([int]$root)
    do { $n = $ids.Count; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId)) { [void]$ids.Add([int]$p.ProcessId) } } } while ($ids.Count -gt $n)
    $cpu = 0; foreach ($p in $all) { if ($ids.Contains([int]$p.ProcessId)) { $cpu += $p.KernelModeTime + $p.UserModeTime } }
    $trees[$root] = @{ ids = $ids; cpu = $cpu }
  }
  $trees
}
function Get-Gpu {
  $sum = @{}
  foreach ($e in Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUEngine) {
    if ($e.Name -match '^pid_(\d+)_.*engtype_(.+)$') { $sum["$($Matches[1])|$($Matches[2])|$($e.Name)"] = @([double]$e.UtilizationPercentage, [double]$e.Timestamp_Sys100NS) }
  }
  $sum
}
$t0 = Get-Date; $a = Get-Tree; $g0 = Get-Gpu
$ram = @{}; $peak = @{}; $n = 0
do {
  Start-Sleep -Seconds 3
  $mem = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate, Name | Where-Object Name -ne '_Total'
  $trees = Get-Tree; $n++
  foreach ($r in $trees.Keys) { $s = 0; foreach ($m in $mem) { if ($trees[$r].ids.Contains([int]$m.IDProcess)) { $s += $m.WorkingSetPrivate } }; $ram[$r] += $s; if ($s -gt $peak[$r]) { $peak[$r] = $s } }
} while (((Get-Date) - $t0).TotalSeconds -lt $Seconds)
$g1 = Get-Gpu; $b = Get-Tree; $dt = ((Get-Date) - $t0).TotalSeconds
$video = Get-CimInstance Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory
$out = @{}
foreach ($r in $b.Keys) {
  $gpu = @{}
  foreach ($k in $g1.Keys) { $id, $type, $null = $k.Split('|'); if ($b[$r].ids.Contains([int]$id) -and $g0.ContainsKey($k)) { $d = $g1[$k][1] - $g0[$k][1]; if ($d -gt 0) { $gpu[$type] += 100 * ($g1[$k][0] - $g0[$k][0]) / $d } } }
  $vram = 0; foreach ($v in $video) { if ($v.Name -match '^pid_(\d+)_' -and $b[$r].ids.Contains([int]$Matches[1])) { $vram += $v.DedicatedUsage } }
  $busy = @{}; foreach ($k in $gpu.Keys) { if ($gpu[$k] -ge 0.05) { $busy[$k] = [math]::Round($gpu[$k], 1) } }
  $out[$r] = @{ ramMB = [math]::Round($ram[$r] / $n / 1MB); peakMB = [math]::Round($peak[$r] / 1MB); cpu = [math]::Round(($b[$r].cpu - $a[$r].cpu) / 1e7 / $dt / $cores * 100, 2); gpu = $busy; vramMB = [math]::Round($vram / 1MB); processes = $b[$r].ids.Count }
}
$out | ConvertTo-Json -Depth 4 -Compress

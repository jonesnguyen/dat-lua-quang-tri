<#
Cài "Đất lửa Quảng Trị" lên VPS Windows Server: web, PostgreSQL và hướng dẫn viên AI
(Claude API qua Internet, hoặc mô hình chạy ngay trên máy chủ).

Mở PowerShell bằng "Run as Administrator", vào thư mục dự án (vd C:\DatLuaQuangTri) rồi chạy:
  powershell -ExecutionPolicy Bypass -File scripts\cai-dat-vps.ps1 -TenMien datlua.ten-mien-cua-ban.vn

Tùy chọn:
  -MoHinh claude  dùng Claude API, không nạp mô hình nào vào máy chủ: hợp VPS yếu, tốn phí theo câu hỏi.
                  Chưa có khóa thì lệnh này hỏi rồi lưu vào .env. Khi .env đã có ANTHROPIC_API_KEY thì tự chọn mức này.
  -MoHinh vps     Qwen3.5 2B, 1,2 GB, chạy trên máy chủ (mặc định khi chưa có khóa Claude, hợp VPS 4 GB RAM, 2 vCPU)
  -MoHinh nhe     Qwen3.5 0,8B, 0,5 GB (khi VPS thiếu RAM; nhanh hơn nhưng hay sai hơn)
  -MoHinh khong   không dùng AI: chatbot chỉ trả lời bằng câu soạn sẵn và trích tài liệu
  -Cong 3000      cổng nội bộ của máy chủ Node (nginx/Apache chuyển tiếp vào đây)

Chép bản mới lên rồi chạy lại đúng lệnh này để cập nhật: giữ nguyên .env, dữ liệu và mô hình đã tải.
#>
param(
  [Parameter(Mandatory = $true)][string]$TenMien,
  [ValidateSet("claude", "vps", "nhe", "khong")][string]$MoHinh = "vps",
  [int]$Cong = 3000
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$TaskName = "DatLuaQuangTri"
$TenMien = $TenMien.Trim().ToLower() -replace '^https?://', '' -replace '/.*$', ''

function Write-Step($text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Invoke-Npm([string[]]$NpmArgs) {
  & npm @NpmArgs
  if ($LASTEXITCODE -ne 0) { throw "Lệnh npm $($NpmArgs -join ' ') bị lỗi (mã $LASTEXITCODE)." }
}

# ---------- Đọc / ghi .env ----------
function Get-EnvValue([string]$Name) {
  if (-not (Test-Path .env)) { return "" }
  $line = Get-Content .env -Encoding UTF8 | Where-Object { $_ -match "^\s*$Name=" } | Select-Object -Last 1
  if ($line) { return ($line -replace "^\s*$Name=", "").Trim() } else { return "" }
}
function Set-EnvValue([string]$Name, [string]$Value) {
  $lines = @(Get-Content .env -Encoding UTF8)
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match "^\s*$Name=") { $lines[$i] = "$Name=$Value"; $found = $true }
  }
  if (-not $found) { $lines += "$Name=$Value" }
  [IO.File]::WriteAllLines((Join-Path $Root ".env"), [string[]]$lines, (New-Object Text.UTF8Encoding $false))
}
function New-Secret([int]$Length) {
  $chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789".ToCharArray()
  $bytes = New-Object byte[] $Length
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

# Không ghi -MoHinh mà .env đã có khóa Claude API thì ưu tiên Claude.
if (-not $PSBoundParameters.ContainsKey("MoHinh") -and (Get-EnvValue "ANTHROPIC_API_KEY")) { $MoHinh = "claude" }
$runsModel = $MoHinh -in @("vps", "nhe")   # có mô hình AI chạy ngay trên máy chủ này

# ---------- Dừng bản đang chạy (khi cập nhật) ----------
function Stop-App {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
  # Task Scheduler chỉ dừng cmd.exe; tắt luôn tiến trình node của đúng thư mục này (web và AI).
  $mine = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
    $_.CommandLine -and $_.CommandLine.ToLower().Contains($Root.ToLower()) -and $_.CommandLine -match 'server[\\/](index|llm-worker)\.js'
  }
  foreach ($p in $mine) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  if ($mine) { Start-Sleep -Seconds 2 }
}

# ---------- 1. Kiểm tra máy ----------
Write-Step "Kiểm tra máy chủ"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Hãy mở PowerShell bằng 'Run as Administrator' rồi chạy lại." }
if ($Root -match '\s') { Write-Warning "Thư mục dự án có dấu cách ($Root). Nên đặt ở thư mục không dấu cách, vd C:\DatLuaQuangTri." }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Chưa có Node.js. Cài bản LTS (22 hoặc 24) từ https://nodejs.org (chọn Windows Installer .msi), mở lại PowerShell rồi chạy lại." }
$nodeVersion = (& node --version).TrimStart("v")
if ([int]($nodeVersion.Split(".")[0]) -lt 20) { throw "Node.js $nodeVersion quá cũ, cần 20 trở lên." }
Write-Host "Node.js $nodeVersion"
if ($runsModel -and -not (Test-Path "$env:WINDIR\System32\vcruntime140_1.dll")) {
  throw "Thiếu Microsoft Visual C++ Redistributable (x64), thư viện chạy AI cần nó. Tải và cài từ https://aka.ms/vs/17/release/vc_redist.x64.exe rồi chạy lại."
}
$os = Get-CimInstance Win32_OperatingSystem
$ramGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
$freeGB = [math]::Round($os.FreePhysicalMemory / 1MB, 1)
$cpus = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
Write-Host "RAM $ramGB GB (còn trống $freeGB GB), $cpus vCPU"
if ($MoHinh -eq "vps" -and $freeGB -lt 1.8) {
  Write-Warning "RAM trống dưới 1,8 GB. Mô hình Qwen3.5 2B cần khoảng 1,4 GB khi chạy. Nếu máy chậm hoặc AI hay dừng, chạy lại với -MoHinh nhe."
}

# ---------- 2. Cấu hình .env ----------
Write-Step "Cấu hình .env"
if (-not (Test-Path .env)) { Copy-Item .env.example .env; Write-Host "Đã tạo .env từ .env.example" }
Set-EnvValue "HOST" "127.0.0.1"          # chỉ nginx/Apache trên chính máy này vào được, người ngoài không vào thẳng cổng Node
Set-EnvValue "PORT" "$Cong"
Set-EnvValue "TRUST_PROXY" "true"        # lấy IP thật của học sinh từ nginx/Apache để giới hạn tần suất đúng
Set-EnvValue "ALLOWED_ORIGINS" "https://$TenMien"
$models = @{ vps = "models/Qwen3.5-2B-Q4_0.gguf"; nhe = "models/Qwen3.5-0.8B-Q4_0.gguf" }
if ($MoHinh -eq "claude") {
  Set-EnvValue "AI_PROVIDER" "claude"
  if (-not (Get-EnvValue "ANTHROPIC_API_KEY")) {
    Write-Host "Tạo khóa Claude API ở https://platform.claude.com/keys/api-keys rồi dán vào đây (chữ dán vào không hiện ra)."
    $secure = Read-Host "Khóa Claude API (bỏ trống nếu muốn tự điền sau vào .env, dòng ANTHROPIC_API_KEY)" -AsSecureString
    $key = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    if ("$key".Trim()) { Set-EnvValue "ANTHROPIC_API_KEY" $key.Trim() }
  }
  if (-not (Get-EnvValue "CLAUDE_DAILY_LIMIT")) { Set-EnvValue "CLAUDE_DAILY_LIMIT" "500" }   # số câu Claude trả lời tối đa mỗi ngày
} elseif ($MoHinh -eq "khong") {
  Set-EnvValue "AI_PROVIDER" "basic"
} else {
  Set-EnvValue "AI_PROVIDER" "local"
  Set-EnvValue "LOCAL_MODEL_PATH" $models[$MoHinh]
  Set-EnvValue "LOCAL_AI_GPU" "false"    # VPS không có card đồ họa: chạy thẳng bằng CPU
}
$newPassword = $null
if (-not (Get-EnvValue "TEACHER_PASSWORD")) { $newPassword = New-Secret 18; Set-EnvValue "TEACHER_PASSWORD" $newPassword }

# ---------- 3. Cơ sở dữ liệu ----------
Write-Step "Kiểm tra PostgreSQL"
function Test-Database {
  $env:DLQT_DB = Get-EnvValue "DATABASE_URL"
  & node -e "const pg=require('pg');const c=new pg.Client({connectionString:process.env.DLQT_DB});c.connect().then(()=>c.end()).then(()=>process.exit(0),()=>process.exit(1))"
  $ok = ($LASTEXITCODE -eq 0)
  Remove-Item Env:DLQT_DB -ErrorAction SilentlyContinue
  return $ok
}
Stop-App
Write-Step "Cài thư viện (npm ci)"
Invoke-Npm @("ci", "--no-audit", "--no-fund")
if (-not (Test-Database)) {
  $psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $psql) {
    throw "Chưa kết nối được PostgreSQL. Cài PostgreSQL cho Windows (https://www.postgresql.org/download/windows/), nhớ mật khẩu tài khoản postgres, rồi chạy lại lệnh này."
  }
  Write-Host "Chưa có database của trang. Tạo người dùng 'datlua' và database 'datlua' bằng tài khoản postgres."
  $secure = Read-Host "Mật khẩu tài khoản postgres (đặt lúc cài PostgreSQL)" -AsSecureString
  $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  $dbPassword = New-Secret 24
  $exists = & $psql.FullName -U postgres -h localhost -tAc "SELECT 1 FROM pg_roles WHERE rolname='datlua'"
  if ($LASTEXITCODE -ne 0) { Remove-Item Env:PGPASSWORD; throw "Không đăng nhập được PostgreSQL bằng tài khoản postgres." }
  $verb = $(if ($exists -match "1") { "ALTER" } else { "CREATE" })
  & $psql.FullName -U postgres -h localhost -c "$verb USER datlua WITH LOGIN PASSWORD '$dbPassword'" | Out-Null
  $hasDb = & $psql.FullName -U postgres -h localhost -tAc "SELECT 1 FROM pg_database WHERE datname='datlua'"
  if (-not ($hasDb -match "1")) { & $psql.FullName -U postgres -h localhost -c "CREATE DATABASE datlua OWNER datlua ENCODING 'UTF8' TEMPLATE template0" | Out-Null }
  Remove-Item Env:PGPASSWORD
  Set-EnvValue "DATABASE_URL" "postgres://datlua:$dbPassword@localhost:5432/datlua"
  Set-EnvValue "DATABASE_SSL" "false"
  if (-not (Test-Database)) { throw "Đã tạo database nhưng vẫn chưa kết nối được. Kiểm tra dịch vụ postgresql trong services.msc." }
}
Write-Host "PostgreSQL: kết nối được"
Invoke-Npm @("run", "db:init")
Invoke-Npm @("run", "db:seed")

# ---------- 4. Mô hình AI ----------
if ($runsModel) {
  Write-Step "Tải mô hình AI (chỉ tải lần đầu, tải dở thì chạy lại để tải tiếp)"
  Invoke-Npm @("run", "ai:model", "--", $MoHinh)
}

# ---------- 5. Chạy cùng Windows ----------
Write-Step "Đăng ký chạy cùng Windows (Task Scheduler: $TaskName)"
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\cmd.exe" -Argument "/c `"`"$Root\scripts\chay-may-chu.cmd`"`"" -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

Write-Step "Chờ máy chủ chạy"
# Mô hình trên máy chủ cần thời gian nạp; Claude cần vài giây thử kết nối.
function Test-Settled($h) {
  if (-not $h) { return $false }
  if ($h.provider -eq "local") { return ($h.aiState -eq "ready") }
  if ($h.provider -eq "claude") { return ($h.aiState -in @("ready", "error")) }
  return $true
}
$health = $null
for ($i = 0; $i -lt 90 -and -not (Test-Settled $health); $i++) {
  Start-Sleep -Seconds 2
  try { $health = Invoke-RestMethod "http://127.0.0.1:$Cong/api/health" -TimeoutSec 5 } catch { $health = $null }
}
if (-not $health) { throw "Máy chủ chưa chạy. Xem nhật ký: $Root\logs\may-chu.log" }
Write-Host ("Máy chủ chạy: database={0}, chatbot={1}, AI={2} {3} {4}" -f $health.db, $health.chat, $health.provider, $health.model, $health.aiDevice)
if ($MoHinh -eq "claude") {
  if ($health.provider -ne "claude") {
    Write-Warning "Chưa có khóa Claude API nên chatbot chỉ trả lời bằng câu soạn sẵn. Điền khóa vào dòng ANTHROPIC_API_KEY trong $Root\.env rồi chạy lại lệnh này."
  } elseif ($health.aiState -ne "ready") {
    Write-Warning "Chưa dùng được Claude API, chatbot tạm trả lời bằng câu soạn sẵn. Lý do ghi ở $Root\logs\may-chu.log và ở trang giáo viên, thẻ Tổng quan."
  } else {
    Write-Host "Claude API: đã kết nối." -ForegroundColor Green
  }
}

# ---------- 6. Cấu hình nginx/Apache cho tên miền ----------
$outDir = Join-Path $Root "deploy\da-dien"
New-Item -ItemType Directory -Force $outDir | Out-Null
foreach ($name in @("nginx-dat-lua.conf", "apache-dat-lua.conf")) {
  $text = [IO.File]::ReadAllText((Join-Path $Root "deploy\$name")).Replace("TEN-MIEN-CUA-BAN", $TenMien).Replace("127.0.0.1:3000", "127.0.0.1:$Cong")
  [IO.File]::WriteAllText((Join-Path $outDir $name), $text, (New-Object Text.UTF8Encoding $false))
}

Write-Host "`nXONG phần máy chủ Node." -ForegroundColor Green
Write-Host "Việc còn lại:"
Write-Host "  1. Thêm cấu hình chuyển tiếp vào nginx hoặc Apache (đã điền tên miền $TenMien):"
Write-Host "       nginx : $outDir\nginx-dat-lua.conf"
Write-Host "       Apache: $outDir\apache-dat-lua.conf"
Write-Host "     Sửa đường dẫn chứng chỉ HTTPS trong tệp đó, kiểm tra cấu hình rồi nạp lại nginx/Apache."
Write-Host "  2. Mở https://$TenMien để thử, hỏi chatbot một câu."
Write-Host "  3. Nhật ký máy chủ: $Root\logs\may-chu.log"
if ($newPassword) { Write-Host "`nMật khẩu trang giáo viên (https://$TenMien/giao-vien.html): $newPassword  (lưu ở .env, dòng TEACHER_PASSWORD)" -ForegroundColor Yellow }

# Kiểm thử nhóm C trên Windows: cài không cần admin, lối tắt, dữ liệu ở lần mở đầu, cài đè giữ dữ liệu, gỡ sạch.
# Chạy: powershell -ExecutionPolicy Bypass -File tests\windows\install-test.ps1 -Exe release\TroLyPhapLuat-Setup-1.0.0.exe
param([Parameter(Mandatory = $true)][string]$Exe, [string]$OutFile = "test-results\install-test.json")
$ErrorActionPreference = 'Stop'
$results = [ordered]@{}
function Check($name, [bool]$ok, $note = '') { $results[$name] = @{ ok = $ok; note = "$note" }; Write-Host ("[{0}] {1} {2}" -f ($(if ($ok) { 'OK' } else { 'LOI' }), $name, $note)) }
$name = 'Trợ lý Pháp luật & Xét xử'
$appData = Join-Path $env:APPDATA 'TroLyPhapLuat'
$dbFile = Join-Path $appData 'tro-ly-phap-luat.sqlite'
function Find-Uninst { Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayName -like 'Tr*Ph*p lu*t*' } | Select-Object -First 1 }

function Wait-Uninstaller {
  for ($i = 0; $i -lt 120; $i++) {
    $un = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -like "$env:TEMP*" -and ($_.ProcessName -like 'Un_*' -or $_.ProcessName -like 'Au_*') }
    if (-not $un) { return }
    Start-Sleep -Seconds 1
  }
  Write-Host 'Cảnh báo: trình gỡ vẫn chạy sau 120 giây.'
}
function Install-Silent {
  $p = Start-Process -FilePath $Exe -ArgumentList '/S' -PassThru -Wait
  if ($p.ExitCode -ne 0) {
    # Một lần thử lại nếu trình cài thoát lỗi (ví dụ còn tiến trình gỡ cũ đang giữ file).
    Write-Host "Trình cài thoát mã $($p.ExitCode), chờ 10 giây rồi thử lại một lần."
    Wait-Uninstaller; Start-Sleep -Seconds 10
    $p = Start-Process -FilePath $Exe -ArgumentList '/S' -PassThru -Wait
  }
  return $p
}

# Dữ liệu thật của anh (theo lựa chọn của anh ngày 15/12): đổi tên để cất đi, kiểm thử xong trả lại đúng chỗ.
$backup = $null
if (Test-Path $appData) {
  $backup = "$appData.cat-tam-$(Get-Date -Format yyyyMMddHHmmss)"
  $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -like '*TroLyPhapLuat*' -or $_.Path -like '*Tr*Ph*p lu*t*') }
  if ($running) { throw "Ứng dụng đang chạy ($(@($running | ForEach-Object { "$($_.ProcessName) pid=$($_.Id)" }) -join ', ')), nên không cất được thư mục dữ liệu. Đóng ứng dụng rồi chạy lại." }
  Rename-Item -LiteralPath $appData -NewName (Split-Path $backup -Leaf)
  if ((Test-Path $appData) -or -not (Test-Path $backup)) { throw "Không cất được thư mục dữ liệu $appData (ứng dụng có đang mở không?)." }
  Write-Host "Đã cất dữ liệu thật sang $backup"
}
function Restore-UserData {
  if (-not $backup) { return }
  # Thư mục do kiểm thử tạo ra (nếu còn) chỉ chứa dữ liệu kiểm thử: xóa rồi đưa dữ liệu thật về.
  if (Test-Path $appData) { Remove-Item -LiteralPath $appData -Recurse -Force }
  Rename-Item -LiteralPath $backup -NewName (Split-Path $appData -Leaf)
  Write-Host "Đã trả dữ liệu thật về $appData"
}
try {
# Bản cài sót lại từ lần kiểm thử trước bị dừng giữa chừng (chưa có dữ liệu): gỡ im lặng, không đụng dữ liệu.
$old = Find-Uninst
if ($old) {
  $oldUn = ($old.QuietUninstallString, $old.UninstallString | Where-Object { $_ } | Select-Object -First 1)
  Write-Host "Gỡ bản cài sót lại: $oldUn"
  $exeUn = if ($oldUn -match '^"([^"]+)"') { $Matches[1] } else { ($oldUn -split ' /')[0] }
  Start-Process -FilePath $exeUn -ArgumentList '/S', '/currentuser' -Wait | Out-Null
  # Trình gỡ NSIS tự chép sang %TEMP% (Un_*.exe / Au_.exe) rồi chạy tiếp ở đó, nên -Wait trả về sớm.
  # Chờ tiến trình gỡ thật kết thúc, nếu không trình cài mới sẽ chạy đè và có thể sập.
  Wait-Uninstaller
  Start-Sleep -Seconds 3
  if (Find-Uninst) { throw 'Không gỡ được bản cài sót lại từ lần kiểm thử trước.' }
}

# 1. Không chạy với quyền admin (tiến trình hiện tại không ở mức High integrity)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Check 'chay_khong_admin' (-not $isAdmin) "IsAdmin=$isAdmin"
$p = Install-Silent
Check 'cai_dat_exit_0' ($p.ExitCode -eq 0) "exit=$($p.ExitCode)"
$u = Find-Uninst
Check 'co_trong_apps_features' ($null -ne $u) "$($u.DisplayName) $($u.DisplayVersion)"
$inst = $u.InstallLocation; if (-not $inst) { $inst = Split-Path ($u.UninstallString -replace '"', '' -replace ' /currentuser.*$', '') }
Check 'cai_theo_nguoi_dung' ($inst -like "$env:LOCALAPPDATA*") $inst
$appExe = Join-Path $inst 'TroLyPhapLuat.exe'
Check 'file_exe_ton_tai' (Test-Path $appExe) $appExe

# 2. Lối tắt Start Menu và Desktop trỏ đúng file
$sh = New-Object -ComObject WScript.Shell
$desk = Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk"
$start = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\$name.lnk"
# WScript.Shell đọc đường dẫn theo bảng mã ANSI nên trả đích rỗng với tên .lnk có dấu tiếng Việt.
# Chép .lnk sang tên ASCII tạm rồi mới đọc đích.
function Get-LnkTarget($path) {
  # Dùng thẳng .NET để tránh lỗi đường dẫn 8.3 (THEDAT~1) của Remove-Item/Copy-Item.
  $tmp = [IO.Path]::Combine([IO.Path]::GetTempPath(), 'tlpl-lnk-' + [guid]::NewGuid().ToString('N') + '.lnk')
  [IO.File]::Copy($path, $tmp, $true)
  try { return $sh.CreateShortcut($tmp).TargetPath } finally { [IO.File]::Delete($tmp) }
}
# In ra mọi lối tắt có tên giống ứng dụng để chẩn đoán nếu sai tên hoặc sai đích.
$deskDirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('CommonDesktopDirectory')) | Where-Object { $_ }
$startDirs = @((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'), [Environment]::GetFolderPath('CommonPrograms')) | Where-Object { $_ }
foreach ($d in ($deskDirs + $startDirs)) {
  Get-ChildItem $d -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'Tr*' } | ForEach-Object {
    Write-Host ("  lnk: {0} -> {1}" -f $_.FullName, (Get-LnkTarget $_.FullName))
  }
}
# Lối tắt đạt khi có file .lnk trong thư mục Desktop / Start Menu của người dùng trỏ đúng file exe đã cài.
function Find-Lnk($dirs) {
  foreach ($d in $dirs) {
    $hit = Get-ChildItem $d -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object { (Get-LnkTarget $_.FullName) -ieq $appExe } | Select-Object -First 1
    if ($hit) { return $hit.FullName }
  }
  return $null
}
$deskHit = Find-Lnk $deskDirs; $startHit = Find-Lnk $startDirs
Check 'loi_tat_desktop' ($null -ne $deskHit) "$deskHit (tên mong đợi: $desk)"
Check 'loi_tat_start_menu' ($null -ne $startHit) "$startHit (tên mong đợi: $start)"
if ($deskHit) { $desk = $deskHit }; if ($startHit) { $start = $startHit }

# 3. Lần mở đầu: nạp seed vào %APPDATA%, giao diện hiện dữ liệu (Playwright mở chính file đã cài)
$env:TLPL_E2E_INSTALLED = $appExe
npx playwright test --config playwright.windows.config.ts --reporter=list
Check 'mo_lan_dau_co_du_lieu' ($LASTEXITCODE -eq 0) "playwright exit=$LASTEXITCODE"
Check 'du_lieu_o_appdata' (Test-Path $dbFile) $dbFile
Check 'khong_co_du_lieu_trong_thu_muc_cai' (-not (Get-ChildItem $inst -Recurse -Filter '*.sqlite' | Where-Object { $_.FullName -notlike '*resources\seed\seed.sqlite' })) $inst

# 4. Cài đè (cùng bộ cài, mô phỏng nâng cấp): dữ liệu và cài đặt giữ nguyên
$before = (Get-FileHash $dbFile).Hash
$p = Install-Silent
Check 'cai_de_exit_0' ($p.ExitCode -eq 0) "exit=$($p.ExitCode)"
$env:TLPL_E2E_EXPECT_MARKER = '1'
npx playwright test --config playwright.windows.config.ts --reporter=list
Check 'cai_de_giu_du_lieu_va_cai_dat' ($LASTEXITCODE -eq 0 -and (Test-Path $dbFile)) "hash truoc=$before"
Remove-Item Env:TLPL_E2E_EXPECT_MARKER

# 5. Gỡ cài đặt sạch (gỡ im lặng kèm /XOADULIEU = trả lời "Có" khi được hỏi xóa dữ liệu)
$un = Join-Path $inst 'Uninstall Trợ lý Pháp luật & Xét xử.exe'
if (-not (Test-Path $un)) { $un = (Get-ChildItem $inst -Filter 'Uninstall*.exe' | Select-Object -First 1).FullName }
$p = Start-Process -FilePath $un -ArgumentList '/S', '/XOADULIEU' -PassThru -Wait
Start-Sleep -Seconds 5
Check 'go_exit_0' ($p.ExitCode -eq 0) "exit=$($p.ExitCode)"
Check 'go_xoa_thu_muc_cai' (-not (Test-Path $appExe)) $inst
Check 'go_xoa_loi_tat' (-not (Test-Path $desk) -and -not (Test-Path $start)) ''
Check 'go_xoa_khoi_apps_features' ($null -eq (Find-Uninst)) ''
Check 'go_xoa_du_lieu_khi_chon_co' (-not (Test-Path $appData)) $appData
} finally { Restore-UserData }
if ($backup) { Check 'tra_lai_du_lieu_that' ((Test-Path $dbFile) -or (Test-Path $appData)) $appData }

New-Item -ItemType Directory -Force (Split-Path $OutFile) | Out-Null
$results | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 $OutFile
if ($results.Values | Where-Object { -not $_.ok }) { exit 1 }

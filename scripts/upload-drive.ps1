# Tải bộ cài (.exe) và tệp mã SHA-256 lên Google Drive bằng rclone, chạy trên máy chạy kiểm thử (Windows).
# Chỉ THÊM tệp mới: dùng "rclone copy --ignore-existing", không bao giờ xóa hay ghi đè tệp đã có trên Drive.
# Thư mục đích nằm trong cấu hình rclone của máy (remote "tlpl-drive" với root_folder_id = thư mục AGENTICH),
# nên mã nguồn công khai không chứa mã thư mục Drive nào.
param(
  [string]$Dir = 'release',
  [string]$Remote = 'tlpl-drive',
  [switch]$Required   # có -Required: thiếu rclone/cấu hình thì báo lỗi; không có: chỉ cảnh báo, không làm hỏng lượt build
)
$ErrorActionPreference = 'Stop'
function Skip($msg) {
  if ($Required) { Write-Host "[LOI] $msg"; exit 1 }
  Write-Host "[BO QUA] $msg"; exit 0
}

$rclone = Get-Command rclone -ErrorAction SilentlyContinue
if (-not $rclone) { Skip 'Chưa cài rclone trên máy này (xem README, mục "Tự đưa bộ cài lên Google Drive"). Bộ cài vẫn ở thư mục release.' }
$remotes = (& rclone listremotes) -join "`n"
if ($remotes -notmatch "(?m)^$([regex]::Escape($Remote)):$") { Skip "Chưa có cấu hình rclone tên '$Remote' (xem README). Bộ cài vẫn ở thư mục release." }

$exe = Get-ChildItem (Join-Path $Dir 'TroLyPhapLuat-Setup-*.exe') -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { Skip "Không thấy bộ cài TroLyPhapLuat-Setup-*.exe trong $Dir." }
$files = @($exe.FullName)
$sha = "$($exe.FullName).sha256"
if (-not (Test-Path $sha)) { (Get-FileHash $exe.FullName -Algorithm SHA256).Hash.ToLower() + '  ' + $exe.Name | Set-Content -Encoding ascii $sha }
$files += $sha

# Đã có tệp cùng tên trên Drive thì giữ nguyên tệp đó, không ghi đè.
$existing = @(& rclone lsf "$($Remote):" --files-only --max-depth 1)
foreach ($f in $files) {
  $name = Split-Path $f -Leaf
  if ($existing -contains $name) { Write-Host "[DA CO] $name đã có trên Drive, giữ nguyên, không ghi đè."; continue }
  & rclone copy $f "$($Remote):" --ignore-existing --no-traverse --stats-one-line -v
  if ($LASTEXITCODE -ne 0) { Write-Host "[LOI] rclone copy $name thoát mã $LASTEXITCODE"; exit 1 }
}

# Kiểm tra lại: tệp có trên Drive và cùng kích thước với bản trên máy.
$list = & rclone lsjson "$($Remote):" --files-only --max-depth 1 | ConvertFrom-Json
$ok = $true
foreach ($f in $files) {
  $name = Split-Path $f -Leaf; $size = (Get-Item $f).Length
  $hit = $list | Where-Object { $_.Name -eq $name } | Select-Object -First 1
  if (-not $hit) { Write-Host "[LOI] Không thấy $name trên Drive sau khi tải."; $ok = $false }
  elseif ($hit.Size -ne $size) { Write-Host "[CANH BAO] $name trên Drive có kích thước $($hit.Size), khác bản trên máy ($size); tệp cũ cùng tên được giữ nguyên."; }
  else { Write-Host "[OK] $name trên Drive ($size byte)." }
}
Write-Host ("SHA-256: " + (Get-Content $sha -Raw).Trim())
if (-not $ok) { exit 1 }

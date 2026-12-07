param(
  [string]$Vsix = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

if (-not $Vsix) {
  $latest = Get-ChildItem -Path (Join-Path $root "dist") -Filter "*.vsix" -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $latest) {
    Write-Host "dist/ 里没有 vsix，先运行: python scripts/build_extension.py" -ForegroundColor Yellow
    exit 1
  }
  $Vsix = $latest.FullName
}

$code = Get-Command code -ErrorAction SilentlyContinue
if (-not $code) {
  $guess = "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd"
  if (Test-Path $guess) { $code = $guess } else {
    Write-Host "找不到 code 命令，请把 VS Code 的 bin 目录加入 PATH" -ForegroundColor Red
    exit 1
  }
} else { $code = $code.Source }

Write-Host "安装 $Vsix" -ForegroundColor Cyan
& $code --install-extension $Vsix --force
Write-Host "完成。重启 VS Code 后生效（Ctrl+Shift+P -> Reload Window）" -ForegroundColor Green

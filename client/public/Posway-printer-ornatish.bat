@echo off
rem Posway printer - ornatish. Shu faylni ikki marta bosing.
title Posway printer
echo.
echo   Posway printer ornatilmoqda, biroz kuting...
set "POSWAY_BAT=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $t=[IO.File]::ReadAllText($env:POSWAY_BAT); $i=$t.LastIndexOf('#POSWAY-PS1#')+12; $d=Join-Path $env:TEMP 'PoswayPrinterSetup'; [void](New-Item -ItemType Directory -Path $d -Force); $f=Join-Path $d 'PoswayPrinter.ps1'; [IO.File]::WriteAllText($f,$t.Substring($i).TrimStart()); & $f -Install"
echo   Bu oynani yopib, Posway sahifasiga qayting.
pause
exit /b
#POSWAY-PS1#
# ---------------------------------------------------------------------
# POSWAY PRINTER - do'kon kompyuterida orqada jim ishlaydigan yordamchi.
#
# Posway (brauzer) chek yoki etiketkani rasm qilib shu yordamchiga yuboradi,
# u esa uni KERAKLI printerga (chek -> chek printeri, etiketka -> etiketka
# printeri) hech qanday oynasiz chop etadi.
#
# Faqat shu kompyuterning o'zidan (localhost) so'rov qabul qiladi.
# Ishga tushirish: "Posway printer o'rnatish.bat" ni ikki marta bosing.
# ---------------------------------------------------------------------
param(
  [switch]$Install,
  [switch]$Uninstall,
  [int]$Port = 17890
)

$ErrorActionPreference = 'Stop'
$Version = '1.1.0'
Add-Type -AssemblyName System.Drawing

$InstallDir = Join-Path $env:LOCALAPPDATA 'PoswayPrinter'
$InstalledScript = Join-Path $InstallDir 'PoswayPrinter.ps1'
$StartupLink = Join-Path ([Environment]::GetFolderPath('Startup')) 'Posway printer.lnk'
$LogFile = Join-Path $InstallDir 'log.txt'

function Write-Log([string]$msg) {
  try {
    if (-not (Test-Path $InstallDir)) { New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null }
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $msg
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
  } catch { }
}

function Test-Running {
  try {
    $r = Invoke-WebRequest -Uri "http://localhost:$Port/status" -UseBasicParsing -TimeoutSec 2
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Start-Hidden {
  Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$InstalledScript`""
  ) | Out-Null
}

# ---------------- O'rnatish / o'chirish ----------------
if ($Install) {
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  Copy-Item -Path $PSCommandPath -Destination $InstalledScript -Force
  $shell = New-Object -ComObject WScript.Shell
  $lnk = $shell.CreateShortcut($StartupLink)
  $lnk.TargetPath = 'powershell.exe'
  $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$InstalledScript`""
  $lnk.WindowStyle = 7
  $lnk.Description = 'Posway printer'
  $lnk.Save()
  # Eski versiya ishlayotgan bo'lsa - to'xtatib, yangisini ishga tushiramiz.
  if (Test-Running) {
    try { Invoke-WebRequest -Uri "http://localhost:$Port/stop" -Method POST -UseBasicParsing -TimeoutSec 2 | Out-Null } catch { }
    Start-Sleep -Seconds 2
  }
  if (-not (Test-Running)) { Start-Hidden; Start-Sleep -Seconds 3 }
  if (Test-Running) {
    Write-Host ''
    Write-Host '  TAYYOR! Posway printer ishlayapti.' -ForegroundColor Green
    Write-Host '  Kompyuter yoqilganda o''zi ishga tushadi.'
    Write-Host '  Endi Posway -> Sozlamalar -> "Posway printer" da printerlarni tanlang.'
  } else {
    Write-Host ''
    Write-Host '  Posway printer ishga tushmadi. log.txt ni ko''ring:' -ForegroundColor Red
    Write-Host "  $LogFile"
  }
  Write-Host ''
  exit 0
}

if ($Uninstall) {
  try { Invoke-WebRequest -Uri "http://localhost:$Port/stop" -Method POST -UseBasicParsing -TimeoutSec 2 | Out-Null } catch { }
  if (Test-Path $StartupLink) { Remove-Item $StartupLink -Force }
  Write-Host '  Posway printer o''chirildi (avtomatik ishga tushmaydi).'
  exit 0
}

# ---------------- Chop etish ----------------
function Get-Printers {
  $list = @()
  foreach ($p in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) { $list += [string]$p }
  return $list
}

function Get-DefaultPrinter {
  return (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
}

# Rasmni (PNG) printerga chop etadi.
#  widthMm  - rasm qog'ozda qancha enni egallaydi (mm)
#  heightMm - 0 bo'lsa printer drayveridagi qog'oz o'lchami ishlatiladi
#             (etiketka - drayverda 40x30 sozlangan); aks holda shu
#             uzunlikdagi qog'oz (chek - mazmuniga qarab).
#  offsetXMm/offsetYMm - qo'lda nozik siljitish (Sozlamalardan), mm
function Invoke-PrintImage([string]$printerName, [byte[]]$bytes, [double]$widthMm, [double]$heightMm, [int]$copies, [double]$offsetXMm, [double]$offsetYMm) {
  $ms = New-Object System.IO.MemoryStream(, $bytes)
  $img = [System.Drawing.Image]::FromStream($ms)
  $doc = New-Object System.Drawing.Printing.PrintDocument
  try {
    $doc.PrinterSettings.PrinterName = $printerName
    if (-not $doc.PrinterSettings.IsValid) { throw "Printer topilmadi: $printerName" }
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
    $doc.DocumentName = 'Posway'
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    if ($heightMm -gt 0) {
      $w = [int][Math]::Round($widthMm / 25.4 * 100)
      $h = [int][Math]::Round($heightMm / 25.4 * 100)
      $doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('Posway', $w, $h)
    }
    if ($copies -lt 1) { $copies = 1 }
    if ($copies -gt 200) { $copies = 200 }
    $script:pwImg = $img
    $script:pwWidthMm = $widthMm
    $script:pwLeft = $copies
    $script:pwOffX = $offsetXMm
    $script:pwOffY = $offsetYMm
    $doc.add_PrintPage({
      param($s, $e)
      $g = $e.Graphics
      $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
      $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::None
      # Grafika (0,0) - printer chop eta oladigan joyning burchagi (qattiq
      # chekka). Uni olib tashlaymiz, shunda rasm qog'ozning aynan chetidan
      # boshlanadi (Chrome'dagi "Polya: Net" bilan bir xil) + qo'lda siljitish.
      $hx = [double]$e.PageSettings.HardMarginX * 0.254
      $hy = [double]$e.PageSettings.HardMarginY * 0.254
      $g.TranslateTransform([single](-$hx + $script:pwOffX), [single](-$hy + $script:pwOffY))
      $drawW = [single]$script:pwWidthMm
      $drawH = [single]($script:pwImg.Height * $script:pwWidthMm / $script:pwImg.Width)
      $g.DrawImage($script:pwImg, [single]0, [single]0, $drawW, $drawH)
      $script:pwLeft = $script:pwLeft - 1
      $e.HasMorePages = ($script:pwLeft -gt 0)
    })
    $doc.Print()
  } finally {
    $doc.Dispose()
    $img.Dispose()
    $ms.Dispose()
  }
}

# ---------------- HTTP (faqat localhost) ----------------
function Send-Json($res, [int]$code, $obj) {
  $json = $obj | ConvertTo-Json -Depth 5 -Compress
  $buf = [System.Text.Encoding]::UTF8.GetBytes($json)
  $res.StatusCode = $code
  $res.ContentType = 'application/json; charset=utf-8'
  $res.ContentLength64 = $buf.Length
  $res.OutputStream.Write($buf, 0, $buf.Length)
  $res.OutputStream.Close()
}

if (Test-Running) { exit 0 }  # allaqachon ishlayapti

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try {
  $listener.Start()
} catch {
  Write-Log ("Port $Port band yoki ochilmadi: " + $_.Exception.Message)
  exit 1
}
Write-Log "Posway printer $Version ishga tushdi (port $Port)"

$running = $true
while ($running -and $listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
  } catch { break }
  $req = $ctx.Request
  $res = $ctx.Response
  $origin = $req.Headers['Origin']
  if ($origin) { $res.Headers.Add('Access-Control-Allow-Origin', $origin) } else { $res.Headers.Add('Access-Control-Allow-Origin', '*') }
  $res.Headers.Add('Vary', 'Origin')
  $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
  $res.Headers.Add('Access-Control-Allow-Private-Network', 'true')
  $path = $req.Url.AbsolutePath.TrimEnd('/')
  try {
    if ($req.HttpMethod -eq 'OPTIONS') {
      $res.StatusCode = 204
      $res.OutputStream.Close()
    } elseif ($path -eq '/status' -and $req.HttpMethod -eq 'GET') {
      Send-Json $res 200 @{ ok = $true; app = 'posway-printer'; version = $Version; printers = @(Get-Printers); default = (Get-DefaultPrinter) }
    } elseif ($path -eq '/print' -and $req.HttpMethod -eq 'POST') {
      $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
      $body = $reader.ReadToEnd()
      $reader.Close()
      $job = $body | ConvertFrom-Json
      $b64 = [string]$job.image
      if ($b64.StartsWith('data:')) { $b64 = $b64.Substring($b64.IndexOf(',') + 1) }
      $bytes = [Convert]::FromBase64String($b64)
      $ox = 0.0; $oy = 0.0
      if ($job.offsetXMm -ne $null) { $ox = [double]$job.offsetXMm }
      if ($job.offsetYMm -ne $null) { $oy = [double]$job.offsetYMm }
      Invoke-PrintImage ([string]$job.printer) $bytes ([double]$job.widthMm) ([double]$job.heightMm) ([int]$job.copies) $ox $oy
      Write-Log ("Chop etildi: " + $job.kind + " -> " + $job.printer + " x" + $job.copies)
      Send-Json $res 200 @{ ok = $true }
    } elseif ($path -eq '/stop' -and $req.HttpMethod -eq 'POST') {
      Send-Json $res 200 @{ ok = $true }
      $running = $false
    } else {
      Send-Json $res 404 @{ ok = $false; error = 'Not found' }
    }
  } catch {
    $msg = $_.Exception.Message
    Write-Log ("Xato: " + $msg)
    try { Send-Json $res 500 @{ ok = $false; error = $msg } } catch { }
  }
}
$listener.Stop()
Write-Log 'Posway printer to''xtatildi'

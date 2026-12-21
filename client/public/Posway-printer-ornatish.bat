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
$Version = '1.3.1'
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

# ---------------- Printer holati (1.3.0) ----------------
# '' - tayyor yoki aniqlab bo'lmadi (unda odatdagidek chop etiladi);
# offline / paper / door / paused - chop etib bo'lmaydi.
# USB printer o'chirilsa, Windows ko'pincha baribir "tayyor" deydi va chekni
# navbatda ushlab turadi. Shuning uchun USB portdagi qurilmaning o'zi hozir
# bormi-yo'qmi ko'riladi (usbprint ro'yxati, Linked = 1 - ulangan va yoqiq).
# Ro'yxat kalitidan (##?#USB#VID_..&PID_..#SERIAL#{guid}) qurilma ID'sini
# olib, Windows uni hozir ulangan va ishlayotgan deb bilishini tekshiradi.
function Test-PnpPresent([string]$keyName) {
  try {
    $id = $keyName -replace '^##\?#', '' -replace '#\{[^}]*\}$', ''
    $id = $id.Replace('#', '\')
    if ($id -eq '') { return $false }
    $q = "PNPDeviceID='" + $id.Replace('\', '\\').Replace("'", "\'") + "'"
    $d = @(Get-WmiObject -Class Win32_PnPEntity -Filter $q -ErrorAction Stop)
    foreach ($x in $d) { if ([string]$x.Status -eq 'OK') { return $true } }
  } catch { Write-Log ('PnP holatini bilib bolmadi: ' + $_.Exception.Message) }
  return $false
}

function Test-UsbOff([string]$port) {
  if ($port -notmatch '^USB[0-9]+$') { return $false }
  $known = $false
  try {
    $root = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\CurrentControlSet\Control\DeviceClasses\{28d78fad-5a12-11d1-ae5b-0000f803a8c2}')
    if ($root -eq $null) { return $false }
    foreach ($n in $root.GetSubKeyNames()) {
      $par = $root.OpenSubKey($n + '\#\Device Parameters')
      if ($par -eq $null) { continue }
      $num = $par.GetValue('Port Number')
      if ($num -eq $null) { continue }
      $base = [string]$par.GetValue('Base Name', 'USB')
      if (($base + ([int]$num).ToString('000')) -ne $port) { continue }
      $known = $true
      $ctl = $root.OpenSubKey($n + '\#\Control')
      if ($ctl -ne $null) {
        if ([int]$ctl.GetValue('Linked', 0) -eq 1) { return $false }
      }
      # (1.3.1) Linked ba'zan yoqiq printerda ham 0 bo'lib qoladi. Windows
      # qurilmani hozir ko'rib tursa (Status OK) - printer yoqiq deb olinadi.
      if (Test-PnpPresent $n) { return $false }
    }
  } catch {
    Write-Log ('USB holatini bilib bolmadi: ' + $_.Exception.Message)
    return $false
  }
  return $known
}

function Get-StateOf($p) {
  if (Test-UsbOff ([string]$p.PortName)) { return 'offline' }
  $err = 0; $ext = 0; $attr = 0
  if ($p.DetectedErrorState -ne $null) { $err = [int]$p.DetectedErrorState }
  if ($p.ExtendedPrinterStatus -ne $null) { $ext = [int]$p.ExtendedPrinterStatus }
  if ($p.Attributes -ne $null) { $attr = [int]$p.Attributes }
  if ($p.WorkOffline -or ($attr -band 0x400) -or ($err -eq 9) -or ($ext -eq 7)) { return 'offline' }
  if ($err -eq 4) { return 'paper' }
  if ($err -eq 7) { return 'door' }
  if ($ext -eq 8) { return 'paused' }
  return ''
}

function Get-States([string]$only) {
  $out = @{}
  try {
    $ask = @{ Class = 'Win32_Printer'; ErrorAction = 'Stop' }
    if ($only) { $ask.Filter = "Name='" + $only.Replace('\', '\\').Replace("'", "\'") + "'" }
    foreach ($p in @(Get-WmiObject @ask)) {
      $s = Get-StateOf $p
      if ($s -ne '') { $out[[string]$p.Name] = $s }
    }
  } catch { Write-Log ('Holatni bilib bolmadi: ' + $_.Exception.Message) }
  return $out
}

# Sozlamalarda ko'rinadigan qisqa ma'lumot (muammo bo'lsa rasmga olish uchun).
function Get-Info {
  $out = @{}
  try {
    foreach ($p in @(Get-WmiObject -Class Win32_Printer -ErrorAction Stop)) {
      $out[[string]$p.Name] = ('{0} / {1} / {2} / {3} / {4} / {5}' -f $p.PortName, $p.WorkOffline, $p.PrinterStatus, $p.ExtendedPrinterStatus, $p.DetectedErrorState, (Test-UsbOff ([string]$p.PortName)))
    }
  } catch { }
  return $out
}

function Get-OurJobs([string]$printerName) {
  # Win32_PrintJob nomi: "Printer nomi, 12"
  return @(Get-WmiObject -Class Win32_PrintJob -ErrorAction Stop | Where-Object {
    $_.Document -eq 'Posway' -and ([string]$_.Name).StartsWith($printerName + ',')
  })
}

# Buyruq Windows navbatida qotib qolsa - bekor qiladi, aks holda printer
# yoqilganda eski chek o'zi chiqib ketadi. Faqat hali bir bet ham chiqmagan
# va xato/offline belgisi bor buyruqqa tegadi.
# $short - bitta kichik hujjat: 12 soniyada bir bet ham chiqmasa, printer ishlamayapti.
function Test-Stuck([string]$printerName, $oldIds, [bool]$short) {
  try {
    $begin = Get-Date
    $until = $begin.AddSeconds(8)
    while ($true) {
      $jobs = @(Get-OurJobs $printerName | Where-Object { ($oldIds -notcontains $_.JobId) -and -not ([int64]$_.StatusMask -band 0x80) }) # 0x80 - chiqib bo'lgan
      if ($jobs.Count -eq 0) { return '' }
      $bad = @($jobs | Where-Object {
        $m = 0
        if ($_.StatusMask -ne $null) { $m = [int64]$_.StatusMask }
        # 0x2 xato, 0x20 offline, 0x40 qog'oz yo'q, 0x200 to'silgan
        ($m -band 0x262) -and ([int]$_.PagesPrinted -eq 0)
      })
      if ($bad.Count -eq 0) {
        # Navbatda, lekin xatosi yo'q: bosilyapti. Ortiqcha kutmaymiz.
        $went = ((Get-Date) - $begin).TotalSeconds
        $none = (@($jobs | Where-Object { [int]$_.PagesPrinted -gt 0 }).Count -eq 0)
        if ($short -and $none) {
          if ($went -gt 12) {
            foreach ($j in $jobs) { $j.Delete() }
            return 'stuck'
          }
        } elseif ($went -gt 4) { return '' }
      } elseif ((Get-Date) -gt $until) {
        $state = 'stuck'
        $m = [int64]$bad[0].StatusMask
        if ($m -band 0x40) { $state = 'paper' } elseif ($m -band 0x20) { $state = 'offline' }
        foreach ($j in $bad) { $j.Delete() }
        return $state
      }
      Start-Sleep -Milliseconds 400
    }
  } catch {
    Write-Log ('Navbatni tekshirib bolmadi: ' + $_.Exception.Message)
    return ''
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
    } elseif ($path -eq '/state' -and $req.HttpMethod -eq 'GET') {
      Send-Json $res 200 @{ ok = $true; states = (Get-States); info = (Get-Info) }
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
      $name = [string]$job.printer
      $states = Get-States $name
      $state = [string]$states[$name]
      if ($state -eq '') {
        $oldIds = @()
        try { $oldIds = @(Get-OurJobs $name | ForEach-Object { $_.JobId }) } catch { }
        Invoke-PrintImage $name $bytes ([double]$job.widthMm) ([double]$job.heightMm) ([int]$job.copies) $ox $oy
        $state = [string](Test-Stuck $name $oldIds ([int]$job.copies -le 1))
      }
      if ($state -eq '') {
        Write-Log ("Chop etildi: " + $job.kind + " -> " + $name + " x" + $job.copies)
        Send-Json $res 200 @{ ok = $true }
      } else {
        Write-Log ("Chiqmadi (" + $state + "): " + $job.kind + " -> " + $name)
        Send-Json $res 200 @{ ok = $false; state = $state }
      }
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

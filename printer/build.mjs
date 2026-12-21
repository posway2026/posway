// "Posway printer" o'rnatuvchisini BITTA faylga yig'adi:
//   node printer/build.mjs  →  client/public/Posway-printer-ornatish.bat
// Ichida PoswayPrinter.ps1 ning o'zi turadi — Posway'dan yuklab, ikki marta
// bosiladi. PoswayPrinter.ps1 o'zgarsa, shu buyruq qayta ishlatiladi.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MARK = '#POSWAY-PS1#';
const ps1 = fs.readFileSync(path.join(here, 'PoswayPrinter.ps1'), 'utf8').replace(/\r?\n/g, '\r\n');
if (/[^\x00-\x7f]/.test(ps1) || ps1.includes(MARK)) throw new Error("PoswayPrinter.ps1 da faqat oddiy lotin belgilari bo'lsin");

const unpack = [
  "$ErrorActionPreference='Stop'",
  "$t=[IO.File]::ReadAllText($env:POSWAY_BAT)",
  `$i=$t.LastIndexOf('${MARK}')+${MARK.length}`,
  "$d=Join-Path $env:TEMP 'PoswayPrinterSetup'",
  '[void](New-Item -ItemType Directory -Path $d -Force)',
  "$f=Join-Path $d 'PoswayPrinter.ps1'",
  '[IO.File]::WriteAllText($f,$t.Substring($i).TrimStart())',
  '& $f -Install',
].join('; ');
if (/["%!]/.test(unpack)) throw new Error('cmd uchun xavfli belgi');

const bat = [
  '@echo off',
  'rem Posway printer - ornatish. Shu faylni ikki marta bosing.',
  'title Posway printer',
  'echo.',
  'echo   Posway printer ornatilmoqda, biroz kuting...',
  'set "POSWAY_BAT=%~f0"',
  `powershell -NoProfile -ExecutionPolicy Bypass -Command "${unpack}"`,
  'echo   Bu oynani yopib, Posway sahifasiga qayting.',
  'pause',
  'exit /b',
  `${MARK}`,
  ps1,
].join('\r\n');
const out = path.join(here, '../client/public/Posway-printer-ornatish.bat');
fs.writeFileSync(out, bat);
console.log(`Tayyor: ${path.relative(process.cwd(), out)} (${bat.length} bayt)`);

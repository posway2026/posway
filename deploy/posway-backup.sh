#!/usr/bin/env bash
# Posway — kunlik zaxira nusxa (ma'lumot papkasi), 30 kunligi saqlanadi.
set -euo pipefail
DATA=/var/lib/posway
BACKUP=/var/lib/posway-zaxira
mkdir -p "$BACKUP"
tar -czf "$BACKUP/posway-$(date +%Y-%m-%d_%H%M).tar.gz" -C "$DATA" .
ls -1t "$BACKUP"/posway-*.tar.gz | tail -n +31 | xargs -r rm -f

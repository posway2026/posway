#!/usr/bin/env bash
# Posway — GitHub'dan yangilanish (har 5 daqiqada taymer chaqiradi).
# Yangi kod bo'lsagina: server kutubxonalari, sayt yig'iladi, server qayta ishga tushadi.
# Yig'ishda xato bo'lsa — eski sayt va server ishlashda davom etadi.
set -uo pipefail
APP=/opt/posway
cd "$APP" || exit 1
OLD="$(git rev-parse HEAD)"
git fetch -q --depth 1 origin main || { echo "GitHub'ga ulanib bo'lmadi"; exit 0; }
NEW="$(git rev-parse origin/main)"
if [ "$OLD" = "$NEW" ] && [ "${1:-}" != "--force" ]; then exit 0; fi
git reset -q --hard origin/main
install -m 755 deploy/posway-update.sh /usr/local/bin/posway-update
install -m 755 deploy/posway-backup.sh /usr/local/bin/posway-backup
echo "Yangilanish: ${OLD:0:7} → ${NEW:0:7}"

(cd server && npm ci --omit=dev --no-audit --no-fund --loglevel=error) || { echo "❌ server kutubxonalari o'rnatilmadi"; exit 1; }

if (cd client && npm ci --no-audit --no-fund --loglevel=error && VITE_API_BASE=/api npx vite build --outDir dist-new --emptyOutDir >/dev/null); then
  rm -rf client/dist-old
  [ -d client/dist ] && mv client/dist client/dist-old
  mv client/dist-new client/dist
  rm -rf client/dist-old
else
  echo "❌ sayt yig'ilmadi — eski sayt qoldi"
fi

systemctl restart posway 2>/dev/null || true
echo "✅ yangilandi: $(git log -1 --format='%h %s')"

#!/usr/bin/env bash
# ---------------------------------------------------------------------
# POSWAY — O'Z SERVERIGA (VPS, masalan TCloud) O'RNATISH. Ubuntu 22.04/24.04.
#
# Serverga root bo'lib kirib, BITTA buyruq:
#   curl -fsSL https://raw.githubusercontent.com/posway2026/posway/main/deploy/vps-setup.sh | bash
#
# Nima qiladi:
#   • Node.js 22, Caddy (avtomatik HTTPS), git o'rnatadi;
#   • Posway'ni GitHub'dan oladi: server + sayt (bitta manzilda);
#   • ma'lumot — /var/lib/posway (server diskida, qayta ishga tushsa ham turadi);
#   • har 5 daqiqada GitHub'ni tekshiradi — yangilanish bo'lsa o'zi yangilanadi;
#   • har kuni kechasi zaxira nusxa (30 kunlik) — /var/lib/posway-zaxira;
#   • server o'chib-yonsa ham Posway o'zi ishga tushadi.
# Qayta ishga tushirsa — xavfsiz (ma'lumot va sozlamalar o'chmaydi).
# ---------------------------------------------------------------------
set -euo pipefail

REPO="https://github.com/posway2026/posway.git"
APP=/opt/posway
DATA=/var/lib/posway
BACKUP=/var/lib/posway-zaxira
ENVF=/etc/posway.env

if [ "$(id -u)" != "0" ]; then echo "❌ root bo'lib ishga tushiring (sudo -i)"; exit 1; fi
export DEBIAN_FRONTEND=noninteractive

echo "▶ 1/7 Kerakli dasturlar..."
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw

if ! command -v node >/dev/null || ! node -v | grep -q '^v22'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "▶ 2/7 Foydalanuvchi va papkalar..."
id posway >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin posway
mkdir -p "$DATA" "$BACKUP"
chown -R posway:posway "$DATA"

echo "▶ 3/7 Server manzili..."
IP="$(curl -4 -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
DOMAIN="${POSWAY_DOMAIN:-$(echo "$IP" | tr . -).sslip.io}"
if [ ! -f "$ENVF" ]; then
  cat > "$ENVF" <<EOF
PORT=4000
DATA_DIR=$DATA
JWT_SECRET=$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)
PUBLIC_URL=https://$DOMAIN
APP_URL=https://$DOMAIN
# Telegram bot (ixtiyoriy). DIQQAT: Render'dagi bot tokenini bu yerga
# qo'ysangiz, bot Render'dan shu serverga o'tadi.
# TELEGRAM_BOT_TOKEN=
EOF
  chmod 600 "$ENVF"
fi
DOMAIN="$(grep '^PUBLIC_URL=' "$ENVF" | sed 's#PUBLIC_URL=https://##')"

echo "▶ 4/7 Posway kodi va yig'ish..."
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch -q --depth 1 origin main && git -C "$APP" reset -q --hard origin/main
else
  git clone -q --depth 1 "$REPO" "$APP"
fi
install -m 755 "$APP/deploy/posway-update.sh" /usr/local/bin/posway-update
install -m 755 "$APP/deploy/posway-backup.sh" /usr/local/bin/posway-backup
/usr/local/bin/posway-update --force

echo "▶ 5/7 Xizmatlar (avtomatik ishga tushish, yangilanish, zaxira)..."
cat > /etc/systemd/system/posway.service <<EOF
[Unit]
Description=Posway server
After=network-online.target
Wants=network-online.target

[Service]
User=posway
EnvironmentFile=$ENVF
WorkingDirectory=$APP/server
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/posway-update.service <<'EOF'
[Unit]
Description=Posway — GitHub'dan yangilanish
[Service]
Type=oneshot
ExecStart=/usr/local/bin/posway-update
EOF
cat > /etc/systemd/system/posway-update.timer <<'EOF'
[Unit]
Description=Posway — har 5 daqiqada yangilanishni tekshirish
[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
[Install]
WantedBy=timers.target
EOF

cat > /etc/systemd/system/posway-backup.service <<'EOF'
[Unit]
Description=Posway — kunlik zaxira nusxa
[Service]
Type=oneshot
ExecStart=/usr/local/bin/posway-backup
EOF
cat > /etc/systemd/system/posway-backup.timer <<'EOF'
[Unit]
Description=Posway — har kuni 03:30 da zaxira
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
[Install]
WantedBy=timers.target
EOF

timedatectl set-timezone Asia/Tashkent || true
systemctl daemon-reload
systemctl enable --now posway.service posway-update.timer posway-backup.timer

echo "▶ 6/7 HTTPS (Caddy)..."
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	handle /api/* {
		reverse_proxy 127.0.0.1:4000
	}
	handle {
		root * $APP/client/dist
		try_files {path} /index.html
		file_server
	}
}
EOF
systemctl reload caddy || systemctl restart caddy

echo "▶ 7/7 Xavfsizlik devori..."
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

sleep 3
if curl -fsS http://127.0.0.1:4000/api/health >/dev/null; then OK="✅ ishlayapti"; else OK="⚠️ server javob bermadi: journalctl -u posway -n 50"; fi
echo
echo "=============================================================="
echo " Posway o'rnatildi — $OK"
echo " Manzil:  https://$DOMAIN"
echo " (HTTPS sertifikati 1-2 daqiqada tayyor bo'ladi)"
echo " Ma'lumot: $DATA   Zaxira: $BACKUP"
echo "=============================================================="

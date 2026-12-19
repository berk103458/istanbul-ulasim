#!/usr/bin/env bash
# BeMu İstanbul Ulaşım — Türkiye'deki VDS'e proxy kurulumu (Ubuntu 22.04 / 24.04).
#
# Neden: İBB servisleri (api.ibb.gov.tr) yurt dışı Cloudflare merkezlerinden gelen bağlantıları
# kabul etmiyor. Bu sunucu İBB'ye Türkiye'den bağlanır; web sitesi canlı veriyi buradan alır.
#
# Kullanım (sunucuda, root olarak):
#   curl -fsSL https://raw.githubusercontent.com/berk103458/istanbul-ulasim/main/scripts/vds-kurulum.sh | bash
#
# Tekrar çalıştırılabilir: kodu günceller, servisi yeniden başlatır. Gizli bilgi istemez/saklamaz.
#
# Kurulanlar:
#   - Node.js 22 (NodeSource), git, Caddy (otomatik HTTPS, Let's Encrypt), ufw güvenlik duvarı
#   - /opt/istanbul-ulasim  (GitHub'dan, yalnız server/ kullanılır; npm paketi gerekmez)
#   - systemd servisi "istanbul-ulasim-proxy" (yetkisiz "ulasim" kullanıcısı, 127.0.0.1:4173)
#   - HTTPS adresi: https://<ip-tireli>.sslip.io  (alan adı gerekmez)
#     Kendi alan adınız için: önce DNS'te A kaydını bu sunucunun IP'sine yönlendirin, sonra
#       curl -fsSL .../vds-kurulum.sh | EK_ALAN_ADI=api.istanbululasim.org bash
#     sslip.io adresi de çalışmaya devam eder (geçiş sırasında kesinti olmaz).
set -euo pipefail

REPO_URL="https://github.com/berk103458/istanbul-ulasim.git"
APP_DIR="/opt/istanbul-ulasim"
APP_USER="ulasim"
SERVICE="istanbul-ulasim-proxy"
PORT="4173"

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\n\033[1;33m!!  %s\033[0m\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Bu betik root olarak çalışmalı. Önce 'sudo -i' yazın, sonra tekrar deneyin." >&2
  exit 1
fi
if ! grep -qiE 'ubuntu|debian' /etc/os-release; then
  echo "Bu betik Ubuntu/Debian içindir." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

say "Sistem paketleri"
apt-get update -y
apt-get install -y curl git ufw ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

say "Node.js 22"
if ! node -v 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

say "Caddy (HTTPS)"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

say "Uygulama kullanıcısı ve kod"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

say "systemd servisi"
cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=BeMu İstanbul Ulaşım proxy (İBB / İETT / Metro)
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
ExecStart=/usr/bin/node server/localServer.js
Restart=always
RestartSec=3
# Güvenlik sıkılaştırması
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$APP_DIR
MemoryMax=1200M

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null
systemctl restart "$SERVICE"

say "HTTPS adresi"
IP="$(curl -fsS4 --max-time 10 https://api.ipify.org || true)"
if [ -z "${ALAN_ADI:-}" ]; then
  if [ -z "$IP" ]; then
    echo "Sunucunun genel IP adresi bulunamadı; ALAN_ADI=ornek.com ile tekrar çalıştırın." >&2
    exit 1
  fi
  ALAN_ADI="${IP//./-}.sslip.io"
fi
SITE_ADLARI="$ALAN_ADI"
if [ -n "${EK_ALAN_ADI:-}" ]; then SITE_ADLARI="$ALAN_ADI, $EK_ALAN_ADI"; fi
cat > /etc/caddy/Caddyfile <<EOF
$SITE_ADLARI {
	encode zstd gzip
	@api path /api/* /health
	handle @api {
		reverse_proxy 127.0.0.1:$PORT
	}
	handle {
		respond "BeMu İstanbul Ulaşım proxy" 200
	}
}
EOF
systemctl reload caddy || systemctl restart caddy

say "Güvenlik duvarı (SSH, HTTP, HTTPS)"
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
ufw status | sed -n '1,10p'

say "Kontroller"
sleep 2
if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" >/dev/null; then
  echo "Proxy servisi: ÇALIŞIYOR"
else
  warn "Proxy servisi yanıt vermiyor. Günlük: journalctl -u $SERVICE -n 50"
fi

ibb_test() {
  local name="$1" payload="$2"
  local out code
  out="$(curl -sS --max-time 40 -o /tmp/ibb-test.out -w '%{http_code} %{time_total}' \
    -X POST "http://127.0.0.1:$PORT/api/proxy" -H 'Content-Type: application/json' --data "$payload" || echo '000 0')"
  code="${out%% *}"
  if [ "$code" = "200" ]; then
    echo "İBB $name: ERİŞİLEBİLİR (${out#* } sn)"
  else
    warn "İBB $name: HATA (HTTP $code) — $(head -c 120 /tmp/ibb-test.out 2>/dev/null)"
  fi
}
ibb_test "Metro hat listesi" '{"url":"https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines","method":"GET"}'
ibb_test "İETT canlı konum (500T)" '{"url":"https://api.ibb.gov.tr/iett/FiloDurum/SeferGerceklesme.asmx","method":"POST","headers":{"Content-Type":"text/xml; charset=utf-8","SOAPAction":"\"http://tempuri.org/GetHatOtoKonum_json\""},"body":"<?xml version=\"1.0\" encoding=\"utf-8\"?><soap:Envelope xmlns:soap=\"http://schemas.xmlsoap.org/soap/envelope/\"><soap:Body><GetHatOtoKonum_json xmlns=\"http://tempuri.org/\"><HatKodu>500T</HatKodu></GetHatOtoKonum_json></soap:Body></soap:Envelope>"}'

say "HTTPS kontrolü (sertifika ilk seferde birkaç saniye sürebilir)"
for _ in 1 2 3 4 5 6; do
  if curl -fsS --max-time 10 "https://$ALAN_ADI/api/health" >/dev/null 2>&1; then
    echo "HTTPS: ÇALIŞIYOR"
    break
  fi
  sleep 5
done

cat <<EOF

────────────────────────────────────────────────────────────
Kurulum bitti.
Proxy adresi:  https://$ALAN_ADI${EK_ALAN_ADI:+  ve  https://$EK_ALAN_ADI}
Bu adresi ve yukarıdaki "İBB ..." satırlarını Claude'a gönderin.

Güncellemek için aynı komutu tekrar çalıştırın.
Günlükler:     journalctl -u $SERVICE -f
────────────────────────────────────────────────────────────
EOF

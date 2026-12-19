#!/usr/bin/env bash
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo '请在服务器 root 终端运行。'; exit 1; }
SOURCE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
APP=/opt/studyflow-server
ENV_FILE=/etc/studyflow/server.env
NGINX_FILE=/etc/nginx/conf.d/studyflow.conf
[[ -f "$ENV_FILE" && -f "$APP/config.mjs" && -f "$NGINX_FILE" ]] || { echo '请先完成后端安装。'; exit 1; }
[[ -f "$SOURCE/config.mjs" && -f "$SOURCE/deploy/nginx-personal-http.conf" ]] || { echo '更新包不完整。'; exit 1; }
BACKUP=$(mktemp -d /etc/studyflow/before-http.XXXXXX)
chmod 700 "$BACKUP"
cp -p "$ENV_FILE" "$BACKUP/server.env"
cp -p "$APP/config.mjs" "$BACKUP/config.mjs"
cp -p "$NGINX_FILE" "$BACKUP/nginx.conf"
rollback() {
    trap - ERR
    cp -p "$BACKUP/server.env" "$ENV_FILE"
    cp -p "$BACKUP/config.mjs" "$APP/config.mjs"
    cp -p "$BACKUP/nginx.conf" "$NGINX_FILE"
    systemctl restart studyflow-server || true
    nginx -t && systemctl reload nginx || true
    echo "切换失败，已尝试恢复配置。备份：$BACKUP"
    exit 1
}
trap rollback ERR
if [[ "$SOURCE" != "$APP" ]]; then
    install -m 644 "$SOURCE/config.mjs" "$APP/config.mjs"
fi
if grep -q '^PUBLIC_URL=' "$ENV_FILE"; then
    sed -i 's|^PUBLIC_URL=.*|PUBLIC_URL=http://192.0.2.1|' "$ENV_FILE"
else
    printf '\nPUBLIC_URL=http://192.0.2.1\n' >> "$ENV_FILE"
fi
install -m 644 "$SOURCE/deploy/nginx-personal-http.conf" "$NGINX_FILE"
nginx -t
if command -v getenforce >/dev/null && [[ $(getenforce) == Enforcing ]]; then
    setsebool -P httpd_can_network_connect 1
fi
systemctl restart studyflow-server
curl -fsS --retry 10 --retry-connrefused --retry-delay 1 --max-time 5 http://127.0.0.1:3100/healthz | grep -Fx '{"ok":true}'
systemctl enable --now nginx
systemctl reload nginx
if systemctl is-active --quiet firewalld; then
    firewall-cmd --add-service=http
    firewall-cmd --permanent --add-service=http
fi
curl -fsS --max-time 10 -H 'Host: 192.0.2.1' http://127.0.0.1/healthz | grep -Fx '{"ok":true}'
# Disable only this application's timer; do not affect other certificates.
if systemctl cat studyflow-cert-renew.timer >/dev/null 2>&1; then
    systemctl disable --now studyflow-cert-renew.timer
fi
trap - ERR
echo "已启用 http://192.0.2.1；原配置备份：$BACKUP"
echo '数据库、账号和登录签名密钥保持不变。请安装新版客户端并使用发行版默认连接。'

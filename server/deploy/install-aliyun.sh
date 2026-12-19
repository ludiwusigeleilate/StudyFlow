#!/usr/bin/env bash
# Run manually on the user's Alibaba Cloud Linux 3 x86_64 server as root.
set -Eeuo pipefail
umask 022
trap 'printf "\n安装在第 %s 行停止。请保留输出排查，不要发送数据库密码或环境文件。\n" "$LINENO" >&2' ERR
[[ $(id -u) == 0 ]] || { echo '请在阿里云 Workbench 的 root 终端执行。'; exit 1; }
[[ -t 0 ]] || { echo '请直接运行 bash 安装脚本，不要通过管道运行。'; exit 1; }
[[ $(uname -m) == x86_64 ]] || { echo '此脚本对应截图中的 x86_64 服务器。'; exit 1; }
command -v dnf >/dev/null || { echo '此脚本用于 Alibaba Cloud Linux 3。'; exit 1; }
command -v pg_dump >/dev/null || { echo '未找到 pg_dump，请先安装与现有 PostgreSQL 匹配的备份工具。'; exit 1; }

SOURCE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
APP=/opt/studyflow-server
NODE_DIR=/opt/studyflow-node
ENV_FILE=/etc/studyflow/server.env
PUBLIC_IP=192.0.2.1
[[ -f "$SOURCE/schema.sql" && -f "$SOURCE/package-lock.json" ]] || { echo '部署包不完整。'; exit 1; }
if [[ -e "$APP" && ! -f "$APP/.studyflow-managed" ]]; then
  echo "$APP 已存在且不是本脚本创建的目录，已停止，避免覆盖。"; exit 1
fi
if [[ -e /etc/nginx/conf.d/studyflow.conf && ! -f "$APP/.studyflow-managed" ]]; then
  echo '已有 studyflow.conf，已停止，避免覆盖现有网站。'; exit 1
fi

echo '安装系统工具（不安装、不重建 PostgreSQL）…'
dnf install -y nginx curl tar xz unzip
if ! command -v python3.11 >/dev/null; then
  if ! dnf install -y python3.11 python3.11-pip; then
    dnf install -y python311 python311-pip
  fi
fi
command -v python3.11 >/dev/null || { echo '需要 Python 3.11 来安装新版 Certbot。'; exit 1; }

if [[ ! -x "$NODE_DIR/bin/node" ]]; then
  [[ ! -e "$NODE_DIR" ]] || { echo "$NODE_DIR 已存在但没有可用 Node，已停止。"; exit 1; }
  echo '下载并校验独立 Node.js 24，不替换系统 Node…'
  DOWNLOAD=$(mktemp -d /var/tmp/studyflow-node.XXXXXX)
  curl -fSL --connect-timeout 20 --max-time 180 https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o "$DOWNLOAD/SHASUMS256.txt"
  ARCHIVE=$(awk '$2 ~ /^node-v24\.[0-9]+\.[0-9]+-linux-x64\.tar\.xz$/ {print $2}' "$DOWNLOAD/SHASUMS256.txt")
  [[ "$ARCHIVE" =~ ^node-v24\.[0-9]+\.[0-9]+-linux-x64\.tar\.xz$ ]] || { echo '无法确定 Node 官方安装文件。'; exit 1; }
  curl -fSL --connect-timeout 20 --max-time 600 "https://nodejs.org/dist/latest-v24.x/$ARCHIVE" -o "$DOWNLOAD/$ARCHIVE"
  (cd "$DOWNLOAD" && awk -v file="$ARCHIVE" '$2==file' SHASUMS256.txt | sha256sum -c -)
  install -d -m 755 "$NODE_DIR"
  tar -xJf "$DOWNLOAD/$ARCHIVE" --strip-components=1 --no-same-owner -C "$NODE_DIR"
fi
export PATH="$NODE_DIR/bin:$PATH"
node --version
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<13)){console.error("Node版本过低，需要22.13或更高版本。");process.exit(1);}'

install -d -m 755 "$APP" "$APP/deploy"
for name in main.mjs app.mjs config.mjs security.mjs migrate.mjs schema.sql package.json package-lock.json README.md .env.example; do
  install -m 644 "$SOURCE/$name" "$APP/$name"
done
for name in studyflow-server.service nginx-http.conf nginx-https.conf nginx-personal-http.conf enable-personal-http.sh studyflow-cert-renew.service studyflow-cert-renew.timer; do
  install -m 644 "$SOURCE/deploy/$name" "$APP/deploy/$name"
done
touch "$APP/.studyflow-managed"
cd "$APP"
npm ci --omit=dev --no-audit --no-fund
id studyflow >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin studyflow
install -d -m 750 -o root -g studyflow /etc/studyflow

if [[ ! -f "$ENV_FILE" ]]; then
  read -r -s -p '输入 mydb 数据库的 myuser 密码（不会显示）：' DB_PASSWORD
  printf '\n'
  [[ -n "$DB_PASSWORD" ]] || { echo '密码不能为空。'; exit 1; }
  PGPASSWORD="$DB_PASSWORD" psql -X -h 127.0.0.1 -U myuser -d mydb -v ON_ERROR_STOP=1 -Atqc 'SELECT 1'
  printf '%s' "$DB_PASSWORD" | python3.11 -c '
import os,sys,secrets,urllib.parse
password=urllib.parse.quote(sys.stdin.read(),safe="")
text="DATABASE_URL=postgresql://myuser:"+password+"@127.0.0.1:5432/mydb\nPUBLIC_URL=http://192.0.2.1\nTOKEN_SECRET="+secrets.token_urlsafe(32)+"\nHOST=127.0.0.1\nPORT=3100\nTRUST_PROXY=true\nSMTP_HOST=\nSMTP_PORT=465\nSMTP_SECURE=true\nSMTP_USER=\nSMTP_PASSWORD=\nSMTP_FROM=\n"
with os.fdopen(os.open(sys.argv[1],os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),"w") as file:file.write(text)
' "$ENV_FILE"
  unset DB_PASSWORD
else
  echo '保留已有服务器配置和登录签名密钥。'
fi
chown root:studyflow "$ENV_FILE"
chmod 640 "$ENV_FILE"

echo '先备份现有数据库，再执行事务建表…'
install -d -m 700 /var/backups/studyflow
BACKUP=$(mktemp /var/backups/studyflow/before-install-XXXXXXXX.dump)
node --env-file="$ENV_FILE" -e '
const {spawnSync}=require("node:child_process");
const url=new URL(process.env.DATABASE_URL);
const result=spawnSync("pg_dump",["-h",url.hostname,"-p",url.port||"5432","-U",decodeURIComponent(url.username),"-d",decodeURIComponent(url.pathname.slice(1)),"-Fc","-f",process.argv[1]],{env:{...process.env,PGPASSWORD:decodeURIComponent(url.password)},stdio:"inherit"});
process.exit(result.status??1);
' "$BACKUP"
[[ -s "$BACKUP" ]] || { echo '备份为空，已停止建表。'; exit 1; }
node --env-file="$ENV_FILE" migrate.mjs
sed 's|ExecStart=/usr/bin/env node |ExecStart=/opt/studyflow-node/bin/node |' deploy/studyflow-server.service > /etc/systemd/system/studyflow-server.service
systemctl daemon-reload
systemctl enable studyflow-server
systemctl restart studyflow-server
for attempt in {1..15}; do
  if systemctl is-active --quiet studyflow-server && curl -fsS http://127.0.0.1:3100/healthz | grep -Fx '{"ok":true}'; then break; fi
  sleep 1
done
systemctl is-active --quiet studyflow-server
curl -fsS http://127.0.0.1:3100/healthz | grep -Fx '{"ok":true}'

if [[ ! -f /etc/nginx/conf.d/studyflow.conf ]]; then
  install -m 644 "$APP/deploy/nginx-personal-http.conf" /etc/nginx/conf.d/studyflow.conf
fi
bash "$APP/deploy/enable-personal-http.sh"
printf '\n安装完成。数据库备份：%s\n' "$BACKUP"
echo '现在可用 StudyFlow 1.6.1 注册、登录和同步。忘记密码功能还需配置 SMTP。'

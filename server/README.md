# 当前个人 HTTP 版（1.6.1）

最新广场支持好友码、好友申请、好友／指定好友可见动态；所有可见范围由 PostgreSQL RPC 检查。已有服务器升级前先按 [UPDATE-2026-11-04.md](UPDATE-2026-11-04.md) 备份并运行可重复迁移，再重启后端。既有广场动态保持公开，既有账号首次打开广场时会生成好友码。

默认客户端连接 `http://192.0.2.1`，仅用于用户已接受明文传输的个人使用场景。数据库和后端仍只监听本机，不需要开放 5432、3100。

**已经部署的服务器：**按照 [HTTP-UPDATE.md](HTTP-UPDATE.md) 使用专用更新包，保留现有数据库、账号和密钥。

**新安装：**上传完整 `StudyFlow-PostgreSQL-Server.zip`，解压后运行 `server/deploy/install-aliyun.sh`。安全组放行 TCP 80 并保留管理端口；脚本不再申请证书，也不启用续期。仍需要数据库密码来建立后端内部连接。客户端使用 1.6.1。

以下保留 HTTPS 可选部署说明。执行旧手动步骤时，请明确选择所需连接方式；HTTPS 部署仍需要证书和续期。

---

# StudyFlow：阿里云现有 PostgreSQL 部署

此目录是配套后端，使用你已安装的 PostgreSQL 15，不需要重装数据库或安装 Supabase。默认公网接口为 `https://192.0.2.1`，后端内部地址为 `127.0.0.1:3100`，数据库仍是 `127.0.0.1:5432/mydb`。手机／电脑只连接 HTTPS 接口，数据库密码不进入安装包。

当前代码已完成本机测试；尚未登录你的云服务器执行部署。旧版 1.5.6 安装包不含本轮连接修改，不能直接用它连接本服务。本轮提供 1.6.0 客户端供部署后测试。

## 快速安装（Alibaba Cloud Linux 3、x86_64）

更新后的部署包包含 `deploy/install-aliyun.sh`。先在阿里云安全组放行 TCP 80、443，保留 SSH 管理端口；无需开放数据库端口。通过 Workbench 文件上传把 ZIP 放在 `/root/StudyFlow-PostgreSQL-Server.zip`，在截图中的服务器 root 终端执行：

```sh
dnf install -y unzip
STUDYFLOW_STAGE=$(mktemp -d /root/studyflow-install.XXXXXX)
unzip /root/StudyFlow-PostgreSQL-Server.zip -d "$STUDYFLOW_STAGE"
bash "$STUDYFLOW_STAGE/server/deploy/install-aliyun.sh"
```

逐行执行，上一步报错时先停止。脚本会提示输入 `myuser / mydb` 的当前数据库密码和证书通知邮箱，密码不会显示或进入命令历史。脚本会安装独立 Node 与证书工具、私密保存数据库配置、先做数据库备份，再建表和启动服务、配置 IP HTTPS 及续期。它不重建数据库，不替换系统 Node，不自动迁移旧 Supabase 用户。

脚本若发现无法识别的现有安装目录，会停止而非覆盖。已有的网站与其他 Nginx 配置仍需管理员确认无相同 IP／端口冲突。脚本在本机通过 Bash 语法检查；没有在你的服务器执行过，不将它当成已上线证明。操作失败时只提供报错，不发送 `.env` 或密码。

最后出现 `{"ok":true}` 和“安装完成”才表示本次公网健康检查成功。普通注册、登录和同步可用后，忘记密码邮件仍需按下方说明配置真实 SMTP。

## 1. 准备与保留原数据

在旧版 StudyFlow 导出 JSON 学习备份，保留文件。新服务器是独立账号系统，旧 Supabase 账号密码和广场内容不会自动迁移；新账号登录后可导入自己的学习备份。不要删除旧云项目。

截图出现过数据库密码，请在服务器本机通过 `psql` 的 `\password myuser` 修改；不要把新密码或 `.env` 发给别人。先给 `mydb` 做一次 `pg_dump` 备份，确认成功再建表。不要清空现有数据库。本脚本只创建 `studyflow_*` 表及配套函数，事务失败会回滚，不修改 PostgreSQL 系统认证表。

服务器需准备 **Node.js 22.13+（建议 Node 24 LTS）**、npm、Nginx、**Certbot 5.4+**。先执行 `node --version`、`npm --version`、`nginx -v`、`certbot --version` 核对。阿里云 Linux 的默认软件仓库可能提供较旧版本，版本不足时先安装受支持版本，不要直接照用旧 Node 或旧 Certbot。

## 2. 上传后端、配置数据库

把部署 ZIP 上传到服务器，解压后将其中 `server` 目录放到 `/opt/studyflow-server`。已有同名目录时先备份，不要直接覆盖正在运行的服务。以下命令在服务器执行，不在 Windows 执行。

```sh
cd /opt/studyflow-server
npm ci --omit=dev
install -d -m 700 /etc/studyflow
cp -n .env.example /etc/studyflow/server.env
chmod 600 /etc/studyflow/server.env
```

编辑 `/etc/studyflow/server.env`：

- `DATABASE_URL`：使用现有数据库，例如 `postgresql://myuser:密码@127.0.0.1:5432/mydb`。密码中的 `@ : / # % ?` 等字符需要 URL 编码；不要把占位符原样留在配置里。`myuser` 应为专用数据库角色，不用 postgres 超级用户跑服务。
- `PUBLIC_URL=https://192.0.2.1`，不带数据库端口和路径。
- `TOKEN_SECRET`：在服务器执行以下命令，复制生成值到环境文件。不要使用截图里的密码或示例字符串。后续不要随意换此值，否则会使已签发的访问令牌失效。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

建表与启动使用同一个 DATABASE_URL 用户；该用户需要在当前数据库创建表和函数的权限。执行建表，再用前台模式检查（输出健康响应后停止前台进程）：

```sh
node --env-file=/etc/studyflow/server.env migrate.mjs
node --env-file=/etc/studyflow/server.env main.mjs
```

另开服务器终端执行 `curl -f http://127.0.0.1:3100/healthz`，应得到 `{"ok":true}`。数据库只能在服务器本机连接；无需对公网放行 5432 或 3100。

## 3. 设置服务自动运行

创建仅用于该服务的系统用户，然后读取受保护的环境文件：

```sh
id studyflow >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin studyflow
chown root:studyflow /etc/studyflow
chmod 750 /etc/studyflow
chown root:studyflow /etc/studyflow/server.env
chmod 640 /etc/studyflow/server.env
cp deploy/studyflow-server.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now studyflow-server
systemctl status studyflow-server --no-pager
```

代码目录和依赖需要 studyflow 用户可读；`/opt/studyflow-server` 不要设成只有 root 可进入。systemd 中 `/usr/bin/env node` 应能找到受支持 Node；若通过 nvm 安装，改用该 Node 的绝对路径，且不要依赖 `/root` 下的 Node。

## 4. 公网 IP 配置 HTTPS（不需要购买域名）

Let’s Encrypt 已提供 IP 地址证书。Certbot 官方说明要求 webroot 模式使用 5.4+；IP 证书是约 6 天的短期证书，必须自动续期。官方来源：

https://letsencrypt.org/2026/03/11/shorter-certs-certbot/

阿里云安全组与服务器防火墙放行 TCP 80、443；关闭公网 5432、3100。SSH 端口保留你的管理访问规则。不要覆盖服务器上其他网站的 Nginx 配置，先检查是否已有相同 IP／端口的 server 配置，必要时合并。

先放入 HTTP 验证配置：

```sh
install -d /var/www/letsencrypt
cp deploy/nginx-http.conf /etc/nginx/conf.d/studyflow.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx
```

申请公网信任证书（将邮箱换成自己的；生产命令不带 `--staging`）：

```sh
certbot certonly --non-interactive --agree-tos --email YOUR_EMAIL \
  --preferred-profile shortlived --webroot \
  --webroot-path /var/www/letsencrypt \
  --ip-address 192.0.2.1 --cert-name studyflow-ip
```

确认 `/etc/letsencrypt/live/studyflow-ip/fullchain.pem` 与 `privkey.pem` 存在后启用 HTTPS：

```sh
cp deploy/nginx-https.conf /etc/nginx/conf.d/studyflow.conf
nginx -t
systemctl reload nginx
cp deploy/studyflow-cert-renew.service deploy/studyflow-cert-renew.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now studyflow-cert-renew.timer
systemctl list-timers studyflow-cert-renew.timer
certbot renew --cert-name studyflow-ip --dry-run --deploy-hook "systemctl reload nginx"
curl -f https://192.0.2.1/healthz
```

不使用 `curl -k` 或关闭证书校验来掩盖证书问题。若 Certbot 不在 timer 的 PATH，修改 `deploy/studyflow-cert-renew.service` 中路径；续期失败必须处理，否则手机／电脑会因证书过期无法登录。若服务器启用 SELinux 且 Nginx 报 502，在确认本地健康检查正常后检查 Nginx 代理访问限制；可按系统策略允许 httpd 网络连接，不要关闭整个 SELinux。

## 5. 配置忘记密码邮件

普通注册免验证码；密码重置仍需要真实 SMTP。填写环境文件的 `SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASSWORD / SMTP_FROM`，再 `systemctl restart studyflow-server`。部分邮箱需使用应用授权码；465 通常配置 `SMTP_SECURE=true`，587 STARTTLS 通常为 false。没有配置 SMTP 时接口会明确提示，不会伪装发送成功。

邮件是一次性重置链接，不发送原密码。链接 30 分钟有效；临时恢复会话在设置新密码前不能读取学习资料。重置完成会撤销其他已登录会话。

## 6. 客户端切换与验收

新代码默认使用本服务器，不填数据库账号或密码。新版客户端固定连接内置学习服务器，不再提供 Supabase 或数据库地址切换。旧工作区保留；不要指望不同数据库账号自动共用本地缓存。

先新注册一个学习账号，导入之前导出的个人 JSON 备份。用第二个账号确认看不到第一个账号的个人学习资料；学习广场的公开动态应可正常查看。再验证两端同步、离线编辑、退出登录、忘记密码与小组件。每个账号保留最近 30 个云端快照。

发生故障时先停止切换、保留本地备份。服务日志用 `journalctl -u studyflow-server -n 80 --no-pager` 查看；发给别人前遮盖账号、邮箱及路径。不要发送环境文件、访问令牌或数据库密码。

部署验证通过后使用本轮生成的 1.6.0 Windows 或安卓客户端。本机 PGlite 测试覆盖 PostgreSQL SQL 与 HTTP 协议，不能代替真实服务器、证书、防火墙和 SMTP 的上线验收。
# 计划版本与工具审计增量迁移

已有独立后端先备份数据库，在服务器 `server` 目录执行 `npm run migrate`（完整命令：`node --env-file=.env migrate.mjs`），成功后重启原有服务。此迁移可重复运行，只新增两张表及索引，不改写或删除原有快照和历史；不需要修改 HTTP/证书配置。请先迁移再更新服务代码。

成功的快照新增或 CAS 更新会在同一数据库事务中写入 `studyflow_plan_revisions` 和 `studyflow_agent_tool_runs`。首次成功写入建立版本 1，之后仅当任务规划字段、目标截止日期、考试日期、课表、时间预算、缓冲或学习偏好变化时增加该用户的版本。历史数据在下一次成功同步建立基线，不推断旧快照间的版本。工具记录来自 `settings.agentToolRuns`，只保留已注册工具名、请求编号、幂等编号、状态和时间；归属来自登录身份，忽略上传的用户/工作区归属与参数内容。幂等编号按用户唯一，旧记录无幂等编号时使用其请求编号。记录表示客户端上报的执行元数据，不代表服务端执行了工具。

认证 GET 接口：`/rest/v1/studyflow_plan_revisions?limit=30&before_version=42`、`/rest/v1/studyflow_agent_tool_runs?limit=30&before_id=42`。游标可省略，降序返回当前用户记录；`limit` 为 1–100，默认 30。用上一页末条的 `version` 或 `id` 读取下一页。服务端版本和编号以字符串返回，避免大整数精度丢失。可选 `user_id=eq.<当前用户>` 只允许本人。两张表不会随旧快照历史的 30 条清理而删除；用户删除时级联删除。

工具审计另存来源 `source`（`assistant`、`user_confirmed`，缺省或未知值按 `assistant`）和失败分类 `reason_code`。客户端字段为 `reasonCode`，仅失败记录允许 `SCOPE_UNAVAILABLE`、`INVALID_ARGUMENT`、`EXECUTION_FAILED`、`SAVE_FAILED`；未知分类和成功记录的分类均存为 `null`，不保存原始错误文字。再次运行上述迁移命令会为已有审计表安全增加这两列。

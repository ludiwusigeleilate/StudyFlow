# 个人 HTTP 版更新（2026-11-03）

此版本按用户要求以 HTTP 连接个人服务器，传输不加密。不要与其他平台共用登录密码。

已经安装后端的服务器只需更新连接配置，不重建数据库、不修改数据库密码和登录签名密钥。

1. 阿里云安全组允许入站 TCP 80；数据库 5432 和后端 3100 无需对公网开放。
2. 将 StudyFlow-HTTP-Update.zip 上传到服务器 /root。
3. 在阿里云 Workbench 的服务器 root 终端依次执行：

```bash
unzip -o /root/StudyFlow-HTTP-Update.zip -d /root/studyflow-http-update
bash /root/studyflow-http-update/server/deploy/enable-personal-http.sh
curl -fsS --max-time 15 http://192.0.2.1/healthz
```

最后返回 `{"ok":true}` 表示公开 HTTP 健康检查通过。脚本备份配置后切换后端 PUBLIC_URL、Nginx 80 反向代理，检查成功后关闭 StudyFlow 专用证书续期定时器。证书文件保留，不影响其他网站的证书。脚本失败时尝试恢复原配置并显示备份位置。

4. 安装 StudyFlow 1.6.1 的 Windows / Android 安装包。在“我的 → 账号与同步 → 云端连接”确认地址是 http://192.0.2.1。若仍是旧地址，选择“发行版默认连接”并点击“保存连接设置”。
5. 使用原有自建服务器账号重新登录。原有云端记录、账号不变，个人服务器的本地工作区标识也保持不变。旧 Supabase 账号仍不与自建账号互通。

切换连接会需要重新登录；无需重新注册。忘记密码邮件仍取决于已有 SMTP 配置，不受本次连接方式调整影响。

可继续使用 HTTPS；本次发布并未关闭证书验证。安卓只允许 192.0.2.1 使用明文连接，其他公网域名仍使用 HTTPS。

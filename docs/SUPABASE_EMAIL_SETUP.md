# StudyFlow 1.5.2：直接注册与忘记密码

新版已内置指定的 Supabase 项目。注册只需邮箱与密码，不输入验证码；忘记密码时向邮箱发送重置链接，在软件中设置新密码，不发送或取回原密码。

## 发布者设置一次

1. 在 Supabase 项目控制台进入 Authentication → Sign In / Providers → Email（也可能位于 Providers 或认证配置）。关闭 **Confirm email** 并保存，保持邮箱密码登录和允许注册开启。客户端公钥不能修改这项管理设置。
2. 旧的未确认账号需要在 Authentication → Users 检查，并使用控制台确认邮箱操作后再登录。不要删除已有学习数据的账号。
3. 在 Authentication → Email / Email Templates → **Reset password** 中，将正文完整替换为 [supabase-reset-password.html](../cloud/supabase-reset-password.html) 的源码，标题可设为「StudyFlow 重置密码」，保存。不需要修改 Confirm signup 或 Magic Link 模板。
4. `{{ .TokenHash }}` 保持原样，由服务端发信时填入。链接中的 `project=abcdefghijklmnopqrst` 绑定当前项目；连接其他项目时管理员需要改成对应项目编号。
5. 此方案由软件验证邮件中的一次性重置令牌，不依赖 localhost 网页，不需要部署回调网站。旧版 1.5.1 的注册验证码模板现在不需要使用。

## 用户使用

- 注册：开启 VPN，在软件输入真实邮箱、密码和确认密码，直接注册进入账号空间。如果仍提示确认邮箱，管理员尚未关闭 Confirm email，或当前账号是旧的未确认账号。
- 忘记密码：填写注册邮箱，点击「发送重置密码邮件」。在最新邮件中点击「打开 StudyFlow 重置密码」，由系统打开已安装的 1.5.2 软件。输入两次新密码，成功后打开该账号的独立本地空间。
- 邮箱无法唤起软件：复制邮件正文中的完整 `studyflow://auth/recovery?...` 链接，在软件「忘记密码 → 邮件链接无法打开软件？」中粘贴并打开，再设置新密码。完整链接需要保密，不要发到聊天里。
- Windows 需要安装版注册软件链接；开发预览可能无法直接唤起，可用粘贴入口。安卓已有软件链接接收入口，仍需实际手机与邮箱客户端测试。
- 链接过期：点击「链接过期？重新发送邮件」请求最新邮件。失败时不会提前切换账号，已交换的一次性令牌仅在内存中暂存供重试，退出或切换账号会清理。

注册、登录、重置密码、同步和广场使用海外数据库，在当前网络下需要 VPN。本地任务、课表、笔记、专注和已缓存记录无需 VPN；AI 助手仍需连接所选模型服务。

## 收不到重置邮件

关闭注册确认不取消忘记密码时的邮箱所有权校验：重置链接证明你能访问该邮箱。Supabase 默认发信服务限制收件地址与频率；让其他人使用忘记密码前，需要配置自己的 SMTP。先检查垃圾邮件、SMTP 和发送限流。

本地测试使用模拟接口，不注册真实账号或发真实邮件。管理员保存设置、实际收件、Windows/安卓唤起与 VPN 可达性，需要在实际环境验收。

参考：[认证设置](https://supabase.com/docs/guides/auth/general-configuration)、[密码重置](https://supabase.com/docs/guides/auth/passwords)、[邮件模板](https://supabase.com/docs/guides/auth/auth-email-templates)、[SMTP 限制](https://supabase.com/docs/guides/auth/auth-smtp)。

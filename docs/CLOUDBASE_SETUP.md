# StudyFlow V1.5 RC — 腾讯云 CloudBase PG 配置与验收

StudyFlow 只支持 **腾讯云 CloudBase PostgreSQL（PG）** 作为云账号与云备份服务。本地 SQLite 与云端互不强制依赖；登录后自动同步，断网可继续本地学习，恢复网络后自动重试。

## 一、创建免费环境（需要开发者本人在腾讯云控制台操作）

1. 进入 <https://tcb.cloud.tencent.com/> ，登录并按提示实名认证。
2. 创建免费云开发环境，**选择 PostgreSQL（PG）模式、上海地域**，记录环境 ID (`envId`)。不要选传统文档数据库环境；两者接口和建表方式不同。
3. 进入该环境 PostgreSQL 的 **SQL 编辑器**，以数据库所有者身份按以下顺序逐份执行完整文件；每份成功后再执行下一份：

   | 顺序 | 文件 | 完成标准 |
   | --- | --- | --- |
   | 1 | [`cloud/studyflow_cloudbase_pg.sql`](../cloud/studyflow_cloudbase_pg.sql) | 创建学习快照与历史版本，共两张表 |
   | 2 | [`cloud/studyflow_cloudbase_pg_verify.sql`](../cloud/studyflow_cloudbase_pg_verify.sql) | 五项均为 `OK` |
   | 3 | [`cloud/studyflow_square.sql`](../cloud/studyflow_square.sql) | 创建广场五张表及 `public.studyflow_square(text,jsonb)` 函数 |
   | 4 | [`cloud/studyflow_square_verify.sql`](../cloud/studyflow_square_verify.sql) | 表结果正好五行：`rls_enabled=true`，两项 `direct_access=false`；函数结果一行：`security_definer=true`，`search_path=pg_catalog, pg_temp` |

   **只执行第一份 SQL 不会开通学习广场；安装或更新客户端也不会自动建云端表。** 两份建表脚本可重复执行。已执行旧版 V1.4 SQL 的环境也必须重新执行第一份，增加历史版本、删除策略与账号删除级联。CloudBase 自带的 `auth.users`、`auth.uid()`、`auth.role()` 和 `anon` / `authenticated` 角色是前置条件，不要自行用普通表模拟账号系统。
4. 在 **身份认证 → 登录方式** 中开启 **邮箱验证码** 和 **账号密码登录**。若控制台要求配置发件邮箱/SMTP 邮箱模板，按照向导完成。用你自己的 163 或 QQ 邮箱进行收信测试。
5. 在 **API Key 配置** 获取 PG 模式的 **Publishable Key**。这是一段 JWT 格式、角色为 `anon` 的**客户端公开密钥**；不要使用管理员 `API Key` / `service_role` / `SecretId` / `SecretKey`。
6. 登录腾讯云控制台查看当前免费配额、续期与账单告警。免费政策和计费规则可能变更，请以控制台实时显示为准。

官方文档：

- <https://tcb.cloud.tencent.com/pricing>
- <https://docs.cloudbase.net/authentication-v2/method/signup>
- <https://docs.cloudbase.net/database/postgresql/quickstart>

## 二、连接 StudyFlow

**开发时：**本项目的 `cloud/studyflow-cloud.json` 已预填环境 ID `studyflow-d7gdw60gv90ecd515` 和此项目的公开 Publishable Key。开发/安装版默认读取内置公开配置；便携版可在 EXE 同级用 `studyflow-cloud.json` 覆盖。请勿把管理员密钥放入客户端。

**分发 Windows 便携版时：**将下列 JSON 保存为 `StudyFlow.exe` 同级的 `studyflow-cloud.json`，不要把管理员密钥写入它：

```json
{
  "provider": "cloudbase",
  "envId": "your-cloudbase-pg-env-id",
  "anonKey": "your-real-anon-publishable-jwt"
}
```

然后连同 `StudyFlow.exe` 所在文件夹一起分发。用户只需在「账号中心」注册即可，无须自己建云环境。**注意：打包 Windows EXE 不会自动把源码中的配置文件复制到 EXE 同级。** 请从 `cloud/studyflow-cloud.json` 复制一份，改名为 EXE 同级的 `studyflow-cloud.json`；本次交付同时附有该配置文件。配置已通过本地格式检查，但数据库、邮箱注册和联网同步还需要在真实云环境测试。

## 三、邮箱注册流程

1. 点击「账号中心 → 注册」。
2. 输入邮箱、密码和确认密码，点击「发送邮箱验证码」。
3. 输入邮箱收到的 **6 位验证码**，点击「注册账号」。验证码一般 10 分钟内有效，同一邮箱短时间内不要重复发送。
4. 注册成功后登录态会在 Windows 提供加密存储时保存。再登录可直接输入邮箱 + 密码。
5. 登录后等待账号中心显示「已同步」，也可以点击「立即同步」。

历史版本其他云账号不会自动迁入 CloudBase，需重新创建 CloudBase 账号，并通过 JSON 数据备份迁移学习记录。

## 四、安全迁移你已有的计划、笔记和错题

1. **在原 StudyFlow 的设置页先「导出 JSON」**，将备份保存在安全位置；不要直接覆盖原数据库。
2. 在新版本用 CloudBase 注册新账号。登录后会切换到该账号的**独立本地 SQLite 工作区**，访客资料仍然保留。
3. 如果需要旧数据，点击「复制旧版／访客区学习记录到当前账号」，确认后复制；或使用 JSON 导入。当前账号的原资料会先自动生成检查点。
4. 点击「立即同步」。如果云端已有其他版本，软件会尝试逐字段合并不同修改；同一字段出现冲突会要求选择本机或云端。
5. 换另一台设备登录同账号，修改不同任务并等待同步，确认合并。修改同一个任务的同一字段，确认出现冲突选择界面。
6. 用另一个邮箱测试，确认 **RLS** 不允许读取第一位用户的学习数据。

**注意：**一个 Windows 系统用户可以使用多个 StudyFlow 账号，每个账号使用自己的本地数据库；Windows 系统同账号下的文件访问权限仍由操作系统控制。正式公开发布前，仍需验证真实邮件、真机网络与双设备行为并完成隐私政策审查。

## 五、密码找回、历史版本、注销

- 「账号中心 → 忘记密码」通过 CloudBase 官方 JS SDK 请求邮箱验证码并设置新密码。只有已注册且邮箱已验证的账号能完成重置；邮件送达需要腾讯云后台邮件身份源配置。
- 云端每次快照写入由 PostgreSQL 触发器原子地生成历史版本，最多保留最近 **30** 条；在账号中心可查看和恢复。自动同步之前若需要替换本机学习内容，会先做本地 JSON 检查点。
- 「注销账号」需要二次邮箱验证码和完整邮箱确认。CloudBase 成功删除用户时，`auth.users` 的外键 `ON DELETE CASCADE` 会原子删除两张 StudyFlow 学习数据表。验证码失败不得提前删除内容。还可勾选**同时删除该账号本机 SQLite 与备份**；未勾选则本机保留。
- 如果升级 SQL 因历史的无主记录而无法添加外键，请**不要移除外键或关闭 RLS**，需由开发者先核对数据库一致性后修复。

## 六、排错

- 提示不是 PG 环境：确认创建时选的是 PostgreSQL，重新运行上面的 SQL。
- 收不到验证码：检查邮件身份源、发信邮箱配置、垃圾邮箱和平台频率限制。
- HTTP 401：登录态过期，退出重新登录；确认公钥类型正确。
- HTTP 403：**不要关掉 RLS**，检查 SQL 已执行、`authenticated` 权限和 RLS 策略。
- HTTP 404：检查环境 ID 与表 `public.studyflow_snapshots`。
- 「学习广场尚未开通」：在**客户端当前连接的同一个环境**执行上面第 3、4 份 SQL。广场表的完整名称是 `public.studyflow_square_posts`、`public.studyflow_square_comments`、`public.studyflow_square_likes`、`public.studyflow_square_blocks`、`public.studyflow_square_reports`。校验查询返回零行表示缺少对象，不算成功。建表脚本已发送网关刷新通知；稍候重新打开广场，再按[双账号验收步骤](LEARNING_SQUARE.md)检查发布和互动。
- 收不到改密验证码：先确认登录账号邮箱可收信，检查 CloudBase 邮件身份源及 SMTP 发信策略。

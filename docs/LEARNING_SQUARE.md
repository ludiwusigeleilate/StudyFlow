# 学习广场（电脑与安卓共用）

## 第一版范围

- 最新动态、打卡动态、我的发布，按发布时间倒序分页。
- 600 字内文字分享，发布前预览；自选公开今日专注分钟、今日计划完成的任务数、头像。默认全部不附带。昵称单独确认。
- 每天一次公开打卡，以服务器北京时间为准；累计天数与连续天数跨设备一致。删除公开卡片不取消当天打卡，账号注销时一并清除。
- 鼓励 / 取消鼓励、200 字评论、删除自己的动态或评论。动态删除也删除其评论文本和鼓励。
- 举报、双向屏蔽、解除屏蔽。被举报内容对举报者隐藏，运营者可进一步审核处理；不会因单个举报自动封禁别人。
- 不加入时长排行榜、关注、私信、图片附件或自动公开个人数据。现有个人打卡与广场公开打卡各自保留。

登录且客户端支持广场后，电脑侧栏会显示「学习广场」。手机从底部「学习」进入「学习广场」。打开广场才会加载动态，重启应用不会自动打开。屏蔽会解除已有好友关系，解除屏蔽后需要重新添加。

## 一次性开通云端

客户端和 SQL 在仓库内完成；本轮没有执行生产云库迁移。安装新客户端不等于服务器已经开通。

1. 进入 StudyFlow **客户端当前连接的同一个 CloudBase 环境**，打开 PostgreSQL 的 SQL 编辑器。全新环境先按[完整开通顺序](CLOUDBASE_SETUP.md)执行基础快照建表与校验；已有云备份的环境可以直接开通广场。以表所有者身份执行 [`cloud/studyflow_square.sql`](../cloud/studyflow_square.sql) 的完整内容。该脚本可重复执行，是增量建表，不读取、不修改原有学习快照表。
2. 执行 [`cloud/studyflow_square_verify.sql`](../cloud/studyflow_square_verify.sql)。表查询应正好返回五行，全部开启 RLS，anon / authenticated 直接表权限应为 false；函数查询应返回一行，名称 `studyflow_square`、SECURITY DEFINER 为 true、search_path 为 `pg_catalog, pg_temp`。**返回零行表示尚未创建，不能视为通过。**
3. 建表脚本已包含网关刷新通知。等待网关刷新函数元数据，重新打开广场，然后用两个测试账号分别登录电脑与安卓：A 发布，B 刷新、鼓励、评论；A 应能看到新增互动；B 不应能删除 A 的内容。
4. 验证每天一次打卡、断网错误提示、举报隐藏、屏蔽与解除，再向其他使用者开放。

无需给客户端管理员密钥。沿用当前公开 Publishable Key 和用户登录令牌。不要把数据库密码、service_role 或管理员凭据粘进软件。

未开通时，广场会明确提示尚未开通；不会用演示动态伪装真实用户。访客只看到登录入口。发布失败保留输入；同一次请求重试不重复发帖，若响应丢失后修改了内容，服务端要求先刷新核对。

## 数据与权限

新增五张独立表：posts、comments、likes、blocks、reports。表级权限对 anon / authenticated 撤销，并开启 RLS；唯一公开 RPC `studyflow_square(p_action,p_input)` 在函数体检查 `auth.role()='authenticated'`、`auth.uid()` 以及账号存在性，再执行白名单动作。CloudBase RPC 不应只依赖 EXECUTE 权限，参考 [官方 RPC 说明](https://docs.cloudbase.net/database/postgresql/rpc)。

### 外键类型错误（SQLSTATE 42804）

如果提示 `studyflow_square_posts_user_id_fkey cannot be implemented`，旧脚本的 `varchar(64)` 与当前环境 `auth.users.id` 的实际类型不兼容。新版广场脚本会从系统目录读取实际类型创建六个用户关联字段，RPC 同步使用对应类型，兼容 bigint、UUID 和字符串 ID；不会修改 `auth.users` 或删除学习数据。JSON 中的用户 ID 始终转为字符串，保留 bigint 精度。

在同一个 CloudBase 环境重新完整执行更新后的 `cloud/studyflow_square.sql`，再执行 `cloud/studyflow_square_verify.sql`。新增的第三组校验应显示六行，`type_and_cascade_ok` 均为 `true`。如果控制台提示事务已中止，先执行 `ROLLBACK;` 结束失败事务再重试。无需删库、删表或重装客户端。若曾手动创建过不同类型的广场表，请先核对表结构，不要通过删除外键绕过错误。

2026-10-24 已在本地 PostgreSQL 引擎复现原 bigint 外键错误，并验证三种 ID 类型的重复安装、发布/评论/屏蔽、权限及账号删除级联；测试包含超过 JavaScript 安全整数范围的 bigint。未操作真实云库。

函数只访问广场表与用于校验存在性的账号 ID，不访问私人 snapshots / history。返回字段仅限公开昵称、已选头像、正文、已选数字摘要、公开用户 ID、时间及互动计数，不返回邮箱、令牌、完整学习记录或举报列表。所有输入在客户端和 SQL 中再次校验；前端按纯文本显示，不执行动态中的 HTML。

按用户事务锁与唯一约束保证跨设备重复发布/打卡安全。动态每分钟最多 2 条、每天最多 10 条；评论间隔至少 5 秒、每小时最多 20 条；举报每天最多 30 条。此限制是应用级防刷，不能替代网关的请求限流及运营管理。分页最多 20 条，头像不使用外部追踪 URL。后台或阅读旧页/评论时不自动刷新列表。

## 举报处理（仅数据库所有者）

在 SQL 编辑器查看待处理列表：

```sql
SELECT r.id AS report_id,r.reason,r.created_at,r.post_id,r.comment_id,
       coalesce(p.body,c.body) AS reported_text
FROM public.studyflow_square_reports r
LEFT JOIN public.studyflow_square_posts p ON p.id=r.post_id
LEFT JOIN public.studyflow_square_comments c ON c.id=r.comment_id
WHERE r.status='pending' ORDER BY r.created_at;
```

核实后，通过 SQL 编辑器将对应 posts / comments 的 `status` 改为 `hidden`，将举报 `status` 改为 `resolved`；不成立的举报标记 `dismissed`。审核入口没有暴露给普通客户端，普通账号无法调用管理员操作。正式开放后需要运营者定期处理此队列；本轮没有部署自动审核或独立管理后台。

## 已做的验证

`npm run test:square` 使用 PGlite 内的真实 PostgreSQL 执行两次迁移，检查角色 / UID、表级拒绝、越权操作、每日幂等、分页、限频、举报隔离、双向屏蔽、隐藏内容、注销级联，并验证电脑与手机的公开字段与旧账号写入防护。

`npm run test:square:ui` 在相同数据库上跑浏览器流程，覆盖发布预览与默认不分享摘要、发布响应丢失后的重试、公开打卡、鼓励、纯文本评论、删除、举报、屏蔽 / 恢复，检查 1360 / 880 / 390 / 360px 与 667px 横屏及浅深主题。它不代表生产 CloudBase 网关或两台真机联网已经验收；开通步骤中的双账号测试仍须实际环境确认。

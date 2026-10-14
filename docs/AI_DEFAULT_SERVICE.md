# StudyFlow 默认模型服务

核对日期：2026-10-14。以下仅指可供软件调用的 API，网页聊天免费不代表 API 免费。

## 当前选择

新用户默认选择智谱 GLM-4.7-Flash，使用国内智谱官方接口：
https://open.bigmodel.cn/api/paas/v4/chat/completions

官方模型目录当前将其列为免费文本模型；不把“Flash”名称泛化为其他模型免费，不承诺永久免费或无限并发。默认服务固定此模型，拒绝改用收费模型；请求失败、限流或无可用内容时直接返回错误，不自动切换服务或重试。

已有其他服务密钥的用户仍可使用原服务；已有配置不被删除。学习助手首次进入时优先使用已配置的智谱，若尚未配置智谱则继续选择已有的其他服务。

## 首次连接

1. 注册并登录 https://bigmodel.cn ，在 API Keys 管理页创建密钥。
2. StudyFlow → 学习助手 → 连接默认免费模型。
3. 填入智谱 API Key，接口及 glm-4.7-flash 已预设。
4. 可勾选“在本机加密记住密钥（Windows）”；未勾选仅保存在本次运行内存。
5. 发送问题后才调用模型。默认不附带任务摘要；本地学习建议仍无需模型。

这是默认提供商与模型的接入，不是免注册、免密钥的公共服务。若希望所有用户安装后直接调用，需要在服务端保存运营者密钥并建立认证、限流和调用额度；当前客户端没有内置共享密钥，也没有部署此代理。

## 国内免费服务对比

| 服务 | 官方当前免费方式 | 约束与适用性 |
| --- | --- | --- |
| 智谱 | GLM-4.7-Flash 当前为免费文本模型 | 需要账户和 API Key，受平台可用性与限流约束；用作默认学习问答 |
| 阿里云百炼 | 首次开通自动发放独立模型额度，通常各 100 万 Token，有效期 90 天 | 限北京地域；不同模型额度不共享。认证用户用完默认按量计费，可在控制台开启用完即停 |
| 火山方舟 | 官方福利页列出文本模型各 50 万 Token 试用额度 | 属于试用，适用模型及有效期以账号与最新免费推理额度规则为准 |
| 硅基流动 | 当前价格页列出部分免费模型，例如 Xing4.0-29B、Hunyuan-MT-7B | MT 为翻译模型；不能把全平台模型视为免费。未将旧的“注册即送 14 元”宣传当作当前保证 |

## 官方资料

- 智谱模型概览：https://docs.bigmodel.cn/cn/guide/start/model-overview
- 智谱免费模型发布：https://www.zhipuai.cn/zh/news/148
- 智谱 OpenAI 兼容接口及 API Key：https://docs.bigmodel.cn/cn/guide/develop/openai/introduction
- 思考参数说明：https://docs.bigmodel.cn/cn/guide/capabilities/thinking
- 百炼新人额度：https://help.aliyun.com/zh/model-studio/new-free-quota
- 火山官方福利汇总：https://www.volcengine.com/docs/87301/2106521
- 方舟免费推理额度：https://docs.volcengine.com/docs/ark/free-inference-quota
- 硅基流动当前价格：https://www.siliconflow.cn/pricing

## 验证边界

请求解析、模型限制、密钥加密、摘要选择与已有提供商兼容性通过模拟服务测试；实际 API Key、真实调用、账号并发及配额仍需在用户的智谱账号下验证。官方价格和政策可能变动，软件显示说明不等同于余额查询。

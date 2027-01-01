# ATELIER-148 恢复 Codex 原生认证路由

失败线程已进入 sampling，原生诊断出现 HTTP 401，Atelier 的失败终态却只记录 failed。自动模式传入的 openai_base_url 会让 ChatGPT 登录走 API Key 的 Responses 地址。参考 [Codex app-server](https://developers.openai.com/codex/app-server/) 和 [提供方实现](https://github.com/openai/codex/blob/main/codex-rs/model-provider-info/src/lib.rs)。本机 0.180.0 使用模拟登录和断网 CONNECT 代理对比，显式固定时连接 api.openai.com，去掉时 ChatGPT 连接 chatgpt.com，API Key 仍连接 api.openai.com。测试不读取用户凭据。

采用 CLI 自行选路，避免宿主读取登录或维护两套路由。自动模式固定官方提供方和 ChatGPT 地址，实测直接删除参数会让用户设置的自定义地址在握手阶段生效。用显式空字符串覆盖 openai_base_url，0.180.0 会按登录类型选择默认地址，即使个人配置指定其他地址也不会连接它。实际配置再次校验。显式专用配置继续独立管理。错误根据状态码和协议分类，不存储原始响应、凭据或请求头，最终成功覆盖中间重试。命令和探测需要同一绑定校验、受控进程、取消与超时，不允许浏览器传原生线程编号或文件路径。

复验路由、消息收发、跨会话请求拒绝、错误脱敏、技能与命令。若路由无法确认，停用自动引擎并恢复专用配置，不复制登录、不自动重放用户问题。

# ATELIER-167 · 波次预填按标签核对已有草稿

关联[任务会话方案](2027-01-01-gemini-web-task-design.md)。原文件四任务在导入与落库时逐字匹配。模拟同项目新标签恢复前一项草稿后，旧版仅写第一项，另三项被 draft_present 拦截。首轮线上验收遇 Google 验证，尚不能确定网站内部存储方式。

## 依据与选择

- [Electron 分区](https://www.electronjs.org/docs/latest/api/session#sessionfrompartitionpartition-options)与本地 45.4.1 类型、tab-factory.mts 一致，同项目共享会话。沿用现有分区与逐项持久化。提前开标签不能处理上次启动残留，分区拆分影响登录，系统剪贴板会污染其他应用。
- 查阅 microsoft/playwright 本地 playwright-core 1.66.0-alpha-2026-11-18 的 lib/coreBundle.js，Chromium 键盘 sendText 使用 [Input.insertText](https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-insertText)，可编辑区范围可用 selectNodeContents。沿用现有 CDP 和隔离世界，选中经核对的编辑区后一次输入，避免先删除再写入。无新增依赖。
- 只对波次的 Gemini 首页任务预填开放。运行时比对同波已成功预填的完整提示词，拒绝非匹配草稿，桌面在写入前复核节点、焦点、原文、模式和历史。已是目标正文时跳过输入。回读确认后才记成功。原线程、自动发送无替换权限。

## 预审与回退

复用标签生命周期与调用方取消信号，无新队列、持久化字段或后台常驻任务。禁止用通用输入路径重试失败的结构化操作。验收四标签、未知草稿、动作前改写、回读不符、未提交。若存在误覆盖，撤回波次草稿传递并恢复非空即停，无数据迁移。

## 2027-01-02 实验修订

已在真实 Gemini 验证新标签恢复 T01。Quill 把该任务存为 27 个段落，直接读 innerText 会得到 3,728 字符，多 30 个换行。只对结构明确的纯文本段落逐行取值，完整正文 3,698 字符，保留原有空行。含富文本的非空编辑区不提供可替换引用。

独立审查指出任务正文可在预填后被编辑。改为由同波任务提供候选标签，替换时重新读取原标签，校验首页、模式、历史、输入引用和全文。原标签已关闭、已人工接管或草稿不符均不覆盖。没有启用自动发送，也未为通用模型工具增加替换参数。

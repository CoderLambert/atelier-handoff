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

## 2027-01-02 · ATELIER-171 多布局模型菜单与同批草稿

在 7fdd36a0 用优化版 W3 实测，T13 全文匹配但模型未确认，T14 恢复 T13 后停在对话模式。720×597 的真实 Gemini 首页将模式按钮放在 chat-app-side-nav-menu-button 内的 bard-mode-switcher，测试标记在 gem-button 上，实际按钮显示 GeminiNeon。菜单也在该切换器内。不能假定所有窗口都在输入框内展示模型，也不按窗口宽度推断布局。

参考 [Playwright 定位器](https://github.com/microsoft/playwright/blob/main/docs/src/locators.md)与本地 microsoft/playwright-core 1.66.0-alpha-2026-11-18 的 lib/coreBundle.js 中 _queryFrames 和 strictModeViolationError 的多匹配拒绝逻辑。沿用隔离世界的可见性、唯一控件与点击前复核。只允许输入框和已测顶部切换器两种模型入口，菜单项限定在对应范围。拒绝整页搜索 Neon 文案、盲目延时或直接清空草稿。

运行时在同批任务正文精确回读后记录候选来源，仍在替换前重新读取来源和目标。模型未确认的任务继续需要人工核对，不将该失败状态作为下次批量发射的可信凭据。保留人工接管、未知草稿、历史、富文本、取消和自动发送边界。复用批次内存映射，批次结束释放，无新增 IPC、持久化、定时器或依赖。若出现错误替换，撤销本节对应改动，恢复仅完整成功的来源。验收覆盖真实 W3 六标签、模型失败和草稿保护。

### 预填尺寸与查看布局

复用 Electron 45.4.1 tab-factory 的 1280×800 后台视口和已有 [View.setBounds](https://www.electronjs.org/docs/latest/api/view#viewsetboundsbounds) 定位。根据 TanStack/query 的 [useMutationState](https://tanstack.com/query/latest/docs/framework/react/reference/useMutationState) 和本地 5.108.4 src/useMutationState.ts，在本项目预填期间暂缓挂载新增、未绑定的 Gemini 标签，人工接管优先。结束或失败自动恢复。避免修改网站缩放、跨标签共享缩放级别或裁切溢出的原生网页。

查看时按活动标签所属波次分组。以 700×520 为每页网页的最低目标，加上工具栏、边框和间隔计算每页容量，空间不足时单格使用可用区域。按活动标签翻页，未展示的标签保持存活。保留手动布局，单槽也尊重工具栏区域。验证分组、切换、接管和真实原生边界。若出现视图错位，退回原有手动布局。

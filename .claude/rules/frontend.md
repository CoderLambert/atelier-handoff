---
paths:
  - 'frontend/**/*'
  - 'packages/markdown/**/*'
---

# 前端

- React 组件使用 TypeScript props 和语义化交互元素。页面负责组合已有 feature，组件通过 props 或领域 hook 表达行为。优先复用 shadcn/ui 的 `components/ui`、主题变量和既有的键盘与焦点约定，按组件 UI 规则完成 PC 中大屏验收。
- 通过 `use-query/<领域>/` 的具名 hook 访问运行时，通过已声明的 preload 契约请求原生能力。桌面组件与普通 Web 组件分别处理各自可用的能力。文件系统、凭据和进程归宿主。
- 列出加载、空结果、成功、错误和重试的界面行为，特别关注异步操作时仍保留草稿和选择。异步回调要绑定发起请求的项目或会话。
- 弹层验证初始焦点、Esc、焦点恢复和原生视图遮挡。长文本、代码与表格在自己的容器滚动。尺寸、滚动或输入改动用真实中、大尺寸桌面窗口操作验证。
- 局部高频状态（如原生浏览器 Tab/URL、表单编辑态、局部弹窗与搜索筛选）就近留在消费它的面板或子控制器内，不挂回 `Workspace` 等顶层外壳；跨面板动作意图（如打开面板并唤起特定子动作）统一通过 Redux `workspace.panelIntent` 单一权威通道派发并在目标数据就绪后显式确认，禁止使用 `window` 全局字段或裸 `CustomEvent`；传给 `memo` 子树（如 `Conversation`、`Sidebar` 行项）的回调与派生对象保持引用稳定，避免级联重渲染。
- 工作台快捷动作声明统一放入 `shared/actions/*.ts`（使用 `ActionIconName` 与类型化 `UiMessageKey`，严禁在 `frontend/src/features/**/quick-actions.ts` 分散声明或引入业务组件），暴露给 LLM 的动作须按[动作开发规范](../../docs/action-development.md)补全 `llmDescription`（中英文皆可）与参数 `.describe()`；面板子视图统一由 `panels/registry.ts` 的 `manifest.views` 单源派生；全局快捷键须经 `shared/shortcuts.ts` 与 `ShortcutHost` 托管，不在业务组件内私自挂载 `window` 级快捷键监听。
- 右侧工作区面板（Git、终端、浏览器及后续面板）中面向用户的高频工具栏按钮须采用 **Command-First**：先在 `shared/actions/<domain>.ts` 与 `PanelActionMap` 注册动作，再通过 `usePanelActionHandlers`（`frontend/src/app/quick-actions/panel-action-runtime.ts`）绑定执行器并由按钮 `onClick` 调用 `run('<action>')`，禁止绕过动作注册直接内联实现。`ready` 必须等待必要数据就绪（如 `status !== null`）；若父面板因错误或空态早返回导致子组件未挂载（如非 Git 仓库），父面板须为相关 `panelAction` 注册兜底处理器显式消费意图并给出提示，防止 `panelIntent` 滞留 Redux。
- 长对话、运行轨迹与大型列表的统计或派生视图采用单遍投影并做好记忆化，避免渲染期间重复多轮扫描；业务文案由消费组件直接读取 i18n 词条，不通过巨型 `messages` 对象逐层透传。
- 以交互行为测试重要路径。共享组件提取应至少有明确的消费者和稳定输入。
- 视觉角色及控件状态以[前端设计规范](../../frontend/DESIGN.md)为准。共享控件持有视觉变体，功能样式持有页面布局。使用 `npm run check:ui` 检查硬编码颜色、遗留控件类、无名称图标按钮、全量 Motion 入口以及 Tooltip 规范（禁止新增原生 `title=`、CSS `content: attr(...)` 伪元素提示与手写 `role="tooltip"`，统一使用 `@components/ui/tooltip`）。
- 所有应用控制的可见文案和无障碍名称从类型化词条读取。每次变更同步更新简体中文与英文，变量和复数用整句词条，日期、数字与单位按当前界面语言格式化。模块级选项保存词条键，组件渲染时翻译。用户和外部内容按原文显示。产品状态和错误通过稳定标识映射到界面。运行 `npm run check:i18n` 检查常见文案入口与字典完整性。详见[界面国际化决策](../../docs/decisions/2026-11-22-ui-i18n.md)。
- 遵循当前 `package.json` 中的 React 19 与 React Compiler（Vite 8 `oxc-transform-react`）范式，以 `npm run check:lint`（含 `react/exhaustive-deps` 与 Rules of React `error` 门禁）为硬标准，禁止添加无原因说明的 `oxlint-disable`；使用新 API 前优先结合官方文档或 Context7 核对当前安装版本的用法，不硬编码易过时的假设写法。
- **存量 React 规则与死代码「顺手清理（Boy-Scout）」原则**：`.oxlintrc.json` 中暂未开启的 `react/refs` 与 `react/set-state-in-effect` 两条 React Compiler 规则，以及 `scripts/checks/knip-ratchet.json` 中的存量死导出/死类型，不再安排全仓大扫荡；改为**凡后续因功能或修复改动到某个前端或插件客户端文件时，顺手清理该文件内的 `react/refs`、`react/set-state-in-effect` 反模式与未用导出**（禁止在改动文件中新增此类反模式），债务下降后执行 `npm run check:knip:update` 收紧棘轮，待清零后再将两条规则升为 `error`。

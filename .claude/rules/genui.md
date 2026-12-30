---
paths:
  - 'shared/ui-catalog/**/*'
  - 'frontend/src/features/chat/genui/**/*'
  - 'server/modules/runs/mcp-tools/ui-tools.ts'
  - 'tests/ui-catalog-and-tool.test.ts'
  - '.storybook/**/*'
---

# 生成式 UI（GenUI / `render_ui`）开发与防回归规范

## 单源契约与分层边界

- **`shared/ui-catalog/catalog.ts` 是唯一真源**：所有受控组件名（`ALLOWED_UI_COMPONENTS`）、props Zod Schema、容器 `slots`、交互组件 `events`（派生 `COMPONENT_SUPPORTED_EVENTS`）与动作白名单（`ALLOWED_UI_ACTIONS`）均在此声明。
- **`shared/ui-catalog/validate.ts` 负责双端一致的归一化与安全校验**：服务端 `ui-tools.ts` 写库前与前端 `parseRenderUiToolOutput` 读取渲染前共用同一校验链路（包括历史 DB 记录的向后兼容修复）。
- **`frontend/src/features/chat/genui/registry.tsx` 负责原生渲染映射**：复用 `@components/ui/*` 与 `chat/markdown`，禁止引入未在 Catalog 白名单注册的组件或动作。

## 新增或修改 GenUI 组件的强制清单

新增组件、修改 props/事件、或新增动作时，必须按以下 6 步闭环交付：

1. **更新 Catalog 契约（`shared/ui-catalog/catalog.ts`）**
   - 声明严格的 Zod `props` Schema（字符串长度、数组上限、枚举值均须有界）。
   - 容器类组件声明 `slots: ['default']`；交互类组件必须显式声明 `events`（如 `events: ['press']` 或 `events: ['change']`），且与前端 `emit(...)` 事件名逐字一致。
   - 新增动作须同步加入 `actions` 定义，并在 `validate.ts` 中补齐参数安全校验（如 URL 协议白名单、项目内相对路径防越级等）。
2. **实现前端组件映射（`frontend/src/features/chat/genui/registry.tsx`）**
   - 容器组件统一兼容 `children` 与 `slots?.default` 回退，保证历史已落库的 Spec 仍可正常渲染。
   - 交互组件使用 `useBoundProp` 同步 `$bindState` 双向状态（未绑定时优雅回退本地 `useState`），并在用户操作完成后调用与 `catalog.ts` 同名的 `emit(...)`。
   - 表单控件遵循 Radix 与无障碍规范：字段保持 `<label htmlFor>` 关联；Radix `Select` 传 `value={value || undefined}` 避免空字符串受控异常；`Switch` 保留 `role="switch"` 语义。
   - `RenderUiCard` 传给 `ActionProvider` 的动作处理函数必须继续通过 `stableHandlers` + `handlersRef` 动态委派，禁止将含 `disabled` 等易变状态的闭包直接传入 `ActionProvider`（其内部 `useState(handlers)` 仅在首次挂载采样）。
3. **同步校验器与模型提示词（`validate.ts` / `prompt.ts` / `ui-tools.ts`）**
   - 若新增交互事件类型，按需在 `validate.ts` 的 `EVENT_ALIASES_BY_CANONICAL` 中补充模型常见别名映射；保持「不支持事件拒绝、非交互组件禁止绑定 `on`、规范事件与别名禁止同时声明」的强约束。
   - 同步更新 `shared/ui-catalog/prompt.ts` 中的组件/动作摘要，确保模型能从工具描述获得准确的 props 与事件名提示；涉及工具入参或输出信封变更时同步 `server/modules/runs/mcp-tools/ui-tools.ts`。
4. **补齐双语 i18n（`shared/i18n/catalogs/chat.ts`）**
   - 新增 UI 文案与错误提示须同步补齐中英文词条；插值占位符严格使用双大括号 `{{var}}`（禁止单大括号 `{var}`）。
5. **补齐三层测试与 Storybook**
   - **校验单测（`tests/ui-catalog-and-tool.test.ts`）**：覆盖新组件的合法/非法 props、事件别名归一化与非法事件拒绝。
   - **全量渲染矩阵（`frontend/src/features/chat/genui/__tests__/render-matrix.test.ts`）**：补齐新组件的端到端 SSR 渲染用例（测试自动断言 100% 覆盖 `ALLOWED_UI_COMPONENTS`，漏补会直接失败）。
   - **真实 DOM 交互测试（`frontend/src/features/chat/genui/__tests__/interactions.test.ts`）**：凡在 `COMPONENT_SUPPORTED_EVENTS` 声明了事件的组件，必须补齐 `happy-dom` + React 19 `createRoot` 的真实点击/输入事件测试（测试自动断言 100% 覆盖全部声明事件的组件，漏补会直接失败）。
   - **Storybook（`frontend/src/features/chat/genui/genui.stories.tsx`）**：为新组件添加独立 Story，供视觉验收与 `npm run test:genui:e2e` 复用。
6. **运行门禁验收**
   - 必跑：`npm run test:genui`、`npm run check`、`npm run check:headers -- --base <基线提交>`、`npm run build`、`npm run build-storybook`。
   - 本机具备浏览器环境时补充执行 `npm run test:genui:e2e`，核验渲染与交互无控制台报错。

## 历史踩坑与防回归红线

| 现象                                                                                      | 根因                                                                                                   | 已落地的防回归机制                                                                                                                         |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 模型输出省略 `props` 外壳（扁平化写字段）触发大面积 `expected record, received undefined` | LLM 容易把 `title`/`tabs`/`columns` 直接写在元素顶层                                                   | `normalizeElement` 自动归拢顶层非元字段到 `props`，归拢后仍走 Catalog Zod 严校验                                                           |
| 卡片渲染为空白（仅标题栏无正文）                                                          | 模型误用 `slots.default` / `props.children`，或给 `root` 加了 `visible` 条件，或根节点未挂载任何子节点 | `validateUiSpec` 提升 `slots.default`/`props.children`、拒绝 `root.visible` 与孤立根节点；容器组件保留 `slots?.default` 兜底               |
| 按钮点击完全无反应                                                                        | 模型把 `on` 误嵌套进 `props.on`，而 `@json-render/react` 运行时只读元素级 `element.on`                 | `normalizeElement` 提升 `props.{on,visible,repeat}` 到元素级并清理 `props` 内残留；`validateUiSpec` 同时扫描 `props.on` 并拒绝两处重复声明 |
| 表单/按钮事件静默失效                                                                     | 模型写了 React 风格或近似事件名（如 `on.click`、`on.toggle`、`on.input`），或给非交互组件绑了 `on`     | `COMPONENT_SUPPORTED_EVENTS` 单源校验：合法常见别名自动归一化，未知事件或非交互组件绑 `on` 直接报错打回                                    |
| 流式结束或 `disabled` 切换后按钮依然无法点击                                              | `@json-render/react` 的 `ActionProvider` 用 `useState(handlers)` 冻结首次挂载回调                      | `RenderUiCard` 用 `handlersRef` + 稳定包装函数 `stableHandlers` 委派最新回调，并由 `interactions.test.ts` 回归锁定                         |
| 卡片头部显示字面量 `{count} 个组件`                                                       | i18next 默认插值语法为双大括号 `{{count}}`，单大括号不生效                                             | `chat.ts` 统一使用 `{{count}}`，`render-matrix.test.ts` 显式断言渲染结果不含 `{count}`                                                     |

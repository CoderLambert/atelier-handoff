# Monaco 裁剪运行时与编辑器维护指南

本文档面向后续维护或扩展 Atelier 代码编辑器的 Agent 与开发者，说明裁剪版 Monaco 运行时的架构边界、不可违背的契约，以及升级 `monaco-editor`、恢复被裁剪模块、接入新能力时的标准操作流程。

## 1. 架构概览与关键文件

Atelier 已移除 `@monaco-editor/react`，改为直接使用裁剪版离线 Monaco 运行时与同步会话封装，并将 TypeScript / JavaScript / Oxlint 等语言语义能力统一交由后端 stdio LSP 提供。

| 模块                       | 路径                                                                                                                             | 职责                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 裁剪运行时入口             | `frontend/src/components/code/monaco/monaco-runtime.ts`                                                                          | 显式组合 `editor.api`、JSON/CSS/HTML 语言服务、80 个懒加载 Monarch 词法定义与核心 IDE contrib；导出 `monaco` 实例与 `PrunedMonaco` 类型                                                                  |
| 运行时初始化与 Worker 路由 | `frontend/src/components/code/monaco-setup.ts`                                                                                   | 幂等配置 `MonacoEnvironment.getWorker`（仅路由 `json`、`css`、`html` 与兜底 `editor.worker`，无 `ts.worker`），挂载 Shiki、主题、Peek 增强与右键菜单 i18n；导出 `ensureMonacoConfigured(): PrunedMonaco` |
| 契约测试                   | `frontend/src/components/code/monaco/__tests__/monaco-runtime.test.ts`                                                                     | 扫描全量 `frontend/src` 非测试源码，阻止根入口值导入与已裁剪命名空间访问，并校验 `monaco-runtime.ts` 的排除清单与核心保留清单                                                                            |
| 同步编辑器组件与会话       | `frontend/src/components/code/monaco/direct-monaco-editor.tsx`<br>`frontend/src/components/code/monaco/direct-monaco-session.ts` | 零异步加载抖动的同步 Monaco 挂载与 Model/ViewState 生命周期管理                                                                                                                                          |
| 前端 LSP 桥接              | `frontend/src/components/code/monaco-lsp/`                                                                                       | 将后端 Node stdio LSP（`server/modules/lsp/`）通过标准 `monaco.languages.*` 与 `monaco.editor.setModelMarkers` 接入编辑器                                                                                |
| 预取与性能埋点             | `frontend/src/components/code/file-read-prefetch.ts`<br>`frontend/src/components/code/monaco/file-load-perf.ts`                  | `pointerdown` 文件预取缓存（走 `text/plain` 零转义协议）与端到端打开耗时指标                                                                                                                             |
| 打包别名与分包预算         | `frontend/vite.config.ts`                                                                                                        | `monaco-vim`、`editor.api`、`shiftCommand` 别名及 `code-editor-monaco` chunk 上限守卫                                                                                                                    |

## 2. 不可违背的硬契约（Guardrails）

1. **禁止值导入 `monaco-editor` 全量入口**：
   - 在 `frontend/src/` 任何运行时源码中，禁止 `import * as monaco from 'monaco-editor'`、`import 'monaco-editor'`、`import('monaco-editor')`、`require('monaco-editor')`、`export ... from 'monaco-editor'` 以及 `monaco-editor/editor/editor.main` / `monaco-editor/esm/vs/editor/editor.main`。
   - **仅允许**纯类型导入：`import type * as Monaco from 'monaco-editor'`（用于 `Monaco.editor.IStandaloneCodeEditor`、`Monaco.Position` 等接口类型）。
   - 获取运行时实例必须统一通过 `ensureMonacoConfigured()`（来自 `@components/code/monaco-setup`）或 `monaco`（来自 `@components/code/monaco/monaco-runtime`）。
2. **下游运行时消费方统一使用 `PrunedMonaco`**：
   - `PrunedMonaco = Omit<typeof Monaco, 'typescript' | 'lsp'>`。
   - 任何接收 Monaco 运行时对象作为参数、ref 或字段的函数/组件，类型必须是 `PrunedMonaco`（不要写成 `typeof Monaco`），确保在编译期阻断对已裁剪命名空间的访问。
3. **禁止访问已裁剪命名空间**：
   - 禁止读取 `monaco.typescript`、`monaco.lsp`（含方括号 `monaco['typescript']` 与解构 `const { typescript } = monaco`）。
   - TypeScript / JavaScript 的语义诊断、补全、跳转、Hover、重构与 Oxlint 检查统一走后端 LSP（`server/modules/lsp/`）+ `frontend/src/components/code/monaco-lsp/`。
4. **生产产物零 `ts.worker`**：
   - `dist/client/` 构建结果中不得重新出现约 6.9 MB 的 `ts.worker-*.js`。

## 3. 常见维护场景与标准操作步骤

### 场景 A：新增 IDE 能力、后端 LSP 或 AI 行内补全

- **无需修改 `monaco-runtime.ts`**。
- 直接使用已保留的标准 API 与 contrib：
  - 补全 / Hover / 跳转 / 引用 / 重命名 / 格式化 / CodeAction / CodeLens / InlayHints / SemanticTokens：通过 `monaco.languages.register*Provider` 注册。
  - 诊断标记：通过 `monaco.editor.setModelMarkers`。
  - AI 行内补全（Inline Completions / NES）：`inlineCompletions.contribution` 与 `suggestInlineCompletions` 已保留，直接注册 `InlineCompletionsProvider`。
- 如需接新语言服务器，在 `server/modules/lsp/registry.ts` 注册 stdio 服务并在前端 `monaco-lsp/` 复用现有桥接。

### 场景 B：新增语言高亮

1. 先检查 `monaco-runtime.ts` 第 13–93 行是否已包含该语言的懒加载 Monarch 语法（当前已注册全部 80 个官方 Monarch 定义，单条仅 ~200B，打开对应语言文件时才按需加载语法本体）。
2. 若不在官方 Monarch 清单内，在 `frontend/src/components/code/shiki-monaco/` 通过 Shiki 注册小众语言，不要引入重型前端语言 worker。

### 场景 C：按需恢复被裁剪的 Monaco 原生模块

当前主动排除的 10 个模块记录在 `monaco-runtime.ts` 顶部注释及 `monaco-runtime.test.ts` 的 `excludedModules` 数组中：

- `languages/features/typescript/register`（6.9 MB `ts.worker`）
- `external/monaco-lsp-client`
- `diffEditor.contribution`、`diffEditorBreadcrumbs`、`structuralDiff.contribution`
- `gpuActions`、`iPadShowKeyboard`、`toggleHighContrast`、`inspectTokens`、`standaloneHelpQuickAccess`

若未来确需启用其中某项（例如 `diffEditor` 或 `inspectTokens`）：

1. **优先评估懒加载**：非首屏必需模块（如 `diffEditor`）优先在对应视图打开时通过动态 `import('monaco-editor/...')` 按需加载，避免拖大主编辑器首包。
2. **若需常驻**：在 `monaco-runtime.ts` 补回对应 `import`，同步更新文件顶部注释；如恢复了 `typescript` 或 `lsp` 命名空间，同时更新 `PrunedMonaco` 类型定义与 `monaco-setup.ts` 中的 Worker 路由。
3. **同步契约测试**：从 `monaco-runtime.test.ts` 的 `excludedModules` 移除该项，必要时加入 `requiredImports`。
4. **核对产物体积**：执行第 4 节的生产构建命令，确认 `dist/client/` 未引入预期外的 worker 或超预算 chunk。

### 场景 D：继续裁剪不需要的 contrib 模块

1. 删除 `monaco-runtime.ts` 中对应的 `import` 前，务必核查该 contrib 是否承担**传递 CSS 或公共服务注册**。
   - **已知传递依赖**：`codicon-modifiers.css`（控制 spin/disabled 图标动画状态）当前由 `codeActionContributions`、`suggestController` 与 `standaloneGotoSymbolQuickAccess` 传递引入。若未来裁剪这三个 contrib，必须确认 `codicon-modifiers.css` 仍有显式或传递加载，否则图标动画会失效。
2. 同步更新 `monaco-runtime.test.ts` 的 `excludedModules` 与 `requiredImports`。
3. 在真实页面验证右键菜单、Quick Fix、补全弹窗、吸顶滚动、折叠与图标样式无回归。

### 场景 E：升级 `monaco-editor` 版本（小版本 / 大版本）

当前基线版本为 `monaco-editor` `^0.58.0`。升级版本时按以下清单逐项核对，切勿只改 `package.json`：

1. **核对上游入口差异**：查看新版本 `node_modules/monaco-editor/esm/vs/editor/editor.main.js`（及 `package.json` 的 `exports` 字段），与 `monaco-runtime.ts` 逐项比对：
   - 是否有已有 contrib 路径重命名、合并或拆出（例如 `monaco-editor/editor/contrib/...`）。
   - 是否有新增的官方 Monarch 语言定义（`monaco-editor/languages/definitions/*/register`）需要补齐。
   - 是否有新增的高价值 IDE contrib 需要引入，或新增的重型模块需要加入 `excludedModules`。
2. **核对 Worker 路径**：检查 `monaco-setup.ts` 中的 4 个 `new URL('monaco-editor/...worker.js', import.meta.url)` 路径在新版本是否仍存在且可被 Vite 正确打包。
3. **核对 Vite 别名**：检查 `frontend/vite.config.ts` 中 `monaco-editor/esm/vs/editor/editor.api`、`shiftCommand` 与 `monaco-vim` 别名是否仍与新版本内部路径匹配。
4. **运行完整验收**：执行第 4 节全部命令，并在真实桌面/浏览器窗口验证文件打开、语法高亮、补全、Hover、跳转、Quick Fix、Find、Rename、Sticky Scroll 与右键菜单。

## 4. 变更后的标准验证命令

修改 `monaco-runtime.ts`、`monaco-setup.ts`、任何消费方或升级 `monaco-editor` 后，至少运行以下命令：

```bash
# 1. 类型与架构门禁
npx tsc --noEmit -p frontend/tsconfig.json
npx tsx scripts/checks/architecture.mts
npx oxfmt --check frontend/src/components/code/monaco/monaco-runtime.ts frontend/src/components/code/monaco-setup.ts frontend/src/components/code/monaco/__tests__/monaco-runtime.test.ts
npm run check:headers -- --base main

# 2. Monaco 契约与编辑器核心单测
npx tsx --tsconfig frontend/tsconfig.json --import ./scripts/test-css-hook.mts --test \
  frontend/src/components/code/monaco/__tests__/monaco-runtime.test.ts \
  frontend/src/components/code/monaco/__tests__/direct-monaco-editor.test.ts \
  frontend/src/components/code/monaco/__tests__/file-load-perf.test.ts

# 3. 生产构建与零 ts.worker 校验
./node_modules/.bin/vite build --config frontend/vite.config.ts --configLoader native
ls -la dist/client/assets/*worker*
# 预期：仅存在 editor/json/css/html worker，不得出现 ts.worker
```

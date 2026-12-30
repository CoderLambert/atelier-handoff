# Emmet 编辑器扩展增强计划（`builtin.emmet`）

> 更新时间：2026-12-21  
> 适用模块：`frontend/src/components/code/extensions/emmet.ts`、`frontend/src/components/code/extensions/emmet-actions.ts`、`shared/editor-extensions/catalog.ts`、`examples/plugins/code-explorer-ide`  
> 相关文档：[Editor Extensions 架构设计](./editor-extensions-architecture.md)

---

## 1. 架构边界：官方核心包 vs. 编辑器适配层

`builtin.emmet` 已复用与 VS Code 内置 Emmet 同源的官方 **`emmet`（`emmetio/emmet`）** 核心包，不再手写缩写解析器。两层职责边界明确划分如下：

| 层级 | 负责范围 | 实现方式 |
| --- | --- | --- |
| **核心展开引擎**（`emmet`） | 缩写词法提取（`extract`）、HTML/JSX/CSS/SCSS/LESS 语法树展开（`expand`）、隐式标签、`$` 编号、`^` 爬升、分组、属性、文本包裹（`text`）与 `!important` | 直接调用官方 `emmet` 包 |
| **Monaco 宿主适配层**（`emmet.ts` + `emmet-actions.ts`） | 词法上下文守卫（注释/字符串/标签属性/内嵌区块）、文档缩进自适应、补全弹窗预览、Tab 快捷键与多光标协同、用户设置项接入、结构化标签/数学编辑命令 | 对照 VS Code `extensions/emmet` + `vscode-emmet-helper` 渐进补齐 |

---

## 2. 当前基线（已完成）

- 基于官方 `emmet@2.4.11` 驱动 `html`、`typescript`/`javascript`（`.tsx`/`.jsx`）、`css`/`scss`/`less` 以及 SFC（`.vue` / `.svelte` / `.astro`）内嵌区块展开。
- 支持补全弹窗触发（含数字 `0-9`、`$`、`!`、`%` 等触发符）与无冲突 `Tab` 键展开（不劫持选区缩进、不干扰 Snippet 跳转、补全弹窗与 AI Inline Ghost Text）。
- TSX/JSX 下具备 `JS_BUILTIN_GLOBALS` 过滤、`className` / `htmlFor` / `tabIndex` / `readOnly` 等 React 属性规范化、`frag` Fragment 快捷展开、自闭合 JSX 语法支持以及显式 Tab 展开纯标签名。
- 支持单行/多行展开的 Snippet 占位符（`${1}`, `${2}`）、多光标原子展开、Wrap with Abbreviation 内联悬浮框与结构化标签/数学编辑命令，停用时完整 `dispose`。

---

## 3. 分阶段增强路线图

### Phase P0：正确性与核心体验补齐（✅ 已完成）

| 编号 | 增强项 | 解决的问题 | 实现要点 | 状态 |
| --- | --- | --- | --- | --- |
| **P0-1** | **词法上下文守卫** | 在注释（`//`、`/* */`、`<!-- -->`）、字符串字面量、HTML/JSX 标签属性内部（如 `className="a.b"`）误弹补全或被 Tab 展开；CSS 声明块判定未忽略注释/字符串中的 `{}` | 扫描当前光标前窗口的词法态：屏蔽注释与未闭合标签属性内触发；在 JS/TS 与 CSS 中跳过字符串字面量；`isInsideCssDeclarationBlock` 跳过 CSS 注释和字符串中的花括号 | ✅ 已完成 |
| **P0-2** | **HTML 内嵌 `<style>` / `<script>` 分流** | `.html` 文件的 `<style>` 内无法按 CSS 缩写展开，`<script>` 内会误按 HTML markup 展开 | 检测光标前最近未闭合的 `<style>` / `<script>` 区块：`<style>` 内切 `stylesheet` 模式并启用声明块守卫；`<script>` 内禁用 Emmet | ✅ 已完成 |
| **P0-3** | **缩进跟随当前文档配置** | 硬编码 `'  '`（2 空格），在 4 空格或 Tab 缩进项目中展开缩进不一致 | 从 `model.getOptions()` 读取 `insertSpaces` 与 `tabSize`，动态构造 `output.indent`（`\t` 或 N 个空格） | ✅ 已完成 |
| **P0-4** | **CSS 触发符补齐 + 单行精简预览 + 配置项接入** | CSS 缺少 `!`（`db!`）/ `%`（`w100%`）触发符；HTML/JSX 单行补全项右侧仅显示 `Emmet Abbreviation` 看不出展开结果；缺少关闭 Tab 展开/补全的设置开关 | `STYLE_TRIGGERS` 补齐 `!` 与 `%`；单行展开结果（≤64 字符）在 `detail` 直接展示 `Emmet: <preview>`，文档块按 `tsx`/`html` 高亮；在 `catalog.ts` 为 `builtin.emmet` 增加 `triggerExpansionOnTab` 与 `showAbbreviationSuggestions` 开关并实时监听生效 | ✅ 已完成 |

---

### Phase P1：高频 IDE 编辑体验对齐（✅ 已完成）

| 编号 | 增强项 | 目标与实现要点 | 验收标准 | 状态 |
| --- | --- | --- | --- | --- |
| **P1-1** | **多光标（Multi-cursor）同步展开** | Tab 展开遍历 `editor.getSelections()`，当所有选区均为空且命中有效 Emmet 缩写时，通过单次 `executeEdits('atelier.emmet', edits)` 原子展开全部光标（并将 `!inlineSuggestionVisible` 加入 Tab 抢占条件，避免与未来 AI 幽灵补全冲突），否则回退原生 `tab` | 多个光标同时输入 `li.item` 按 Tab 全部正确展开，且单次 `Ctrl/Cmd+Z` 可整体撤销 | ✅ 已完成 |
| **P1-2** | **JSX 文本区显式 Tab 展开纯标签名** | 补全弹窗维持不主动弹出纯标签名（避免干扰正常编码），但在显式按 `Tab` 且处于 JSX 文本上下文时开启 `allowBareKnownTag: true` 允许展开已知 HTML 标签（如 `div` + Tab → `<div></div>`） | TSX 中 `const div = 1` 不触发，JSX 子节点内 `div` + Tab 正常展开 | ✅ 已完成 |
| **P1-3** | **Wrap with Abbreviation（选中包裹）** | 在 `emmet-actions.ts` 注册 `atelier.emmet.wrapWithAbbreviation` 命令（Command Palette / 右键菜单），使用零原生 `prompt` 的内联悬浮输入框，调用官方 `emmet` 的 `options.text` 参数将选中文本包裹进新标签并保持基础缩进与多行对齐 | 选中多行 JSX 片段输入 `section.card>div.body` 一键包裹，支持撤销 | ✅ 已完成 |
| **P1-4** | **JSX/React 属性与 Fragment 精细化** | 官方 `jsx` 语法已映射 `for` → `htmlFor`；适配层补充 `normalizeJsxAttributes`（`tabindex` → `tabIndex`、`readonly` → `readOnly`、`maxlength`/`minlength`/`colspan`/`rowspan`/`autocomplete`/`autofocus`/`spellcheck`）及 `frag` → `<>${1}</>` Fragment 快捷缩写 | `label[for=email]` 与 `input[tabindex=0 readonly]` 在 TSX 展开为合法 React 属性，`frag` 展开为 `<>...</>` | ✅ 已完成 |

---

### Phase P2：完整 VS Code Emmet 命令集与高阶定制（✅ 核心完成）

| 编号 | 增强项 | 目标与实现要点 | 状态 |
| --- | --- | --- | --- |
| **P2-1** | **结构化标签编辑命令** | 在 `emmet-actions.ts` 实现零外部依赖的平衡 HTML/JSX 标签解析器（支持 void 标签、自闭合标签、HTML 注释、引号属性与 JSX `{...}` 表达式），注册 `Balance Outward`、`Balance Inward`、`Match Tag Pair`、`Remove Tag`、`Split/Join Tag` 命令 | ✅ 核心完成（后续可按需追加 `Update Tag` / `Toggle Comment`） |
| **P2-2** | **数学求值与数值微调** | 实现零 `eval`/`new Function` 的安全递归下降算术求值器 `evaluateSafeMathExpression`（支持 `+ - * / % ( )` 与一元正负号）及 `Evaluate Math Expression`、`Increment/Decrement Number by 0.1 / 1 / 10` 命令 | ✅ 已完成 |
| **P2-3** | **用户自定义 Variables（`defaultLang`）** | 在 `settingsSchema` 中新增 `defaultLang`（默认 `en`，支持改为 `zh-CN` 等），实时透传至 `emmet` 的 `variables.lang` | ✅ 核心完成（后续可按需扩展自定义 `snippets.json`） |
| **P2-4** | **SFC 多语言区块扩展（Vue / Svelte / Astro）** | 升级内嵌区块检测为 `detectEmbeddedBlockContext`，支持 `.html` / `.vue` / `.svelte` / `.astro` 的 `<template>`、`<style lang="scss|less|css">`、`<script>` 自动语法分流 | ✅ 已完成 |

---

## 4. 验收与测试矩阵

- **单元测试**（`frontend/src/components/code/__tests__/monaco-extensions.test.ts`）：
  - **P0**：词法上下文守卫（注释/字符串/属性/CSS 声明块）、HTML 内嵌 `<style>`/`<script>`、动态缩进（4 空格/Tab）、CSS `!`/`%`、`showAbbreviationSuggestions` 热更新。
  - **P1**：多光标原子 Tab 展开、JSX 文本区显式 Tab 展开纯标签名 vs 补全弹窗静默、`wrapSelectionWithEmmet` 多行缩进包裹、JSX 属性驼峰化（`tabIndex`/`readOnly`/`htmlFor`）与 `frag` 展开。
  - **P2**：标签树结构编辑（`Balance Outward`/`Inward`、`Match Tag Pair`、`Remove Tag`、`Split/Join Tag`）、安全数学求值（运算符优先级/括号/除零拦截）与数值微调（±0.1/±1/±10）、`defaultLang: 'zh-CN'` 模板变量、`.vue` SFC 多区块分流。
- **护栏检查**：`npm run build:plugins`、`npm run check:plugins`、`npm run check:i18n`、`npm run check:type-safety`、`npm run check:headers -- --base origin/main`、`npx tsc -p frontend/tsconfig.json --noEmit`、`npm run test:frontend -- frontend/src/components/code/__tests__/monaco-extensions.test.ts`。

# Emmet 编辑器扩展增强计划（`builtin.emmet`）

> 更新时间：2026-12-21  
> 适用模块：`frontend/src/components/code/extensions/emmet.ts`、`shared/editor-extensions/catalog.ts`、`examples/plugins/code-explorer-ide`  
> 相关文档：[Editor Extensions 架构设计](./editor-extensions-architecture.md)

---

## 1. 架构边界：官方核心包 vs. 编辑器适配层

`builtin.emmet` 已复用与 VS Code 内置 Emmet 同源的官方 **`emmet`（`emmetio/emmet`）** 核心包，不再手写缩写解析器。两层职责边界明确划分如下：

| 层级 | 负责范围 | 实现方式 |
| --- | --- | --- |
| **核心展开引擎**（`emmet`） | 缩写词法提取（`extract`）、HTML/JSX/CSS/SCSS/LESS 语法树展开（`expand`）、隐式标签、`$` 编号、`^` 爬升、分组、属性与 `!important` | 直接调用官方 `emmet` 包 |
| **Monaco 宿主适配层**（`emmet.ts`） | 词法上下文守卫（注释/字符串/标签属性/内嵌区块）、文档缩进自适应、补全弹窗预览、Tab 快捷键与多光标协同、用户设置项接入、结构化编辑命令 | 对照 VS Code `extensions/emmet` + `vscode-emmet-helper` 渐进补齐 |

---

## 2. 当前基线（已完成）

- 基于官方 `emmet@2.4.11` 驱动 `html`、`typescript`/`javascript`（`.tsx`/`.jsx`）、`css`/`scss`/`less` 展开。
- 支持补全弹窗触发（含数字 `0-9`、`$`、`!` 等触发符）与无冲突 `Tab` 键展开（不劫持选区缩进、不干扰 Snippet 跳转与补全弹窗确认）。
- TSX/JSX 下已具备 `JS_BUILTIN_GLOBALS` 过滤（防止 `Math.max`、`Promise.all` 等误触发）与 `className` / 自闭合 JSX 语法支持。
- 支持单行/多行展开的 Snippet 占位符（`${1}`, `${2}`）与停用时完整 `dispose`。

---

## 3. 分阶段增强路线图

### Phase P0：正确性与核心体验补齐（✅ 本期实施）

| 编号 | 增强项 | 解决的问题 | 实现要点 | 状态 |
| --- | --- | --- | --- | --- |
| **P0-1** | **词法上下文守卫** | 在注释（`//`、`/* */`、`<!-- -->`）、字符串字面量、HTML/JSX 标签属性内部（如 `className="a.b"`）误弹补全或被 Tab 展开；CSS 声明块判定未忽略注释/字符串中的 `{}` | 扫描当前光标前窗口的词法态：屏蔽注释与未闭合标签属性内触发；在 JS/TS 与 CSS 中跳过字符串字面量；`isInsideCssDeclarationBlock` 跳过 CSS 注释和字符串中的花括号 | ✅ 本期完成 |
| **P0-2** | **HTML 内嵌 `<style>` / `<script>` 分流** | `.html` 文件的 `<style>` 内无法按 CSS 缩写展开，`<script>` 内会误按 HTML markup 展开 | 检测光标前最近未闭合的 `<style>` / `<script>` 区块：`<style>` 内切 `stylesheet` 模式并启用声明块守卫；`<script>` 内禁用 Emmet | ✅ 本期完成 |
| **P0-3** | **缩进跟随当前文档配置** | 硬编码 `'  '`（2 空格），在 4 空格或 Tab 缩进项目中展开缩进不一致 | 从 `model.getOptions()` 读取 `insertSpaces` 与 `tabSize`，动态构造 `output.indent`（`\t` 或 N 个空格） | ✅ 本期完成 |
| **P0-4** | **CSS 触发符补齐 + 单行精简预览 + 配置项接入** | CSS 缺少 `!`（`db!`）/ `%`（`w100%`）触发符；HTML/JSX 单行补全项右侧仅显示 `Emmet Abbreviation` 看不出展开结果；缺少关闭 Tab 展开/补全的设置开关 | `STYLE_TRIGGERS` 补齐 `!` 与 `%`；单行展开结果（≤64 字符）在 `detail` 直接展示 `Emmet: <preview>`，文档块按 `tsx`/`html` 高亮；在 `catalog.ts` 为 `builtin.emmet` 增加 `triggerExpansionOnTab` 与 `showAbbreviationSuggestions` 开关并实时监听生效 | ✅ 本期完成 |

---

### Phase P1：高频 IDE 编辑体验对齐（下一阶段）

| 编号 | 增强项 | 目标与实现要点 | 验收标准 |
| --- | --- | --- | --- |
| **P1-1** | **多光标（Multi-cursor）同步展开** | Tab 展开遍历 `editor.getSelections()`，当所有选区均为空且命中有效 Emmet 缩写时，按倒序或统一 `executeEdits`/Snippet 协同展开全部光标，否则回退原生 `tab` | 3 个光标同时输入 `li.item` 按 Tab 全部正确展开，且单次 `Ctrl/Cmd+Z` 可整体撤销 |
| **P1-2** | **JSX 文本区显式 Tab 展开纯标签名** | 补全弹窗维持不主动弹出纯标签名（避免干扰正常编码），但在显式按 `Tab` 且处于 JSX 文本上下文时允许展开已知 HTML 标签（如 `div` + Tab → `<div></div>`） | TSX 中 `const div = 1` 不触发，JSX 子节点内 `div` + Tab 正常展开 |
| **P1-3** | **Wrap with Abbreviation（选中包裹）** | 注册 `atelier.emmet.wrapWithAbbreviation` 命令与快捷键，弹出轻量缩写输入框，利用官方 `emmet` 的 `options.text` 参数将选中文本包裹进新标签并保持缩进与多行对齐 | 选中多行 JSX 片段输入 `section.card>div.body` 一键包裹，支持撤销 |
| **P1-4** | **JSX/React 属性与 Fragment 精细化** | 核对并补充 React 属性映射（`for` → `htmlFor`、`tabindex` → `tabIndex`）及空标签/Fragment 快捷缩写支持 | `label[for=email]` 在 TSX 展开为 `<label htmlFor="email"></label>` |

---

### Phase P2：完整 VS Code Emmet 命令集与高阶定制（长期规划）

| 编号 | 增强项 | 目标与实现要点 |
| --- | --- | --- |
| **P2-1** | **结构化标签编辑命令** | 基于官方 `@emmetio/html-matcher` 实现 Balance Outward / Inward（向外/向内选中标签）、Match Tag Pair（跳转配对标签）、Update Tag（同步重命名开闭标签）、Remove Tag（移除外层标签保留内容）、Split/Join Tag、Toggle Comment |
| **P2-2** | **数学求值与数值微调** | 实现 Evaluate Math Expression（如 `16*3` → `48`）及 Increment/Decrement Number by 0.1 / 1 / 10 |
| **P2-3** | **用户自定义 Snippets / Variables / Profiles** | 在 `settingsSchema` 中支持 `variables`（如 `lang: "zh-CN"`）、`includeLanguages`、`excludeLanguages` 与自定义 `snippets.json` |
| **P2-4** | **SFC 多语言区块扩展（Vue / Svelte / Astro）** | 扩展内嵌区块识别器，支持 `.vue` / `.svelte` / `.astro` 的 `<template>`、`<style lang="scss">`、`<script lang="ts">` 自动分流 |

---

## 4. 验收与测试矩阵

- **单元测试**（`frontend/src/components/code/monaco-extensions.test.ts`）：
  - 词法上下文守卫：JS/TS 行注释、块注释、单/双/模板字符串、HTML 注释、HTML/JSX 开标签属性内均不触发；JSX 子节点与普通 HTML 文本正常触发。
  - CSS 声明块守卫：注释与字符串中的 `{}` 不干扰块深度判定；`db!`、`w100%` 正常触发并展开。
  - HTML 内嵌区块：`<style>` 内展开 CSS 缩写、`<script>` 内不展开 markup。
  - 缩进自适应：`tabSize: 4, insertSpaces: true` 与 `insertSpaces: false`（Tab）输出对应缩进。
  - 设置项热更新：`triggerExpansionOnTab: false` 禁用 Tab 展开并回退原生缩进；`showAbbreviationSuggestions: false` 禁用补全弹窗建议。
- **护栏检查**：`npm run test:frontend -- frontend/src/components/code/monaco-extensions.test.ts`、`npm run check:i18n`、`npm run check:type-safety`、`npm run check:headers -- --base origin/main`、`npx tsc -p frontend/tsconfig.json --noEmit`。

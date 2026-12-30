# Atelier 多语言代码片段引擎、可视化 Snippet Studio 与受控 AI 工具集成设计规格（工程终审版）

> **状态**：已评审定稿（已完成全仓源码锚点核验、红队安全预审与门禁对齐，可直接按 Wave 1 → Wave 3 启动实施）  
> **日期**：2026-12-30  
> **关联 ADR**：`docs/decisions/2026-12-30-snippet-studio-and-ai-tools.md`  
> **前置基线**：PR #199 `snippet-pack` 声明式引擎、`docs/editor-extensions-architecture.md`  
> **适用范围**：`shared/editor-extensions/`、`shared/actions/`、`server/infra/platform/`、`server/modules/editor-extensions/`、`server/http/editor-extensions/`、`server/modules/runs/mcp-tools/`、`frontend/src/components/code/extensions/snippet-pack/`、`frontend/src/use-query/snippets/`、`frontend/src/features/snippet-studio/`

---

## 1. 背景、仓内基线锚点与设计目标

### 1.1 仓内真实基线锚点（核验事实）

1. **PR #199 已有片段底座**：
   - 跨端契约：`shared/editor-extensions/contributions.ts:73-200`（`pluginSnippetItemSchema`、`pluginSnippetPackContributionSchema`、`validatePluginEditorExtensions`）。
   - 前端引擎：`frontend/src/components/code/extensions/snippet-pack/{provider,preview,documentation}.ts` 与内置 `react-snippets.ts`（当前 14 条内置片段尚未分配稳定 `id`，且 `provider.ts:110` 使用 `model.getWordUntilPosition` 在连字符/符号前缀如 `rfc-arrow` 下存在截断重拼缺陷）。
   - 裁剪版 Monaco 与 Shiki 语法支撑：`frontend/src/components/code/monaco/monaco-runtime.ts:153` 已内置 `snippetController2`，`frontend/src/components/code/shiki-monaco/index.ts:20-66` 已支持 `vue`、`nginx`、`python`、`docker`、`shellscript` 等 44 种按需 TextMate 高亮。
2. **数据根与安全基础设施边界**：
   - 宿主编辑器扩展唯一持久化根为 `$ATELIER_DATA_DIR/editor-extensions/`（由服务端 `options.data` 注入，见 `server/modules/editor-extensions/service.ts:40`），**严禁硬编码 `~/.atelier` 或新建散落顶层 `<appData>/snippets` 目录**。
   - `/plugin-assets/:pluginId/:versionKey/*`（`server/http/plugins/asset-route.ts:3`）明确拒绝 Tier 2 `trusted-host` 插件静态资源访问，因此外部插件语言包文件不可依赖前端直接 fetch `/plugin-assets/`。
   - 通用无跟随读写原语位于 `#server/infra/platform/fs-safe.js`（`openReadOnly`、`readRegularFileNoFollow`、`renameWithRetry`）；原位于 `server/modules/plugins/host-services/shared.ts:66` 的 `atomicWriteNoFollow` 须上提至 `fs-safe.ts` 并补齐**祖先目录逐级非符号链接（Symlink）校验**。
3. **硬性静态门禁约束**：
   - 行数与命名（`scripts/checks/import-boundaries/rules.mts:37-74`）：`server/app.ts <= 280` 行（当前 271 行，**零新增**，路由统一挂载于 `server/http/runtime-routes.ts`）、`server/http/** <= 350` 行、新增业务源码软棘轮 `<= 550` 行（硬红线 `600` 行）、严禁 `*-and-*` 复合文件名、严禁 `export *` 与 `../../` 深层相对导入。
   - 前端请求边界（`scripts/checks/query-boundaries.mts`）：`frontend/src/` 内组件与业务 Hook 零容忍拦截直接 HTTP 调用，必须经 `frontend/src/use-query/snippets/` 封装并声明 `meta: { refreshOnSseReconnect: true }`。
   - 锁定的 Schema 库为 `zod@4.6.7`（`package.json:141`）：统一使用 `z.strictObject(...)`、`z.int()` 与 `z.iso.datetime()`。

### 1.2 核心设计目标

1. **分语言物理拆分 + 单一事实源按需懒加载**：不同语言与业务模块拆分为独立 `snippets/<slug>.json`，由服务端 `SnippetService` 统一索引四源清单；启动仅下发轻量元数据（`Idle`），编辑器打开对应语言文件时才单飞加载合并后的语言片段载荷（`Loaded`），同时 100% 守住外部插件 Tier 1 `sandboxed`（零脚本、安装期静态哈希锁定、零运行期目录盲扫）安全红线。
2. **四源优先级分层与 `id` 级无损覆盖还原**：支持 `Project > User > External Plugin > Builtin` 四层优先级，以稳定 `id` / `overridesId` 精确锚定内置片段覆盖（允许修改前缀、修改正文或单条 `disabled: true` 停用，并支持一键还原默认）。
3. **原生级可视化 Snippet Studio**：直接复用裁剪版 `CodeEditorMonaco` + TextMate 占位符装饰层提供多语言实时高亮、行号栏、快捷插入工具栏、行内诊断波浪线、补全详情实时预览与交互式沙盒试敲，支持含注释/尾逗号的 VS Code `.code-snippets`（JSONC）双向导入导出。
4. **AI 原生可检索、可干跑自纠错、零信任受控写盘**：基于自描述 Schema v2、O(N) 确定性诊断引擎与按需挂载的 5 个 MCP 工具，使 AI Agent 能检索现有片段、免审批干跑校验冲突与 `$` 转义风险、并在 `requireManual: true` 人工审批与 `expectedSha256` 乐观并发保护下安全沉淀代码片段。

---

## 2. 目录拆分、四源分层与两阶段懒加载架构

### 2.1 分语言目录布局与插件静态声明

每个语言或业务模块独立存放在 `snippets/<slug>.json` 中，禁止将无关多语言片段混塞进单一巨型文件：

```text
# 1. 项目级（团队 Git 共享）
<projectRoot>/.atelier/snippets/
├── frontend-api.json            # 团队统一请求封装 (typescript, javascript)
└── nginx.json                   # 项目专属反向代理/限流片段 (nginx)

# 2. 用户全局级（隔离数据根，随桌面升级保留，测试环境零污染）
$ATELIER_DATA_DIR/editor-extensions/snippets/
├── react-overrides.json         # 个人对内置片段的覆盖或禁用条目
└── personal-python.json         # 个人跨项目高频片段 (python)

# 3. 外部插件级（Tier 1 sandboxed / Tier 2 trusted-host）
<plugin-root>/
├── atelier-plugin.json          # 显式声明 path: "./snippets/<slug>.json" 与 languages
└── snippets/
    ├── vue.json                 # Vue 3 Composition API (vue, typescript)
    └── fastapi.json             # FastAPI 异步路由模板 (python)

# 4. 宿主内置只读基线（Builtin）
shared/editor-extensions/builtin-snippets/
├── react.ts                     # React & TypeScript（全量带稳定语义 id）
├── vue.ts                       # Vue 3 Composition API
├── python.ts                    # Python & FastAPI
├── nginx.ts                     # Nginx 常用配置块
└── http-client.ts               # 类型安全 Fetch / SSE 请求模块
```

- **构建期校验（零隐式改写源码）**：`scripts/build-plugins.mts` 默认**只读校验** `atelier-plugin.json` 中每条 `path: "./snippets/<slug>.json"` 对应文件存在、符合 `snippetPackFileSchema` 且无孤儿文件（保证 `npm run check:plugins` 在 CI 纯净无副作用）；仅当插件开发者显式传入 `--sync-snippets` 时才辅助回写清单。
- **插件安装期完整性封口**：`server/modules/plugins/external/package-validator.ts` 在校验外部插件包时，对所有引用 `./snippets/<slug>.json` 的 `snippet-pack` 执行预解析校验（单文件 `<= 256 KB`、通过 `snippetPackFileSchema`），并将其纳入 `computePackageDigest` SHA-256 包摘要。

### 2.2 四源覆盖优先级与稳定 ID 锚定规则

按优先级从高到低合并生效：

| 优先级 | 层级 (`SnippetLayer`) | 存储位置 | 读写权限 | 典型用途 |
| :---: | :--- | :--- | :--- | :--- |
| **1（最高）** | `project` | `<projectRoot>/.atelier/snippets/*.json` | 读写（随 Git 共享） | 团队统一 API 请求封装、项目特定架构骨架 |
| **2** | `user` | `$ATELIER_DATA_DIR/editor-extensions/snippets/*.json` | 读写（本机跨项目） | 个人快捷片段、对内置/插件片段的个性化改写或单条禁用 |
| **3** | `plugin` | 已启用外部插件 `./snippets/*.json` | **只读** | 社区/领域插件分发的专属框架代码片段 |
| **4（基线）** | `builtin` | `shared/editor-extensions/builtin-snippets/*` | **只读基线** | 官方高质量文档化基础片段 |

- **稳定覆盖锚点（解决改前缀脱锚问题）**：
  - 每条内置片段必须声明全局稳定 `id`（如 `react.use-state`、`react.function-component-export`、`http.typed-fetch-json`）；外部插件若省略 `id`，在加载归一化阶段按 `${qualifiedPackId}:${slugify(primaryPrefix)}#${index}` 确定性派生。
  - 当用户或 AI 修改/停用某条 `builtin` 或 `plugin` 只读片段时，绝不改动只读源，而是在 `user` 或 `project` 层写入携带 `overridesId: "<targetCanonicalId>"`（及可选 `disabled: true`）的覆盖条目。
  - 合并引擎先按 `overridesId` / 同 `id` 原地替换或静默剔除被 `disabled: true` 的低优先级片段，再在同一语言内对剩余活跃片段做触发词冲突检测（高优先级层级的同 `prefix` 胜出，低优先级同 `prefix` 标记为 `shadowedBy` 供诊断面板与 AI 查看）。

### 2.3 两阶段按语言懒加载数据流（前后端单一事实源）

```mermaid
sequenceDiagram
  participant Editor as CodeEditorMonaco
  participant Host as MonacoExtensionHost (SnippetCoordinator)
  participant Query as TanStack Query / SnippetCache
  participant Server as SnippetService (Server SSOT)

  Note over Host,Server: 阶段 1：工作区初始化（仅拉取 <4KB 包级元数据索引，状态均为 Idle）
  Host->>Server: GET /api/editor-extensions/snippets/packs?projectId=P1
  Server-->>Host: { packs: [{ packId, layer, languages, count, conflictCount }], activeLanguages: [...] }

  Note over Editor,Server: 阶段 2：首次打开或切换至 .tsx / nginx.conf 模型（按语言单飞懒加载）
  Editor->>Host: onDidCreateModel / onDidChangeModelLanguage ("nginx")
  Host->>Query: ensureLanguageSnippetsLoaded(projectId, "nginx")
  Query->>Server: GET /api/editor-extensions/snippets/resolve?projectId=P1&language=nginx
  Server-->>Query: { language: "nginx", sha256, items: [已合并四层生效片段] }
  Query-->>Host: 编译该语言 Completion + Surround CodeAction（状态 Idle -> Loaded）

  Note over Host,Server: 阶段 3：Studio 保存或 AI snippet_upsert 落盘热更新
  Server-->>Query: SSE editor-extensions.snippets-updated { projectId, layer, packId, languages: ["nginx"] }
  Query->>Query: 仅失效已 Loaded 的交集语言 ("nginx") 并后台重拉；未打开语言保持 Idle
```

---

## 3. AI-Ready 统一 Schema 设计（v2，基于 `zod@4.6.7`）

Schema 按职责拆分为独立文件挂载于 `shared/editor-extensions/`（零 `node:*`、零 React 依赖），100% 向后兼容 PR #199 既有内联形态。

### 3.1 预算与安全常量（Fail-Closed）

| 约束常量 | 阈值 / 规则 | 安全与性能目的 |
| :--- | :--- | :--- |
| `MAX_CONTRIBUTIONS_PER_PLUGIN` | `16` | 防止单插件注册过多扩展 |
| `MAX_SNIPPET_PACK_FILE_BYTES` | `256 * 1024`（256 KB） | 限制单 JSON 文件解析内存峰值 |
| `MAX_PACKS_PER_LAYER` | `32` | 限制 `user` / `project` 目录下的包文件总数 |
| `MAX_SNIPPETS_PER_PACK` | `100` | 单语言包条目数封顶 |
| `MAX_SNIPPET_BODY_CHARS / LINES` | `8192 chars / 200 lines` | 防止巨型模板阻塞 Monaco 与撑爆 AI 上下文 |
| `MAX_SNIPPET_EXAMPLE_CHARS / LINES` | `2048 chars / 64 lines` | 保证 Suggest Details 详情面板紧凑可读 |
| `MAX_SNIPPET_PREFIXES` | `8`（单个 `1..64` 字符，禁空白符） | 限制同片段触发别名数量 |
| `MAX_SNIPPET_NOTES` | `6`（单条 `<= 200` 字符） | 精炼注意事项 |
| `docsUrl` | 仅允许 `http:` / `https:` 且禁控制字符 | 阻止 `javascript:` / `file:` / `command:` 协议注入 |
| `path`（插件外部包引用） | `/^\.\/snippets\/[a-z0-9][a-z0-9._-]{0,63}\.json$/u` | 拒绝 `..`、绝对路径、深层嵌套与特殊字符 |

### 3.2 Snippet 单条与语言包契约（`shared/editor-extensions/snippet-schema.ts`）

> **SSOT 关键改进**：不在持久化 JSON 中存储冗余的 `variables: [{ index, defaultValue, choices, transform }]`（极易在用户或 AI 编辑 `body` 后发生双源撕裂），占位符结构统一由纯函数 `extractSnippetVariables(body)` 实时从 TextMate `body` 解析派生；Schema 仅提供可选的 `variableDescriptions` 字典补充业务语义。

```ts
import { z } from 'zod';

export const SNIPPET_LAYERS = ['project', 'user', 'plugin', 'builtin'] as const;
export type SnippetLayer = (typeof SNIPPET_LAYERS)[number];

export const WRITABLE_SNIPPET_LAYERS = ['project', 'user'] as const;
export type WritableSnippetLayer = (typeof WRITABLE_SNIPPET_LAYERS)[number];

export const snippetSourceMetaSchema = z.strictObject({
  origin: z.enum(['builtin', 'plugin', 'user', 'project', 'ai-generated', 'vscode-import']),
  updatedAt: z.iso.datetime().optional(),
  generatedByRunId: z.string().trim().min(1).max(128).optional(),
});

export const pluginSnippetItemSchema = z.strictObject({
  // 1. 稳定身份、覆盖锚点与触发词
  id: z.string().regex(SAFE_SNIPPET_ID_REGEX).optional(), // user/project 落盘时自动补齐稳定 ID
  overridesId: z.string().regex(SAFE_CANONICAL_ID_REGEX).optional(), // 精确锚定被覆盖的内置/插件片段
  disabled: z.boolean().optional(), // 支持在 user/project 层单条禁用内置片段
  prefix: snippetPrefixSchema, // string | string[] (1..8，禁含空格/换行)
  body: snippetBodySchema, // TextMate 语法正文 (string | string[])
  scope: z.array(z.string().trim().min(1).max(32)).min(1).max(16).optional(),

  // 2. 展示与官方文档上下文（渲染在 Monaco Suggest Details，零 isTrusted）
  detail: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(600).optional(),
  category: z.string().trim().min(1).max(48).optional(),
  notes: z.array(z.string().trim().min(1).max(200)).max(MAX_SNIPPET_NOTES).optional(),
  docsUrl: safeDocsUrlSchema.optional(),
  previewLanguage: safePreviewLanguageSchema.optional(),
  example: snippetExampleSchema.optional(),

  // 3. AI 检索语义与编辑器高级触发行为（v2 新增）
  whenToUse: z.string().trim().min(1).max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  isFileTemplate: z.boolean().optional(), // 空文件/新建文件头部（<=5 行有效头部）置顶推荐
  supportsSurround: z.boolean().optional(), // 接入选中文本 Surround With 代码动作
  variableDescriptions: z
    .record(z.string().regex(/^[1-9]\d?$/u), z.string().trim().min(1).max(160))
    .optional(),
  source: snippetSourceMetaSchema.optional(),
});

export const snippetPackFileSchema = z.strictObject({
  schemaVersion: z.literal(2).default(2),
  id: z.string().regex(SAFE_ID_REGEX),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).optional(),
  languages: z.array(z.string().trim().min(1).max(32)).min(1).max(16),
  previewLanguage: safePreviewLanguageSchema.optional(),
  docsUrl: safeDocsUrlSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  enabled: z.boolean().default(true),
  snippets: z.array(pluginSnippetItemSchema).max(MAX_SNIPPETS_PER_PACK),
});
```

- **Manifest 向后兼容联合契约（`pluginSnippetPackContributionSchema`）**：
  - **内联形态（PR #199 兼容）**：携带 `snippets: array (1..100)`，禁止同时传 `path`；
  - **分文件懒加载形态（v2 推荐）**：携带 `path: "./snippets/<slug>.json"`（`snippets` 省略），由 `SnippetService` 按需读取对应文件。

### 3.3 O(N) 确定性诊断引擎（`shared/editor-extensions/snippet-diagnostics.ts`）

采用**零正则回溯的线性字符状态机**扫描 TextMate `body` 与跨包索引，前后端与 AI `snippet_validate` 共享同一套纯函数实现：

```ts
export type SnippetDiagnosticCode =
  | 'SCHEMA_BUDGET_EXCEEDED'
  | 'DUPLICATE_SNIPPET_ID'
  | 'INVALID_DOCS_URL'
  | 'PREFIX_CONFLICT'
  | 'UNESCAPED_DOLLAR_RISK'
  | 'INVALID_PLACEHOLDER_SYNTAX'
  | 'UNSAFE_TRANSFORM_REGEX'
  | 'MISSING_SURROUND_VAR'
  | 'EMPTY_EFFECTIVE_SCOPE';

export interface SnippetDiagnostic {
  readonly code: SnippetDiagnosticCode;
  readonly severity: 'error' | 'warning';
  readonly snippetId?: string;
  readonly field?: string;
  readonly line?: number; // 1-based，直接映射 Monaco ModelMarker 波浪线定位
  readonly column?: number; // 1-based UTF-16 列号
  readonly message: string;
  readonly suggestion: string; // 机器与人类均可直接执行的确定性修复建议
  readonly autoFixBody?: string; // 可选一键修复后的 body 文本
}
```

核心检测规则：
1. **标准 TextMate 变量白名单精确比对**：内置 VS Code / Monaco 全部 35 个标准变量白名单（`TM_SELECTED_TEXT`、`TM_FILENAME_BASE`、`CLIPBOARD`、`CURRENT_YEAR`、`UUID`、`BLOCK_COMMENT_START` 等）：
   - 凡出现未转义 `${expr}` 且既非合法数字占位符（`${1:default}`、`${1|a,b|}`、`${1/pat/fmt/flags}`）也非白名单变量（典型如 JS/TS 模板字符串 `` `${response.status}` `` 漏写反斜杠），一律报 **`error` 级 `INVALID_PLACEHOLDER_SYNTAX`**（因 Monaco TextMate 解析器会将其视为空变量静默吞掉导致生成坏代码），并生成 `autoFixBody`（自动转义为 `\${response.status}`）。
   - 凡在任意语言中出现裸 `$ident`（如 Nginx `$host` / `$remote_addr`、Shell `$PATH`、PHP `$this`、PowerShell `$env`）不属于 `$0..$32` 与白名单内置变量，报 **`warning` 级 `UNESCAPED_DOLLAR_RISK`**，提示替换建议 `\$host` 并附带一键转义结果。
2. **防渲染进程 ReDoS 的 `UNSAFE_TRANSFORM_REGEX`（`error`）**：当片段使用 `${1/pattern/format/flags}` 时，因 Monaco `SnippetParser` 会在渲染主线程实例化 `RegExp`，诊断器先校验 flags 仅限 `g|i|m|u`，再以线性语法扫描拒绝含嵌套重复量词（如 `(a+)+`、`(.*)*`）或语法非法的 `pattern`。
3. **跨四层 `PREFIX_CONFLICT`（`warning`）**：在同一目标 `language` 下汇总 `project / user / plugin / builtin` 活跃片段，若非显式 `overridesId` 关系却撞了相同触发前缀，标出冲突对端包名及实际胜出层级。
4. **`MISSING_SURROUND_VAR`（`error`）与 `EMPTY_EFFECTIVE_SCOPE`（`error`）**：`supportsSurround: true` 但正文不含 `$TM_SELECTED_TEXT` / `${TM_SELECTED_TEXT:...}` 时报错；单条 `scope` 与所属包 `languages` 交集为空导致永远无法触发时报错。

### 3.4 Monaco 补全与选区包裹运行时增强（Wave 1 同步修复）

在 `frontend/src/components/code/extensions/snippet-pack/provider.ts` 中落地三项实质运行升级：
1. **精确符号前缀替换范围（修复 PR #199 连字符/符号前缀截断 Bug）**：不再盲信 `model.getWordUntilPosition(position)`，改为在当前行光标前扫描连续前缀安全字符集 `[a-zA-Z0-9_@./!-]+`，优先匹配最长候选前缀后缀计算 `range`，确保 `rfc-arrow`、`@api.get`、`/proxy` 等前缀替换干净无残余。
2. **`isFileTemplate` 上下文感知降噪**：当 `snippet.isFileTemplate === true` 时，仅在当前文档有效代码行数 `<= 5`（空文件或仅含顶部维护头注释）时以 `sortText: '0_snip_tpl_...'` 置顶展示；在非空文件中部输入时降权折叠或仅在完全前缀命中时展示，避免污染常规行内补全。
3. **`supportsSurround` 真实选区包裹（`CodeActionProvider` + 命令联动）**：针对当前语言所有 `supportsSurround === true` 的片段，自动注册轻量 `CodeActionProvider`（`providedCodeActionKinds: ['refactor.surround']`）；当编辑器存在非空 `selection` 时，在灯泡菜单 / `Surround With Snippet...` 动作中列出可用包裹模板，选中后调用已内置的 `editor.getContribution('snippetController2').insert(insertText)`，使 `$TM_SELECTED_TEXT` 原生吃入当前选区文本并保持多游标与 `Ctrl+Z` 撤销栈完整。

### 3.5 VS Code `.code-snippets`（JSONC）双向转换器（`shared/editor-extensions/snippet-vscode-codec.ts`）

1. **零依赖线性 JSONC 剥离**：状态机在双引号字符串外安全剥离 `//` 单行注释、`/* ... */` 块注释与 `,}` / `,]` 尾随逗号，兼容 99% 真实 VS Code 官方与社区 `.code-snippets` 文件。
2. **`scope` 语义对齐**：自动将 VS Code 逗号分隔字符串 `"javascript,typescript,typescriptreact"` 拆分为规范化 Monaco `languageId[]`（内置 `ts -> typescript`、`tsx -> typescriptreact`、`sh/bash -> shell` 别名归一）；无 `scope` 的全局 `.code-snippets` 在导入 UI 中引导用户指定包级 `languages`。
3. **区分「导入现成 `.code-snippets`」与「从普通源码选区创建片段」的 `$` 处理**：
   - 导入 `.code-snippets` 时**保留既有合法 TextMate 占位符**，仅由诊断引擎标记可疑裸 `$var` 供用户一键确认修复；
   - 从编辑器普通业务代码选区「沉淀为代码片段（Create Snippet from Selection）」时，默认全量将源码中的 `\`、`$`、`}` 安全转义后再交由用户挖空 `$1`、`$2` 占位符。

---

## 4. 服务端持久化、防逃逸安全护栏与 AI MCP 工具集成

### 4.1 服务端 `SnippetService` 安全写盘与并发控制

位于 `server/modules/editor-extensions/snippets/`（按职责拆分为 `types.ts`、`fs-safety.ts`、`service.ts`）：

1. **祖先目录逐级防 Symlink 逃逸（封堵 `atomicWriteNoFollow` 父目录软链盲区）**：
   - 通用原语 `atomicWriteRegularFileNoFollow` 下沉至 `#server/infra/platform/fs-safe.js`；
   - 访问 `<projectRoot>/.atelier/snippets/<slug>.json` 前，`assertSafeProjectSnippetsDir(projectRoot)` 必须先取 `realRoot = await realpath(projectRoot)`，随后**逐级对 `<projectRoot>/.atelier` 与 `<projectRoot>/.atelier/snippets` 执行 `lstat`**（若目录已存在且 `isSymbolicLink()` 立即抛 `403 PATH_SYMLINK_DENIED`；不存在则以 `0o700` 创建后再核验 `isPathInside(realRoot, await realpath(snippetsDir))`）；
   - 读取统一调用 `readRegularFileNoFollow(filePath, { maxBytes: MAX_SNIPPET_PACK_FILE_BYTES })`，拒绝 FIFO、设备文件、软链接与超大文件。
2. **目录级串行写队列 + `expectedSha256` 乐观并发锁（防 Studio 与 AI 互踩覆盖）**：
   - 复用 `QuickCommandsStore` 同款内存 `writeQueues: Map<string, Promise<unknown>>` 串行化同目录并发写入；
   - `getPack` 与 `resolveLanguage` 返回当前包文件的 `sha256`（新文件为 `'absent'`）；Studio 保存与 AI `snippet_upsert` / `snippet_delete` 均携带 `expectedSha256`，落盘前在写锁内复核磁盘最新摘要，不匹配立即返回 `409 SNIPPET_PACK_CONFLICT` 而绝不静默丢弃并发修改。
3. **瞬态 SSE 广播与重连自愈**：
   - 写盘成功后广播点号规范命名的瞬态事件 `editor-extensions.snippets-updated`（载荷：`{ projectId: string | null; layer: 'project' | 'user'; packId: string; languages: readonly string[] }`）；
   - `frontend/src/app/events.ts` 监听该事件刷新受影响语言的查询缓存，并在 SSE 断线重连时经 `refreshOnSseReconnect: true` 全量对齐最新状态。

### 4.2 按需挂载的 5 个正交 AI MCP 工具（`server/modules/runs/mcp-tools/snippet-tools.ts`）

> **Token 卫生改进**：不因为工作区存在 `.atelier/snippets/` 目录就向所有常规编码会话永久注入 5 个工具 Schema（节省每轮 ~2,000 Input Tokens）。仅在满足以下任一条件时按需注册：
> 1. 当前 `run.prompt` 命中 `SNIPPET_INTENT_PATTERN`：`/代码片段|补全模板|片段库|snippet|snippets|live\s+template|\.atelier\/snippets|\.code-snippets/iu`；
> 2. 当前会话历史已调用过 `mcp__atelier__snippet_*` 工具（保障多轮追问如“把刚才生成的片段前缀改成 req”不断联）。

| 工具名 | MCP `annotations` | 模式与审批门控 | 核心职责与输入输出契约 |
| :--- | :--- | :--- | :--- |
| `snippet_list_packs` | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` | 免审批（`allowed('read')`） | 按 `language?`、`layer?`、`query?`、`tag?`、`includeMatchingSnippets?: boolean` 列出四层语言包摘要、条数、剩余配额、冲突计数及命中 `query` 的片段摘要（单次调用完成跨包检索，消除 N+1 轮次）。 |
| `snippet_get_pack` | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` | 免审批（`allowed('read')`） | 按 `packId`（及可选 `layer?`、`snippetId?`、`prefix?`）读取完整定义、文件 `sha256`、派生变量列表与当前诊断报告。 |
| `snippet_validate` | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` | 免审批（`allowed('read')`） | **零副作用干跑校验**：接收拟写入的 `layer`、`packId`、`languages`、`snippets[]`，执行 Schema v2 校验、跨四层前缀冲突比对、O(N) `$` 转义与正则安全扫描，返回 `{ valid, diagnostics, previews }` 供 AI 提交前自纠错。 |
| `snippet_upsert` | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` | **`run.mode === 'edit'` + 强制人工审批** | 向 `project` 或 `user` 层新增/更新 `1..20` 条片段（支持新建 `./snippets/<slug>.json` 或通过 `overridesId` 覆盖内置片段），自动打标 `source: { origin: 'ai-generated', updatedAt, generatedByRunId }`。存在 `error` 级诊断时直接 fail-closed 拒绝进入审批。 |
| `snippet_delete` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`, `openWorldHint: false` | **`run.mode === 'edit'` + 强制人工审批** | 删除 `project` / `user` 层自定义片段（或移除 `overridesId` 覆盖条目以还原内置默认）；尝试删除 `builtin` / `plugin` 只读层直接返回 `403 SNIPPET_LAYER_READONLY`。 |

### 4.3 零信任审批、防 TOCTOU 与脱敏闭环

1. **防自动审批穿透（`requireManual: true`）**：
   - 任何写入受 Git 管控的项目目录（`layer === 'project'`）、覆盖内置基线或执行 `snippet_delete` 的调用，调用 `host.approve(...)` 时**强制设置 `requireManual: true`**（与 `quick-command-tools.ts:268` 对齐，即使 `host.native === true` 或会话开启自动审批也必须弹出人工确认卡片）。
   - 审批卡片展示紧凑可读的结构化 Diff 摘要：目标层级与路径、新增/覆盖的 `prefix` 列表、渲染后展开代码预览及所有 `warning` 级诊断提示。
2. **双重状态与内容基线校验（杜绝 TOCTOU）**：
   - 发起 `host.approve(...)` **前**：读取目标包快照记录 `baseSha256`，并完成 `snippet_validate` 预检（含任何 `error` 级诊断直接拒绝）；
   - `host.approve(...)` **通过后**：立即复核 `host.verifyCurrent()` 与实时 `(host.getCurrentRun?.() ?? run).mode === 'edit'`（且 `!run.retryOf`）；
   - 若 `layer === 'project'`，在 `await host.writeProject(async () => ...)` 写租约内传入 `expectedSha256: baseSha256` 执行原子落盘，若审批等待期间文件已被外部改动则立即抛 `409 SNIPPET_PACK_CONFLICT` 终止。
3. **全链路敏感信息脱敏**：
   - 所有写入诊断回执、审批预览与错误消息统一经 `#server/infra/tools/secret-redaction.js` 的 `redactSecrets(..., 'diagnostic')` 过滤，防止提示词或剪贴板中的 Token/密钥意外混入日志或共享模板。

---

## 5. 内置可视化编辑器（Snippet Studio UI）规范

### 5.1 统一唤起入口与工作台集成

通过 `shared/actions/` 注册跨端工作台动作 `workbench.openSnippetStudio`（可选参数 `{ packId?: string; snippetId?: string; language?: string; layer?: SnippetLayer }`），收敛三条自然入口至同一宿主模块 `frontend/src/features/snippet-studio/`：
1. **IDE 扩展侧栏入口**：Code Explorer IDE `ExtensionsSidebar` 中的 `snippet-pack` 卡片提供「管理代码片段 / Open Snippet Studio」按钮；
2. **工作台快捷入口**：命令面板 / 设置页「编辑器与代码片段」以及编辑器右键菜单「将选中代码沉淀为片段（Create Snippet from Selection）」；
3. **AI 协同深链入口**：AI `snippet_upsert` 工具完成卡片点击一键深链打开对应 `packId + snippetId`。

### 5.2 视觉、无障碍与三栏交互契约（严格对齐 `DESIGN.md`）

- **控件与主题红线**：
  - Surface Mode 为 **Operate（左/中编辑台）+ Read（右栏预览与诊断）**，全量使用 `--ui-*` 语义令牌兼容亮色（Atelier Classic）与暗色（Obsidian Studio）及全套工作台主题，零硬编码十六进制色值；
  - 100% 复用 `frontend/src/components/ui/` 共享组件（`Dialog`、`Select`、`Switch`、`Tabs`、`Button`、`Badge`、`Tooltip`），严禁裸写 `<select>`、`<input type="checkbox|radio|file">` 或缺失 `type="button"` 的按钮（`npm run check:ui` 零容忍）；
  - 配额计数、行号与冲突徽标统一启用 `tabular-nums`；删除与「还原默认」提供 Undo-first 确认反馈；全量界面文案与无障碍 `aria-label` 同步补齐中英双语词条（`npm run check:i18n`）。
- **左栏（四层语言包导航）**：
  - 按 `Project (.atelier/snippets)`、`User`、`Plugin`、`Builtin` 分组展示语言包，标示语言徽章、片段数、包启用开关、当前编辑器加载态徽标（`Idle` / `Loaded`）及冲突/告警计数；
  - 底部提供「+ 新建语言包」与「导入 / 导出 VS Code `.code-snippets`（支持 JSONC）」。
- **中栏（基于 `CodeEditorMonaco` 的可视化片段工作台）**：
  - 元数据表单：多前缀 Tag 输入（实时冲突检测）、简短说明 `detail`、分类 `category`、单条 `scope` 多选、`isFileTemplate` / `supportsSurround` 开关、`whenToUse`（AI 提示语）与 `tags`；只读层条目编辑时顶部提示「保存后将作为 User / Project 层覆盖生效，随时可一键还原默认」；
  - **正文编辑区（`SnippetBodyMonacoEditor`）**：直接复用宿主 `CodeEditorMonaco`（按 `previewLanguage ?? languages[0]` 切换真实 Monarch/Shiki 语法高亮、行号栏、缩进与撤销栈），叠加 `createDecorationsCollection` 高亮 TextMate 占位符（`${1:default}`、`${1|a,b|}`、`$0`、`\$var`），并将 `SnippetDiagnostic` 的 `line/column` 实时投射为 `monaco.editor.setModelMarkers` 行内波浪线与悬浮一键修复；
  - **快捷插入工具栏**（调用 `editor.executeEdits` 原位包裹或插入）：`Tabstop (${1:val})`、`枚举选择 (${1|a,b|})`、`大小写镜像 (${1/(.*)/${1:/capitalize}/})`、`终光标 ($0)`、常用动态变量下拉（`$TM_FILENAME_BASE`、`$TM_SELECTED_TEXT`、`$CLIPBOARD`、`$CURRENT_YEAR`、`$UUID`）以及「选中文本一键转义 `$`」；
  - 官方文档增强区：`description`、`notes` 条目编辑器、`example` 代码块与 `docsUrl` 实时协议校验。
- **右栏（实时效果验证与 JSON 源码检视）**：
  - **Tab 1 · 补全详情与交互沙盒**：上方使用真实 `buildSnippetDocumentation` + `renderSnippetPreview` 零延迟渲染 `expandSuggestionDocs: true` 展开后的官方文档卡片（支持自定义模拟文件名与模拟 `$TM_SELECTED_TEXT` 选区）；下方提供轻量 **Live Sandbox 试敲区**，可直接键入触发词实测 Tab 占位符跳转与枚举下拉；
  - **Tab 2 · 语言包 JSON 源码**：展示当前包的规范化 v2 JSON（带 `expectedSha256` 状态），支持高级用户直接编辑 JSON 并经 `snippet_validate` 同源校验后双向同步回表单；
  - **Tab 3 · 诊断与跨层覆盖关系**：汇总当前包的全部 `error / warning` 诊断（支持点击跳转问题片段与一键应用 `autoFixBody`）、跨包前缀遮蔽链（`Project -> User -> Plugin -> Builtin`）与外部插件 `atelier-plugin.json` 清单片段拷贝。

---

## 6. 模块拆分边界（SRP & 行数红线）与三波次实施计划

所有新增非测试业务源码严格控制在 **`<= 400` 行**（硬守 `<= 550` 软棘轮与 `server/http/** <= 350` 行），零 `*-and-*` 文件名，零 `shared/` 运行时依赖。

### Wave 1：Schema v2、O(N) 诊断引擎、内置片段 ID 化与 Monaco 引擎升级
- `shared/editor-extensions/snippet-schema.ts`：定义 Schema v2（`pluginSnippetItemSchema`、`snippetPackFileSchema`、向后兼容 `path` 引用契约）。
- `shared/editor-extensions/snippet-variables.ts`：从 TextMate `body` 纯函数派生占位符变量列表 `extractSnippetVariables`。
- `shared/editor-extensions/snippet-diagnostics.ts`：O(N) 线性状态机实现预算、URL、跨层前缀冲突、未转义 `$` / 未知 `${expr}`、ReDoS Transform 正则与 `scope` 诊断及 `autoFixBody` 生成。
- `shared/editor-extensions/snippet-vscode-codec.ts`：零依赖 JSONC 剥离与 VS Code `.code-snippets` 双向转换器 + 普通选区转片段安全转义函数。
- `shared/editor-extensions/builtin-snippets/{react,vue,python,nginx,http-client}.ts`：拆分多语言内置只读基线包并全量赋予稳定语义 `id`。
- `frontend/src/components/code/extensions/snippet-pack/{provider,surround-action}.ts`：修复非词字符前缀替换范围、支持 `isFileTemplate` 空文件置顶及 `supportsSurround` 选区包裹 `CodeActionProvider`。
- **Wave 1 定向验证**：Schema v2 向后兼容单测、O(N) 诊断与一键修复单测、JSONC `.code-snippets` 往返单测、符号前缀与 Surround 行为单测 + `npm run check:architecture && tsc --noEmit`。

### Wave 2：服务端四源 `SnippetService`、安全 HTTP 路由、前端懒加载与 AI MCP 工具
- `server/infra/platform/fs-safe.ts`：上提通用 `atomicWriteRegularFileNoFollow` 原语（同步让 `plugin-host` 复用，消除重复造轮子）。
- `server/modules/editor-extensions/snippets/{types,fs-safety,merge,service}.ts`：祖先目录逐级非 Symlink 校验、四源（`project > user > plugin > builtin`）合并覆盖与 `overridesId` 还原、`withDirWriteLock` + `expectedSha256` 乐观锁落盘、`editor-extensions.snippets-updated` SSE 广播；同步在 `package-validator.ts` 接入外部插件 `./snippets/*.json` 安装期校验与摘要纳入。
- `server/http/editor-extensions/snippet-routes.ts`（`<= 250` 行，经 `runtime-routes.ts` 挂载，零改动 `server/app.ts`）：提供 `GET .../snippets/packs`、`GET .../snippets/resolve`、`GET .../snippets/packs/:layer/:packId`、`POST .../snippets/validate`、`PUT .../snippets/packs/:layer/:packId`、`DELETE .../snippets/items`。
- `frontend/src/api/snippets.ts` + `frontend/src/use-query/snippets/` + `frontend/src/app/editor-extensions/snippet-coordinator.ts`：实现两阶段按语言单飞懒加载（`Idle -> Loaded`）与 SSE 精准失效重拉（100% 通过 `npm run check:query`）。
- `server/modules/runs/mcp-tools/snippet-tools.ts` + `types.ts` + `index.ts`：注册 5 个按需 MCP 工具，落地 `SNIPPET_INTENT_PATTERN` + 会话延续挂载、`requireManual: true` 零信任审批、`expectedSha256` + `verifyCurrent()` + `host.writeProject` 防 TOCTOU 与 `redactSecrets` 脱敏。
- **Wave 2 定向验证**：祖先目录软链逃逸拦截测试、并发 `expectedSha256` `409` 冲突测试、内置覆盖与一键还原测试、按语言懒加载与 SSE 重连刷新测试、MCP 工具非 `edit` 拦截/人工审批/TOCTOU 竞态测试。

### Wave 3：Snippet Studio 可视化工作台、多入口打通与全量门禁验收
- `shared/actions/` + `shared/i18n/catalogs/`：注册 `workbench.openSnippetStudio` 动作与完整中英双语类型化词条。
- `frontend/src/features/snippet-studio/`（按职责拆分为 `snippet-studio-dialog.tsx`、`pack-sidebar.tsx`、`snippet-metadata-form.tsx`、`snippet-body-editor.tsx`、`snippet-preview-pane.tsx`、`snippet-json-pane.tsx`、`snippet-diagnostics-pane.tsx`、`vscode-import-dialog.tsx`，单文件均 `<= 350` 行），并打通 Code Explorer IDE `ExtensionsSidebar` 卡片按钮与编辑器右键「选区沉淀为片段」入口。
- **Wave 3 全量收尾门禁**：
  1. `npx oxfmt --check`、`npx oxlint`、`npm run check:headers -- --base main`；
  2. `npm run build:plugins && npm run check`（全量架构、依赖、查询边界、类型安全、双语 i18n、UI 规范、桌面与插件门禁）；
  3. 全量新增与回归单测/集成测试 + `npm run build && npm run check:bundle`；
  4. 隔离 `ATELIER_DATA_DIR` 下真实浏览器亮/暗双主题与中/英双语交互验收。

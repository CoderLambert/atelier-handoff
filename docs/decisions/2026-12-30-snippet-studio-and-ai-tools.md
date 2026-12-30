# ADR: 多语言代码片段四源分层合并、可视化 Snippet Studio 与受控 AI MCP 工具体系

- **日期**：2026-12-30
- **状态**：已评审定稿（可按 Wave 1 → Wave 3 启动实施）
- **关联工程规格**：`docs/snippet-studio-and-ai-tools-design.md`
- **前置 ADR**：
  - `docs/decisions/2026-12-06-unified-native-execution-and-approval.md`
  - `docs/decisions/2026-12-16-workbench-plugin-system.md`
  - `docs/decisions/2026-12-21-editor-extensions-architecture.md`
  - `docs/decisions/2026-12-22-declarative-lsp-dap-registry-and-hover-docs.md`

---

## 1. 问题与范围

### 1.1 用户目标与当前基线事实

PR #199 已落地纯声明式 `snippet-pack` 扩展点（`shared/editor-extensions/contributions.ts`、`frontend/src/components/code/extensions/snippet-pack/` 与 `react-snippets.ts`），支持多前缀别名、官方文档 Markdown 渲染（零 `isTrusted` 防命令注入）、TextMate 展开预览与外部插件 Tier 1 静态内联贡献。

随着多语言片段（React、Vue、Nginx、Python、前端请求模块等）、团队项目级沉淀（`.atelier/snippets/*.json`）、可视化编辑（Snippet Studio）以及 AI Agent 自动化补充需求的引入，原始草案（`atelier_snippet_studio_and_ai_tools_design.md`）在与仓内真实源码核对后暴露出以下可观察缺口与架构边界问题：

1. **数据根隔离事实**：仓库严禁新增散落于 `$ATELIER_DATA_DIR` 之外的用户全局目录或硬编码 `~/.atelier`。所有宿主编辑器扩展状态已统一归口于 `$ATELIER_DATA_DIR/editor-extensions/`（由服务端 `options.data` 注入，目录 `0o700`、文件 `0o600`）。
2. **双事实源与跨轨资源加载限制**：`server/http/plugins/asset-route.ts` 明确拒绝 `trusted-host`（Tier 2）插件走 `/plugin-assets/`，且前端无法直接读取磁盘上的 `<projectRoot>/.atelier/snippets/` 与 `$ATELIER_DATA_DIR`。若按草案在前端 `loader.ts` 做按语言懒加载与三层合并、同时在后端 `snippet-store.ts` 再做一套给 AI MCP 工具使用，会导致双事实源分裂且 AI `snippet_validate` 无法感知外部插件片段的前缀冲突。
3. **现存非词字符前缀替换缺陷与未消费字段**：`frontend/src/components/code/extensions/snippet-pack/provider.ts:110` 直接依赖 `model.getWordUntilPosition(position)` 计算替换范围；当片段前缀含 `-`、`@`、`/`、`!`、`.`（如已内置的 `rfc-arrow`）时会在符号处截断导致重复拼接（如 `rfc-rfc-arrow`）。同时草案新增的 `supportsSurround`、`isFileTemplate` 与冗余持久化的 `variables` 缺少 Monaco 运行时消费链路且存在双源撕裂风险。
4. **零信任审批、TOCTOU 与符号链接逃逸边界**：
   - 在 `host.native === true` 或开启自动审批时，未显式声明 `requireManual: true` 的 `host.approve()` 会被自动放行，存在未经人工确认改写受 Git 跟踪的 `.atelier/snippets/*.json` 风险；
   - `verifyCurrent()` 仅校验当前 Run 未失效，不校验审批等待期间磁盘文件是否被并发修改；
   - 现有 `atomicWriteNoFollow`（位于 `server/modules/plugins/host-services/shared.ts:66`）仅对同目录临时文件加 `O_NOFOLLOW`，若恶意仓库将 `.atelier` 或 `.atelier/snippets` 设为指向仓外的符号链接，仍会发生跨目录覆盖。
5. **静态门禁事实**：`scripts/checks/import-boundaries/rules.mts` 硬锁死 `server/app.ts <= 280` 行（当前 271 行）、`server/http/** <= 350` 行、新增业务源码软棘轮 `<= 550` 行（零豁免 `600` 行）、严禁 `*-and-*` 复合文件名；`scripts/checks/query-boundaries.mts` 对 `frontend/src/` 内组件/Hook 直接请求 HTTP API 实行零容忍拦截。

---

## 2. 查阅来源与代表性实现对比

1. **本项目锁定依赖源码核实**：
   - `monaco-editor@0.58.0`（`frontend/src/components/code/monaco/monaco-runtime.ts:153`）：核实裁剪运行时已内置 `editor/contrib/snippet/browser/snippetController2`、`codeActionContributions` 与 `suggestController`；`frontend/src/components/code/shiki-monaco/index.ts:20-66` 已按需懒加载 `vue`、`nginx`、`python`、`docker`、`shellscript` 等 44 种 Shiki TextMate 语法。
   - `zod@4.6.7`（`package.json:141`）：核实 `z.strictObject(...)`、`z.int()` 与 `z.iso.datetime()`（替代 Zod 3 已弃用的 `z.string().datetime()`）。
2. **开源代表实现 A — `microsoft/vscode`**：
   - 考察位置：`src/vs/workbench/contrib/snippets/browser/snippetsService.ts`、`snippetsFile.ts`、`insertSnippet.ts` 与 `src/vs/editor/contrib/snippet/browser/snippetParser.ts`。
   - **可借鉴做法**：
     - 语言包采用两阶段生命周期（启动仅登记包元数据与目标语言映射，首次触发该语言补全或打开片段面板时按语言懒解析）；
     - `.code-snippets` 采用容错 JSONC 解析，`scope` 支持逗号分隔多语言过滤；
     - `isFileTemplate` 仅在空文件或极短头部上下文优先推荐；包裹选区（Surround With）通过检测含 `$TM_SELECTED_TEXT` 的片段并结合 `SnippetController2.insert()` 独立于普通输入补全触发，避免打字先清空选区。
   - **差异与取舍**：VS Code 无内置 AI MCP 写盘闭环与多层 `id` 级无损覆盖还原（VS Code 仅支持整条隐藏而不支持同 ID 派生覆盖并一键 Diff 还原），Atelier 需补充确定性 `canonicalId` 与 `overridesId` 锚点。
3. **开源代表实现 B — `zed-industries/zed`**：
   - 考察位置：`crates/snippets_ui/`、`crates/snippet_provider/src/lib.rs`。
   - **可借鉴做法**：按语言文件独立落盘（`<lang>.json`），文件监听器感知变更后仅失效受影响语言的内存索引；对无效占位符语法做局部隔离，单条损坏不拖垮整包加载。
   - **差异与取舍**：Zed 无外部沙箱插件贡献层与 Agent 审批写盘链路，Atelier 需将服务端 `SnippetService` 作为跨越「内置 + 外部插件 + 用户全局 + 项目 `.atelier/snippets/`」四源合并的单一事实源。

---

## 3. 候选方案对比

### 3.1 四源合并与按语言懒加载归属

| 候选方案 | 一致性与插件兼容性 | 性能与 AI 校验能力 | 结论 |
| :--- | :--- | :--- | :--- |
| **方案 A：前端 `loader.ts` 拉取各层 JSON 并在浏览器合并，后端 `snippet-store.ts` 另写一套供 AI 使用** | `/plugin-assets/` 拒绝 Tier 2 `trusted-host` 插件；前后端双实现极易漂移 | AI `snippet_validate` 无法获知前端内存中的外部插件片段，跨层前缀冲突漏检 | **排除** |
| **方案 B：服务端 `SnippetService` 统一作为四源合并 SSOT + 前端「元数据索引预载 + 按语言单飞懒拉取」** | 兼容内置、Tier 1/Tier 2 插件（安装期哈希校验）、`$ATELIER_DATA_DIR` 用户层与项目 `.atelier/snippets/` | 启动包索引 `< 4 KB`；打开某语言文件首次请求单语言合并快照并缓存；AI 与 Monaco 100% 共享同一套冲突与诊断结果 | **采纳** |

### 3.2 Snippet Studio 正文编辑器实现形态

| 候选方案 | 交互保真度与维护成本 | 架构合规性（`AGENTS.md`） | 结论 |
| :--- | :--- | :--- | :--- |
| **方案 A：手写 `<textarea>` + 同步滚动 `<pre>` 正则着色层** | 中文输入法（IME）光标易错位、无多光标与原生撤销栈、需重复维护各语言高亮 | 违反“通用 UI 组件库优先，禁止手写粗糙渲染替代成熟编辑器”规则 | **排除** |
| **方案 B：直接复用宿主裁剪版 `CodeEditorMonaco` + TextMate 占位符 `DecorationsCollection` & `ModelMarkers`** | 原生享有 80 Monarch + 44 Shiki 语言高亮、行号栏、缩进、撤销栈与 `executeEdits` 精准插变量 | 零新增三方包体，诊断错误直接映射为行内波浪线 Marker | **采纳** |

### 3.3 TextMate 变量元数据建模

| 候选方案 | 数据一致性 | AI 与 UI 负担 | 结论 |
| :--- | :--- | :--- | :--- |
| **方案 A：JSON 内持久化完整 `variables: [{ index, name, defaultValue, choices, transform }]`** | `body` 修改后极易与 `variables` 数组失步，产生双源冲突 | 增加 JSON 体积与 AI 写入出错率 | **排除** |
| **方案 B：由纯函数 `extractSnippetVariables(body)` 实时从 `body` 派生结构，Schema 仅可选保留 `variableDescriptions`** | `body` 为唯一事实源（SSOT），永不撕裂 | AI 只需写标准 TextMate `body`，UI 自动渲染变量表与枚举预览 | **采纳** |

---

## 4. 五分钟红队预审（Red-Team Pre-Review）

1. **抽象是否过重或伪微内核化？**
   - 否。完全复用 PR #199 已有的 `snippet-pack` 扩展种类、`EditorExtensionService` 数据根以及 `CodeEditorMonaco` 组件，不引入新的插件宿主、不新建 SQLite 表、不新增 npm 依赖。
2. **异常断连、崩溃或并发取消时，锁、句柄与监听的清理归属是否唯一明确？**
   - 明确：服务端文件写操作采用内存 per-dir Promise 队列（无跨进程残留僵死锁文件），临时文件写入失败在 `try / finally` 中 `closeQuietly` + `unlink`；MCP 工具绑定 `toolSignal()`，取消或超时在落盘前由 `verifyCurrent()` 阻断；前端 `MonacoExtensionHost` 切换项目或停用扩展时通过单一 `IDisposable` 释放全部语言 Provider 与 Model 监听；SSE 断线重连通过 `refreshOnSseReconnect: true` 全量自愈。
3. **跨领域工具、降级模式或替代入口是否存在权限/门控绕过？**
   - 已封堵三处潜在绕过：
     - **自动审批绕过**：`snippet_upsert` 与 `snippet_delete` 对 `project` 层及任何覆盖/删除操作强制传 `requireManual: true`，并在 `approve()` 返回后复核 `getCurrentRun().mode === 'edit'` 与磁盘文件 `expectedSha256`；
     - **Symlink 祖先目录穿越**：读写 `<projectRoot>/.atelier/snippets/<slug>.json` 前逐级 `lstat` 校验 `.atelier` 与 `.atelier/snippets` 均非符号链接，且 `realpath` 严格位于 `realpath(projectRoot)` 内部，文件读写均强制 `O_NOFOLLOW`；
     - **恶意正则与 Markdown 注入**：诊断引擎拦截 `${1/regex/...}` 中的非法或嵌套量词灾难性回溯正则（防渲染进程主线程 ReDoS）；补全文档维持 `isTrusted: false` 与安全 `http(s)` URL 编码。
4. **能否直接复用已有依赖或成熟库？**
   - 100% 复用现有 `monaco-editor@0.58.0`（含 `snippetController2`）、`shiki@4.6.0`、`zod@4.6.7`、`@tanstack/react-query`、`shadcn/ui` 与 `#server/infra/platform/fs-safe.js`，**零新增第三方依赖**。

---

## 5. 核心决策结论

1. **四源分层优先级与隔离数据根**：按 `Project (<projectRoot>/.atelier/snippets/*.json) > User ($ATELIER_DATA_DIR/editor-extensions/snippets/*.json) > External Plugin (./snippets/*.json) > Builtin` 合并生效；内置片段全量补齐稳定语义 `id`，覆盖采用显式 `id` / `overridesId` 锚定（支持改前缀与单条 `disabled: true` 禁用及一键还原）。
2. **两阶段按语言懒加载**：启动仅同步轻量包清单摘要（`Idle`）；Monaco 首次打开目标语言 Model 时单飞请求服务端合并后的单语言片段载荷（`Loaded`），并通过点号命名瞬态 SSE `editor-extensions.snippets-updated` 按受影响语言精准热刷新。
3. **确定性线性诊断引擎**：在 `shared/editor-extensions/snippet-diagnostics.ts` 用 O(N) 字符状态机统一检测预算超限、跨层前缀冲突、未闭合/未知 `${expr}` 占位符（Error）、多语言未转义裸 `$var`（Warning）、不安全 Transform 正则（Error）与无效 `scope`。
4. **按需挂载的 5 个正交 MCP 工具**：仅在提示词命中片段意图或同会话已激活片段工具时挂载 `snippet_list_packs`（含跨包片段摘要检索防 N+1）、`snippet_get_pack`、`snippet_validate`、`snippet_upsert`、`snippet_delete`；写操作强制 `edit` 模式 + `requireManual: true` + `expectedSha256` 乐观并发校验 + `host.writeProject` 租约保护 + `redactSecrets` 脱敏。
5. **全门禁对齐的宿主 Snippet Studio**：前端查询全量收敛至 `frontend/src/use-query/snippets/`，正文编辑器复用 `CodeEditorMonaco`，通过统一工作台动作 `workbench.openSnippetStudio` 打通 IDE `ExtensionsSidebar`、设置页与 AI 工具回执深链。

---

## 6. 验证计划与回退条件

- **验证标准**：
  1. 单元与安全边界测试：覆盖 Schema v2 向后兼容、JSONC `.code-snippets` 导入导出、O(N) `$` 转义与 ReDoS 正则拦截、祖先目录 symlink 逃逸拒绝、`expectedSha256` 并发写 `409` 拦截、MCP 非 `edit` 模式与 `requireManual` 审批拒绝/TOCTOU 路径、非词字符前缀（`rfc-arrow` / `@req`）替换范围准确性。
  2. 全量门禁：`npm run format:check`、`npm run check`（含 `check:architecture`、`check:query`、`check:type-safety`、`check:i18n`、`check:ui`、`check:plugins`）、`npm run check:headers -- --base main`、`npm run build && npm run check:bundle`。
  3. 隔离双主题与双语验收：使用临时 `ATELIER_DATA_DIR` 与隔离测试项目，在亮/暗双主题及中/英双语下实测按语言懒加载、Studio 可视化编辑、Surround With 选区包裹及 AI 审批落盘热生效。
- **回退路径**：
  - 本方案零 SQLite 表结构变更、零新增第三方依赖；
  - 用户级数据隔离在 `$ATELIER_DATA_DIR/editor-extensions/snippets/`，项目级数据隔离在 `.atelier/snippets/`；极端故障时停用对应片段包或回退特性提交即可无损退回 PR #199 静态内置片段基线。

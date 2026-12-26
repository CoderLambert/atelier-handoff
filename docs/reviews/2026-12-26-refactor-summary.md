# 2026-12-26 架构加固与全仓模块 SRP 重构总结

- **统计范围**：`232a8487..f47589de`（116 个提交，786 个文件变更，`+166,176 / -109,484` 行）
- **基线状态**：`main` @ `f47589de`（已合入 PR #6 ~ #10，全量 `npm run check` 与架构单测通过）

## 一、总体阶段概览

| 阶段                                | Git 范围             | 变更规模                        | 核心目标                                                                               |
| :---------------------------------- | :------------------- | :------------------------------ | :------------------------------------------------------------------------------------- |
| **上半场：安全与运行时架构加固**    | `232a8487..ce762558` | 452 文件（`+99,373 / -72,455`） | Arch W2–W4 + Final Audit：SSRF/归档/脱敏/Worker 隔离/ResourceScope/SSE/日志流/规则沉淀 |
| **下半场：模块 SRP 拆解与机械门禁** | `ce762558..f47589de` | 450 文件（`+76,361 / -46,587`） | W0–W2 + PR #6–#10：`export *` 清零、`>800` 行清零、`-and-` 清零、Vite 分包与门禁闭环   |

## 二、核心收益

### 1. 安全防线收口为共享基础设施与静态拦截

- **SSRF / 出站 HTTP / 重定向统一治理**：建立单源 `shared/security/url-guard.ts`（覆盖 `0.0.0.0/8` 等绕过边界），插件 Worker 统一走 `@atelier/plugin-sdk/worker-http`（`pinnedFetch` / `safeWebhookPost` / `createSafeTransport`），修复 `api-studio`、`notify-hub` Webhook 重定向/SSRF 以及浏览器同源隔离与 `window.open` 回退风险。
- **归档安全与路径防护**：`server/infra/archives/` 迁移至 `tar-stream` 并使用 `O_NOFOLLOW` 原子写盘，消除符号链接覆盖、tar 流竞态与尾部溢出。
- **凭据脱敏与存储加固**：完成 STT、外部错误片段、插件响应与日志脱敏，修复 `api-studio` SQLite 边界问题，并新增 `.claude/rules/security-and-plugins.md`。

### 2. 运行时稳定性、并发隔离与生命周期收口

- **连接与异步流治理**：加固 SSE 断线重连、WebSocket 隔离、实时日志流（`log-streams` + 异步分支验证）、`watcher-settle`、云会话任务模式校验及 `branch-orchestration` 父分支同步锁释放（消除 in-flight 锁竞争）。
- **零泄漏资源回收**：统一 `@atelier/plugin-sdk/worker` 的 `createWorkerHostBridge`（内置超时与 `process.on('disconnect')` 自动清理），服务端定时器与多资源回收收敛至 `ResourceScope`。
- **多轮独立审计清零缺陷**：完成 Wave 1 合并后审计、Wave 3 整体审查、Wave 4A/4B 审查、6 项合并前最终审计项、Wave 1 T1/T3 及 Wave 2 审查修复，提前消灭竞态、重复注册、多行 LSP range 与禁用态 radio 焦点跳过等隐性 Bug。

### 3. 全仓超大文件与 `-and-` 复合职责文件彻底清零

- **Wave 0**：拆解 `shared/` 巨型契约，清理 `export *` 隐式重导出，解耦 Worker 桥接与 DTO 重复定义。
- **Wave 1（PR #6、#7）**：
  - 后端拆分 `branch-orchestration`（8 个能力子域）、`cloud-sessions`、`voice`（`stt/` + `tts/`）、`terminal`（`ws-transport` 归位 `http/terminal`）、`lsp`、`infra/search` 等巨型模块。
  - 前端拆分 `plugins`（`trusted-loader`、`workbench-shell`、`host-sdk`、`plugin-settings`）、`terminal`、`genui` 与核心样式表（保持精确级联顺序）。
- **Wave 2（PR #8）**：拆分最后 3 个 `>800` 行文件（`desktop/browser/controller-core.mts`、`code-editor-monaco.tsx`、`emmet.ts`），并将 `LEGACY_LARGE_FILE_LIMITS` 彻底清零为 `{}`。
- **SRP 专项清理（PR #9）**：拆分 `use-monaco-vim-and-nav.ts` 以及全仓剩余 19 个 `-and-` 复合命名文件（涉及 `shared/desktop/browser`、`desktop/bootstrap`、`shared/i18n/catalogs`、`examples/plugins/api-studio`）和混装多域的 `server/modules/search/helpers.ts`（拆为 `sources.ts`、`gemini-models.ts`、`http-client.ts`）。

**当前行数基线（`main` @ `f47589de`）**：

- `Governed (FILE_LINE_LIMITS / scoped)`：108 个文件
- `Tier 3 (> 1200 行)`：**0 个**
- `Tier 2 (801–1200 行)`：**0 个**
- `Tier 1 (401–800 行, info)`：122 个文件（最大非管控文件为 `server/infra/skills/extensions.ts`，780 行）

### 4. 前端构建告警清零，核心业务 Chunk 体积大幅下降

在 `frontend/vite.config.ts` 中补齐 `vendor-xterm`、`vendor-lexical`、`vendor-echarts`、`vendor-monaco-api`、`vendor-monaco-contrib` 分组后，`npm run build` 实现 **0 告警**：

| Chunk                      | 改造前        | 改造后      | 变化       |
| :------------------------- | :------------ | :---------- | :--------- |
| `code-editor-monaco`       | `1,553.73 kB` | `237.50 kB` | **-84.7%** |
| `terminal`                 | `573.75 kB`   | `100.03 kB` | **-82.6%** |
| `chat`                     | `572.45 kB`   | `362.48 kB` | **-36.7%** |
| `aiden0z-pptx-renderer.es` | `1,348.03 kB` | `728.59 kB` | **-45.9%** |

### 5. 机械门禁与规则文档同步闭环（PR #10）

- **SRP `-and-` 命名硬拦截**：在 `scripts/checks/import-boundaries.mts` 新增 `evaluateSrpFileName`，覆盖核心 `sourceDirs` 与 `examples/plugins/*/src`（0 豁免，排除测试文件），并补齐 `--self-test` 与 `tests/architecture-boundaries.test.ts` 用例。
- **行数 + 分包双预算**：`LEGACY_LARGE_FILE_LIMITS = {}` 锁死禁止新增 `>800` 行非管控文件；`atelier-bundle-guardrails` 扩展至 5 个核心业务 chunk 预算（`index ≤ 480 kB`、`workspace ≤ 300 kB`、`chat ≤ 450 kB`、`terminal ≤ 250 kB`、`code-editor-monaco ≤ 350 kB`）。
- **文档与规范同步**：更新 `.claude/rules/repo-structure.md`、`docs/agent-engineering-standards.md`、`AGENTS.md`，明确“声明式文件免行数不免单一职责”、禁多域混装 `helpers`/`utils`、拆 Hook 后复核 `useEffect` 依赖、改动插件源码须执行 `npm run build:plugins && npm run check:plugins`。

### 6. 研发与合并流水线提效

- 完成并行分支波次（Wave 拆分、父分支同步、实时日志流、独立审查闭环）的大规模实战验证。
- 本地 `gh` CLI 接通新 Fine-grained PAT 认证，实现特性分支验证推送后自动 `gh pr create` + `gh pr merge --merge --delete-branch` 并快进同步 `main`（PR #10 已跑通全自动闭环）。

## 三、今日合入 PR 清单

| PR    | 变更规模                        | 内容                                                                 |
| :---- | :------------------------------ | :------------------------------------------------------------------- |
| `#6`  | 174 文件（`+17,473 / -15,745`） | Wave 1 T1/T2/T4c 模块拆分与结构收口                                  |
| `#7`  | 114 文件（`+15,650 / -12,587`） | Wave 1 T3 集成、评审问题修复与棘轮收紧                               |
| `#8`  | 18 文件（`+3,213 / -2,666`）    | Wave 2 拆分最后 3 个 >800 行大文件并清零历史棘轮                     |
| `#9`  | 76 文件（`+7,899 / -7,476`）    | Vite vendor 分包消告警 + 全仓 20 个 `-and-` 与 `search/helpers` 拆分 |
| `#10` | 5 文件（`+105 / -13`）          | SRP `-and-` 机械门禁上线 + 全仓规则文档同步                          |

## 四、根因沉淀（避免复发）

1. **只盯行数不盯职责**：此前门禁只限制行数，导致拆分时容易产生 `use-monaco-vim-and-nav.ts` 类复合文件 → 已由 `evaluateSrpFileName` 机械阻断。
2. **混淆“免行数”与“免职责”**：声明式词条目录豁免行数后堆入多域 `-and-` 文件 → 已在规则文档与门禁中明确 0 豁免。
3. **重型依赖缺少同步分包预算**：仅监控 `index`/`workspace` 导致懒加载业务 chunk 膨胀 → 已扩展 `atelier-bundle-guardrails` 至 5 个业务 chunk。
4. **文档口径滞后与插件产物漏建**：`LEGACY_LARGE_FILE_LIMITS` 清零后文档未及时同步，插件源码改动后容易遗漏重打包 → 已统一写入 `repo-structure.md`、`agent-engineering-standards.md` 与 `AGENTS.md`。

## 五、当前验证基线

- `npm run check`：通过（后端/共享/桌面 **1045** 模块、前端 **1442** 模块，**0** 循环依赖与边界违规，4 份 `tsc` 通过，7 个插件产物校验通过）
- `npx tsx scripts/checks/import-boundaries.mts --self-test`：通过
- `npx tsx --test tests/architecture-boundaries.test.ts`：**46/46** 通过
- `npm run build`：通过（**0** `>500 kB` 告警）

# Atelier Handoff 会话交接与项目上下文基线

> **文档目的**：当清空历史会话或切换新 Agent 窗口时，只需让新会话先读取本文件与 `AGENTS.md`，即可在 1 轮内完整还原项目规范、系统架构、12 个自定义 Skills、个人协作习惯、已完成里程碑与剩余待办。
> **基线时间**：2026-12-30（`main` 提交 `9b18458`，里程碑 tag `v0.2.0-plugin-ratchet-zero`，含 PR #14–#224）

---

## 1. 新会话一键恢复提示词

开新会话后直接粘贴以下内容即可恢复全部上下文：

```text
请先读取仓库中的 `AGENTS.md` 与 `docs/session-handoff-and-context-baseline.md`，完整对齐项目规范、架构边界、我已沉淀的 12 个自定义 Skills、Git/PR 自动交付习惯以及当前最新基线（PR #224 / `v0.2.0-plugin-ratchet-zero`）。对齐后直接简短确认即可，随后我发本次具体任务。
```

---

## 2. 项目架构全景

仓库：`CoderLambert/atelier-handoff`（Node `>= 24`，`.node-version` 锁定 `26.13.1`；Linux VM 沙箱常用 Node 24）。

| 目录 / 层级          | 职责与核心技术栈                                                                                                                                                | 关键边界                                                                                                                                |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop/`           | Electron Main / Preload / 原生 `WebContentsView`、窗口管理、系统托盘与本机安装更新                                                                              | IPC 统一走 `desktop/host/rpc/trusted-guard.mts`；外部网页按项目隔离受限分区                                                             |
| `server/`            | 运行时 HTTP/SSE 服务、Claude Agent SDK 接入、统一审批服务、SQLite（`better-sqlite3` + Drizzle ORM）、LSP / Formatter / AST-grep 运行时                          | `server/http/` 单文件 `<= 350` 行；SQLite 与不可变交付物唯一写者；多资源生命周期统一用 `ResourceScope`                                  |
| `frontend/`          | React 19 + Vite 8 + Oxc React Compiler（`oxc-transform-react`）、Tailwind CSS 4、shadcn/ui、TanStack Query、Redux（`workspace.panelIntent`）、Monaco 裁剪运行时 | 服务端状态一律走 `frontend/src/use-query/<领域>/`（`check:query` 零容忍）；局部高频态留在消费面板；跨面板意图走 `workspace.panelIntent` |
| `shared/`            | 跨端 Zod Schema（`z.infer` SSOT）、工作台动作元数据（`shared/actions/*.ts`）、快捷键（`shared/shortcuts.ts`）、安全原语（`shared/security/url-guard.ts`）       | **严禁引入 `node:*` 模块**；动作声明文件 `<= 120` 行且不导入 UI/运行时                                                                  |
| `examples/plugins/`  | 7 个官方插件（`agent-guard`、`api-studio`、`code-explorer-ide`、`git-release-pilot`、`notify-hub`、`project-memory`、`task-runner`）+ `todo-kanban`             | 客户端构建由 `npm run build:plugins` 产出，Worker 出站 HTTP/SSRF/归档安全统一复用 `@atelier/plugin-sdk/worker-http` 与 `worker` 原语    |
| `packages/markdown/` | `@atelier/markdown` 内部工作区包                                                                                                                                | 构建与开发前通过 `npm run build:markdown` 产出                                                                                          |
| `scripts/checks/`    | 机械化质量门禁脚本（架构边界、类型安全、UI 规范、i18n、AST 规则、Query 边界、维护头、增量缓存）                                                                 | 遵循零噪声棘轮（Zero-Noise Ratchet）：`*-legacy.json` 只减不增                                                                          |

### 核心工程工具链基线（2026-12-28）

- **格式化**：`oxfmt@0.85.0`（`.oxfmtrc.json`），全仓 `npm run format:check` 约 0.4–1.3s；IDE 运行时默认格式化器为 `formatter.oxfmt`（驻留连接池 `oxfmt --lsp` + 项目配置优先路由）。
- **静态检查**：`oxlint@1.100.0` + `oxlint-tsgolint@7.1.2000`（`.oxlintrc.json`、`.oxlintrc.type-aware.json`）。当前 `npm run check:lint` 在 2,978 个文件、51 条规则下保持 **0 warning / 0 error**。
- **React Compiler**：Vite 8 已开启原生 Oxc React Compiler（`@vitejs/plugin-react@6.4.0` + `oxc-transform-react@0.164.0`，`frontend/vite.config.ts` 中 `react({ compiler: true })`）；`react/exhaustive-deps` 与 `react/preserve-manual-memoization` 均已升为 `"error"`。
- **依赖治理**：核心工具链依赖均采用**精确版本锁定**（无 `^`/`~`），由 `renovate.json` 按耦合组（`vite and react compiler toolchain`、`oxc lint and format toolchain`、`react core and types`、`frontend patch updates`）每周一自动提 PR，major 与高风险运行时走 Dependency Dashboard 审批。

---

## 3. 项目核心规范与质量门禁

详细规则入口见 `AGENTS.md`、`.claude/rules/*.md`、`DESIGN.md`、`docs/agent-engineering-standards.md`。核心铁律摘要：

1. **成熟方案优先**：实现非平凡能力（文件监听、Diff、解析器、LSP、编辑器同步、虚拟列表、调度队列、安全校验等）前先盘点 `package.json` 与主流开源/IDE 成熟方案，禁止手写脆弱 DIY 替代。
2. **严格 TypeScript 与 Schema-first SSOT**：禁止 `any` / `as any` / `@ts-ignore` / `@ts-expect-error` / `@ts-nocheck`；`nonNullAssertions`（`!`）与 `apiLegacy` 已清零锁死；契约由 Zod Schema 单源推导 `z.infer`。
3. **单文件单一职责（SRP）与行数门禁**：禁止 `*-and-*` 复合命名与泛化 `helpers.ts`/`utils.ts`；禁止 `export *` 与 `../..` 深层相对导入；行数三级门禁为 `>550` 软提示 / `>800` 零豁免棘轮 / `>1200` 强上限。
4. **TDD（Red-Green-Refactor）**：任何功能、修复或行为变更先写失败测试并验证失败原因，再写最小实现并重构。
5. **UI 与组件库复用**：面向 PC 中大屏，先读 `DESIGN.md` 与 `.claude/rules/component-ui.md`；优先复用 `frontend/src/components/`、`components/ui/` 与 `sdk.ui.components`；禁止裸原生 `<select>` / `<input type="radio|checkbox|file">`；所有新增文案同步补齐中英文 i18n 词条（`check:i18n`）。
6. **右侧面板 Command-First**：高频按钮先在 `shared/actions/*.ts` 与 `PanelActionMap` 注册，再经 `usePanelActionHandlers` 绑定并由按钮调用 `run(...)`。
7. **分档验证快车道（核心效率约定）**：
   - **小功能 / 局部修复（默认快车道）**：只跑定向检查——`npx oxfmt --write/--check <变更文件>` + `npx oxlint <变更文件>` + 对应域门禁（插件：`check:ui` + `build:plugins` + `check:plugins`；前端：`tsc -p frontend/tsconfig.json` + `check:ui`；后端：`tsc --noEmit`）+ `npm run check:headers -- --base main` + 受影响的单测文件。复用现有样式且无布局变动时，跳过重型独立审查与浏览器截图。
   - **大型功能 / 架构重构 / 安全边界变更 / 明显 UI 改版**：跑全量 `npm run check`、`npm run check:lint:type-aware`、全量测试、独立代码复审子代理以及真实浏览器双主题验收。
8. **安全与插件原语**：插件 Worker 出站 HTTP/SSRF/归档/脱敏一律复用 `.claude/rules/security-and-plugins.md` 规定的共享原语，禁止裸 `fetch` 或未经校验的路径写入。
9. **依赖升级流程**：手动升级带 `npm install -E` 保持精确锁定并按耦合组升级；日常依赖升级优先由 `renovate.json` 自动分组提 PR，经 `.github/workflows/dependency-checks.yml` 绿灯后合并。

---

## 4. 已沉淀的 12 个自定义 Skills 清单

这 12 个自定义 Skills 独立存储在用户的 Skills 库中，删除会话不会丢失；新会话按任务类型按需触发即可：

| Skill 名称                      | 核心职责                                                                                | 典型触发场景                                           |
| ------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `mature-solution-first`         | 调研现有依赖与业界成熟开源方案，避免闭门造车                                            | 任何非平凡新功能、协议/解析器/同步/调度/架构设计前     |
| `atelier-feature-design`        | 实用主义过滤、Plan-First + Optimistic Apply + Undo 优先、三段式错误诊断                 | 新功能规划、PRD/设计稿评审、AI Diff/编辑交互优化       |
| `product-ui-architecture`       | 先定界面模式（Operate/Read/Persuade/Experience）与信息层级，再基于 `DESIGN.md` 复用组件 | 新页面、仪表盘、工作台面板、弹窗/抽屉、复杂 UI 重构    |
| `ui-selection-controls`         | 统一无障碍、双主题安全的表单与选择控件，淘汰原生 select/radio/checkbox/file             | 表单、工具栏、设置面板、筛选栏、表格控件开发或重构     |
| `ui-ux-interaction-audit`       | 信息层级、对比度、键盘无障碍、边缘状态审计 + 无头 Chromium 真实 DOM 截图验收            | UI/UX 走查、视觉打磨、大改版上线前验收                 |
| `module-boundary-architecture`  | SRP 单文件拆分、目录聚合去前缀、严格 barrel 与层间依赖边界                              | 新建模块、拆分超长文件、整理目录与重构边界             |
| `test-driven-development`       | 严格 Red-Green-Refactor 先测后写                                                        | 任何新功能实现或 Bug 修复                              |
| `guardrail-driven-sprint`       | 将静态契约门禁、状态生命周期/失败路径测试、双主题 UI 验收嵌入每个迭代增量               | 多文件 Sprint 推进、客户端/Worker 联调、持续路线图开发 |
| `parallel-branch-orchestration` | 波次拆分、`exclusivePaths` 边界隔离、前置依赖门禁、dry-run 合并矩阵与回滚               | 大型多模块并行分支开发与安全合流                       |
| `independent-code-review`       | 派发隔离只读子代理通读完整修改文件并对照 ADR/需求做独立审计                             | PR/分支合并前复审、修复后回归验证                      |
| `reference-parity-sync`         | 对标官方 Demo 或竞品建立功能/UX 差异矩阵并做对抗式 QA 验收                              | 对标 VS Code / Postman / 成熟竞品补齐产品能力          |
| `api-client-security-audit`     | 审计 HTTP 客户端、OpenAPI/Swagger/Postman 导入、代码生成与响应视图的脱敏与 SSRF 防护    | 开发或加固 `api-studio` 及任何代理型 HTTP 工具         |

---

## 5. 用户协作习惯与交付偏好

- **沟通风格**：中文交流、结论先行、严谨简洁、直击重点，不需要寒暄铺垫或冗长总结；技术讨论优先讲底层原理、生产级案例与明确权衡取舍。
- **学习节奏**：在专题学习或深度机制探讨场景下，按「原理讲解 → 追问检验 → 纠偏与复测 → 生成专题总结（支持 HTML 可视化）」的节奏推进。
- **验证优先**：所有代码改动先在本地 VM 沙箱完成构建、门禁与测试验证，不依赖远端 CI 做首次排错。
- **Git 与 PR 全自动闭环**：本地验证通过后直接批处理 `git commit`、推送到特性分支，并自动执行 `gh pr create` + `gh pr merge --merge` + 快进本地 `main`（除非明确要求保留 PR 待人工审阅）；**严禁在 PR 合并后删除源分支**；禁止直接 push 到 `origin/main`。
- **子代理纪律**：并行调研或独立复审派发只读子代理，明确禁止子代理执行任何 `git` 写操作，由主会话统一掌控提交与合流。
- **避免过度仪式**：小修复走精简快车道，大重构/核心链路才拉满独立复审与全量验证。

---

## 6. 已完成里程碑账本（截至 2026-12-30）

| 阶段 / 主题                                            | PR 范围与关键提交                                          | 核心交付成果                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 路线图 Waves 1–4 与架构/交叉审计治理                   | PR #14–#50 (`cafb2f37`)                                    | 安全与运行时加固、统一 `better-sqlite3`、`HOST_ATELIER_LITERAL_LIMITS` 清零、43 处 `use-query/` 统一、5 个 check `--self-test` 接入 `npm run check`                                                                                                                                                                                                |
| `api-studio` 治理与脚手架对齐                          | PR #51–#54                                                 | 清除 867 处硬编码色值、拆分 12 个超长文件、补齐 Schema-first 门禁、对齐 `create-plugin.mts` esbuild 配置                                                                                                                                                                                                                                           |
| AST-grep 规则库、AI 内联修复与增量 Check               | PR #55–#69 (`1d8aa417`)                                    | 内置 `@ast-grep/cli`、YAML 规则目录、`lsp.ast-grep` 三级降级、`/api/projects/:id/ast-fix` SSE、SQLite Migration `0034`、`AstRulesModal`、增量 `npm run check` 提速 7.5×                                                                                                                                                                            |
| AST 结构化搜索 UX 与验收                               | PR #76–#85 (`bb10e1a`)                                     | Portal `AstLanguagePicker`、容器查询 CSS、替换后静默同步未脏打开 Tab、text/ast 引擎态隔离、键盘导航                                                                                                                                                                                                                                                |
| Advisors 提示词与插件命令双语化                        | PR #86–#87 (`4a29f488`, `e12a5243`)                        | Markdown 一键复制提示词、3 个精选 UI 顾问技能、7 个官方插件双语命令契约                                                                                                                                                                                                                                                                            |
| Cloud Task Launch 根因修复                             | PR #89 (`faf4f858`)                                        | `withAttachedTabView`、`dependsOnTaskIds` 门禁、中文任务模式匹配与 `has_other_text` 兜底                                                                                                                                                                                                                                                           |
| AST-grep 护栏重构 Waves 1–2                            | PR #90–#93 (`06f59b01`)                                    | 拆分内置与 CI AST 规则、桌面打包内置规则目录、用 11 条 AST 规则替换 `architecture.mts` 正则、清零 `!` 断言、引入 `plugin-ratchet.json`                                                                                                                                                                                                             |
| Oxfmt 全仓与运行时编辑器 LSP 迁移                      | PR #94–#96 (`26848b3b`)                                    | 仓库格式化从 Prettier 迁移至 `oxfmt@0.85.0`（提速 55×–67×）；IDE 默认切换 `formatter.oxfmt`（驻留 LSP 池 + 项目配置优先 + 锁步平台绑定）；独立复审收口并落地 ADR                                                                                                                                                                                   |
| Oxlint 工作区扫描与一键发 AI 修复                      | PR #105, #107 (`34f98ee5`)                                 | Problems 面板接入 `oxlint-workspace` 全仓扫描，Monaco Hover / Quick Fix / Problems 一键发 AI 修复，并完成独立复审全部 4 Important + 2 Minor 收口                                                                                                                                                                                                   |
| React Hooks 治理 + React Compiler 启用 + Renovate 分组 | PR #111, #113–#119 (`8ef3811b`)                            | 分 3 批清零全部 86 个 `react-hooks/exhaustive-deps` 警告（附 `docs/exhaustive-deps-plan.md`）；开启 Vite 8 Oxc React Compiler；将 `react/exhaustive-deps` 与 `react/preserve-manual-memoization` 升为 `error`（修复全部 12 处诊断）；精确锁定编译器依赖版本；完成两轮独立回归复审（0 Critical / 0 Important）；补充 `renovate.json` 三组工具链分组 |
| Model Picker、Git 面板与模块化拆分 Waves A–C           | PR #125–#155                                               | Git commit 详情 UI/a11y/nvim 桥接、SQLite v35 commit reviews 持久化（`#154`）、Model Picker 计费/筛选/提示优化、模块化拆分 Waves A–C                                                                                                                                                                                                               |
| HTTP 层解耦与护栏 / AST-grep T07                       | PR #156–#170                                               | `server/http/**` 业务路由移除直接 `store.repos.*` 与 `#server/db/*` 依赖，统一走 `server/modules/<domain>/`；Phase 1–3 护栏、`pre-commit`/`pre-push` hooks、`execAstGrepProcess` 统一                                                                                                                                                              |
| Vim Leader / KeyScope / Shunt 0.66.2                   | PR #166–#168, #171–#176 (`7f9cef7`)                        | Vim Leader / which-key / Activity Rail KeyTips、`KeyScope` 引擎与 Hint 模式、Plugin Shell Runtime 沙箱透传；Shunt 升级至 `0.66.2`                                                                                                                                                                                                                  |
| Todo Kanban v2 与 Tickets Board 重设计                 | PR #178, #179, #181                                        | 宿主级 `WorkspacePluginProjectBar`、iframe 按 `projectId` 隔离防竞态、Todo Kanban CSS `--tk-*` 作用域隔离、关闭时草稿 flush 保护与 SSE 回声过滤                                                                                                                                                                                                    |
| Tooltip 迁移与 UI 债务清零                             | PR #200–#212 (`4f4fcea`)                                   | 统一 Toast / `--z-*` 层级 / `prefers-reduced-motion`；宿主机与 7 个官方插件原生 `title=` 全量迁至 `AppTooltip` / `HostTooltip`（`ui-tooltip-ratchet.json` 归零）；暴露宿主 `Checkbox`/`Textarea` 并消除 48 处原生插件控件；清除插件 172 处硬编码 hex 色值                                                                                          |
| 插件棘轮彻底清零与独立复审收口                         | PR #214–#219 (`5496684`, tag `v0.2.0-plugin-ratchet-zero`) | Waves 1–3 拆分 24 个超大插件文件（`largeFiles: {}`）；PR #217 修复 7 项 Hook 生命周期/竞态与测试断言；PR #218 清零剩余 140 处 `nonNullAssertions` 与 7 处 `doubleAssertions`（`plugin-ratchet.json` 6 桶全部 `{}`）；PR #219 完成 PR #218 独立复审修复（`search-engine-runner.ts` 空 `livePaths` 守卫）                                            |
| Snippet Studio v2 与全仓硬门禁收口                     | PR #213, #221–#224 (`9b18458`)                             | Snippet Studio v2 与按需 AI MCP 工具（`#213`）；`knip` 死代码棘轮接入默认 `npm run check`（`#221`、`#222`）；宿主机 `type-safety-legacy.json` 100% 归零、插件补齐 5 条 React Compiler 规则、统一 `normalizeHostCallResult`、Windows `install.mts` 接入 `ast-rules` 拷贝（`#223`）；`oxlint --type-aware` 扩至全仓 2,831 文件含前端与插件（`#224`） |

---

## 7. 剩余待办与后续路线图

### P1：顺手清理规则（Boy-Scout）与已完成清零项

1. **顺手清理原则（已写入 `.claude/rules/frontend.md`）**：
   - `.oxlintrc.json` 中暂未开启的 `react/refs` 与 `react/set-state-in-effect`，以及 `scripts/checks/knip-ratchet.json` 中的存量死导出/死类型，不再做全仓大扫荡；**之后改动到相关文件时顺手清理**，不新增违规，债务下降后用 `npm run check:knip:update` 收紧基线，清零后再将两条规则升为 `"error"`。
2. **已完成 100% 清零锁死项（保留参考）**：
   - `scripts/checks/plugin-ratchet.json` 全部 6 个桶（PR #218）、`scripts/checks/ui-tooltip-ratchet.json` 双桶（PR #209/#211）、`scripts/checks/type-safety-legacy.json` 全部 3 个桶（PR #223）、全仓 2,831 文件 `oxlint --type-aware`（PR #224）、Windows `install.mts` 内置 `ast-rules` 拷贝接线（PR #223）。

### P2：桌面端深度问题与跨平台发行验收

1. **Cloud Task Launch 真实 Electron 端到端遗留排查**：
   - 离屏 `WebContentsView` 布局与焦点时序问题。
   - `ensureTaskModeActive` 的 AXTree 诊断、`cross-tab` 共享分区草稿串扰、多槽位映射验证。
2. **Wave 5 Windows / macOS 候选构建验收**：按发布节奏推进双平台实机验收。

---

## 8. 高频场景一键提示词模板

### 场景 A：开发新产品功能（端到端完整闭环）

```text
我要在 atelier-handoff 中新增功能：【功能描述与目标用户操作】。
请按以下要求推进：
1. 先走 mature-solution-first 与 atelier-feature-design：盘点 package.json 与成熟开源/主流 IDE 方案，明确架构设计与交互取舍（实用主义优先，拒绝表演式 UI），必要时在 docs/decisions/ 记 ADR。
2. 涉及界面时先走 product-ui-architecture 与 ui-selection-controls，对齐 DESIGN.md、复共享组件库并同步补齐中英文 i18n。
3. 严格按 module-boundary-architecture 保持单文件 SRP，按 test-driven-development 先写失败测试再实现。
4. 本地验证门禁与测试通过后，按独立审查标准自检/复审，自动提交、创建并合并 PR，快进本地 main 后给出简明结果。
```

### 场景 B：小功能 / 局部 Bug 修复（快车道）

```text
请修复/调整：【问题描述或改动点】。
走小功能精简快车道：先用最小复现单测锁定问题，修复后仅跑定向 oxfmt / oxlint / 对应域 check（如 build:plugins + check:plugins）与受影响单测；无需跑全仓重型流程。验证通过后直接 commit、提 PR、合并并更新 main。
```

### 场景 C：UI 信息架构与交互优化

```text
请对【目标页面/面板/插件】做信息架构与 UI 交互优化，重点解决：【当前痛点】。
先用 product-ui-architecture + ui-ux-interaction-audit 梳理信息层级、视觉主次、控件一致性（对照 ui-selection-controls 与 DESIGN.md）与边缘态，给出具体改造方案并直接落地；完成后用无头 Chromium 跑真实 DOM 双主题截图验证，验收通过后提交并合并 PR。
```

### 场景 D：PR / 分支独立代码复审

```text
请使用 independent-code-review 对【分支名 / PR 编号 / commit 范围】做独立复审：派发只读子代理通读完整修改文件，对照 AGENTS.md、相关 ADR 与领域规则核查正确性、安全边界、React/LSP/生命周期隐患与测试覆盖，按 Critical / Important / Minor 分级汇报，不要擅自改代码。
```

### 场景 E：依赖升级

```text
请按耦合组升级以下依赖：【包名或工具链组】，使用 `npm install -E` 保持精确锁定并同步 package-lock.json（确保无无关 optional 依赖噪声）。升级后依次跑 npm ci、check:lint、format:check、build / build:plugins 与测试，全部绿灯后独立开 PR 合并。
```

---

## 9. 跨账号完整迁移与一键还原指南

> 当切换到全新的 Gemini 账号（或重装环境）时，按本节操作即可把 **12 个自定义 Skills + 全部工程/协作/项目长期记忆** 100% 还原到新账号中。

### 9.1 仓库内已同步的 12 个自定义 Skills 路径

全部 12 个自定义 Skills 均已完整落盘在 `.claude/skills/` 下（其中 `test-driven-development` 含附属参考文件 `writing-good-tests.md`）：

1. `.claude/skills/api-client-security-audit/SKILL.md`
2. `.claude/skills/atelier-feature-design/SKILL.md`
3. `.claude/skills/guardrail-driven-sprint/SKILL.md`
4. `.claude/skills/independent-code-review/SKILL.md`
5. `.claude/skills/mature-solution-first/SKILL.md`
6. `.claude/skills/module-boundary-architecture/SKILL.md`
7. `.claude/skills/parallel-branch-orchestration/SKILL.md`
8. `.claude/skills/product-ui-architecture/SKILL.md`
9. `.claude/skills/reference-parity-sync/SKILL.md`
10. `.claude/skills/test-driven-development/`（`SKILL.md` + `writing-good-tests.md`）
11. `.claude/skills/ui-selection-controls/SKILL.md`
12. `.claude/skills/ui-ux-interaction-audit/SKILL.md`

### 9.2 新账号一键还原提示词（直接复制发送）

在新账号里打开会话（先确保能访问本仓库或本地目录），直接发送以下提示词：

```text
我正在将开发工作流迁移到这个新账号，请帮我完整还原 Skills 库与长期记忆：

1. 读取仓库 `AGENTS.md` 与 `docs/session-handoff-and-context-baseline.md`。
2. 逐个读取 `.claude/skills/` 下的以下 12 个自定义 Skill 并保存到我的 Skills 库（保持原名；`test-driven-development` 需连同目录内的 `writing-good-tests.md` 一起保存为多文件 Skill）：
   - api-client-security-audit
   - atelier-feature-design
   - guardrail-driven-sprint
   - independent-code-review
   - mature-solution-first
   - module-boundary-architecture
   - parallel-branch-orchestration
   - product-ui-architecture
   - reference-parity-sync
   - test-driven-development
   - ui-selection-controls
   - ui-ux-interaction-audit
3. 将 `docs/session-handoff-and-context-baseline.md` 中的以下 4 类长期上下文写入我的长期记忆：
   - 工程与代码规范（TypeScript 默认、TDD、SRP、成熟方案优先、小功能精简快车道、共享安全与 UI 原语、React 19 + React Compiler 门禁）
   - Git 与 PR 自动交付习惯（本地 VM 沙箱先验证、批处理 commit、直接 push 特性分支、自动 `gh pr create` + `gh pr merge --merge` 并快进 `main`，合并后保留源分支不删除）
   - 沟通与学习偏好（中文结论先行、严谨简洁、原理+生产案例+权衡；学习场景按「讲解 → 追问 → 纠偏复测 → 生成总结」）
   - `atelier-handoff` 项目基线（架构边界、已完成里程碑 PR #14–#224 / `v0.2.0-plugin-ratchet-zero`、以及 P1 顺手清理规则 / P2 桌面实机验收）
4. 全部保存完毕后，列出已导入的 12 个 Skill 名称与写入的记忆清单供我核对。
```

### 9.3 还原后校验清单

- [ ] 新账号 Skills 列表完整包含上述 12 个自定义 Skill（且 `test-driven-development` 包含 `writing-good-tests.md`）。
- [ ] 新账号长期记忆包含工程规范、Git/PR 自动交付偏好、沟通学习风格与 `atelier-handoff` 项目基线。
- [ ] 本地或 VM 环境中 `gh auth status` 已登录目标 GitHub 账号，且 Node `>= 24` 可用。

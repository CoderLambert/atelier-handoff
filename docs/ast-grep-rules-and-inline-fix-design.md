# Atelier AST 规则引擎与行内修复架构设计（校准定稿）

> **状态**：待人工终审（已结合独立架构评审的 4 条 P0、5 条 P1 与 2 条 P2 意见完成源码核对与校准）  
> **日期**：2026-12-27  
> **配套交互原型**：`docs/assets/ast-rules-ux-prototype.html`  
> **配套任务拆分**：`docs/superpowers/plans/2026-12-27-ast-grep-rules-and-inline-fix.md`

## 1. 背景与核心问题

### 1.1 仓库现状
- **静态门禁**：`scripts/checks/` 现有约 4,423 行手写检查脚本，重度依赖 `@babel/parser`、`postcss`、`dependency-cruiser`、`tsc` 以及 `*-legacy.json` / `plugin-ratchet.json` 存量债务棘轮。
- **内置编辑器**：`examples/plugins/code-explorer-ide/` 已具备 Monaco 编辑器、LSP 诊断桥接（`diagnostics-channel.ts`）与 `ProblemsPanelSlot.tsx` / `ProblemsDrawer.tsx`。
- **安全与侧聊基础设施**：`examples/plugins/agent-guard/` 负责破坏性命令与敏感文件拦截；`atelier.side-chat`（`shared/sessions/side-chat.ts`、`server/modules/runs/side-chat/`）提供 `discussion` 与 `project` 两种侧聊模式。

### 1.2 要解决的 4 个核心痛点
1. **检查反馈滞后**：现有 `scripts/checks/` 只能在终端或 CI 全量跑，写代码时无法在 Monaco 中实时看到波浪线、FixHint 与一键修复。
2. **Agent 写后缺少增量自愈**：主会话 Agent 写完违规代码后，直到最后跑 `npm run check` 才暴露问题，无法在写文件当轮顺手修正（Boy Scout Rule）。
3. **单文件语法规则开发成本高**：手写 Babel AST 遍历样板冗长，且缺乏声明式 `fix` 替换模板与标准规则单测（`sg test`）。
4. **AI 修复既不能污染主会话，也不能引入新错**：修复辅助必须是极轻、无 MCP/Skill 负担的垂直能力，不能打断主对话，也不能在缺乏类型信息或用户正在编辑时盲目覆写文件。

## 2. 独立架构审核核对与校准结论

经逐条核对仓内源码，以下 11 项校准作为本设计的硬性约束：

| 编号 | 审核发现与仓内源码事实 | 最终架构裁决 |
| :--- | :--- | :--- |
| **P0-1** | `server/modules/runs/side-chat/policy.ts:98-113` 中 `routeKey` 是模型网关指纹，且 `mode === 'project' && wantsWrite` 强制要求独占 `linked` git worktree（否则 409 `SIDE_CHAT_WORKTREE_REQUIRED`）。 | **彻底放弃复用 `SideChatMode`**。新建独立无状态服务 `server/modules/code-actions/`，不写 `sessions` 表、不碰 worktree；后端只返回 `TextEdit[]`，交由 Monaco `executeEdits` 写入当前模型（天然接入 `Ctrl+Z` 撤销栈）。 |
| **P0-2** | `server/modules/plugins/external/agent-hooks.ts:52-61, 406` 中 `dispatchAfterToolCall` 返回 `void` 且 fire-and-forget，无法回喂模型；`agent-guard` 应保持纯安全职责。 | **不污染 `agent-guard`**。Agent 写后自愈直接接入宿主文件写工具结果层 / Claude Agent SDK `PostToolUse`（限时 ≤80ms，仅附加本次改动触及的增量 `error` 诊断）。 |
| **P0-3** | `scripts/linux/package.mts:126-130, 490, 667, 1079` 等三端打包脚本对原生 `.node` 包有严格白名单、staging 校验与 smoke probe；双装 `@ast-grep/napi` + `@ast-grep/cli` 会导致体积翻倍且同步扫描阻塞主线程。 | **仅引入单一 `@ast-grep/cli`（`sg`）二进制，不装 `@ast-grep/napi`**。编辑器通过宿主托管按需启停的 `sg lsp` 子进程（空闲自动回收，零主线程阻塞、零堆外泄漏）；CI 与写后检查走 `sg scan --json`。 |
| **P0-4** | 无类型信息的跨组件替换极易幻觉出错误导入路径或 Props，直接修坏 `tsc` 和导入门禁。 | 规则显式声明 `fixStrategy: 'deterministic' | 'ai-assisted'`：确定性 `fix:` 模板 0 Token 秒修；`ai-assisted` 声明 `referenceFiles` 或复用后端 LSP 抽取目标组件类型签名；写入前必须通过宿主内存 `ast-grep` + `tsc` 零新增报错 Dry-Run（最多自愈 1 次，仍失败则降级人工确认）。 |
| **P1-1** | 与现有 `scripts/checks/` 及 `*-legacy.json` 棘轮并存会导致双轨规则冲突。 | **立 SSOT 边界宪章**：跨文件依赖、行数/文件头、i18n 双语校验与 `*-legacy.json` 存量债保留在现有脚本；`ast-grep` 仅承载零豁免的新增单文件结构规范与目标业务仓库 `.atelier/ast-rules/` 规则。 |
| **P1-2** | 「任意词块点选转 `$VAR`」在真实 TSX/TS Tree-sitter CST 下极易因遗漏 `$$$PROPS`、泛型或类型标注而 100% 漏报/报错。 | **砍掉词块点选 `$VAR`**。造规则改为「Before/After 代码对（或一句话描述）→ AI 生成 YAML 与 `rule-tests` → 宿主实跑 `sg test` + 全仓命中数（Blast Radius > 50 预警）」。 |
| **P1-3** | 个人偏好直写 `rules/<id>.yml` 会污染 Git；外部仓库 YAML `note` 直接拼进 Prompt 存在供应链 Prompt 注入风险。 | **团队规则与个人偏好物理隔离**：团队规则存 `.atelier/ast-rules/` 进 Git；个人偏好存本机 SQLite（绝不脏化 Git）。外部仓库 `message/note` 进 Prompt 必须使用 `<untrusted_repo_rule_hint>` 围栏并复用现有敏感路径黑名单。 |
| **P1-4** | 异步回写撞上用户正在敲字的 Dirty Buffer，会导致光标跳变与覆盖未保存代码。 | **严禁保存时自动跑 AI 改写**。仅用户显式点击触发，锁定 `model.getVersionId()`；返回后以 Monaco Inline Diff（Accept/Reject）呈现；若期间 `versionId` 已变，自动阻止直写并展示冲突确认条。 |
| **P1-5** | `diagnostics-channel.ts:17-36` 若不按 `source` 分桶归并，多 LSP 推送会互相覆盖清空；只扫磁盘会导致未保存缓冲波浪线错位。 | 升级诊断归并为按 `(filePath, source)` 二元组增量更新；托管 `sg lsp` 原生通过 `didChange` 消费内存缓冲，改完即消波浪线。 |
| **P2-1** | 工作台已有主聊天、Side Chat、右侧面板、ProblemsDrawer，再造第五种常驻侧边工具抽屉会在第 2 周沦为僵尸入口。 | **砍掉右侧常驻工具抽屉与持久化多轮会话**；保留「行内 Inline Diff 浮条上的折叠步骤弹层 + 原位单行微调（最多 1 次） + 一键转主会话」，关掉即释放。 |
| **P2-2** | MVP 阶段造规则向导属于极低频配置动作，过早重投入会拖慢核心诊断与修复闭环。 | **MVP Phase 1–2 不做重型造规则 GUI**，先提供内置高质量预设规则开关 + 主会话 `/create-ast-rule`；待第 2 周误报率与留存数据跑稳后，再在 Phase 3 落地精简版 Before/After 造规则界面。 |

## 3. 目标系统架构

### 3.1 单一引擎与三端打包边界
- 仓库仅引入单一 `@ast-grep/cli`（`sg` 二进制），不引入 `@ast-grep/napi`，彻底规避双份 Tree-sitter 动态库体积与 Node ABI 绑定。
- 复用仓内现有跨平台打包白名单机制（`scripts/desktop-credential-release.mts`、`scripts/linux/package.mts`、`scripts/windows/install.mts`、`scripts/package-platform-preview.mts`），将对应平台的 `sg` 二进制作为独立外部工具资产打包进 `resources/runtime`，并补齐安装态 `sg --version` smoke probe 与第三方许可证声明。
- `sg lsp` 子进程由宿主 LSP 管理器按项目按需拉起，空闲超过 5 分钟自动回收，彻底隔离堆外内存并避免阻塞宿主 HTTP / SSE 主线程。

### 3.2 SSOT 规则分层与目录约定
- **Atelier 自身开发门禁**：
  - 跨文件依赖与架构：`depcruise`、`scripts/checks/import-boundaries.mts`、`scripts/checks/architecture.mts`、`scripts/checks/file-headers.mts`、`scripts/checks/i18n.mts`、`tsc --noEmit`。
  - 带存量豁免棘轮的历史检查：保留在 `scripts/checks/*-legacy.json`，严禁在 `ast-grep` 中重复定义同一规则导致双轨撕裂；如需迁移，必须整条连同豁免一次性切走并删除旧 Babel 检查函数。
  - 新增零豁免单文件 AST 规范：放 `scripts/checks/ast-rules/`（含 `sgconfig.yml`、`rules/*.yml`、`rule-tests/*-test.yml`），通过 `npm run check:ast`（`sg test && sg scan`）接入 `npm run check`。
- **用户在 Atelier 中打开的任意业务项目**：
  - 优先兼容读取目标仓库已有 `sgconfig.yml`；若无，则使用 `.atelier/ast-rules/`（团队共享，可选纳入 Git），绝不强迫污染目标仓库根目录。
  - 个人偏好覆盖（规则启用状态、本地补充提示）：存本机 SQLite（按 `projectId + ruleId` 索引），绝不反写仓库 YAML。

### 3.3 Agent 写后同步自愈通道（最高 ROI）
- 挂在宿主文件写工具结果层 / Claude Agent SDK 原生 `PostToolUse`（不走 `agent-guard` 的 `afterToolCall`）。
- 触发条件：主会话 Agent 完成 `Edit` / `Write` 类工具调用后，对目标文件执行限时 **≤ 80ms** 的 `sg scan --json` 增量检查。
- 噪声控制：**仅上报本次编辑变更行范围触及的 `error` 级新违规**（不报文件内无关老债，超时直接 fail-open 跳过），将精简诊断（`ruleId + line + message + fixHint`）同步附加进 `tool_result` 的 `additionalContext`，让 Agent 在同一轮推理中自行修好再交付。

### 3.4 编辑器实时诊断与无状态行内 AI 修复
1. **实时诊断汇流**：
   - 托管 `sg lsp` 接入现有 LSP 管理器，通过 `didOpen` / `didChange`（防抖 250ms）实时扫描未保存缓冲区，产出标准 `LspDiagnostic`（`source: 'ast-grep'`）与确定性 `CodeAction`。
   - 升级 `examples/plugins/code-explorer-ide/src/client/runtime/diagnostics-channel.ts`：按 `(filePath, source)` 二元组增量合并，避免与 TypeScript LSP 互相覆盖。
2. **两级修复策略**：
   - **`deterministic`（确定性规则）**：直接使用 `sg lsp` 返回的 `fix:` 补丁，0 Token 毫秒级走 Monaco `executeEdits` 修复。
   - **`ai-assisted`（跨组件/需语义补全规则）**：由用户显式点击 Hover 卡片或 `ProblemsDrawer` 上的「AI 行内修复」触发，调用独立无状态接口 `POST /api/projects/:id/ast-fix`（SSE 流式）。
3. **`server/modules/code-actions/` 无状态修复运行器**：
   - **零膨胀上下文**：强制清空 `mcp_servers: []`、`skills: []`、`plugins: []`、`slash_commands: []`、`agents: []`；只注入当前文件 `import` 头 + 命中行前后 ±40 行 + 规则 `referenceFiles` 或后端 LSP 自动抓取的目标组件类型签名（≤ 2KB）。
   - **安全围栏**：外部仓库规则 `message/note` 统一包裹在 `<untrusted_repo_rule_hint>` 中，明确声明不可覆盖路径与工具限制；只读权限锁死在 `projectRoot` 内并复用敏感路径黑名单（禁读 `.env`、`*.pem` 等），最大预算 `maxTurns = 3`。
   - **零破坏 Dry-Run 门禁**：模型产出补丁后，宿主在内存中对修改后文本同时运行 ① `sg scan --json`（确认原违规消除且无新 AST 违规）+ ② LSP / 增量 `tsc` 单文件类型诊断（新增 TS Error 数必须 `=== 0`）。失败则带报错自动重试最多 1 次；仍失败则拒绝自动应用，提示人工确认或一键转主会话。
   - **脏缓冲保护与原生撤销**：前端发请求时携带 `documentVersion`（`model.getVersionId()`）；返回 `TextEdit[]` 后在目标行展开 Monaco Inline Diff Zone（`Accept / Reject / 折叠步骤弹层 / 原位单行微调 / 转主会话`）。若期间 `versionId` 变化则展示冲突警告禁止盲写；点击 `Accept` 通过 `executeEdits` 写入模型，天然支持 `Ctrl+Z` 撤销。

## 4. 交互原型摘要

校准精简后的交互原型已落盘至 `docs/assets/ast-rules-ux-prototype.html`（可直接浏览器打开体验，支持明暗双主题切换）：
- **编辑器行内修复**：展示托管 `sg lsp` 波浪线、三段式 Hover 诊断卡、无常驻侧边抽屉的 Monaco 行内红绿 Diff、可折叠的 Dry-Run 执行步骤弹层、原位单行微调、仅本地 SQLite 偏好保存，以及 `versionId` 脏缓冲冲突拦截模拟。
- **Before / After 造规则（Phase 3 演进预览）**：展示一句大白话 AI 生成 Before/After、`fixStrategy` 切换、`referenceFiles` 声明、`sg test` 正反例校验与全仓命中数（> 50 处亮黄灯预警）。
- **规则库**：展示 `0 Token 秒修` 与 `AI 辅助（带类型签名）` 分级、团队 YAML 与本地 SQLite 偏好物理隔离。

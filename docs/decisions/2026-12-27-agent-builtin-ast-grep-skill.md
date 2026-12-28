# Agent 会话内置 `ast-grep` 能力与专业 CLI 工具扩展决策

- **日期**：2026-12-27
- **状态**：已确认并实施
- **目标**：以「多、快、好、省」为原则，将 Atelier 随包内置的 `ast-grep` 原生能力零依赖开放给所有 Agent 会话（含代码工作台右侧 Agent / SideChat），保证代码级增删改查精准高效、上下文成本极低，并为未来扩展 `jq`、`rtk` 等专业工具预留统一底座。

## 1. 背景与问题

Atelier 服务端已随包内置 `ast-grep` 原生二进制（`resolveBundledAstGrepBinary()`），并在编辑器 LSP、`PostToolUse` 写后增量巡检和 AST 规则弹窗中落地。但在 Agent 会话里，模型尚无法主动调用内置 `ast-grep` 执行结构化检索、批量重构或验证 `.atelier/ast-rules/*.yml` 规则：

- 直接在 `Bash` 中调用 `ast-grep` 会因目标业务项目未安装依赖而失败，或在 Linux 下与 `/usr/bin/sg` 冲突；
- 新增独立 MCP Server 会常驻占用多个工具 schema 的上下文 Token，且受限于固定参数难以覆盖完整 CLI 能力面；
- 仅靠 `SKILL.md` 软提示词让模型裸敲 CLI，容易在双引号 Shell 中提前展开 `$VAR`/`$$$ARGS`，或误把 `--json` 与 `--update-all` 同时传入导致静默不落盘。

## 2. 方案选型

| 维度                  | 方案 A：独立 MCP Server   | 方案 B：纯 Skill + 裸 CLI       | 方案 C（选定）：`AST_GREP_PATH` + 应用内置 Skill + 零依赖 Node 辅助脚本      |
| --------------------- | ------------------------- | ------------------------------- | ---------------------------------------------------------------------------- |
| 常驻 Token 开销       | 高（常驻 4+ 工具 schema） | 极低（仅 1 行 Skill 摘要）      | 极低（仅 1 行 Skill 摘要，按需加载）                                         |
| 能力覆盖度（多）      | 受限于封装参数            | 完整 CLI 能力                   | 完整 CLI + 针对性封装（含 `raw` 透传）                                       |
| 防呆与准确率（好）    | 强（代码层校验）          | 弱（易触发 Shell 展开与静默坑） | 强（离线预检 + 强制两阶段改写 + `--pattern-file`/`--stdin` 避开 Shell 展开） |
| 跨项目零依赖（快/省） | 需维护 MCP 生命周期       | 复用随包二进制                  | 复用随包二进制与现有 Node 运行时，零安装脚本                                 |

**结论**：采用方案 C。社区成熟多 Agent 项目（如 `oh-my-openagent` #5313）已验证从 `ast-grep-mcp` 转向内置 Skill 的收益；Atelier 借助随包原生二进制进一步省去了跨平台安装器与 Python 依赖。

## 3. 核心架构设计

### 3.1 随包工具环境变量注册表（`server/modules/runs/bundled-tool-env.ts`）

- 抽离独立模块 `resolveBundledToolEnv(baseEnv)`，在 `RunEnvironment` 构造子进程 `env` 时统一注入随包工具路径：
  - `AST_GREP_PATH`：指向 `resolveBundledAstGrepBinary()`；
  - `AST_GREP_HELPER`：指向内置 `ast-grep` Skill 的 `scripts/ast-grep.mjs`。
- **契约约束**：
  - 保留用户已显式设置的环境变量覆盖权；
  - 二进制或脚本缺失时 fail-open 静默跳过，绝不阻塞会话启动；
  - 绝不修改全局 `PATH`，避免劫持系统命令或触发 `/usr/bin/sg` 冲突。

### 3.2 应用级内置 Skill 目录与继承策略

- **目录**：`server/assets/builtin-skills/<slug>/`（随应用分发，开发态与桌面打包态一致）。
- **来源与优先级**：在 `SkillInheritance` 中新增 `source: 'builtin'`，同名覆盖优先级为：`workspace`（项目 `.claude/skills`）> `host`（用户 `~/.claude/skills`）> `builtin`（应用内置）。
- **开关与会话边界**：
  - 默认 `mode: 'auto'`，打开任意项目即可自动启用，不受本机 `~/.claude/skills` 继承总开关或非 native 模式限制；
  - 复用现有 `SkillInheritance` 策略，支持在全局 Skill 设置中单独切为 `manual`/`off`，也支持在单个会话（含代码工作台右侧 Agent / SideChat）中独立覆写或手动 `/ast-grep` 加载；
  - **行内单次 AI Fix（`server/modules/code-actions/ast-fix-runner.ts`）保持轻量隔离**：不挂载任何 Skill 或 Bash，维持无状态单轮 JSON patch + 服务端 `ast-grep` dry-run 门禁。

### 3.3 渐进式 Skill 内容结构

```text
server/assets/builtin-skills/ast-grep/
├── SKILL.md                   # 主入口（<= 120 行，~800 tokens）
├── scripts/
│   └── ast-grep.mjs           # 零依赖 Node 辅助脚本（防呆 + 输出收敛 + 两阶段写入）
└── references/
    ├── pitfalls.md            # 正则误用、不完整语法、TS/TSX 语言坑对照表（按需读）
    └── yaml-rules.md          # 复合规则（inside/has/constraints/fix）与 .atelier/ast-rules 规范（按需读）
```

### 3.4 精准高效的「增 / 删 / 改 / 查」操作模型

所有命令通过 `node "$AST_GREP_HELPER"` 执行，支持 `--pattern-file` / `--rewrite-file` / `--stdin` 避开 Shell 对 `$VAR` / `$$$ARGS` 的提前展开：

| 操作             | 子命令                                                                                         | 精准与防呆保障                                                                             | 成本控制                                             |
| ---------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| **查（Read）**   | `search` / `scan` / `cst`                                                                      | 离线预检拦截正则语法（`\w+`、`.*`、`[a-z]`、`\|`）；0 命中时引导用 `cst` 检查 AST 节点结构 | 默认 `--limit 50` + 单行 160 字符截断 + 命中统计摘要 |
| **改（Update）** | `replace`（默认 dry-run；加 `--apply` 落盘）                                                   | 强制两阶段写入：先 `--json=compact` 预览改动，再 `--update-all` 落盘，规避静默互斥坑       | 预览仅返回文件、行列与改写摘要                       |
| **删（Delete）** | `delete`（等价空字符串改写）                                                                   | 同走两阶段 dry-run → `--apply`；提示改后用 `lsp_diagnostics` 复核                          | 单次批量清除替代数十次 `Edit`                        |
| **增（Create）** | 代码插入用 `replace` 捕获 `$NODE` 包裹/追加；规则沉淀用 `test` 验证 `.atelier/ast-rules/*.yml` | 规则沉淀强制跑 `"$AST_GREP_PATH" test` 验证正反例与 `ts`/`tsx` 双文档                      | 固化为 0-Token 确定性 LSP/写后巡检规则               |
| **透传（Raw）**  | `raw -- <原生参数>`                                                                            | 保留 100% 原生 CLI 逃生口并复用超时熔断                                                    | 无需为长尾参数扩充脚本复杂度                         |

### 3.5 工具职责边界

- **结构匹配 / 批量改写 / 批量删除 / 规则扫描**：`ast-grep`
- **纯文本 / 注释 / 配置项 / 文件名**：`rg` / `Grep`
- **类型推断 / 跨文件定义与引用 / 改后编译复核**：`lsp_diagnostics`、`lsp_definition`、`lsp_references`

## 4. 未来专业工具（`jq` / `rtk` 等）扩展演进规范

本方案在设计时预留了通用底座，未来引入其他专业 CLI 工具时按工具性质分层接入：

1. **按需任务型工具（如 `jq`、`yq`、`sqlite3`、`duckdb`、`fd`）**：
   - 直接复用同一套底座：在 `resolveBundledToolEnv()` 注册 `<TOOL>_PATH` 并在 `server/assets/builtin-skills/<slug>/` 新增目录（`SKILL.md` + 可选 `scripts/`、`references/`），自动获得跨项目可用、默认启用可单独关闭、用户/项目同名覆盖能力。
2. **横切压缩/代理型工具（如 `rtk` — Rust Token Killer）**：
   - 随包二进制解析与 `RTK_PATH` 注入继续复用 `resolveBundledToolEnv()`；
   - 触发层不依赖模型主动调用 Skill，而是挂载到 `Bash` 的 `PreToolUse` Hook 做透明命令改写（并配独立开关），确保 `git`、`tsc`、`npm test` 等高频命令零心智稳定省 Token。
3. **打包体积控制**：
   - 高频轻体量原生单文件二进制（数 MB 级）直接随包分发；体积较大或低频工具后续可在 `bundled-tool-env.ts` 扩展「随包 → 本地缓存按需下载」二级解析，不改变上层环境变量与 Skill 契约。

## 5. 验证标准

- `RunEnvironment` / `bundled-tool-env` 单测覆盖 `AST_GREP_PATH` 与 `AST_GREP_HELPER` 注入、外部覆盖保留、缺失时 fail-open；
- `SkillInheritance` 单测覆盖 `builtin` Skill 默认 `auto`、全局与会话级单独切换 `off`/`manual`、以及 `workspace`/`host` 同名覆盖优先级；
- `ast-grep.mjs` 实测覆盖正则预检拦截、`search` 截断、`replace`/`delete` 两阶段 dry-run 与 `--apply`、`cst`、`scan --inline-rules` 与 `test` 全链路。

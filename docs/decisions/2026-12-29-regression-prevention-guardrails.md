# 工程防线与回归阻断架构决策（Regression Prevention Guardrails）

- **状态**：已全部实施（Phase 1: PR #159、Phase 2: PR #160、Phase 3: 本次提交）
- **日期**：2026-12-29
- **基线提交**：`main` @ `81ab0b01`（PR #134–#156 收官，8 项静态与构建门禁全绿，全仓 0 个业务文件超过 600 行，剩余 19 个 550–596 行软告警）
- **关联复盘**：PR #134/#137/#138（门禁止血与回归修复）、Wave A/B/C（PR #139–#152 并行拆分与加固）、PR #153（基线测试隔离）、PR #156（独立复审 87/100 全部 5 项意见收口）

---

## 一、背景与问题根因

PR #134–#156 共集中清理了 6 类反复出现的工程问题：

1. **首屏重依赖泄漏**：Vite `__vitePreload` 与共享 chunk 隐式耦合，导致 Monaco 编辑器相关产物回流到首屏入口。
2. **核心文件持续膨胀与平铺目录回潮**：迭代时持续往既有“万能容器”塞入新逻辑，形成 15+ 个 600–775 行大文件；拆分时新文件偶发平铺在含子目录的域根目录触发边界报错。
3. **契约演进与测试夹具不同步**：全局默认能力注入（如 `26891bf8` 默认开启内置 `ast-grep` 技能）或 schema 升级后，旧集成测试因写死全量深比对（`skills === []`）或硬编码版本号产生机械漂移；且 `run-frontend-tests.mts` 传短模块名时退化为 480s 全量运行，削弱本地迭代验证意愿。
4. **宿主环境与冷启动开销污染运行态**：
   - `hostEnvironment()` 透传真实 `HOME`，Claude Agent SDK 拉起 login shell 加载宿主 `~/.bashrc`（例如容器/WSL 中含 `cd /working_dir`），劫持相对路径 `Bash` 命令的 `cwd`；
   - Shiki 纯 JS 正则引擎在首行 `tokenizeLine` 时惰性编译 Oniguruma 语法，50ms 稳态熔断在高负载冷启动时中途截断 token。
5. **UI 语义与多语言治理局部漏网**：`scripts/checks/i18n.mts` 已基于 Babel AST 检查 `setToast` 等调用，但漏列 `showToast`，导致 `branch-sidebar.tsx` 5 处硬编码中文 toast 未被拦下。
6. **异步生命周期清理与错误可观测性缺口**：`repo-no-empty-promise-catch.yml` 仅匹配块体 `.catch(() => {})` 而漏掉简洁箭头 `.catch(() => undefined)`；长驻 SSE 重连循环使用不可中断 `setTimeout` 且仅按 `\n\n` 切分；Monaco 挂载 hook 漏收口光标监听 disposable 并重复注册 `onDidChangeModel`。

---

## 二、方案严谨性审核结论（Mature-Solution-First 校准）

在将防线落盘前，对照仓库现有基础设施（`scripts/checks/run-all.mts`、`scripts/checks/import-boundaries/rules.mts`、`scripts/checks/i18n.mts`、`scripts/checks/ast-rules/`、`scripts/run-{backend,frontend}-tests.mts`）逐项做了成熟度与误报风险审核，**拒绝自造重复轮子与高误报正则规则**，修订结果如下：

| 防线 | 初版构想 | 严谨审核结论与修订（避免重复建设与误报） | 可靠性评级 |
| :--- | :--- | :--- | :---: |
| **G1. 首屏产物门禁** | 新建脚本扫描 `dist/client/` | **保留并细化**：构建产物检查必须独立于 `run-all.mts`（静态检查不依赖 `dist/`）。以 Vite `index.html` 的 `<script>`/`<link rel="modulepreload">` 与入口 chunk 为起点递归遍历静态 `import` 图，断言零命中 `monaco` / `shiki` / `xterm` 且入口 gzip `<= 60 kB`（当前 `47.12 kB`）。 | 高（零误报、确定性强） |
| **G2. 行数硬红线与棘轮** | 另写一份 600 行与棘轮检查脚本 | **改为复用现有 `import-boundaries/rules.mts`**：仓库已有 `SOFT_LINE_LIMIT = 550`、`RATCHET_LINE_LIMIT = 800` 与 `FILE_LINE_LIMITS`。直接将业务源码 `RATCHET_LINE_LIMIT` 从 `800` 收紧至 **`600`**（保留 `SCRIPTS_CHECKS_SOFT_LIMIT = 800` 避免误伤检查脚本），并将当前 19 个 550–596 行文件写入现有棘轮结构（只降不升）。 | 高（原生集成 `run-all.mts`） |
| **G3. i18n 扫描补盲** | 新增正则扫描 `showToast` 中文 | **拒绝正则，改为扩展现有 Babel AST 检查器**：`scripts/checks/i18n.mts`（L29–35）已接入 `run-all.mts` 并共享 `SharedSnapshot` AST 缓存；仅需将 `'showToast'` 加入 `presentationCalls`（并核查 `toast` 别名），同时保留既有 `i18n-exceptions.json` 豁免机制。 | 高（AST 级精准，零误报） |
| **G4. 静默吞错拦截** | 新增 oxlint 或手写检查器 | **拒绝另起炉灶，改为补强现有 `ast-grep` 规则**：`scripts/checks/ast-rules/repo-rules/repo-no-empty-promise-catch.yml` 已存在，但仅匹配 `statement_block`（`.catch(() => {})`）。扩展该 YAML 规则同时匹配简洁箭头 `.catch(() => undefined)` / `.catch(() => void 0)` / `.catch(() => null)`，覆盖范围从 `frontend/src` 扩展至 `server/`、`desktop/`，并配齐 `rule-tests/`。初期保持 `warning` 或配合基线清零后升为 `error`，避免一次性阻断存量合法降级点。 | 高（复用内置 `ast-grep`） |
| **G5. 测试环境隔离与过滤** | 修改生产 `hostEnvironment()` 禁掉 login shell | **严禁在生产关闭 login shell**（会破坏 macOS/Linux 用户 nvm/pyenv/cargo 的 `PATH`）。改为双层安全方案：① 生产 `hostEnvironment()` 显式排除 `BASH_ENV`/`ENV`（防止非交互 bash 加载未知脚本）；② `scripts/run-backend-tests.mts` 默认在 POSIX 下为测试进程注入临时隔离 `HOME` 并 unset `BASH_ENV`/`ENV`（提供显式退出开关供极少数宿主测试使用）；③ 修复 `scripts/run-frontend-tests.mts` 支持按目录/子串过滤，避免误跑 480s 全量。 | 高（零生产破坏、彻底隔离测试） |
| **G6. 异步与冷启动公共原语** | 静态禁止一切 `setTimeout` 与 `onDidChange*` | **缩小约束边界防误报**：不要全局禁用 `setTimeout`（合法防抖/测试很多）。改为沉淀 3 个仓库级原语并纳入评审/代码规范：① `shared/utils/async.ts` 提供 `sleepAbortable(ms, signal)` 与兼容 LF/CRLF 的 SSE 帧切分函数；② `ignoreAbortError(scope, error)` 统一记录非 `AbortError` 告警；③ Shiki/WASM 类惰性编译统一分离 `COLD_BUDGET` 与 `STEADY_BUDGET`，Monaco 挂载统一用 `disposables` 数组收口。 | 中高（以原语+复审为主，不制造规则噪音） |

---

## 三、目标防线架构设计

### 3.1 四层纵深拦截模型

1. **编辑 / 提交前静态层（< 15s，`npm run check`）**
   - `import-boundaries/rules.mts`：`RATCHET_LINE_LIMIT = 600`（硬错误）+ 19 文件 550 行只降不升棘轮 + 有子目录域禁止平铺根文件。
   - `scripts/checks/i18n.mts`：`presentationCalls` 纳入 `showToast`，由 Babel AST 统一拦截硬编码文案。
   - `scripts/checks/ast-rules/repo-rules/repo-no-empty-promise-catch.yml`：补齐 `.catch(() => undefined | void 0 | null)` 简洁箭头匹配，扩展至 `server/` 与 `desktop/`。
   - `scripts/checks/ui.mts`、`type-safety.mts`、`file-headers.mts`、`oxlint`、`oxfmt`、`tsc`（根 + 前端）保持全绿零豁免扩张。
2. **单测与夹具层（秒级定向 + 全量 CI）**
   - `scripts/run-backend-tests.mts`：POSIX 默认创建并清理隔离临时 `HOME`，同时 `delete env.BASH_ENV; delete env.ENV`，避免宿主 `~/.bashrc` 污染 `cwd`。
   - `scripts/run-frontend-tests.mts`：当位置参数不是精确文件路径时，按子串/目录前缀过滤 `matchedFiles`（匹配 0 个文件时显式报错退出，绝不静默回退全量 480s）。
   - `tests/fixtures/`：沉淀 `nonBuiltinSkills(skills)` 等语义化过滤辅助，避免新增全局内置技能导致旧测试批量漂移。
3. **构建产物层（`npm run build:frontend` 后置门禁 `check:bundle`）**
   - 新增 `scripts/checks/bundle-budget.mts`：解析 `dist/client/index.html` 提取入口脚本与 `modulepreload` 列表，递归检查入口静态依赖图：
     - 断言零引用 `monaco`、`shiki`、`xterm` 实现 chunk；
     - 断言入口主 bundle gzip 体积 `<= 60 kB`；
     - 挂入 `package.json` 的 `check:bundle` 与发布/PR 验证流程。
4. **并发协作与复审层（工作流防线）**
   - 多 worktree 并行波次在 `git push` 前强制针对最新 `origin/main` 执行全矩阵 `git merge-tree --write-tree` 干跑合并。
   - 同步更新 `guardrail-driven-sprint` 与 `independent-code-review` 技能检查表，把 G1–G6 固化为必查项。

---

## 四、分阶段实施计划与验收标准

### Phase 1（高 ROI 静态与构建硬门禁，优先实施）
1. 收紧 `scripts/checks/import-boundaries/rules.mts`：`RATCHET_LINE_LIMIT` `800 → 600`（拆分 `SCRIPTS_CHECKS_SOFT_LIMIT = 800`），并为当前 19 个 550–596 行文件建立只降不升棘轮，补齐 `self-test.mts`。
2. 扩展 `scripts/checks/i18n.mts`：`presentationCalls` 新增 `'showToast'`，运行 `npm run check:i18n` 排查并清零存量漏网硬编码文案。
3. 新增 `scripts/checks/bundle-budget.mts` 与 `package.json` 脚本 `check:bundle`（附 `--self-test`），验证 `dist/client` 首屏零 Monaco/Shiki/Xterm 泄漏且 gzip `<= 60 kB`。

**验收标准**：`npm run check`、`npm run check:i18n`、`npm run build:frontend && npm run check:bundle` 全部 `EXIT=0`。

### Phase 2（测试隔离、快速过滤与 AST 规则补强）
1. 升级 `scripts/run-backend-tests.mts` 默认 POSIX `HOME` 隔离 + `BASH_ENV`/`ENV` 清理；检查 `server/infra/agent/native-harness.ts` 确保 `hostEnvironment()` 永不透传 `BASH_ENV`/`ENV`。
2. 升级 `scripts/run-frontend-tests.mts` 支持模块名/目录子串过滤并在 0 匹配时 fail-fast。
3. 补强 `scripts/checks/ast-rules/repo-rules/repo-no-empty-promise-catch.yml` 覆盖简洁箭头与 `server/`、`desktop/`，补齐 `rule-tests/` 并运行 `npm run check:ast`。

**验收标准**：`npm run check:ast` 通过；`node --import tsx scripts/run-frontend-tests.mts shiki-monaco` 仅跑匹配文件并在 <3s 内通过；`tests/channel-session-routing.test.ts` 与 `tests/extensions.test.ts` 在含 `cd` 的宿主 `~/.bashrc` 环境下稳定通过。

### Phase 3（公共异步原语沉淀与技能同步）
1. 抽离 `sleepAbortable(ms, signal)`、`parseSseBlocks`、`ignoreAbortError` 公共原语并迁移 `desktop/channels/client/server-events-stream.mts` 与 `frontend/src/components/code/monaco-lsp/lifecycle.ts`。
2. 同步 `guardrail-driven-sprint` 与 `independent-code-review` 技能检查项。

---

## 五、非目标与风险控制

- **不改变生产 Shell 语义**：保留 `native-v1` 的用户登录 shell 能力，不因测试容器 `~/.bashrc` 问题牺牲真实用户环境下的工具链 `PATH`。
- **不引入高噪音全局 lint 规则**：不对合法防抖 `setTimeout` 或显式注释说明的降级 `.catch` 制造误报；所有新增门禁必须自带 `--self-test` 或 `rule-tests/`，确保规则自身可回归验证。
- **不阻塞并行外部 PR**：550 行棘轮允许已登记 19 个文件维持现状或下降、仅阻断“继续膨胀”和“新增 >550 行文件”，兼顾治理确定性与日常交付节奏。

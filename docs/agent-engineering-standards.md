# Agent 工程开发与防回归规范（Engineering Standards & Guardrails）

> 本文档沉淀自 `chore/path-aliases-and-dep-guard` 全仓治理（13 个提交，涵盖路径别名、依赖门禁、目录收口、前端分包、样式拆分与 CI 加固），用于指导后续所有 Agent 会话在开发、重构与提交流程中**一次做对**，避免同类架构与构建问题反复出现。

---

## 一、本轮重构全景摘要

| 领域                      | 改造前问题                                                                                                                                                                        | 已落地治理与量化结果                                                                                                                                                                                                    |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **路径别名确定化**        | 全仓存在 873 处 `../../` 深层相对路径，前端混用 `@/features/*`、`@/components/*`                                                                                                  | 前端统一 `@shared/*`、`@features/*`、`@components/*`、`@/*`（Vite 原生 `resolve.tsconfigPaths: true`）；Node/Electron 统一 `#server/*`、`#shared/*`、`#desktop/*`（`package.json` `imports` 并同步至 Linux 发行运行时） |
| **循环依赖与模块封装**    | 全仓存在 42 条循环依赖路径，133 处跨模块直钻内部文件，113 处 `app`/`http` 外壳绕过根出口                                                                                          | 引入 `.dependency-cruiser.cjs`（`npm run check:deps`）+ AST 边界守卫，**42 条环全部清零**；前端跨 feature、后端跨 module、以及 `frontend/src/app` / `server/http` 全部收敛到模块根 `index.ts(x)`                        |
| **目录收口与去过渡层**    | `server/modules/runs/` 根下 45 个文件、`shared/` 根下 39 个文件；残留 6 个过渡 re-export shim                                                                                     | 清理全部 6 个过渡 shim；`server/modules/runs/` 拆出 5 个子域（根降至 21 文件）；`shared/` 拆出 9 个子域（根从 39 降至 **8 文件**）；全部纳入 `ROOT_FILE_ALLOWLIST` 机械门禁                                             |
| **前端分包与懒加载**      | `workspace` 因静态导入 `@features/terminal` 与 `@features/git` 膨胀至 `898 kB` 并触发 `[INEFFECTIVE_DYNAMIC_IMPORT]`；`index` 入口达 `901 kB`；`desktop:build` 残留历史 hash 产物 | 终端改为动态 `import()`，`GitBoard` 改为 `React.lazy`，Vite 配置 5 组 Rolldown vendor 分包，移除 `--no-emptyOutDir`：**`index` 降至 `413.75 kB`（-54%）**，**`workspace` 降至 `241.13 kB`（-73%）**，零懒加载失效警告   |
| **样式表模块化**          | `git.css`（2,106 行）、`schedules.css`（1,205 行）单文件过长难维护                                                                                                                | 拆分为 `styles/*.css` 子表并按原级联顺序 `@import`，编译后 CSS hash **100% 一致**                                                                                                                                       |
| **类型严格度、测试与 CI** | 60+ 处未使用变量/导入、124 文件 Prettier 漂移、6 个前端 Node 测试遇 `.css` 崩溃、CI 导入已删文件 `server/commands.ts`、PR 未验文件头                                              | 全仓 4 份 tsconfig 开启 **`noUnusedLocals: true`**；新增 `scripts/test-css-hook.mts` 修复前端 Node 单测；修复 CI 断链并在 PR CI 接入 `check:headers`                                                                    |

---

## 二、Agent 开发硬性规范（防回归守则）

### 0. 成熟方案优先原则（Mature-Solution-First，禁止闭门造车）

- **动工前先盘点现有依赖与业界标准**：遇到文件监听、最小 Diff、协议客户端、解析器、表单/虚拟列表、编辑器联动等生产级问题时，先查 `package.json` 已有成熟库与主流产品（VS Code / Cursor / Zed / JetBrains）的标准实践，再写代码。
- **拒绝“能跑就行”的脆弱快捷实现**：不得为图省事用裸 API 或单一内部钩子应付生产边缘场景（如裸 `fs.watch` 遇原子写失效、全量文本替换丢失光标与撤销栈、缺少体积阈值与冲突态提示）。
- **能沉淀到宿主共享层就不散落在单个插件**：通用的编辑、渲染、Diff、监听等基础设施统一沉淀在 `server/runtime/` 或 `frontend/src/components/`，让所有功能与插件共同受益。

### 1. 路径别名与模块导入规则

- **必须使用规范别名**，严禁手写两层及以上相对路径（`../../`）：
  - **前端（`frontend/src/**`）**：`@shared/*`、`@features/*`、`@components/*`、`@/*`。禁止再写 `@/features/*` 或 `@/components/*`。
  - **后端 / 桌面 / 脚本（`server/**`、`desktop/**`、`shared/**`）**：`#server/*`、`#shared/*`、`#desktop/*`（ESM 需带 `.js` / `.mjs` 后缀）。
  - 同目录或子目录使用 `./`，同模块单层父目录允许 `../`。
- **严禁模块内自引桶文件**：同一目录或子目录内禁止 `import ... from './'` 或 `'./index'`，必须直连具体实现文件，防止隐式循环依赖。
- **跨模块必须走根出口**：
  - 跨 `frontend/src/features/<name>/`、跨 `server/modules/<name>/`，以及 `frontend/src/app/` → `features/`、`server/http/` → `server/modules/`，**只能导入对方根 `index.ts(x)`**，严禁直钻内部文件。
  - 若需新增对外能力，在目标模块根 `index.ts(x)` 中补充最小必要导出，不要绕过边界或加规则豁免。
- **`shared/` 保持绝对纯净**：禁止反向依赖 `frontend/`、`server/`、`desktop/` 或任何 Node 运行时内建模块（`node:*`）。
- **修改 `package.json` `imports` 时**：必须同步核对 `scripts/linux/package.mts` 中生成的发行版 `runtime/package.json` 映射。

### 2. 零循环依赖与解环原则

- 全仓由 `npm run check:lint`（`.oxlintrc.json` 中的 `import/no-cycle`；`npm run check:deps` 为其薄别名）和 `scripts/checks/import-boundaries.mts` 双重强制执行 **0 循环依赖**与分层边界。
- 遇到循环依赖时，只允许通过结构重构解环，**严禁**放宽规则、添加 ignore 注释或拆成无意义的动态 `import()` 绕过：
  1. 抽离共享类型到独立 `types.ts`；
  2. 将跨端纯契约下沉到 `shared/<domain>/`；
  3. 消除同模块内部对 `./index` 的反向引用。

### 3. 目录组织与禁止平铺膨胀

- 遵循 `scripts/checks/import-boundaries.mts` 中的 `ROOT_FILE_ALLOWLIST` 与 `.claude/rules/repo-structure.md`：
  - **建桶阈值**：某业务域出现 ≥ 2 个不同逻辑类型文件（如 `service` + `ipc`，或组件 + hook/helper），或出现 ≥ 3 个同前缀文件时，**直接新建子目录**，不要先平铺在根目录“以后再拆”。
  - **禁止长期留存过渡 re-export shim**：移动文件时应一次性用 `git mv` 迁移并更新全部调用方（含 `tests/`、`scripts/` 与 `.github/workflows/`），不要留下空壳转发文件。
- **三级行数治理与 SRP 命名机械拦截**：
  - 软告警线：**550 行**（`scripts/checks/*.mts` 为 **800 行**；触发时审视职责边界，禁止按行号机械切分）；零豁免棘轮线：**800 行**（历史大文件配额表已清零移除，新增 >800 行业务文件直接阻断）；硬上限线：`FILE_LINE_LIMITS` 与 **1200 行**。纯声明型文件仅在 `DECLARATIVE_LINE_LIMIT_EXEMPTIONS` 中免除行数上限，**不免除单一职责**。
  - **SRP 复合命名零容忍**：`scripts/checks/import-boundaries.mts` 已对全仓非测试源码（含 `shared/i18n/catalogs/` 与 `examples/plugins/*/src/`）强制拦截 `*-and-*.{ts,tsx,mts,cts}` 复合命名文件，同时禁止将多域逻辑堆入超大 `helpers.ts`/`utils.ts`。拆分 React Hook 后须同步复核 `useEffect` 依赖数组，避免带入冗余依赖。

### 4. 前端代码分割、懒加载与 CSS 治理

- **防止懒加载失效（`[INEFFECTIVE_DYNAMIC_IMPORT]`）**：
  - 凡是在 `frontend/src/app/panels/registry.ts` 中通过 `() => import(...)` 懒加载的功能面板（如 `terminal`、`git`、`side-chat`、`schedules`、`browser`），`frontend/src/app/` 与其他常驻模块**严禁静态值导入**该 feature 的重型入口（`import type` 除外）。
  - 若主外壳只需要在特定时机同步轻量运行时状态（如 `runtimeId` 变更通知），应将其抽离到不依赖重型库的轻量契约/总线模块（如 `@/use-query/terminal/runtime-lifecycle`），由懒加载面板在真正挂载时订阅，禁止在首屏 `useEffect` 中无条件 `import()` 重型面板。
  - 若某个 feature 根 `index.tsx` 同时暴露轻量纯函数（如 `repository-preference`）与重型 UI 主体（如 `GitBoard`），必须在根入口内部用 `React.lazy(() => import('./board'))` 隔离重型主体，防止轻量调用把数百 kB 的业务 UI 与解析库（如 `yaml`、`diff`）拖进 `workspace` 主包。
- **保持主包与懒加载业务分包体积可控**：
  - 第三方重型/稳定库（如 `monaco-editor`、`@xterm/*`、`lexical`、`echarts`、`react`、`lucide-react`）统一通过 `frontend/vite.config.ts` 的 `rolldownOptions.output.codeSplitting.groups` 拆入独立 `vendor-*` 分包，**禁止**引入 >150 kB 的重型三方依赖却不配 vendor 分组导致业务 chunk 膨胀。
  - `atelier-bundle-guardrails` 现已强制锁死 5 个核心业务 chunk 预算（`index ≤ 480 kB`、`workspace ≤ 300 kB`、`chat ≤ 450 kB`、`terminal ≤ 250 kB`、`code-editor-monaco ≤ 350 kB`）；新增重型懒加载面板时须同步登记对应预算并核对 `npm run build` / `npm run desktop:build` 零告警、无 `[INEFFECTIVE_DYNAMIC_IMPORT]`。
  - 修改 `examples/plugins/*/src/` 后必须同步执行 `npm run build:plugins && npm run check:plugins` 重建并校验插件产物。
- **超大 CSS 拆分与测试兼容**：
  - 新增样式优先按功能子域放在 `styles/*.css` 并由功能入口 CSS 按级联顺序 `@import`（保留原有 `@layer components` 包裹）。
  - **拆分已有 CSS 前必须先 `grep` 全仓 `readFileSync`**：若 Playwright 测试直接 `readFileSync` 读取该 CSS 注入 `<style>`（目前 `chat.css` 与 `extensions.css` 存在此类测试），须同步改为打包注入或保持单文件，避免破坏测试样式。
  - 前端纯 Node 单测统一走 `npm run test:frontend`（已挂载 `--import ./scripts/test-css-hook.mts` 拦截 `.css` 导入）。

### 5. 类型严格度、格式、文件头与 CI 同步

- **`noUnusedLocals: true` 已全仓启用**：所有新增/修改代码不得遗留未使用的导入、变量或类型声明。
- **生产代码保持零 `any` 逃逸与 Oxlint 门禁纪律**：延续当前全仓生产代码 0 个 `as any` / `: any` / `@ts-ignore` / `@ts-expect-error` 的纪律；全仓静态质量、React / Hooks / React Compiler、A11y 与 Node/Promise 约束由 Oxlint（`npm run check:lint`，已并入 `npm run check`）强制执行；服务端、共享层与桌面端的类型感知异步 Promise 防线由 `npm run check:lint:type-aware`（`.oxlintrc.type-aware.json`）在 CI 中强制执行，**严禁随意使用 `oxlint-disable` / `eslint-disable` 注释绕过真实缺陷**。编辑代码后建议先跑 `npm run check:lint` 做亚秒级写后自愈。
- **文件维护头必填**：所有新增或修改的源码文件（含 `.ts`/`.tsx`/`.mts`/`.css`）须带规范的 `@file` / `@implementation` / `@updated` JSDoc 文件头；PR CI 会自动运行 `npm run check:headers`。
- **移动/删除文件时必查 CI 与脚本**：任何文件搬迁或删改，必须额外 `grep` 检查 `.github/workflows/`、`package.json`、`scripts/` 中的字面量路径引用（避免类似 `./server/commands.ts` 断链直到 CI 才暴露）。

---

### 6. 并行分支拆分、TDD、UI 实测与独立代码审查闭环

- **严格 TDD（`test-driven-development`）**：行为变更与新功能必须先写失败单测（红灯），再写最小实现（绿灯），最后重构。
- **UI 三层 Skill 与无头 Chrome 双主题验收**：凡涉及 UI 改动，遵循 `DESIGN.md`、`product-ui-architecture`、`ui-selection-controls`、`ui-ux-interaction-audit`，按 [AGENTS.md](../AGENTS.md) 判断视觉影响。布局、主题或交互呈现变化时，在 Chromium 下完成明暗双主题真实 DOM 渲染与截图验证（Console 0 报错）。
- **独立代码审查（`agy-review` / `independent-code-review`）**：按 [AGENTS.md](../AGENTS.md) 确定需要独立审查的变更，推送前对其执行独立只读审查（含公共契约/默认注册表全仓反查与三维度红队对抗挑刺），清零 Critical / Important 问题后再提交推送。
- **并行波次拆分防偏移与先样板后并行**：使用并行分支编排工作台批量拆分与导入任务时，遵循 [并行分支编排任务拆分与防偏移规范](./branch-wave-task-splitting-guide.md)（3 段分支分组命名、正交 `exclusivePaths`、`devStandards` 自动注入与草稿人工启动）；对 `>= 3` 个同类模块重构/拆分任务，先跑 1 个样板验收并修正模板再批量并行。
- **规则机械化下沉**：凡可静态拦截的重复规范优先沉入 `scripts/checks/`、`oxlint` 或 `ast-rules`，并定期精简冗余文字说明。

---

## 三、提交与合并自检

遵循 [AGENTS.md](../AGENTS.md) 的按需验证原则。先核对已有证据，再补缺项。

1. **确定影响范围**。检查实际差异、直接调用方和对应测试。纯说明改动核对格式、链接及规则一致性。钩子、脚本、配置等可执行行为改变时，验证受影响的执行路径。
2. **局部验证**。只对改动文件运行 Oxfmt 和适用的 Oxlint，按需运行对应领域类型检查与单测。仅在影响构建产物或验收明确要求时构建对应目标。避免全仓写格式、无关测试和例行桌面构建。
3. **复用证据**。保留命令、覆盖范围、对应版本或差异、退出码与输出。相关代码、依赖、配置和运行输入一致才复用。缺失、失败、跳过或环境不匹配的项不能计为通过。已有全量结果覆盖的单项无需再跑，静态门禁不能代替行为测试。
4. **提交与推送**。检查待提交范围及 `git diff --cached --check`。子分支只需针对改动范围跑受影响单测，并由 [pre-commit](../.githooks/pre-commit) 与 [pre-push](../.githooks/pre-push) 执行轻量变更文件校验（`oxfmt` / `oxlint` / `check:headers`）；全部波次合并后发起合入 `main` 的 PR 时，由 GitHub CI（`dependency-checks.yml`）统一跑 Linux x64 全量 `npm run check` + `npm test` + 构建，禁止跳过强制检查。
5. **合并前**。核对 PR 的目标、源提交和最新基线。并发合入时用 `git fetch origin main` 和 `git merge-tree --write-tree origin/main HEAD` 检查漂移与冲突，并核对基线增量是否影响本次调用链、共享契约、依赖或配置。无相关变化时复用分支结果，不另建工作树、重装依赖或重跑整批测试。存在交叉影响、实际冲突或证据不足时验证受影响的合并结果，无法界定影响范围时扩大回归。

> 若本地沙盒存在明确的环境限制（如无法启动 Chromium 或沙盒文件系统权限限制），不得放宽生产安全校验；须将全量测试结果与已知沙盒限制做差集比对——任何清单外的新增失败一律视为真实回归并阻断合入。多分支 Wave 全部合入 `main` 后，补跑一次全量后端单测 + `npm run desktop:build` + `npm run check:bundle` 兜底。

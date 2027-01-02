# 并行分支编排任务拆分与防偏移开发规范

> 本文档是本地基于设计文档拆分并行任务、或让 AI 生成「并行分支编排工作台」导入 JSON 的唯一规范入口。目标是在多分支并行开发时锁死架构边界与验收闭环，防止 AI 逐步偏移、越界修改或代码膨胀。

---

## 一、核心防偏移红线（所有并行分支必须遵守）

所有拆分出的子任务必须严格对齐 [AGENTS.md](../AGENTS.md)、[Agent 工程开发与防回归规范](./agent-engineering-standards.md) 与 [UI 设计契约](../DESIGN.md)：

1. **严格 TDD（Red → Green → Refactor）**
   - 先编写失败单测并确认红灯原因正确，再写最小实现至绿灯，最后在绿灯保护下重构。
   - 严禁先写实现后补测试，严禁无测试提交行为变更。
2. **成熟方案优先 & 严守架构边界（反偏移、反膨胀）**
   - 动工前先盘点 `package.json` 已有依赖与宿主共享组件，禁止手写脆弱 DIY 替代。
   - 默认严格 TypeScript：禁止 `any`、`as never`、`@ts-nocheck`、非空断言 `!` 与新增 `as unknown as`。
   - 严格使用路径别名（前端 `@shared/*`、`@features/*`、`@components/*`、`@/*`；后端/桌面 `#server/*`、`#shared/*`、`#desktop/*`），严禁 `../../` 深层相对路径与任何循环依赖。
   - 跨模块只能走根 `index.ts(x)`，`shared/` 保持纯净禁止导入 `node:*`。
   - 遵循 400 行软护栏与 `FILE_LINE_LIMITS` 硬上限；单域 ≥ 2 类逻辑直接建子目录，禁止平铺膨胀和长期保留过渡 shim；目录迁移（Phase A 纯 `git mv`）与逻辑重构（Phase B）分离提交。
   - 严格限定修改在任务卡声明的 `exclusivePaths` 与 `sharedAppendPaths` 内，禁止顺手改边界外文件；所有新增或修改文件必须维护 `@file` / `@implementation` / `@updated` 头部注释。
3. **UI 三层 Skill 与无头 Chrome 双主题实测**
   - 凡涉及 React 组件、表单、弹窗、样式或交互改动：先读 `DESIGN.md`，遵循 `product-ui-architecture`、`ui-selection-controls`、`ui-ux-interaction-audit`。
   - 统一复用 `@components/ui/*` 原语与语义 Token，禁止裸 `<select>`、裸单选/复选框、硬编码 `#hex`/`rgb()`；新增文案同步补齐中英文 i18n。
   - 完成后必须构建并使用无头 Chrome（headless Chromium）进行**明暗双主题真实 DOM 渲染与截图验收**，核对布局比例、无截断溢出且 Console 0 报错。
4. **Stage 0 并行资源复用（防爆盘、省安装耗时）**
   - 优先执行 `~/.local/bin/atelier-wave-bootstrap`（或手动 `df -h` + `git clone --reference-if-able` + 比对 `package-lock.json` SHA-256 软链复用本机已含 `.bin/tsx` 与已编译 `node-pty` 的 `node_modules`），仅在哈希无匹配且可用空间 `>= 3GB` 时才执行 `npm ci`。
   - 复用 `node_modules` 软链时，提交必须显式 `git add <业务路径>`，严禁 `git add .` 把未跟踪软链纳入暂存区。
5. **测试与独立代码审查并行重叠（`agy review` / `independent-code-review`）**
   - 编码并 `npx oxfmt --write` 格式化后，**并行**执行受影响域单测与只读独立代码审查，清零所有 Critical 与 Important 问题并复验通过后再提交。
6. **分层门禁（子分支局部测 + 合入 `main` 走 GitHub CI 全量）**
   - 子分支开发期只跑受影响范围的格式、`npm run check:headers -- --files` 与针对改动范围的单元测试；推送时由 `.githooks/pre-push` 执行秒级变更文件轻校验（`oxfmt --check` + `oxlint` + `check:headers`，严禁 `--no-verify`）。
   - 多波次合并收口并发起合入 `main` 的 PR 时，由 GitHub CI（`.github/workflows/dependency-checks.yml`）统一跑 Linux x64 全量 `npm run check` + `npm test` + 构建。

---

## 二、波次拆分与分支命名分组约定

### 1. 文件域正交原则

- **每个波次控制在 2–5 个并行任务**，同一波次内任意两个无依赖关系的任务，`exclusivePaths` 必须完全零重叠。
- 共享契约变更（`shared/**`、核心接口）优先前置或通过 `dependsOnTaskIds` 显式串行。
- 追加型注册表（路由注册、桶文件、i18n 词典、文档索引）统一放入 `sharedAppendPaths`，避免孤立验收误报越界。

### 2. 分支命名分组规范（工作台自动识别）

统一采用 **3 段分组命名**：

```text
<type>/<group>/<taskCode>-<slug>
```

| 示例                                           | 自动识别分组       | 任务编号 | 适用场景            |
| :--------------------------------------------- | :----------------- | :------- | :------------------ |
| `fix/arch-w1/t01-terminal-query-api`           | `fix/arch-w1`      | `T01`    | 第 1 波次架构止血   |
| `feat/arch-w2/t05-plugin-capability-policy`    | `feat/arch-w2`     | `T05`    | 第 2 波次新能力建设 |
| `refactor/arch-w3/t10-app-feature-composition` | `refactor/arch-w3` | `T10`    | 第 3 波次结构重构   |

工作台会自动按 `<type>/<group>` 生成筛选胶囊与卡片徽标，并附带一键复制分支名按钮，便于后续按组排查 Issue 与执行预合并矩阵。

---

## 三、JSON 批量导入格式与草稿安全边界

工作台「导入 JSON」支持直接粘贴 JSON 文本或上传 `.json` 文件，兼容以下三种顶层结构：

- **多波次包装对象（推荐）**：`{ "defaultParentBranch", "designDocPath", "devStandards", "waves": [...] }`
- **单波次对象**：`{ "title", "parentBranch", "designDocPath", "devStandards", "tasks": [...] }`
- **波次数组**：`[ { "title", ... }, ... ]`

> **草稿边界保证**：所有通过 JSON 导入的波次强制以 `planning`（波次）+ `draft` / `conflict_blocked`（任务卡）状态创建，**绝不自动启动执行**，必须由人工核对路径边界与分支分组后手动点击启动。
> 若工作台开启「自动注入仓库开发规范（默认开启）」，即使 JSON 中省略 `devStandards`，也会自动向每条任务的 `promptText` 注入 `DEFAULT_BRANCH_WAVE_DEV_STANDARDS`。

---

## 四、给 AI 生成波次 JSON 的标准提示词模板

在本地会话或外部 Agent 中，将以下提示词与你的设计文档/ADR 一起发送，即可直接获得符合本规范、可直接粘贴导入工作台的 JSON（也可在工作台「导入 JSON」面板中一键点击 **复制 AI 拆任务提示词**）：

```text
请根据指定的架构设计文档/实施计划，为 atelier-handoff 的「并行分支编排工作台」生成可直接批量导入的 JSON（只输出合法 JSON，不要多余解释）。

必须严格遵守以下拆分与防偏移规范：
1. 顶层使用 { "defaultParentBranch", "designDocPath", "devStandards", "waves": [...] } 结构。
2. 同波次内无依赖任务的 exclusivePaths 必须完全正交零重叠；追加型注册表（i18n、barrel index、路由注册）放入 sharedAppendPaths。
3. 分支名统一使用 3 段分组格式：<type>/<group>/<taskCode>-<slug>（如 fix/arch-w1/t01-xxx、feat/arch-w2/t05-xxx），方便按组追踪 Issue 与合并。
4. devStandards 必须包含：Stage 0 并行资源复用（优先 atelier-wave-bootstrap / 按 package-lock.json SHA-256 软链复用 node_modules，禁盲跑 npm ci 与 git add .）、严格 TDD、成熟方案优先与架构边界（零 any/!、路径别名、0 循环依赖、400 行护栏、文件维护头、严禁越界编辑）、UI 三层 Skill + 无头 Chrome 明暗双主题截图验收（含 UI 改动时）、测试与独立只读审查（agy review / independent-code-review）并行重叠、以及分层门禁（子分支仅针对改动范围跑单测与维护头，.githooks/pre-push 执行秒级变更文件轻校验，全量 npm run check 与 npm test 统一在 PR 合入 main 时由 GitHub CI 执行）。
5. 每个任务的 promptText 必须写清具体验收标准、允许修改边界、验证命令以及“提交并推送到目标分支”的交付要求；不要添加自动启动字段，导入后保持草稿状态待人工确认启动。
```

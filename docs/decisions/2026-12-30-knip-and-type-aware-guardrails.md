# Knip 死代码棘轮与 Type-Aware Lint 门禁设计及排查手册

- **日期**：2026-12-30
- **关联 PR**：PR #221（接入默认门禁）、PR #222（清理 7 个历史孤儿文件）、PR #225（只减不增更新锁与公共 SDK 入口对齐）
- **核心文件**：`knip.json`、`scripts/checks/knip.mts`、`scripts/checks/knip-ratchet.json`、`scripts/run-check.mts`、`.oxlintrc.type-aware.json`、`AGENTS.md`

---

## 1. 背景与目标

为避免依赖人工或 LLM 自觉记忆导致两类高发回归（异步链路漏 `await`/误传 `Promise`、重构或并行开发后残留孤儿文件与死导出），将两项确定性机械检查接入默认 `npm run check` 与 `.githooks/pre-push`：

1. **`lint:type-aware`**：在 `scripts/run-check.mts` 默认编排 `oxlint --type-aware -c .oxlintrc.type-aware.json`（运行于 `lane: 'tsc'`，受 `tscSlots` 内存上限约束），机械拦截 `no-floating-promises`、`no-misused-promises`、`await-thenable`、`only-throw-error`。
2. **`check:knip`**：通过 `knip`（静态可达性分析）+ `scripts/checks/knip-ratchet.json`（双向零噪声棘轮）实现“历史存量冻结、新增死代码零容忍、债务下降强制收紧”。

当前基线（PR #225 后）：
- `unusedFiles`：**0**（全仓零孤儿文件）
- `unusedExports`：1,814（约 49% 为业务域 `index.ts` 历史转发与内部顺手 `export`）
- `unusedTypes`：1,212（约 51% 为业务域 `index.ts` 与跨插件契约类型）
- `duplicates`：4

---

## 2. 工作原理与为什么不能全局忽略 `index.ts`

Knip 本质是**静态依赖图上的 Mark-and-Sweep（可达性分析）**：从 `knip.json` 的 `entry` 出发，沿静态 `import`/`export` 与 `paths` 别名遍历，标记所有可达文件与导出；未被标记的即报告为未引用。

**为什么不能把所有 `index.ts` 都忽略或加入 `entry`？**
- 仓内有 50+ 个业务域 `index.ts`（如 `server/modules/git/index.ts`、`frontend/src/features/shortcuts/index.ts`），消费方 100% 都在本仓内。
- 若把它们全局当成 `entry` 或忽略，任何曾被 `index.ts` 转发过的废弃模块都会被视为“已被引用”（相当于把 50+ 个 barrel 标成 GC Root），导致底层真正的死文件与死函数大面积漏检，同时放任 barrel 无限膨胀。

**正确分层原则**：
- **对外公共 SDK / 跨包入口**（消费方在宿主之外，如 `packages/markdown/src/index.tsx`、`shared/plugins/host-sdk/index.ts`、`shared/plugins/worker-sdk/index.ts`、`server/infra/plugins/worker-host-bridge.ts`、`server/infra/net/safe-http.ts`、`shared/desktop/{index,ui/index}.ts`）→ 显式登记在 `knip.json` 的 `entry`（带 `!` 标记生产入口）。
- **内部业务域 `index.ts`** → 继续受 Knip 管控；历史转发由棘轮冻结不报错，仅拦截新增的无用转发。

---

## 3. 日常改动排查手册

### 场景 A：`[knip:unusedFiles] New unreferenced file detected: <path>`
先判断该文件属于哪一类，**禁止盲目删除**：

| 判定类型 | 特征 | 处理方式 |
| --- | --- | --- |
| **本轮改动漏接线或重构残骸** | 新文件忘了被调用方 `import`，或重构后旧文件忘了删 | 补上引用，或直接删除废弃旧文件 |
| **公共 SDK / 动态加载入口** | 供外部插件、CLI、配置动态拼接路径加载 | 加入 `knip.json` 的 `entry`（或补充 `paths` 别名） |
| **高价值、明确下一阶段接入的暂存资产** | 实现成本高、暂时未挂到 UI/路由 | 优先补一条最小单测引用它（自动进入依赖图且持续保鲜）；或显式运行 `npx tsx scripts/checks/knip.mts --update-ratchet --allow-increase` 并在 PR 中写明原因 |

### 场景 B：`[knip:unusedExports / unusedTypes] <file>: actual > budget`
1. **只在当前文件内部使用的函数/类型**：去掉多余的 `export` 关键字即可。
2. **业务域 `index.ts` 新增了未被消费的转发**：移除该冗余转发，保持最小公共导出面。
3. **跨包/插件新增公共 API**：确认该文件已归属 `knip.json` 的 `entry` 或由对应测试覆盖。

### 场景 C：`debt decreased; run npm run check:knip:update`
说明本次改动顺手消除了历史死代码或无用导出（好现象）。直接执行：
```bash
npm run check:knip:update
```
命令会校验无任何项上升、打印差量摘要并自动收紧 `scripts/checks/knip-ratchet.json`。

### 场景 D：`npm run check:knip:update` 报错 `Refusing to increase`
这是防误操作锁生效：说明当前工作区存在新增的未引用文件或上升的死导出。
- **默认动作**：先按场景 A/B 排查并消除新增死代码，**不要直接加 `--allow-increase`**。
- **例外放行**：仅当确认属于“有意保留的未接线资产”或“删除孤儿文件后暴露出下游传递未用导出（需另开 PR 清理）”时，才显式执行：
  ```bash
  npx tsx scripts/checks/knip.mts --update-ratchet --allow-increase
  ```

### 场景 E：如何找回被清理的历史文件
所有历史清理均使用独立 commit 提交且保留源分支。以 PR #222（commit `46552584`）清理的 7 个历史前端文件为例：
- 查删除提交：`git log --diff-filter=D --summary -- <文件路径>`
- 一键还原原文件：`git checkout 46552584^ -- <文件路径>`
- 仅查看旧实现：`git show 46552584^:<文件路径>`

---

## 4. 常用命令速查

```bash
# 单独运行 Knip 自测 + 棘轮检查
npm run check:knip

# 债务下降后收紧基线（默认拒绝任何项上升）
npm run check:knip:update

# 单独运行 type-aware lint
npm run check:lint:type-aware

# 仅跑 Knip 门禁单元测试
node --import tsx --test tests/knip-guardrail.test.ts
```

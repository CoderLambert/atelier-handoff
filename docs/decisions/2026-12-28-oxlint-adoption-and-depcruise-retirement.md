# Oxlint 全仓引入、全模块最佳实践约束与 `dependency-cruiser` 退役方案

- **日期**：`2026-12-28`
- **基线**：`main` @ `26848b3b`（已完成 PR #90–#93 AST-grep 门禁重构与 PR #94–#96 Oxfmt 迁移）
- **实测工具版本**：`oxlint 1.100.0` + `oxlint-tsgolint`
- **关联文档**：[Oxfmt 仓库与编辑器 LSP 迁移 ADR](./2026-12-28-oxfmt-repo-and-editor-lsp-migration.md)、[全仓 ast-grep 架构审计报告](../reviews/2026-12-28-ast-grep-guardrail-architecture-audit.md)

## 背景与问题

1. **缺少通用 JS/TS/React/A11y Linter**：完成 Oxfmt 与 AST-grep 门禁改造后，仓库具备完备的私有架构契约检查（`scripts/checks/`）与类型检查（`tsc`），但未接入任何通用静态 Linter。`react-hooks` 违规、React 官方 Rules of React 反模式（如 `useEffect` 同步 `setState`、渲染期读 `ref.current`）、异步 Promise 漏 `await`（`no-floating-promises`）、键盘无障碍缺失（`jsx-a11y`）及隐性 JS 逻辑缺陷均无法在编码阶段自动拦截。
2. **`dependency-cruiser` 成为非 `tsc` 门禁瓶颈**：当前 `npm run check:deps` 冷跑需 **8.68s**（`server/shared/desktop` 1,102 模块 + `frontend/src` 1,491 模块），且为了提速不得不在 `scripts/check-runner/cache-guard.mts` 与 `scripts/run-check.mts` 维护两套 `--cache-strategy content` 缓存目录及配置指纹守卫。
3. **规则重叠度高**：`.dependency-cruiser.cjs` 共 8 条规则，其中 5 条已与 `scripts/checks/import-boundaries.mts` 重复，独有规则仅剩 3 条（`no-circular`、`no-runtime-to-server-module-internals`、`no-infra-to-modules`）。
4. **Coding Agent 实时闭环诉求**：仓库高度依赖 AI Coding Agent 并行开发，需要亚秒级反馈、精确行列号与可执行修复提示（`help:` / `--fix`），把常见 AI 幻觉与框架反模式拦截在提交之前。

## 架构决策：四层零重叠静态防线

引入 Oxlint（与已落地的 Oxfmt 统一为纯 Oxc Rust 工具链），四层工具各司其职、诊断正交不重复：

| 门禁层                        | 职责边界                                                                            | 代表检查项                                                                                                          |                                       实测耗时 |
| :---------------------------- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------: |
| **`oxfmt`**（已落地）         | 代码格式化                                                                          | 统一全仓与编辑器常驻 `oxfmt --lsp` 排版                                                                             |                                          ~1.1s |
| **`oxlint`（本次规划）**      | 通用语言正确性 + **跨文件循环依赖** + **全模块官方最佳实践** + **类型感知异步防线** | `import/no-cycle`、React Compiler 12 条 Rules of React、`jsx-a11y`、`node`/`promise`、`no-floating-promises`        | **0.6–0.8s**（服务端 `--type-aware` **4.7s**） |
| **`scripts/checks/`（保留）** | Atelier 私有架构契约与棘轮（共享 Babel AST）                                        | 8 插件越界解析、barrel 回指、SQLite 哈希豁免、TanStack Query 边界、Design System 控件棘轮、`i18n`、维护头、行数限制 |                                           < 1s |
| **`ast-grep`（保留）**        | 仓内结构化安全红线 + **产品运行时外部项目兜底/AI 行内修复**                         | `repo-rules/`（`O_NOFOLLOW`、`pinnedFetch`、`windowsHide` 等）与随桌面包分发的 `server/assets/ast-rules/`           |                                            ~1s |

**与 `ast-grep` 的显式去重边界**：`server/assets/ast-rules/` 已作为产品内置规则承担 `no-debugger-statement`、`no-empty-catch-block`、`no-dynamic-code-eval`、`no-dangerously-set-inner-html`、`no-target-blank-without-noreferrer`、`no-window-dialog` 6 类检查并同步挂载于本仓 `check:ast`，因此 `.oxlintrc.json` 不重复开启这 6 条同类规则，避免同一处代码在 `npm run check` 中产生双份告警。

## 实测基线数据（`oxlint 1.100.0` + `oxlint-tsgolint`）

在当前仓库（2,491 个源码文件，排除构建产物 `dist/`、`ui/`、`worker/index.mjs`）上的实测扫描结果：

1. **循环依赖（`import/no-cycle`）**：
   - `ignoreTypes: false`（与现有 `depcruise` `tsPreCompilationDeps: true` 等价）：扫描 2,146 文件耗时 **0.63s**（冷跑 2.17s），**0 违规**，较 `depcruise` 冷跑（8.68s）提速 **4–14×**。
   - 合成环实测验证：Oxlint 开箱同时解析根 `package.json` 的 `#server/*`、`#shared/*`、`#desktop/*` 与 `frontend/tsconfig.json` 的 `@/*`、`@features/*`、`@components/*`、`@shared/*`，4/4 环路边全部命中（40ms），无需额外 resolver 配置。
2. **默认 `correctness` 扫描（< 0.84s，240 条）**：直接捕获 `desktop/channels/server-client.mts`（`unicorn/no-invalid-fetch-options`：`GET` 携带 `body`）、`frontend/src/features/voice-tts/tts-player.ts`（`oxc/only-used-in-recursion`：死递归参数 `isAutoPlay`）及 `voice-settings.test.ts`（2 处 `no-unsafe-optional-chaining`）。
3. **React + Hooks + `jsx-a11y`（前端 0.10s / 插件 0.12s）**：直接捕获 `frontend/src/use-query/extensions/use-extension-mutation.ts`（2 处条件调用 `useMutation`）与 `frontend/src/components/ui/switch.tsx`（`role="switch"` 缺少 `aria-checked`）。
4. **React Compiler 官方 12 条 Rules of React（前端 0.65s / 插件 0.62s）**：
   - **0 违规可直接锁 `error`**：`set-state-in-render`、`error-boundaries`、`globals`、`incompatible-library`。
   - **极低存量（1–10 处，清理后锁 `error`）**：`use-memo`（前端 1 / 插件 0）、`purity`（2 / 1）、`no-deriving-state-in-effects`（3 / 0）、`static-components`（5 / 0）、`immutability`（4 / 6）、`preserve-manual-memoization`（7 / 6）。
   - **存量集中区（先 `warn` 渐进清零）**：`set-state-in-effect`（前端 83 / 插件 63）、`refs`（前端 65 / 插件 33）。
5. **后端/桌面/共享层额外最佳实践规则（实测全部 0 违规，可直接锁 `error`）**：
   - `unicorn/prefer-node-protocol`、`node/no-new-require`、`node/no-path-concat`、`promise/valid-params` 在 `server/`、`desktop/`、`scripts/`、`examples/plugins/` 均为 **0 违规**；
   - `typescript/consistent-type-imports` 在 `shared/` 为 **0 违规**。
6. **类型感知异步 Promise 防线（`--type-aware`）**：
   - 仅扫 `server/` + `shared/` + `desktop/`（1,038 文件）耗时 **4.7s**；其中 `server/` 生产代码仅 **14 处**（极易在 Wave 2 清零锁 `error`）；
   - **实测陷阱**：Node 24 `node:test` 的顶层 `test(...)` 返回 `Promise<void>`，若不排除 `*.test.*` 会导致 `no-floating-promises` 误报，必须在 `.oxlintrc.type-aware.json` 中对测试文件关闭 `no-floating-promises`（保留 `await-thenable` 防假绿灯测试）；
   - `frontend/` 存在 **723 处**（以 UI 回调中的 `no-floating-promises` 为主），适合在 Wave 3 按目录渐进治理。

## 全模块最佳实践约束矩阵

仓库全部 6 类模块均通过 Oxlint 内置插件 + `overrides` 实施针对性官方最佳实践约束：

| 模块范围                                     | Oxlint 主力插件与官方最佳实践规则                                                                                                                                                                                                                                                                  | 现有互补门禁（保留）                                                                                                          |
| :------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **`frontend/src/**` & 插件 `src/client/**`** | `react`（`rules-of-hooks`、`exhaustive-deps`、`jsx-key` + React Compiler 12 条 Rules of React）、`jsx-a11y`（36 条无障碍规则）、`import/no-cycle`                                                                                                                                                  | `query-boundaries.mts`（TanStack Query 边界）、`ui.mts`（Design System 控件替换与插件棘轮）                                   |
| **`server/**`（Node 24 后端）**              | `node`（`no-new-require`、`no-path-concat`）、`unicorn`（`prefer-node-protocol`、`no-invalid-fetch-options`）、`promise`（`valid-params`）+ `--type-aware`（`no-floating-promises`、`no-misused-promises`、`await-thenable`、`only-throw-error`）                                                  | `database-boundaries.mts`、`import-boundaries.mts`、`repo-rules/`（`O_NOFOLLOW`、`windowsHide`、`shell: true`、HTTP/DB 分层） |
| **`desktop/**`（Electron 主进程/Preload）**  | 与 `server/` 共享 `node` + `promise` + `unicorn`（`prefer-node-protocol`、`no-invalid-fetch-options`）+ `--type-aware` 异步防线 + `import/no-cycle`                                                                                                                                                | `repo-no-unsafe-electron-webprefs`、`repo-spawn-require-windows-hide`、`import-boundaries.mts`                                |
| **`shared/**` & `packages/markdown/src/**`** | `import/no-cycle`（防共享契约环路）、`typescript/consistent-type-imports`（实测 0 违规，直接锁 `error`，确保纯类型在构建期完全擦除）                                                                                                                                                               | `repo-no-shared-node-server-import`、`import-boundaries.mts`（零 `node:*`/`#server/`/`#desktop/`/`electron`）                 |
| **`examples/plugins/*/src/worker/**`**       | `promise/valid-params`、`no-async-promise-executor`、`no-promise-executor-return`、`unicorn/no-invalid-fetch-options`、`unicorn/prefer-node-protocol`、`import/no-cycle`                                                                                                                           | `repo-no-bare-fetch-in-plugin-workers`（强制 `pinnedFetch`/`safeWebhookPost`）、`import-boundaries.mts`（8 插件越界）         |
| **`scripts/**` & `tests/**`**                | `scripts/` 与 `packages/markdown/scripts/` 启用 `unicorn/prefer-node-protocol` + `node/no-path-concat` + correctness；`tests/` 放行 `import/no-cycle`/`no-unused-vars`/`jsx-a11y`，保留 `no-unsafe-optional-chaining`、`no-dupe-keys`、`no-constant-condition` 及 `await-thenable`（防假绿灯测试） | `scripts/checks/file-headers.mts`、各门禁 `--self-test`                                                                       |

## 推荐配置文件

> **关键配置红线（实测避坑）**：Oxlint 的 `overrides[].files` 不应使用花括号展开语法（如 `**/*.{ts,tsx}`，实测会导致 `.ts` 文件在 `overrides` 中静默漏匹配），所有 `overrides[].files` 必须显式拆分为独立条目（如 `["frontend/src/**/*.ts", "frontend/src/**/*.tsx"]`）。

### 1. 根目录 `.oxlintrc.json`（日常快速门禁，< 1s）

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "ignorePatterns": [
    "**/node_modules/**",
    "**/dist/**",
    "**/.cache/**",
    "**/coverage/**",
    "frontend/public/**",
    "packages/markdown/dist/**",
    "examples/plugins/*/ui/**",
    "examples/plugins/*/worker/index.mjs",
    "server/assets/ast-rules/rule-tests/**",
    "scripts/checks/ast-rules/rule-tests/**"
  ],
  "plugins": ["eslint", "typescript", "unicorn", "oxc", "import"],
  "categories": {
    "correctness": "off"
  },
  "rules": {
    "import/no-cycle": ["error", { "ignoreTypes": false }],
    "import/no-self-import": "error",
    "import/no-duplicates": "warn",

    "eslint/no-async-promise-executor": "error",
    "eslint/no-compare-neg-zero": "error",
    "eslint/no-cond-assign": "error",
    "eslint/no-const-assign": "error",
    "eslint/no-constant-binary-expression": "error",
    "eslint/no-dupe-class-members": "error",
    "eslint/no-dupe-keys": "error",
    "eslint/no-duplicate-case": "error",
    "eslint/no-loss-of-precision": "error",
    "eslint/no-promise-executor-return": "error",
    "eslint/no-self-assign": "error",
    "eslint/no-unsafe-finally": "error",
    "eslint/no-unsafe-negation": "error",
    "eslint/no-unsafe-optional-chaining": "error",
    "eslint/use-isnan": "error",
    "eslint/valid-typeof": "error",
    "eslint/no-unused-vars": ["warn", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_" }],

    "oxc/bad-comparison-sequence": "error",
    "oxc/erasing-op": "error",
    "oxc/only-used-in-recursion": "error",
    "unicorn/no-invalid-fetch-options": "error",
    "unicorn/no-invalid-remove-event-listener": "error"
  },
  "overrides": [
    {
      "files": ["frontend/src/**/*.ts", "frontend/src/**/*.tsx"],
      "plugins": ["react", "jsx-a11y"],
      "rules": {
        "react/rules-of-hooks": "error",
        "react/jsx-key": "error",
        "react/jsx-no-duplicate-props": "error",
        "react/no-direct-mutation-state": "error",
        "react/set-state-in-render": "error",
        "react/error-boundaries": "error",
        "react/globals": "error",
        "react/incompatible-library": "error",
        "react/use-memo": "error",
        "react/purity": "error",
        "react/no-deriving-state-in-effects": "error",
        "react/static-components": "error",
        "react/immutability": "error",
        "react/preserve-manual-memoization": "warn",
        "react/set-state-in-effect": "warn",
        "react/refs": "warn",
        "react/exhaustive-deps": "warn",
        "jsx-a11y/aria-props": "error",
        "jsx-a11y/aria-proptypes": "error",
        "jsx-a11y/role-has-required-aria-props": "error",
        "jsx-a11y/alt-text": "warn",
        "jsx-a11y/click-events-have-key-events": "warn",
        "jsx-a11y/no-static-element-interactions": "warn"
      }
    },
    {
      "files": ["examples/plugins/*/src/client/**/*.ts", "examples/plugins/*/src/client/**/*.tsx"],
      "plugins": ["react", "jsx-a11y"],
      "rules": {
        "react/rules-of-hooks": "error",
        "react/jsx-key": "error",
        "react/set-state-in-render": "error",
        "react/error-boundaries": "error",
        "react/globals": "error",
        "react/incompatible-library": "error",
        "react/purity": "error",
        "react/immutability": "error",
        "react/preserve-manual-memoization": "warn",
        "react/set-state-in-effect": "warn",
        "react/refs": "warn",
        "react/exhaustive-deps": "warn",
        "jsx-a11y/aria-props": "error",
        "jsx-a11y/role-has-required-aria-props": "error",
        "jsx-a11y/click-events-have-key-events": "warn",
        "jsx-a11y/no-static-element-interactions": "warn"
      }
    },
    {
      "files": [
        "server/**/*.ts",
        "desktop/**/*.mts",
        "scripts/**/*.ts",
        "scripts/**/*.mts",
        "packages/markdown/scripts/**/*.mts",
        "examples/plugins/*/src/worker/**/*.ts"
      ],
      "plugins": ["node", "promise"],
      "rules": {
        "promise/valid-params": "error",
        "node/no-new-require": "error",
        "node/no-path-concat": "error",
        "unicorn/prefer-node-protocol": "error"
      }
    },
    {
      "files": ["shared/**/*.ts", "packages/markdown/src/**/*.ts"],
      "rules": {
        "typescript/consistent-type-imports": "error"
      }
    },
    {
      "files": [
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/*.test.mts",
        "**/*.spec.ts",
        "**/*.spec.tsx",
        "**/*.spec.mts",
        "**/*.stories.ts",
        "**/*.stories.tsx"
      ],
      "rules": {
        "import/no-cycle": "off",
        "eslint/no-unused-vars": "off",
        "jsx-a11y/click-events-have-key-events": "off",
        "jsx-a11y/no-static-element-interactions": "off"
      }
    }
  ]
}
```

### 2. 服务端与桌面端类型感知配置 `.oxlintrc.type-aware.json`（Wave 2）

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "ignorePatterns": ["**/node_modules/**", "**/dist/**", "**/.cache/**"],
  "plugins": ["typescript"],
  "categories": { "correctness": "off" },
  "rules": {
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/await-thenable": "error",
    "typescript/only-throw-error": "error"
  },
  "overrides": [
    {
      "files": [
        "**/*.test.ts",
        "**/*.test.tsx",
        "**/*.test.mts",
        "**/*.spec.ts",
        "**/*.spec.tsx",
        "**/*.spec.mts"
      ],
      "rules": {
        "typescript/no-floating-promises": "off"
      }
    }
  ]
}
```

## 退役 `dependency-cruiser` 与工程集成精确清单

1. **补齐 `scripts/checks/import-boundaries.mts` 最后 2 条分层规则**（约 15 LOC，同步在 `scripts/checks/import-boundaries/self-test.mts` 补齐正反例单测）：
   - `server/runtime/` 导入 `server/modules/*` 必须走 `index.ts`；
   - `server/infra/` 禁止依赖 `server/modules/`。
2. **移除 `dependency-cruiser` 资产与缓存域**：
   - 删除 `.dependency-cruiser.cjs` 与 `package.json` 中的 `devDependencies.dependency-cruiser`；
   - 移除 `scripts/check-runner/cache-guard.mts` 中的 `depcruise` 缓存域（`depcruiseSrvDir`、`depcruiseFeDir`）与指纹校验，将 `MANIFEST_SCHEMA_VERSION` 从 `2` 递增至 **`3`**；
   - 同步更新 `tests/check-runner.test.ts`（清理原第 40–143 行对 `.dependency-cruiser.cjs` 与 `depcruiseSrvDir`/`depcruiseFeDir` 的强耦合断言，改为校验 schema v3）。
3. **跨平台 `scripts/run-check.mts` 与脚本集成**：
   - 参照 PR #94 的 `oxfmtEntry` 模式，直接解析 `join(REPO_ROOT, 'node_modules', 'oxlint', 'bin', 'oxlint')` 绕过 Windows `.cmd` 垫片；
   - 将原 `deps:frontend` + `deps:server` 双任务合并替换为单个 `lint:oxlint` 任务（放入 `leadingNodeTasks`，按 `Math.max(2, Math.min(4, cpus))` 传入 `--threads` 避免与 5 路并行 `tsc` 争抢 CPU）；
   - `package.json` 新增：
     - `"check:lint": "oxlint server shared desktop frontend/src examples/plugins packages/markdown/src packages/markdown/scripts scripts tests"`
     - `"check:lint:fix": "oxlint --fix server shared desktop frontend/src examples/plugins packages/markdown/src packages/markdown/scripts scripts tests"`
     - `"check:lint:type-aware": "oxlint --type-aware -c .oxlintrc.type-aware.json server shared desktop"`
     - 将 `"check:deps"` 改为薄别名 `"oxlint --import-plugin -A all -D import/no-cycle server shared desktop frontend/src"`（保持既有脚本/文档兼容性）或同步更新 `docs/agent-engineering-standards.md` 与 `docs/branch-wave-task-splitting-guide.md`。
   - 同步将 `.oxlintrc.json`、`.oxlintrc.type-aware.json` 纳入 `oxfmt` 格式化对象。
4. **配置防假绿灯回归自测（`tests/oxlint-config.test.ts`）**：
   - 用临时 fixture 验证三项关键不变量，杜绝未来配置改动静默失效：
     1. `#shared/*` 与 `@features/*` 合成循环依赖被 `import/no-cycle` 命中；
     2. `frontend/src/` override 的 `react/rules-of-hooks` 与 `jsx-a11y/role-has-required-aria-props` 真实触发；
     3. `server/` override 的 `unicorn/prefer-node-protocol` 真实触发。

## 分阶段施工路线

1. **Wave 1（核心替换 + 零噪声基线）**
   - 安装 `oxlint`，落地 `.oxlintrc.json` 与 `tests/oxlint-config.test.ts`；
   - 补齐 `import-boundaries.mts` 2 条规则及自测，退役 `.dependency-cruiser.cjs`、升级 `cache-guard.mts` 至 schema v3、更新 `tests/check-runner.test.ts` 与 `scripts/run-check.mts`；
   - 修复实测扫出的存量高危缺陷：`use-extension-mutation.ts`（2 处条件 `useMutation`）、`switch.tsx`（`aria-checked`）、`desktop/channels/server-client.mts`（`GET` 带 `body`）、`tts-player.ts`（死递归参数）、`voice-settings.test.ts`（2 处 `no-unsafe-optional-chaining`）及 5 项低存量 React Compiler `error` 规则命中（前端 15 处 + 插件 7 处）。
2. **Wave 2（后端与桌面端类型感知异步防线）**
   - 安装 `oxlint-tsgolint`，落地 `.oxlintrc.type-aware.json` 与 `check:lint:type-aware`；
   - 清零 `server/` 生产代码 14 处 Promise 存量与 `desktop/` 命中，接入 CI 门禁。
3. **Wave 3（渐进清债 + Agent/产品延伸）**
   - 分模块清理前端 `react/set-state-in-effect`（83）、`react/refs`（65）、`react/exhaustive-deps`（41）及插件侧对应告警，按目录逐步由 `warn` 升格为 `error`；
   - 更新 `docs/agent-engineering-standards.md` / `AGENTS.md`，引导 Coding Agent 编辑后先跑 `npm run check:lint` 做亚秒级写后自愈；后续可按 `formatter.oxfmt` 同模式评估将 `oxlint` 纳入 Atelier 外部项目可选内置 Linter。

## 量化收益与回退策略

- **门禁性能**：循环依赖 + 全仓通用 Lint 耗时从 `depcruise` 冷跑 **8.68s** 降至 **~0.6–0.8s**（提速 **10×+**），同时删除两套 `depcruise` content 缓存目录与配置指纹守卫代码。
- **质量与 Agent 约束**：上线首日即消除真实 React Hooks / A11y / Fetch / 死代码缺陷，并将 12 条官方 Rules of React、Node/Promise 最佳实践、共享层纯类型导入与跨文件循环依赖前移到 1 秒内的 Agent 反馈闭环；Wave 2 再以 4.7s 成本封堵后端全部未处理 Promise 风险。
- **工具链收敛**：与 Oxfmt 统一为纯 Oxc（Rust）工具链，零 ESLint 插件树维护负担。
- **回退策略**：恢复 `.dependency-cruiser.cjs`、`devDependencies.dependency-cruiser` 及 `run-check.mts`/`cache-guard.mts` 中的 `depcruise` 调度即可无损回退。

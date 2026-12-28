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

引入 Oxlint（与已落地的 Oxfmt 统一为纯 Oxc Rust 工具链），四层工具各司其职、不重复造轮子：

| 门禁层                        | 职责边界                                                                            | 代表检查项                                                                                                          |                             实测耗时 |
| :---------------------------- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | -----------------------------------: |
| **`oxfmt`**（已落地）         | 代码格式化                                                                          | 统一全仓与编辑器常驻 `oxfmt --lsp` 排版                                                                             |                                ~1.1s |
| **`oxlint`（本次规划）**      | 通用语言正确性 + **跨文件循环依赖** + **各模块官方最佳实践** + **类型感知异步防线** | `import/no-cycle`、React Compiler 22 条 Rules of React、`jsx-a11y`、`node`/`promise`、`no-floating-promises`        | **0.6–0.8s**（`--type-aware` ~9.5s） |
| **`scripts/checks/`（保留）** | Atelier 私有架构契约与棘轮（共享 Babel AST）                                        | 8 插件越界解析、barrel 回指、SQLite 哈希豁免、TanStack Query 边界、Design System 控件棘轮、`i18n`、维护头、行数限制 |                                 < 1s |
| **`ast-grep`（保留）**        | 仓内结构化安全红线 + **产品运行时外部项目兜底/AI 行内修复**                         | `repo-rules/`（`O_NOFOLLOW`、`pinnedFetch`、`windowsHide` 等）与随桌面包分发的 `server/assets/ast-rules/`           |                                  ~1s |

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
5. **类型感知异步 Promise 防线（`--type-aware`，9.55s，2,146 文件）**：
   - `server/` 仅 **14 处**（极低成本，可直接在 Wave 2 清零锁 `error`）；
   - `frontend/` **723 处**（以 UI 回调中的 `no-floating-promises` 为主，适合按目录渐进治理）。

## 全模块最佳实践约束矩阵

不只前端 React，本仓全部 6 类模块均可通过 Oxlint 的内置插件（`react`、`jsx-a11y`、`node`、`promise`、`typescript`、`unicorn`、`oxc`、`import`）配合 `overrides` 实施针对性官方最佳实践约束：

| 模块范围                                     | Oxlint 主力插件与官方最佳实践规则                                                                                                                                                                                                                                      | 现有互补门禁（保留）                                                                                                          |
| :------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **`frontend/src/**` & 插件 `src/client/**`** | `react`（`rules-of-hooks`、`exhaustive-deps`、`jsx-key` + React Compiler 12 条 Rules of React）、`jsx-a11y`（36 条无障碍规则）、`import/no-cycle`                                                                                                                      | `query-boundaries.mts`（TanStack Query 边界）、`ui.mts`（Design System 控件替换与插件棘轮）                                   |
| **`server/**`（Node 24 后端）**              | `node`（`no-new-require`、`no-path-concat`）、`unicorn`（`prefer-node-protocol`、`no-invalid-fetch-options`、`no-process-exit`）、`promise`（`valid-params`）+ `--type-aware`（`no-floating-promises`、`no-misused-promises`、`await-thenable`、`only-throw-error`）   | `database-boundaries.mts`、`import-boundaries.mts`、`repo-rules/`（`O_NOFOLLOW`、`windowsHide`、`shell: true`、HTTP/DB 分层） |
| **`desktop/**`（Electron 主进程/Preload）**  | 与 `server/` 共享 `node` + `promise` + `unicorn`（`prefer-node-protocol`、`no-invalid-fetch-options`）+ `--type-aware` 异步防线 + `import/no-cycle`                                                                                                                    | `repo-no-unsafe-electron-webprefs`、`repo-spawn-require-windows-hide`、`import-boundaries.mts`                                |
| **`shared/**`（跨端纯契约层）**              | `import/no-cycle`（防共享契约环路）、`typescript/consistent-type-imports`、`typescript/consistent-type-exports`（确保纯类型在前端/服务端构建期完全擦除）                                                                                                               | `repo-no-shared-node-server-import`、`import-boundaries.mts`（零 `node:*`/`#server/`/`#desktop/`/`electron`）                 |
| **`examples/plugins/*/src/worker/**`**       | `promise/valid-params`、`no-async-promise-executor`、`no-promise-executor-return`、`unicorn/no-invalid-fetch-options`、`unicorn/prefer-node-protocol`、`import/no-cycle`                                                                                               | `repo-no-bare-fetch-in-plugin-workers`（强制 `pinnedFetch`/`safeWebhookPost`）、`import-boundaries.mts`（8 插件越界）         |
| **`scripts/**` & `tests/**`**                | `scripts/` 启用 `unicorn/prefer-node-protocol` + 基础 correctness（放行 `process.exit`）；`tests/` 放行 `import/no-cycle`/`no-unused-vars`/`jsx-a11y`，保留 `no-unsafe-optional-chaining`、`no-dupe-keys`、`no-constant-condition` 及 `await-thenable`（防假绿灯测试） | `scripts/checks/file-headers.mts`、各门禁 `--self-test`                                                                       |

## 推荐配置文件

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
      "files": ["frontend/src/**/*.{ts,tsx}"],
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
      "files": ["examples/plugins/*/src/client/**/*.{ts,tsx}"],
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
      "files": ["server/**/*.ts", "desktop/**/*.mts", "examples/plugins/*/src/worker/**/*.ts"],
      "plugins": ["node", "promise"],
      "rules": {
        "promise/valid-params": "error",
        "node/no-new-require": "error",
        "unicorn/prefer-node-protocol": "error"
      }
    },
    {
      "files": ["shared/**/*.ts"],
      "rules": {
        "typescript/consistent-type-imports": "warn"
      }
    },
    {
      "files": ["**/*.test.{ts,tsx,mts}", "**/*.spec.{ts,tsx,mts}", "**/*.stories.{ts,tsx}"],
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
  "plugins": ["typescript"],
  "categories": { "correctness": "off" },
  "rules": {
    "typescript/no-floating-promises": "error",
    "typescript/no-misused-promises": "error",
    "typescript/await-thenable": "error",
    "typescript/only-throw-error": "error"
  }
}
```

## 退役 `dependency-cruiser` 精确清单

1. 在 `scripts/checks/import-boundaries.mts` 补齐 `.dependency-cruiser.cjs` 仅剩的 2 条独有规则（约 15 LOC），并在 `scripts/checks/import-boundaries/self-test.mts` 补齐单测：
   - `server/runtime/` 导入 `server/modules/*` 必须走 `index.ts`；
   - `server/infra/` 禁止依赖 `server/modules/`。
2. 删除 `.dependency-cruiser.cjs` 与 `package.json` 中的 `devDependencies.dependency-cruiser`。
3. 移除 `scripts/check-runner/cache-guard.mts` 中的 `depcruise` 缓存域（`depcruiseSrvDir`、`depcruiseFeDir`）与指纹校验（`MANIFEST_SCHEMA_VERSION` 递增）。
4. 在 `scripts/run-check.mts` 中用单任务 `lint:oxlint` 替换原有的 `deps:frontend` + `deps:server` 双任务，并在 `package.json` 新增 `check:lint`、`check:lint:fix`、`check:lint:type-aware`。

## 分阶段施工路线

1. **Wave 1（1 PR：替换 `depcruise` + 零噪声基线 + 修复已扫出的高危真缺陷）**
   - 安装 `oxlint`，落地 `.oxlintrc.json`、补齐 `import-boundaries.mts` 2 条规则、退役 `dependency-cruiser` 与其缓存域、接入 `scripts/run-check.mts`。
   - 修复实测扫出的存量高危缺陷：`use-extension-mutation.ts`（2 处条件 `useMutation`）、`switch.tsx`（`aria-checked`）、`desktop/channels/server-client.mts`（`GET` 带 `body`）、`tts-player.ts`（死递归参数）及 5 项低存量 React Compiler `error` 规则命中（前端 15 处 + 插件 7 处）。
2. **Wave 2（1 PR：后端与桌面端异步防线）**
   - 安装 `oxlint-tsgolint`，落地 `.oxlintrc.type-aware.json`，清零 `server/` 仅有的 14 处 Promise 存量与 `desktop/` 命中，将 `check:lint:type-aware` 锁定为 CI `error` 门禁。
3. **Wave 3（渐进清债 + Agent/产品延伸）**
   - 分模块清理前端 `react/set-state-in-effect`（83）、`react/refs`（65）、`react/exhaustive-deps`（41）及插件侧对应告警，按目录逐步由 `warn` 升格为 `error`。
   - 在 `AGENTS.md` / `CLAUDE.md` 中引导 Coding Agent 编辑后先跑 `npm run check:lint` 做亚秒级写后自愈；后续可按 `formatter.oxfmt` 同模式评估将 `oxlint` 纳入 Atelier 外部项目可选内置 Linter。

## 量化收益与回退策略

- **门禁性能**：循环依赖 + 通用 Lint 全量耗时从 `depcruise` 冷跑 **8.68s** 降至 **~0.6–0.8s**（提速 **10×+**），同时移除两套 `depcruise` content 缓存目录与配置指纹守卫。
- **质量与 Agent 约束**：上线首日即消除真实 React Hooks / A11y / Fetch / 死代码缺陷，并将 12 条官方 Rules of React、Node/Promise 最佳实践与跨文件循环依赖前移到 1 秒内的 Agent 反馈闭环。
- **工具链收敛**：与 Oxfmt 统一为纯 Oxc（Rust）工具链，零 ESLint 插件树维护负担。
- **回退策略**：恢复 `.dependency-cruiser.cjs`、`devDependencies.dependency-cruiser` 及 `run-check.mts`/`cache-guard.mts` 中的 `depcruise` 调度即可无损回退。

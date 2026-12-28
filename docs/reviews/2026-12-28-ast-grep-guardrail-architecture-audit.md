# 全仓 `ast-grep` 结构化审核与双层门禁架构优化报告

- **审计日期**：`2026-12-28`
- **审计基线**：`main` @ `c7be225b`（含 `e12a5243` / `3cff1631` 代码基线）
- **工具基线**：`@ast-grep/cli` `0.51.4`（`package.json:68` 声明；通过 `server/modules/ast-rules/binary.ts:64` `resolveBundledAstGrepBinary()` 单源解析，显式避开系统 `/usr/bin/sg`）
- **关联文档**：[AST 规则引擎与无状态行内修复架构设计](../ast-grep-rules-and-inline-fix-design.md)、[内置 ast-grep Skill 决策](../decisions/2026-12-27-agent-builtin-ast-grep-skill.md)
- **状态**：已吸收三轮源码与内置 `ast-grep 0.51.4` 沙盒实测复核，所有示例 YAML 规则均通过解析与正反例实测，可直接按三阶段路线施工

---

## 1. 执行摘要：物理拆分两层规则体系，精准补盲而非盲目全量迁移

1. **前置架构解耦（P0 阻断项）**：
   - 当前 `server/modules/ast-rules/config-discovery.ts:21-25` 与 `server/modules/lsp/hooks/ast-grep.ts:31-45` 将 `scripts/checks/ast-rules/sgconfig.yml` 直接作为**产品运行时兜底内置规则**，服务于用户在 Atelier 中打开的任意外部项目（同时驱动 `server/modules/ast-rules/rule-catalog.ts:120-152` 规则面板、托管 `ast-grep lsp` 及 80ms 预算的 `server/modules/ast-rules/post-edit-inspector.ts:15` 写后自愈）。
   - 同时，桌面打包流程（`scripts/linux/package.mts:1084` 与 `scripts/windows/package-helpers.mts:20-53`）仅打包运行时代码与白名单资产，并未将 `scripts/checks/ast-rules/` 分发进发行产物，导致安装态下兜底规则静默失效。
   - **架构裁决**：施工第一步必须将跨项目通用的 8 组产品内置规则（含配套 `rule-tests/`）迁入 `server/assets/ast-rules/` 并纳入桌面发行包，再由 `scripts/checks/ast-rules/sgconfig.yml` 专职承担 Atelier 本仓 CI 门禁（通过 `ruleDirs` 同时挂载产品通用规则与本仓私有 `repo-rules/`），杜绝用 Atelier 内部目录规则污染用户外部项目或挤占 80ms 写后预算。
2. **克制迁移，善用既有共享 Babel 快照**：
   - 仓库已通过 `scripts/checks/shared-snapshot.mts` + `scripts/checks/run-all.mts` 实现单进程只读 Babel AST 内存共享（实测 `query-boundaries` `0.11s`、`ui` `0.21s`、`type-safety` `0.25s`），不存在重复全仓解析的性能瓶颈。
   - 依赖跨语句符号绑定、目录层级深度换算与白名单语义的检查（`query-boundaries.mts`、`ui/tsx-checks.mts`、`import-boundaries.mts` 对 8/8 插件的相对路径越界解析）**保持现有 Babel 实现**；门禁减负聚焦于：**删除已归零的 3 份 `*-legacy.json` 及其配额核算代码、将 `architecture.mts` 5 条脆弱正则下沉至 `ast-grep`、直接移除测试中已被 `import-boundaries.mts` 覆盖的 ~103 LOC 重复静态扫描代码**（预计净削减 **~300–400 LOC** 维护样板）。
3. **基于全量实测计数补齐插件独立棘轮**：
   - 插件已由 `examples/plugins/tsconfig.json`（`strict: true`，`tsc:plugins`）与 `scripts/checks/import-boundaries.mts:395-445` 覆盖类型检查与导入隔离；真正的缺口在于插件控件与类型逃逸棘轮。
   - 经内置 `ast-grep 0.51.4` 对 `examples/plugins/*/src/**`（排除测试与 stories）全量实扫，存量为：**30 处 `<input type="checkbox">`**、**18 处 `<textarea>`**、**141 处 `!`**、**7 处 `as unknown as`**、**0 处 `as never`**。应将 `as never` / `apiLegacy` 立即设为插件硬错误，并将 `checkbox`（30）、`textarea`（18）、`!`（141）、`as unknown as`（7）独立记入 `scripts/checks/plugin-ratchet.json` 棘轮收紧，**严禁混入宿主已清零锁死的 `scripts/checks/type-safety-legacy.json`**。
4. **当前基线健康快照**：
   - `npm run check:ast`：8/8 规则单测通过，0 error，**4 条 warning**：`frontend/src/features/voice-tts/tts-playback-state.ts:206`（`console.debug`）、`frontend/src/features/git/history/commit-list.tsx:99`、`frontend/src/features/git/history/commit-hover-card.tsx:73`，以及 `scripts/p1-smoke/driver.mts:392`（因 `no-empty-catch-block.yml:17-26` 相比 `no-console-debug-in-runtime.yml` 少配了 `'scripts/**'` ignore）。
   - `server/modules/ast-rules/search.ts:117` 与 `:289` 存在全后端仅有的 **2 处非空断言 `!`**，系当前 `check:type-safety` 报错的直接原因。

---

## 2. 核心架构前置：双层 `ast-grep` 规则目录与跨平台打包解耦（P0）

```mermaid
flowchart LR
  subgraph Builtin["server/assets/ast-rules/ (随桌面与服务端发行包分发)"]
    BConfig["sgconfig.yml"] --> BRules["rules/ (8 组跨项目通用规则)"]
    BConfig --> BTests["rule-tests/ (正反例展示与校验)"]
  end

  subgraph RepoCI["scripts/checks/ast-rules/ (仅本仓研发门禁)"]
    RConfig["sgconfig.yml"] --> BRules
    RConfig --> BTests
    RConfig --> RRules["repo-rules/ (Atelier 私有架构门禁)"]
    RConfig --> RTests["rule-tests/ (私有规则单测)"]
  end

  Builtin -->|"外部项目无自有 sgconfig 时兜底"| Runtime["rule-catalog / ast-grep LSP / 80ms post-edit"]
  RepoCI -->|"npm run check / check:ast"| CI["Atelier 本仓静态门禁"]
```

| 规则层级               | 目录位置                                                        | 消费者与运行边界                                                                                                                                                                    | 规则与测试要求                                                                                                                                                                                             |
| ---------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **产品内置通用规则层** | `server/assets/ast-rules/{sgconfig.yml,rules,rule-tests}`       | 用户在 Atelier 中打开的任意外部项目兜底：`server/modules/ast-rules/rule-catalog.ts`、`server/modules/lsp/hooks/ast-grep.ts`、80ms `server/modules/ast-rules/post-edit-inspector.ts` | 仅放跨项目通用的 JS/TS 安全与卫生规则；**必须将 `rule-tests/` 一并置于同目录内**（满足 `rule-catalog.ts:154` `isPathInsideRoot` 路径边界校验与 IDE 正反例预览），完整保留 `metadata.fixStrategy` 与 `note` |
| **本仓工程门禁规则层** | `scripts/checks/ast-rules/{sgconfig.yml,repo-rules,rule-tests}` | 仅服务于 Atelier 本仓 `npm run check` / `npm run check:ast` / CI                                                                                                                    | `ruleDirs` 同时挂载 `../../../server/assets/ast-rules/rules` 与 `./repo-rules`；`testConfigs` 同时挂载 `../../../server/assets/ast-rules/rule-tests` 与 `./rule-tests`                                     |

**打包与路径解析对齐要点**：

1. 参照 `server/infra/skills/local-catalog.ts:139` 对 `server/assets/builtin-skills` 的资产定位方式，修正 `server/modules/ast-rules/config-discovery.ts:21-25`（`resolveBuiltinAstRulesConfigPath`），优先探测打包运行态 `ATELIER_RUNTIME_ROOT` / `process.resourcesPath` 下的 `runtime/server/assets/ast-rules/sgconfig.yml`，开发态回落至仓根 `server/assets/ast-rules/sgconfig.yml`。
2. 同步在 Linux 打包（`scripts/linux/package.mts`）与 Windows 运行时打包清单（`scripts/windows/package-helpers.mts`）中纳入 `server/assets/ast-rules/` 资产复制与完整性断言。

---

## 3. 模块一：门禁脚本与检查管线（`scripts/checks/`、`scripts/check-runner/`）

### 3.1 全量门禁脚本处理矩阵

| 文件                                                            |       LOC | 当前机制                            | 定稿策略                                                                    | 预计净减 LOC | 决策依据                                                                                                                                                                      |
| --------------------------------------------------------------- | --------: | ----------------------------------- | --------------------------------------------------------------------------- | -----------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/checks/architecture.mts`                               |       658 | 正则 + 手写去注释 + YAML            | **部分迁移**（`checkMaturePlatformGuardrails` 全部 5 条迁入 `repo-rules/`） |       80–110 | 彻底消除 `:401` 注释误报、`:417` `fs.watch` 别名漏报及 `:436,449,472` 正则去注释截断 `https://` 字符串隐患                                                                    |
| `scripts/checks/query-boundaries.mts`                           |       375 | 共享 Babel AST + Zod                | **保留 Babel，删除空 `query-legacy.json` 配额逻辑**                         |        70–90 | 实测仅 `0.11s`；追踪 `api`/`apiAudio`/`useQuery` 别名与命名空间导入，无跨语句作用域的 `ast-grep` 无法等价替代                                                                 |
| `scripts/checks/ui/tsx-checks.mts` & `ui.mts`                   |       503 | 共享 Babel AST + 正则               | **保留 Babel，删除空 `ui-legacy.json` + 补齐插件控件棘轮**                  |        50–70 | 实测仅 `0.21s`；保留 `Button size="icon*"` 导入绑定追踪 + `{...props}` spread 与 `<input>` 白名单；`checkPluginControlsTree` 补齐 `checkbox`（30）与 `textarea`（18）棘轮     |
| `scripts/checks/type-safety.mts`                                |       236 | 共享 Babel AST + Zod                | **保留宿主零容忍 + 新增插件独立类型逃逸棘轮**                               |        10–25 | 宿主 `nonNullAssertions` 与 `apiLegacy` 已清零（`type-safety-legacy.json` 仅余 2 处 `doubleAssertions`）；插件以独立桶记入 `plugin-ratchet.json`                              |
| `scripts/checks/import-boundaries/evaluators.mts` & `rules.mts` |       640 | 共享 Babel AST + 正则               | **保留 8/8 插件越界解析；正则项迁 `ast-grep`/Babel + 删空配额表**           |        60–90 | `:221-241` 已精确覆盖 8/8 插件导入边界；删除 `rules.mts:63,70` 2 张空配额表；`localStorage`/`atelier.*` 迁 `repo-rules/`，Schema/Interface 重名改走 `tree.program.body`       |
| `scripts/checks/database-boundaries.mts`                        |       290 | 超集词法快筛 + 共享 Babel AST       | **保留哈希豁免与迁移测试，删除空 `database-legacy.json`**                   |        30–50 | `database-legacy.json` 已空 `{}`；保留 `database-exceptions.json` 指纹核验与 `MIGRATION_TESTS`                                                                                |
| `scripts/checks/ast-rules.mts` & `scripts/run-check.mts`        | 31 + 调度 | 子进程调用 `ast-grep`               | **去重复用，保持并行调度**                                                  |          ~25 | `ast-rules.mts` 导出 `runAstRulesCheck` 供 `run-check.mts:311` 并行调用，**不塞入** `run-all.mts` 以免串行退化或跑两遍；**不改动** `cache-guard.mts`（`ast-grep` 无落盘缓存） |
| `ui/css-checks.mts` / `i18n.mts` / `file-headers.mts`           |       557 | PostCSS / Babel 作用域 / `git diff` | **明确保留（不迁 `ast-grep`）**                                             |            0 | 分别依赖 CSS 兄弟选择器语义、词法 `const` 作用域 + `Intl.PluralRules` 及非 AST 文件头 diff                                                                                    |

### 3.2 G1（P0）：`architecture.mts` 全部 5 条守卫的实测验证版 YAML（迁入 `repo-rules/`）

以下 5 条规则均已通过内置 `ast-grep 0.51.4` 实测校验（单双引号无关、精确行级诊断范围、无 `export` 普通字符串误报）：

```yaml
# 1. 禁止废弃的 Monaco deltaDecorations（同步提供 language: tsx 的 -tsx 变体）
id: repo-no-monaco-delta-decorations
language: typescript
severity: error
message: Use editor.createDecorationsCollection() instead of deprecated deltaDecorations().
files: ['frontend/src/**/*.ts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  any:
    - pattern: $OBJ.deltaDecorations($$$A)
    - pattern: $OBJ.deltaDecorations
---
# 2. 全 server/** 禁止 node:fs watch()（精准定位至导入符或调用行，不误伤 chokidar.watch）
id: repo-no-fs-watch-in-server
language: typescript
severity: error
message: Raw node:fs watch() is forbidden in server/; use chokidar for atomic-save safe file watching.
files: ['server/**/*.ts', 'server/**/*.mts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  any:
    - kind: import_specifier
      has:
        field: name
        regex: '^watch$'
      inside:
        stopBy: end
        kind: import_statement
        has:
          field: source
          has:
            kind: string_fragment
            regex: '^(?:node:)?fs(?:/promises)?$'
    - pattern: $NS.watch($$$A)
      inside:
        stopBy: end
        kind: program
        has:
          kind: import_statement
          all:
            - has:
                field: source
                has:
                  kind: string_fragment
                  regex: '^(?:node:)?fs(?:/promises)?$'
            - any:
                - has:
                    stopBy: end
                    kind: namespace_import
                    has:
                      kind: identifier
                      pattern: $NS
                - has:
                    kind: import_clause
                    has:
                      kind: identifier
                      pattern: $NS
---
# 3. server/http/** 禁止直接导入 node:fs（严格限定模块源与动态加载参数，不误伤普通 "fs" 字符串）
id: repo-no-direct-fs-in-server-http
language: typescript
severity: error
message: Direct node:fs import is forbidden in server/http/**; route through server/infra/platform/fs-safe.ts.
files: ['server/http/**/*.ts', 'server/http/**/*.mts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  kind: string_fragment
  regex: '^(?:node:)?fs(?:/promises)?$'
  inside:
    kind: string
    any:
      - inside:
          field: source
          any:
            - kind: import_statement
            - kind: export_statement
      - inside:
          kind: arguments
          inside:
            kind: call_expression
            has:
              field: function
              any:
                - kind: import
                - kind: identifier
                  regex: '^require$'
                - pattern: require.resolve
---
# 4. server/infra/archives/ 禁止裸 createWriteStream()（放行 handle.createWriteStream()）
id: repo-no-bare-create-write-stream-archives
language: typescript
severity: error
message: Open with O_NOFOLLOW and use handle.createWriteStream() in server/infra/archives/.
files: ['server/infra/archives/**/*.ts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  kind: call_expression
  has:
    field: function
    kind: identifier
    regex: '^createWriteStream$'
---
# 5. 插件 Worker 禁止裸 fetch 及 globalThis/self/window.fetch 调用或别名赋值
id: repo-no-bare-fetch-in-plugin-workers
language: typescript
severity: error
message: Use pinnedFetch/createSafeTransport/safeWebhookPost from @atelier/plugin-sdk/worker-http.
files: ['examples/plugins/*/src/worker/**/*.ts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  any:
    - kind: call_expression
      has:
        field: function
        any:
          - kind: identifier
            regex: '^fetch$'
          - kind: member_expression
            all:
              - has: { field: object, regex: '^(?:globalThis|self|window)$' }
              - has: { field: property, regex: '^fetch$' }
    - kind: variable_declarator
      has:
        field: value
        any:
          - kind: identifier
            regex: '^fetch$'
          - kind: member_expression
            all:
              - has: { field: object, regex: '^(?:globalThis|self|window)$' }
              - has: { field: property, regex: '^fetch$' }
```

---

## 4. 模块二：后端服务（`server/`）

### 4.1 S1（P1）：收敛 `server/modules/ast-rules/` 子进程执行器与配置发现，严格区分两类路径安全契约

- **子进程与配置去重**：
  - 将 `server/modules/ast-rules/runner.ts:172`、`rule-builder.ts:113`、`search.ts:187` 中超时与输出上限策略存在漂移的 3 套子进程封装收敛为统一 `execAstGrepProcess()`（统一 `windowsHide: true`、可控 stdout/stderr 字节上限与 `SIGTERM` → 宽限期 `SIGKILL` 升级）。
  - 让 `server/modules/lsp/hooks/ast-grep.ts:30-46` 直接复用 `discoverAstRulesConfig(root)`（保留 `configSource === 'workspace-root'` 时传 `['lsp']`、其余传 `['lsp', '-c', ...]` 的参数契约）。
- **路径校验契约边界（禁止盲目三合一）**：
  - **HTTP 只读文件契约**（合并 `runner.ts:77-98` 与 `search.ts:91-103`）：拒绝任何绝对路径、符号链接与敏感路径，且要求目标常规文件已存在；
  - **SDK Hook 写前/写后契约**（保留 `server/modules/ast-rules/post-edit-inspector.ts:53-90` 独立实现）：Claude SDK `tool_input.file_path` 常传入工作区内绝对路径，且 `Write` 新建文件前目标尚不存在，必须继续走 `resolveProjectPath(realRoot, candidate, { create: options.create })`。

### 4.2 S2（P1）：最小守卫修复 `search.ts` 2 处 `!`（保留 IDE 搜索框无斜杠 Glob 语义）

- `server/modules/ast-rules/search.ts:117`（`cleaned[i]!`）与 `:289`（`lineStarts[line - 1]!`）直接改为局部变量 `undefined` 空值守卫即可清零全后端 `!` 并修复 `check:type-safety`。
- **不直接裸换 `posix.matchesGlob`**：Node 24 `posix.matchesGlob('frontend/src/App.tsx', '*.tsx')` 返回 `false` 且区分大小写；原 `compileGlobList`（`:106-144`）专门针对无 `/` 模式做 `(?:^|/)` 任意目录后缀匹配与 `'iu'` 忽略大小写，直接裸换会破坏 IDE 搜索框输入 `*.tsx` 的交互预期。

### 4.3 S3（P1）：子进程 `shell: true` 与 `windowsHide: true` 防漂移规则（实测验证版）

- **存量命中**：`shell: true` 全后端 3 处（`isolated-exec.ts:203`、`formatter/subprocess.ts:62`、`cli-probe.ts:127`）；跨平台 `spawn()` 缺 `windowsHide: true` 共 12 处（`server/` 10 处 + `desktop/` 2 处）。
- **修正后的 `ast-grep` YAML 规则**（限定子进程调用上下文；同时覆盖**未传第 3 参数的双参数 `spawn(cmd, args)`** 与**内联对象漏传 `windowsHide`**，并放行变量传参 `spawn(cmd, args, optsVar)`）：

```yaml
id: repo-no-shell-true
language: typescript
severity: warning # 对已审计的 3 处加 ignores 后可升为 error
message: Avoid shell: true in child_process calls; pass argument arrays instead.
files: ['server/**/*.ts', 'desktop/**/*.mts', 'shared/**/*.ts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  kind: pair
  all:
    - has: { field: key, regex: '^shell$' }
    - has: { field: value, kind: 'true' }
  inside:
    stopBy: end
    kind: call_expression
    has:
      field: function
      any:
        - kind: identifier
          regex: '^(?:spawn|spawnSync|execFile|execFileSync|fork)$'
        - kind: member_expression
          has:
            field: property
            regex: '^(?:spawn|spawnSync|execFile|execFileSync|fork)$'
---
id: repo-spawn-require-windows-hide
language: typescript
severity: warning
message: Pass { windowsHide: true } to child_process.spawn() to prevent flashing console windows on Windows.
files: ['server/**/*.ts', 'desktop/**/*.mts']
ignores:
  - '**/*.test.*'
  - '**/*.spec.*'
  - 'server/modules/terminal/**'
  - 'server/infra/platform/command-sandbox/macos-seatbelt.ts'
  - 'server/infra/platform/command-sandbox/linux-bwrap.ts'
  - 'desktop/bootstrap/environment.mts'
rule:
  kind: call_expression
  all:
    - has:
        field: function
        any:
          - kind: identifier
            regex: '^spawn$'
          - kind: member_expression
            has:
              field: property
              regex: '^spawn$'
    - any:
        # 情况 A：传入了内联 options 对象字面量，但未声明 windowsHide
        - has:
            field: arguments
            has:
              kind: object
              not:
                has:
                  kind: pair
                  has: { field: key, regex: '^windowsHide$' }
        # 情况 B：仅传 1~2 个非对象参数（如 spawn('git', ['status'])），完全省略了 options（放行 3 参数变量写法 spawn(cmd, args, opts)）
        - not:
            has:
              field: arguments
              any:
                - has: { kind: object }
                - has: { nthChild: 3 }
```

### 4.4 S4（P2）：`routes.ts` 局部去重与后端零违规基线锁定

- `server/http/ast-rules/routes.ts:138-192` 的 3 处重复 `res.on('close', onClose)` 模板提取为局部 `withAbortSignal(res, fn)`。
- 对当前 **0 违规**的分层与运行时不变量在 `repo-rules/` 设为 `severity: error`：`server/http/**` 直引 `server/db` 或 `node:child_process`、`server/db/**` 反向导入 `server/http` 或 `electron`、运行时 `execSync`、运行时 `console.log`（豁免 `server/main.ts` 与 `server/migrate-data.ts`）。

---

## 5. 模块三、四、五：共享层、桌面端与打包脚本

1. **共享层（`shared/`）**：
   - 新增 `repo-no-shared-node-server-import`（`severity: error`，基于 `kind: string_fragment` 匹配 `^node:|^#?(?:server|desktop)(?:/|$)|^electron$`），锁死 `shared/**` 零 Node/Server/Electron 依赖不变量。
   - 新增 `shared/ast-rules/targets.ts` 纯数据模块，单源收敛 `scripts/desktop-ast-grep-release.mts:8-25` 与 `server/modules/ast-rules/binary.ts:16-33` 的 4 平台二进制包名与可执行文件名，避免打包脚本反向依赖含 `fs`/`AppError` 的 `#server/` 模块。
2. **桌面端（`desktop/`）**：
   - 新增 `repo-no-unsafe-electron-webprefs`（`severity: error`，当前 0 命中），锁定禁止 `nodeIntegration: true`、`contextIsolation: false`、`webSecurity: false`、`sandbox: false`。
   - 为 `desktop/host/lifecycle/managed-shunt.mts:98` 与 `desktop/channels/remote-rebuild.mts:60` 补齐 `windowsHide: true`。
3. **脚本与内置规则微调（`scripts/`）**：
   - 产品通用规则 `no-empty-catch-block.yml` 与 `no-console-debug-in-runtime.yml` 对齐 `'scripts/**'` ignore（或为 `scripts/p1-smoke/driver.mts:392` 补齐意图注释），清零第 4 条基线 warning。

---

## 6. 模块六：前端应用（`frontend/`）

### F1（P1）：补齐静默 Promise `.catch(...)` 规则（顶层 `constraints` 实测通过版）

注意：在 `ast-grep` YAML 规范中，`constraints` 必须作为与 `rule` 平级的**顶层字段**（嵌套于 `rule:` 内会报 `unknown field constraints` 解析错误），且多条件须包裹在 `all:` 下：

```yaml
id: repo-no-empty-promise-catch
language: typescript # 同步提供 language: tsx 的 repo-no-empty-promise-catch-tsx 变体
severity: warning
message: Avoid silent .catch() callbacks; handle/log the rejection or add an explanatory comment inside the block.
files: ['frontend/src/**/*.ts', 'examples/plugins/*/src/**/*.ts']
ignores: ['**/*.test.*', '**/*.spec.*']
rule:
  pattern: $P.catch($FN)
constraints:
  FN:
    all:
      - any:
          - kind: arrow_function
          - kind: function_expression
      - has:
          field: body
          kind: statement_block
          regex: '^\{\s*\}$'
```

- **效果**：同时捕获 `.catch(() => {})`、`.catch((_e) => {})`、`.catch(function (err) {})`，并自动放行块内写有意图注释（如 `.catch(() => { /* expected */ })`）的场景。
- **同步清理 `frontend/src/` 既有 3 条 warning**：移除 `frontend/src/features/voice-tts/tts-playback-state.ts:206` 的 `console.debug`，为 `frontend/src/features/git/history/commit-list.tsx:99` 与 `commit-hover-card.tsx:73` 补齐剪贴板兜底注释或错误提示。

---

## 7. 模块七：插件生态（`examples/plugins/` — 基于全量实测计数的独立棘轮）

经内置 `ast-grep 0.51.4` 对 `examples/plugins/*/src/**`（排除 `*.test.*`/`*.spec.*`/`*.stories.*`）全量实扫，真实存量与门禁策略如下：

| 检查项                         | 插件非测试实测存量 | 分布明细                                                                                              | 定稿门禁策略                                                                                                              |
| ------------------------------ | -----------------: | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `as never` / `apiLegacy`       |           **0 处** | 全 8 个插件均为 0                                                                                     | **立即 `error` 零容忍**                                                                                                   |
| 原生 `<input type="checkbox">` |          **30 处** | `api-studio` (26)、`git-release-pilot` (2)、`code-explorer-ide` (1)、`project-memory` (1)             | 在 `scripts/checks/ui/tsx-checks.mts:253` `checkPluginControlsTree` 拦截，新增桶记入 `scripts/checks/plugin-ratchet.json` |
| 原生 `<textarea>`              |          **18 处** | `api-studio` (14)、`code-explorer-ide` (3)、`project-memory` (1)                                      | **不可直接设 `error`**；同样在 `checkPluginControlsTree` 拦截并记入 `plugin-ratchet.json` 冻结在 18 处                    |
| 非空断言 `!`                   |         **141 处** | 主要集中于 `api-studio` 与 `code-explorer-ide`（插件 `tsconfig` 尚未开启 `noUncheckedIndexedAccess`） | **严禁混入宿主已清零的 `type-safety-legacy.json`**；在 `plugin-ratchet.json` 独立建桶棘轮收紧                             |
| 双重断言 `as unknown as`       |           **7 处** | 各插件 `worker/index.ts` `HostCallResultMessage` 桥接等                                               | 在 `plugin-ratchet.json` 独立建桶冻结在 7 处（后续通过 SDK 类型收窄清零）                                                 |
| 客户端裸 `fetch()`             | **2 个已审计文件** | `code-explorer-ide` 的 `ast-fix-client.ts` 与 `useActiveTabLoader.ts`                                 | 新增 `repo-no-raw-plugin-fetch`（`warning`，豁免上述 2 文件），防止新插件漏配 `X-Atelier-Token`                           |

---

## 8. 模块八：测试中的静态分析冗余清理（复用已有 `import-boundaries.mts`）

- **核查事实**：`scripts/checks/import-boundaries.mts:395-445` 调用的 `evaluatePluginImportSpecifier`（`scripts/checks/import-boundaries/evaluators.mts:221-241`）**已经**对全部 **8/8 个插件**执行了基于共享 Babel AST 的宿主内部别名（`@/...`、`@features/...`、`#server/...` 等）拦截与相对路径越界校验（通过 `relative(pluginDirAbs, resolve(dirname(fileAbs), clean))` 精确计算目录深度，比静态正则更准确，不会误伤插件深层子目录内的合法 `../../` 导入）。
- **瘦身动作**：
  1. 在 `scripts/checks/import-boundaries/self-test.mts` 补齐模板字面量动态 `import(\`../other/${id}\`)`回归断言后，**直接删除**`tests/workbench-phase3-composition.test.ts:25-106`中 ~92 LOC 手写 Babel 导入提取器及`tests/code-explorer-ide-workbench.test.ts:216-226`的浅层字符串检查（无需在`repo-rules/` 重复编写精度更低的跨插件路径正则规则）。
  2. 移除 `frontend/src/app/plugins/workbench/workbench-slot-composition.test.ts:678-696` 与 `frontend/src/app/browser/branch-wave-control-bar.test.ts:141` 中已被 `ui/tsx-checks.mts` 覆盖的局部 `<select>` / `radio` 正则断言；**保留** `tests/database-boundaries.test.ts`。

---

## 9. 定稿三阶段施工路线（小步可回滚）

| 阶段                                                      | 核心交付物                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 验收门禁                                                                                                         |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **阶段 1：双层规则解耦与打包修复（必做前置，1 PR）**      | 1. 将现有 8 组产品通用规则及对应 `rule-tests/` 迁至 `server/assets/ast-rules/`；更新 `config-discovery.ts` 与 `lsp/hooks/ast-grep.ts` 兼容运行态/开发态路径；同步接入 Linux（`package.mts`）与 Windows（`package-helpers.mts`）发行包复制与完整性校验。<br>2. `scripts/checks/ast-rules/sgconfig.yml` 配置双 `ruleDirs` 与双 `testConfigs`；`ast-rules.mts` 导出函数供 `run-check.mts` 并行调用。                                                                                                                                                                                                                                | `npm run check:ast`<br>`node --import tsx --test tests/ast-rules-*.test.ts tests/lsp-ast-grep-bucketing.test.ts` |
| **阶段 2：零噪声清债、门禁瘦身与 0 命中硬防线（1–2 PR）** | 1. 修复 `search.ts:117,289` 2 处 `!` 并清零既有 4 条 `check:ast` warning。<br>2. 删除已归零的 `database-legacy.json`、`query-legacy.json`、`ui-legacy.json` 与 `rules.mts` 2 张空表；将插件 `checkbox`（30）、`textarea`（18）、`!`（141）、`as unknown as`（7）接入 `plugin-ratchet.json` 并对插件启用 `as never` 硬拦截。<br>3. 在 `repo-rules/` 落地附 `rule-tests/` 的 **0 命中 `error` 规则**：G1 全部 5 条（删 `architecture.mts` 脆弱正则）、`repo-no-unsafe-electron-webprefs`、`repo-no-shared-node-server-import`、后端 `http`/`db` 分层锁；删除 `workbench-phase3-composition.test.ts` 等 ~103 LOC 冗余静态分析测试。 | `npm run check`<br>`npm test`                                                                                    |
| **阶段 3：运行时去重与增量 Warning 棘轮（1 PR）**         | 1. 抽离 `shared/ast-rules/targets.ts` 统一 4 平台二进制映射表。<br>2. 收敛 `server/modules/ast-rules/` 子进程封装为 `execAstGrepProcess()`，合并 `runner.ts` 与 `search.ts` 的 HTTP 只读路径校验（保留 `post-edit-inspector.ts` 独立契约），提取 `routes.ts` `withAbortSignal`。<br>3. 启用 `warning` 级防漂移规则：`repo-no-empty-promise-catch`（含 `-tsx`）、`repo-no-shell-true`、`repo-spawn-require-windows-hide`、`repo-no-raw-plugin-fetch`。                                                                                                                                                                            | `npm run check`<br>`npm run build:plugins`<br>`npm test`                                                         |

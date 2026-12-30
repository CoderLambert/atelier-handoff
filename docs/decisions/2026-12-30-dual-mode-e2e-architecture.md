# ADR & 架构规格：双运行器、双模式（Web + Electron Ozone）自动化 E2E 与组件渲染测试架构

- **日期**：2026-12-30
- **状态**：已评审定稿（可直接进入阶段 1 → 阶段 3 实施）
- **目标仓库**：`CoderLambert/atelier-handoff`
- **关联规则**：`AGENTS.md`、`.claude/rules/technical-decisions.md`、`.claude/rules/repo-structure.md`

---

## 1. 问题与范围

### 1.1 用户目标与仓库实测基线

在不破坏现有 **548 个** `node:test` 单测（前端 174 + 后端 358 + 插件 16，另含 `scripts/test-genui-storybook.mts` 1 个）、生产依赖锁定与 `npm run check` 12 路并行门禁的前提下，建立模块职责单一、支持**方式 A（真服务端 + Headless Chromium）**与**方式 B（真 Electron 45 桌面壳）**双驱动复用的端到端与真实浏览器组件渲染测试架构。

当前可观察短板与环境约束：

1. **插件缺少真实 UI + Worker 全栈回归闭环**：`examples/plugins/` 下共 **8 个**官方插件（1 个纯声明式 `todo-kanban` + 7 个含 `src/client` 与 `src/worker` 的 `trusted-host` 插件），目前仅有 16 个纯 Node 单测，**0 个自动化浏览器 UI + Worker E2E 测试**。
2. **既有前端浏览器单测绕过主构建管线**：`frontend/src` 内 **29 个**测试借 `scripts/test-runtime-hook.mts` 劫持 `esbuild`（强制 `.css: 'empty'`）跑 `playwright-core`，绕过了 `frontend/vite.config.ts` 的 `@tailwindcss/vite@4.3.5` 与 `react({ compiler: true })`；另有 **4 个**文件各自重复手写 `happy-dom` 挂载胶水。
3. **既有桌面冒烟脚本偏发行验收**：`scripts/p1-smoke/` 与 `scripts/smoke/*.mts`（20+ 个专项脚本）面向 Linux 安装包与独立特性冒烟，缺少统一的微 Fixture 组合、步骤级静默错误守卫、双主题渲染取证以及供 Agent 直读的结构化 Markdown 汇总报告。
4. **运行环境差异**：云端沙盒仅具备系统 `/usr/bin/chromium`（无 `electron` 二进制与显示服务）；开发者本机（如 Linux Wayland）已安装 `node_modules/electron/dist/electron`（Electron 45.4.1）但未必安装 `Xvfb` / `xvfb-run`，且日常回归不应弹窗抢占桌面焦点。

---

## 2. 查阅来源、源码核验与候选方案对比

### 2.1 查阅来源与最小隔离实测

1. **本仓锁定依赖与核心源码核验**：
   - `package.json` & `scripts/linux/package/stage-runtime.mts:228`：`playwright-core@1.66.0-alpha-2026-11-18` 位于 `dependencies`（生产依赖），被运行时 `server/modules/runs/acceptance/html.ts:66` 与 Linux 发行打包许可证清单直接引用。
   - `server/main.ts:36,69-71`：未设 `ATELIER_PORT` 时默认 `'4317'`（桌面 IPC 时 `'0'`），但第 70 行存在 `(port === 0 && !host)` 拦截，全仓检索确认 0 个测试依赖该报错。
   - `server/http/request-handler.ts:105-127`：所有写接口强制校验 `x-atelier-token`（来自 `/api/bootstrap`），且在 Electron 配对模式下强制校验私有头 `x-atelier-desktop-pairing`（仅主窗口 `webContents.session.webRequest` 自动注入）。
   - `shared/desktop/ui/theme.ts:8-35` & `frontend/src/styles/themes.css`：主题契约为 6 套具名 `UiTheme`（浅色默认 `obsidian` `#f4f5f8`、唯一深色 `midnight` `#10151e`），不存在 `'light'` / `'dark'` 主题枚举。
   - `server/modules/plugins/external/{local-loader,installer-service}.ts`：`ATELIER_ENABLE_LOCAL_PLUGINS=1` 仅解锁 `local:<absPath>` 安全门控；插件须经 `preview` → `install`（带 `expectedDigest`、`confirmPermissions: true`、`confirmTrustedHost: true`）原子复制到 `$ATELIER_DATA_DIR/plugins/<id>/local-<digest>/` 后运行。
   - `tsconfig.json` / `tsconfig.tools.json` / `knip.json` / `node_modules/knip/dist/plugins/playwright/index.js`：根 `tsconfig.json` 无 `DOM` 库但包含 `tests/**/*.ts`；`tsconfig.tools.json` 已含 `DOM` 库且纳入 `scripts/check-runner/cache-guard.mts`；Knip 6 内置 Playwright 插件支持解析 `playwright.config.ts`。
2. **外部官方文档与成熟开源参照**：
   - Microsoft Playwright Test 官方架构（`@playwright/test` `mergeTests` 组合式 Fixture、Worker/Test 双作用域生命周期、`_electron.launch`）。
   - Chromium Ozone Headless 平台实现与本仓 `scripts/smoke/compact-layout/harness.mts:237-249`：在本机 Linux Wayland（无 `Xvfb`）对 `node_modules/electron/dist/electron` 执行最小隔离实测，传入 `--ozone-platform=headless --ozone-override-screen-size=1440,900` 耗时 `< 1.5s` 静默渲染 1280×800 窗口并干净退出，零桌面弹窗。

### 2.2 候选方案对比

| 决策维度                     | 候选 A                                                            | 候选 B（采纳）                                                                                                           | 取舍理由                                                                                                                              |
| ---------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| **测试运行器数量**           | `node:test` + `@playwright/test` + `Vitest Browser Mode` 三套并存 | **`node:test` + `@playwright/test` 双运行器**（L2 组件层由 Playwright 驱动编程式 `vite.createServer`）                   | 避免三套断言/生命周期心智割裂及 Vitest 与 `vite@8.3.8`（Rolldown）/ Storybook 11 耦合；L2 直接复用 E2E 的守卫、双主题截屏与报告器     |
| **Playwright 版本策略**      | 将 `playwright-core` 与 `@playwright/test` 一并升级至其他版本     | **仅在 `devDependencies` 锁精确同版 `@playwright/test@1.66.0-alpha-2026-11-18`**（`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`） | 零触碰生产 `dependencies.playwright-core`，不影响 `acceptance/html.ts` 与 Linux 发行打包资源哈希，npm 自动单份去重                    |
| **数据种子注入通道**         | Node 侧直接 `fetch('http://127.0.0.1:<port>/api/...')`            | **宿主页面加载 `origin` 后经 `page.evaluate(fetch)` 同源调用 `/api`**                                                    | 唯一能同时满足 CSRF `x-atelier-token` 与方式 B 窗口私有 `x-atelier-desktop-pairing` 的统一通道，确保同一套用例在 A/B 双模式零分叉运行 |
| **Electron 方式 B 显示策略** | 强制依赖宿主桌面显示会话或 `xvfb-run`                             | **默认 `--ozone-platform=headless --ozone-override-screen-size=1440,900`**（可选 `ATELIER_E2E_DISPLAY` 有头/Xvfb）       | 免安装 Xvfb、不抢开发者 Wayland/X11 窗口焦点，开发机与无显示服务 CI 均可直接跑真 Electron 主进程与 Preload IPC                        |
| **进程隔离粒度**             | 每个 `test` 冷启动独立 `server/main.ts` / Electron                | **`worker-scoped` 进程池 + `test-scoped` 独立 `mkdtemp` 项目目录**（破坏性用例 opt-in `isolatedRuntime: true`）          | 兼顾数据隔离与执行速度，避免 30+ 用例时累积数十次 Node/SQLite/Electron 冷启动开销                                                     |

### 2.3 五分钟红队预审结论

1. **抽象复杂度**：砍掉冗余 `index.ts` Barrel 与多层 BasePage 继承，采用 `#e2e/*` 路径别名 + `mergeTests` 扁平微 Fixture + 薄语义 Surface。
2. **异常退出与子进程回收归属**：`web-runtime.ts` 与 `electron-runtime.ts` 在 Worker Fixture `finally` 块独占负责 `SIGTERM` → 2s 超时 `SIGKILL`、关闭本地 `mockGateway` 并 `rm(tmpRoot, { recursive: true, force: true })`；所有 `spawn` 传 `{ windowsHide: true }`。
3. **权限与安全边界**：仅对 `server/main.ts` 放行显式 `ATELIER_PORT=0`，不削弱任何 CSRF、`desktopPairing`、`ATELIER_ENABLE_LOCAL_PLUGINS` 或 `trusted-host` 确认门禁；种子通过真实两阶段预览安装走完整权限校验。
4. **成熟能力复用**：直接复用 `@playwright/test` 原生 HTML Reporter、Trace、Web-First Assertions，以及仓内 `#shared/desktop/ui/theme.js`、`#shared/plugins/external-api.js`、`#shared/utils/async.js`。

---

## 3. 四层测试金字塔与执行入口

| 层级                                  | 文件位置与命名                                                 | 运行器                                     | 职责边界                                                                                                                              | 执行命令                   |
| ------------------------------------- | -------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **L1：纯逻辑 / SSR / 后端集成**       | `**/*.test.{ts,tsx,mts}`（排除 `*.browser.test.*`）            | `node --test` + `tsx`                      | 状态机、Zod 契约、`createApp()` API 集成、插件 Worker 单测、`happy-dom` 轻量事件                                                      | `npm test`                 |
| **L2：高保真组件浏览器层（阶段 3）**  | `frontend/src/**/__tests__/*.browser.test.{ts,tsx}`            | `@playwright/test`（`project: component`） | 编程式调用 `vite.createServer({ configFile: 'frontend/vite.config.ts' })`，验证真实 Tailwind v4 + React Compiler + `UiTheme` 组件交互 | `npm run test:browser`     |
| **L3：方式 A — 全栈 Web E2E（默认）** | `tests/e2e/specs/**/*.e2e.ts`（`grepInvert: /@desktop-only/`） | `@playwright/test`（`project: web`）       | 真 `server/main.ts` + 真 `dist/client` + 真本地插件安装与 Worker 子进程 + Headless Chromium；沙盒/CI/开发机 100% 直跑出双报告         | `npm run test:e2e`         |
| **L4：方式 B — 真 Electron 壳 E2E**   | `tests/e2e/specs/**/*.e2e.ts`（全量，含 `@desktop-only`）      | `@playwright/test`（`project: desktop`）   | 真 `dist/desktop/main.mjs` + `preload.cjs` + Electron 45 Ozone 无头壳；覆盖桌面配对 IPC、原生桥接与窗口恢复                           | `npm run test:e2e:desktop` |

---

## 4. 模块化目录蓝图与工程约束

### 4.1 四条工程硬约束（对齐 `.claude/rules/repo-structure.md`）

1. **子路径别名 `#e2e/*` 直引**：在 `package.json#imports`、`tsconfig.tools.json#compilerOptions.paths` 与 `knip.json#paths` 注册 `"#e2e/*": "./tests/e2e/*"`；不建 `index.ts` Barrel，不使用 `export *`，不使用 `../../..` 深层相对导入。
2. **单一职责与体积阈值**：底座模块软阈值 ≤ 250 行、硬上限 ≤ 400 行；单个 `.e2e.ts` 用例 ≤ 200 行；不使用 `-and-` 复合文件名，不建 `utils.ts` / `helpers.ts` 杂烩文件。
3. **AST 与类型安全**：所有 `child_process.spawn` 显式传 `{ windowsHide: true }`；严禁 `shell: true`、`execSync`、`any`、`as any`、`@ts-ignore`、非空断言 `!` 及空 `.catch(() => {})`。
4. **文件维护头**：所有新增/修改源码文件顶部具备 `@file`、`@implementation`、`@updated`（带时区 ISO 时间）。

### 4.2 单向依赖与目录结构

```text
specs ──▶ fixtures ──▶ surfaces ──▶ evidence / guards / seeding ──▶ drivers ──▶ contracts
```

```text
tests/e2e/
├── playwright.config.ts              # 声明 web / desktop / component 三个 project、双报告器与 Trace 策略
├── global-setup.ts                   # 构建产物新鲜度校验（plugins / dist/client / dist/desktop），支持 ATELIER_E2E_SKIP_BUILD=1
├── fixtures.ts                       # mergeTests 唯一组合入口，导出 test 与 expect
│
├── contracts/
│   ├── runtime.ts                    # E2EMode、RuntimeHandle、WorkspaceSeed、BridgeStubSpec 类型
│   └── evidence.ts                   # ThemeCaptureList（默认 ['obsidian', 'midnight']）、ErrorMatcher 类型
│
├── drivers/
│   ├── env.ts                        # 创建隔离 HOME/XDG/DATA 临时目录、清理 BASH_ENV/ENV、多候选探测 Chromium 二进制
│   ├── mock-gateway.ts               # 本地零外网 HTTP 网关与出站请求替身服务（供网关状态与 api-studio 测试复用）
│   ├── web-runtime.ts                # 方式 A：spawn server/main.ts（ATELIER_PORT=0, windowsHide: true）+ 进程树优雅关闭
│   ├── bridge-stub.ts                # 方式 A 可选：page.addInitScript 注入受控 atelierRpc / atelierDesktop 替身
│   └── electron-runtime.ts           # 方式 B：探测 Electron 可用性 + _electron.launch（默认 --ozone-platform=headless）
│
├── seeding/
│   ├── page-api.ts                   # 在 page.evaluate 内读取 /api/bootstrap csrfToken 并发起同源 /api 请求
│   ├── project-seed.ts               # 创建隔离项目目录并调 POST /api/projects（按需创建初始 session）
│   └── plugin-seed.ts                # 两阶段 preview -> install 本地 examples/plugins/<dir>（含 confirmTrustedHost: true）
│
├── guards/
│   └── runtime-guards.ts             # 捕获 console.error、pageerror、/api 5xx；过滤导航期 /api/events SSE 正常取消；提供 expectErrors()
│
├── evidence/
│   ├── theme-capture.ts              # 真实切换 UiTheme（obsidian <-> midnight），断言 --ui-background 生效并截图 attach
│   └── step-runner.ts                # 串联 test.step + 守卫结算 + 失败自动截屏（支持 ATELIER_E2E_CAPTURE_STEPS=1 全步截屏）
│
├── surfaces/
│   ├── host-shell.ts                 # 宿主工作区导航、打开面板型 Surface（memory-studio）与独立路由型 Surface（api-studio）
│   └── plugins/
│       ├── project-memory.ts         # community.project-memory 薄语义操作对象
│       └── api-studio.ts             # community.api-studio 薄语义操作对象
│
├── reporters/
│   └── markdown-summary.ts           # Playwright Reporter：输出 test-results/e2e-summary.md 步骤级报告供 Agent 直读
│
└── specs/
    ├── host/
    │   └── workspace-theme-persistence.e2e.ts
    ├── plugins/
    │   ├── project-memory/
    │   │   └── memory-entry-persistence.e2e.ts
    │   └── api-studio/
    │       └── outbound-secret-redaction.e2e.ts
    └── desktop/
        └── native-directory-authorization.e2e.ts   # { tag: '@desktop-only' }
```

---

## 5. 核心实现契约

### 5.1 显式随机端口与构建新鲜度守卫

1. **`server/main.ts` 放行显式 `ATELIER_PORT=0`**：将 `server/main.ts:69-70` 校验条件改为 `if (!/^(0|[1-9]\d{0,4})$/.test(portSetting) || port > 65535)`，未设环境变量时仍保持默认 `'4317'`，传入 `ATELIER_PORT=0` 时无竞态绑定空闲端口并从 `atelier ready: http://127.0.0.1:<port>` 解析就绪地址。
2. **增量构建预检（`global-setup.ts`）**：`ATELIER_E2E_SKIP_BUILD=1` 时仅校验产物存在；默认先执行 `tsx scripts/build-plugins.mts --check`（过期则构建），并核验 `dist/client/index.html`（`desktop` project 额外核验 `dist/desktop/main.mjs` 与 `preload.cjs`）相对源码的新鲜度。

### 5.2 纯净环境信封（`drivers/env.ts`）

方式 A 与方式 B 统一注入：

- `ATELIER_DATA_DIR=<absTmpRoot>/data`（方式 B 下 `desktop/bootstrap/environment.mts:123-147` 自动将 `userData`、`sessionData` 与单实例锁隔离至 `<ATELIER_DATA_DIR>/desktop-profile`）；
- `ATELIER_PORT=0`、`ATELIER_ENABLE_LOCAL_PLUGINS=1`、`ATELIER_MODELS_DEV_DISABLED=1`；
- `ATELIER_GATEWAY=<mockGatewayOrigin>` + `ATELIER_GATEWAY_TOKEN=e2e-fixture`（既隔离本机 `:3001`，又阻止方式 B 在 Linux 下自动拉起 `ManagedShunt`）；
- POSIX 下独立 `HOME=<absTmpRoot>/home`、`XDG_CONFIG_HOME`、`XDG_DATA_HOME`、`XDG_CACHE_HOME`（写入空 `.zshrc`）并删除 `BASH_ENV`、`ENV`；
- Chromium 路径按 `[process.env.CHROMIUM_PATH, '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium-browser']` 探测，未命中时回退 Playwright 默认通道。

### 5.3 同源两阶段插件安装种子（`seeding/plugin-seed.ts`）

1. `POST /api/plugins/external/preview` `{ source: "local:/abs/path/to/examples/plugins/<dir>" }`；
2. `POST /api/plugins/external/install` `{ source, expectedDigest: preview.packageDigest, grantedPermissions: preview.manifest.permissions, confirmPermissions: true, confirmTrustedHost: true }`；
3. 插件产物被原子复制到各 Worker 私有的 `$ATELIER_DATA_DIR/plugins/<id>/local-<digest>/` 运行，多 Worker 并发对仓库 `examples/plugins/` 零写操作。

### 5.4 运行期守卫与真实 `UiTheme` 双主题取证

- **守卫（`guards/runtime-guards.ts`）**：自动拦截 `console.error`、`pageerror` 与 `/api` `>= 500`；过滤导航/停机期长连接 SSE `/api/events` 与插件 WS 的正常 `AbortError`；提供 `await guards.expectErrors(action, matcher)` 作用域级反向断言（未触发预期错误则判败）。
- **双主题截屏（`evidence/theme-capture.ts`）**：默认切换 `['obsidian', 'midnight']`（`#f4f5f8` vs `#10151e`），同步 `localStorage`（`STORAGE_KEYS.uiTheme`）、桌面主题 RPC（若存在）与 `document.documentElement.dataset.theme`，断言 `--ui-background` 计算色值翻转并等待双帧 `requestAnimationFrame` 后截屏 attach，最后恢复原主题。

---

## 6. 标准插件 E2E 用例范例

```ts
/**
 * @file 验证 community.project-memory 插件的条目持久化与双主题真实渲染。
 * @implementation 通过同源种子绑定隔离项目并安装本地插件，在真实浏览器与真实插件 Worker 间验证新建、重载落盘与 obsidian/midnight 渲染。
 * @updated 2026-12-30T22:30:00+08:00
 */
import { expect, test } from '#e2e/fixtures.js';

test('项目记忆条目新建后跨页面重载保持真实 Worker 落盘持久化', async ({
  seedProject,
  seedPlugin,
  hostShell,
  projectMemory,
  step,
  captureThemes,
}) => {
  await step('绑定隔离项目并安装 community.project-memory 本地插件', async () => {
    const project = await seedProject({ name: 'memory-e2e-fixture' });
    await seedPlugin('project-memory');
    await hostShell.openProjectWorkspace(project.id);
  });

  await step('打开 memory-studio 面板并新建记忆条目', async () => {
    await hostShell.openPluginSurface('community.project-memory', 'memory-studio');
    await expect(projectMemory.root).toBeVisible();
    await projectMemory.createEntry({
      title: 'E2E 模块隔离准则',
      content: '跨模式统一走页面同源 API 种子与独立项目目录',
    });
    await expect(projectMemory.entryByTitle('E2E 模块隔离准则')).toBeVisible();
    await captureThemes('project-memory-entry-created');
  });

  await step('重载宿主页面并验证条目经真实 Worker 持久保留', async () => {
    await hostShell.reloadWorkspace();
    await hostShell.openPluginSurface('community.project-memory', 'memory-studio');
    await expect(projectMemory.entryByTitle('E2E 模块隔离准则')).toBeVisible();
  });
});
```

---

## 7. 全量门禁（`npm run check`）接线清单

1. **`package.json`**：
   - `devDependencies` 新增 `"@playwright/test": "1.66.0-alpha-2026-11-18"`；
   - `imports` 新增 `"#e2e/*": "./tests/e2e/*"`；
   - `scripts` 新增 `test:e2e`（`--project=web`）、`test:e2e:desktop`（`--project=desktop`）、`test:browser`（`--project=component`）、`test:e2e:report`。
2. **`tsconfig.json` 与 `tsconfig.tools.json`**：
   - 根 `tsconfig.json` 新增 `"exclude": ["tests/e2e/**"]`；
   - `tsconfig.tools.json` 的 `include` 新增 `"tests/e2e/**/*.ts"`，并在 `compilerOptions.paths` 补充 `"#e2e/*"`、 `"#server/*"`、 `"#shared/*"`、 `"#desktop/*"`（直接复用既有 `tsc:tools` 与 `cache-guard.mts` 缓存域）。
3. **`knip.json`**：
   - 顶层新增 `"playwright": { "config": ["tests/e2e/playwright.config.ts"] }`；
   - `paths` 新增 `"#e2e/*": ["./tests/e2e/*"]`；
   - `entry` 将 `"tests/**/*.{ts,mts}"` 收紧为 `"tests/**/*.test.{ts,mts}"`、`"tests/e2e/reporters/*.ts!"`、`"tests/e2e/specs/**/*.e2e.ts"`；
   - `project` 新增 `"tests/e2e/**/*.ts"`。
4. **`scripts/checks/import-boundaries/rules.mts`**：
   - `isTest` 扩展为 `/\.(?:test|spec|e2e)\.[cm]?tsx?$/`，并在 `self-test.mts` 补齐断言。
5. **`FORMAT_GLOBS`（`package.json` 与 `scripts/run-check.mts`）**：
   - `{desktop,server,shared,scripts,tests}/**/*.{ts,mts,cts,js,mjs}` 扩展加入 `tsx`。

---

## 8. 分阶段验收与回退路径

| 阶段                                             | 交付物                                                                                                                                                          | 机器可核验通过标准                                                                                                                                         |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **阶段 1：方式 A 全栈底座 + 双形态插件闭环**     | `server/main.ts` 1 行随机端口支持、第 7 节门禁接线、`tests/e2e/` 方式 A 底座与双报告器、宿主主题 + `community.project-memory` + `community.api-studio` 3 条 E2E | `npm run test:e2e` 全绿并产出 `e2e-summary.md` 与 `obsidian`/`midnight` 反差截图；`npm run check`、`npm run check:headers -- --base main`、`npm test` 全绿 |
| **阶段 2：方式 B（Electron 45 Ozone 无头驱动）** | `drivers/electron-runtime.ts` + `@desktop-only` 原生能力用例 + 阶段 1 用例跨模式配对复用                                                                        | 本机无 Xvfb 下 `npm run test:e2e:desktop` 静默全绿；无 Electron 沙盒自动优雅 skip `@desktop-only`                                                          |
| **阶段 3：L2 组件真样式层与旧胶水清理**          | 抽离 `frontend/src/test-utils/happy-dom.ts`；启用 `project: component` 分批迁移 29 个 `esbuild + .css: empty` 测试并退役 `scripts/test-runtime-hook.mts`        | `npm run test:browser` 全绿，`npm run test:frontend` 耗时下降，全量门禁通过                                                                                |

- **回退条件与路径**：全部新增测试代码收拢在 `tests/e2e/`，且未触碰生产 `dependencies`、数据库 Schema 或打包清单；若任一阶段需回退，仅需还原 `package.json`、`tsconfig*.json`、`knip.json` 对应条目并移除 `tests/e2e/`，既有 `npm test` 与 `scripts/smoke/*` 不受任何影响。

---

## 9. L2 组件测试提速引擎、公共封装套件与 L3 Surfaces 规范（阶段 3+ 演进）

在阶段 3 完成全部 29 个 `.browser.test.ts` 迁移与旧 `chromium.launch` 测试清零后，为避免后续新增浏览器测试重复编写样板代码或拖慢执行节奏，统一采用以下提速机制、公共封装 API 与分层编写规范。

### 9.1 L2 提速引擎（默认启用）

1. **共享 Vendor Import Map（`tests/e2e/component/vendor-cache.ts`）**：
   - 按 `package-lock.json` 哈希将 `react`、`react-dom`、`@radix-ui/*`、`@tanstack/react-query`、`lucide-react`、`i18next`、`react-i18next`、`@reduxjs/toolkit`、`react-redux`、`zod` 一次性预编译至 `test-results/.component-vendor-cache/<hash>/`（启用 `splitting: true` 确保单一 React 实例）。
   - `tests/e2e/drivers/component-bundle.ts` 通过静态 ESM 代理插件将 CJS `require()` 与 ESM `import` 统一指向浏览器 `<script type="importmap">`，避免每个测试冷打包大依赖；传入自定义 `esbuildPlugins` 劫持依赖时自动回退全量打包，也可通过 `useSharedVendor: false` 或 `ATELIER_E2E_DISABLE_VENDOR_CACHE=1` 显式关闭。
2. **`global-setup.ts` 按项目分流**：
   - 仅运行 `--project=component` 时跳过 `build:frontend` 与 `build:plugins`，只预热共享 Vendor 缓存。
3. **编译与挂载解耦 + 全局禁动画**：
   - `component-bundle.ts` 内部已将编译阶段与挂载阶段解耦，后续同文件多场景需要复用编译产物时可直接透出预编译句柄。
   - `tests/e2e/playwright.config.ts` 全局开启 `reducedMotion: 'reduce'`，消除 Radix 浮层过渡等待与点击抖动。

### 9.2 L2 公共封装套件（所有新增 `.browser.test.ts` 默认使用）

| 模块                     | 路径                                     | 职责与核心 API                                                                                                                                                                           |
| :----------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fixture 与错误守卫**   | `#e2e/component-fixtures.js`             | 注入 `mountBundle`、`apiRouter`、`allowPageErrors(pattern?)`；teardown 阶段默认断言 `pageErrors.length === 0`                                                                            |
| **声明式 HTTP/SSE 路由** | `#e2e/component/mock-api-router.js`      | `apiRouter.get/post/patch/delete/all()`、`apiRouter.defer(method, path, { predicate })`（可控挂起/释放/取消检测）、`apiRouter.sse(path)`（多窗口实时推流）、`apiRouter.requests(filter)` |
| **浏览器环境替身**       | `#e2e/component/browser-stubs.js`        | `installClipboardStub` / `readClipboardWrites`、`installDesktopRpcStub` / `setDesktopRpcRejectMethods` / `readDesktopRpcCalls`（均经 `page.addInitScript` 注入）                         |
| **浏览器侧标准挂载壳**   | `@/test-helpers/component-runtime-shell` | `renderAtelierComponent(element, { locale, theme, queryClient, tooltipProvider, reduxStore })`，默认包裹 `QueryClientProvider`（`retry: false`）与 `TooltipProvider`                     |

### 9.3 L3 Surfaces 封装规范（`tests/e2e/surfaces/`）

1. **按业务域薄封装，禁止 BasePage 继承树**：每个宿主区域或插件对应一个独立 Surface 类（如 `host-shell.ts`、`plugins/project-memory.ts`、`plugins/api-studio.ts`），仅暴露语义化动作与稳定 Locator 属性。
2. **选择器红线**：`.e2e.ts` 用例文件内禁止编写裸 CSS 选择器或脆弱结构路径；选择器统一收口到 Surface 内部，优先级为 `getByRole` > `getByLabel` / `getByPlaceholder` > 显式语义 `data-testid`。
3. **动作自带就绪断言，断言留在 Spec**：Surface 方法负责完成交互与等待状态稳定（例如弹窗可见/请求落盘），业务预期校验（`expect(...)`）保留在 `specs/**/*.e2e.ts` 中以保持失败定位清晰。
4. **双模式零分叉**：Surface 内不假设 Web 或 Electron 独有状态；涉及桌面原生桥接的差异化能力统一标记 `{ tag: '@desktop-only' }`。

### 9.4 L1 / L2 / L3 分层选型与最小模板

- **L1（纯 Node，`frontend/src/**/__tests__/*.test.{ts,tsx}`）**：纯函数、Reducer、Schema 校验、排序过滤、无 DOM 几何依赖的协议解析——毫秒级执行，禁止引入浏览器。
- **L2（组件浏览器，`frontend/src/**/__tests__/*.browser.test.{ts,tsx}`；由 `scripts/checks/architecture.mts` 强制收拢在所属域内直接子目录 `__tests__/`，禁止平铺或跨域迁移）**：真实 DOM 几何与遮挡、焦点管理与 `Escape` 栈、Radix Portal/Popover/Dialog 交互、IME 组合输入、SSE/WS 实时流与前端竞态取消。
- **L3（全栈端到端，`tests/e2e/specs/**/*.e2e.ts`）**：跨前后端持久化、真实插件安装与 Worker 子进程通信、双主题视觉取证、`@desktop-only` Electron 原生能力。

```ts
// L2 新增组件浏览器测试标准骨架
import { expect, test } from '#e2e/component-fixtures.js';

const ENTRY_CODE = `
  import { MyFeaturePanel } from '@features/my-feature/panel';
  import { renderAtelierComponent } from '@/test-helpers/component-runtime-shell';
  await renderAtelierComponent(<MyFeaturePanel projectId="p1" />, { locale: 'zh-CN' });
`;

test('my feature handles async submit and keyboard escape', async ({
  page,
  mountBundle,
  apiRouter,
}) => {
  apiRouter.get('/api/bootstrap', { csrfToken: 'fixture' });
  const pendingSubmit = apiRouter.defer('POST', '/api/my-feature/submit', {
    defaultPayload: { ok: true },
  });

  await mountBundle({ entryCode: ENTRY_CODE, onRequest: apiRouter.handler });
  await page.getByRole('button', { name: '提交' }).click();
  await pendingSubmit.waitForRequest();
  pendingSubmit.release();
  await expect(page.getByText('已保存')).toBeVisible();
});
```

### 9.5 本机 Self-Hosted Runner 协作闭环

- **工作流与指南**：`.github/workflows/local-e2e.yml`、`docs/guides/local-e2e-runner.md`。
- **受影响筛选与三档节奏**：`scripts/e2e/select-affected-tests.mts`（配合 `npm run test:browser:affected` / `npm run test:e2e:affected` / `npm run test:e2e:desktop:affected`）按 11 级优先级矩阵 + 文件级运行时反向依赖闭包（扫描生产代码与 `.browser.test.*` 内 `ENTRY_CODE`，排除纯 L1 单测与 `import type`）+ 同桶保底筛选变更影响面。
- **触发方式**：PR 打 `run-local-e2e`（默认 `affected`）或 `run-local-e2e-full`（强制 `all`）、`push: branches: [main]` 主干合入后智能全量兜底（纯文档秒跳），以及 `workflow_dispatch`；仅允许仓库所有者（`github.actor == github.repository_owner`）且非 Fork 分支触发，顶层 `permissions: {}`，`persist-credentials: false`。
- **加速与回传**：本机 Runner 复用 `node_modules`（按 `package-lock.json` SHA-256 校验跳过重复 `npm ci`）与 `test-results/.component-vendor-cache/`，通过 `ATELIER_E2E_WORKERS` 多核并行运行 L2 并将 `e2e-summary.md` 写入 `GITHUB_STEP_SUMMARY`、失败产物上传至 Artifacts。

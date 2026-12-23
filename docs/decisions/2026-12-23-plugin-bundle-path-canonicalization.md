# ADR：插件 bundle 产物模块路径注释规范化（根治跨环境重建漂移）

- **日期**：2026-12-23
- **状态**：已定稿（已实施）
- **关联文档**：`docs/plugin-development.md` 第 3 节、`scripts/build-plugins.mts`、`scripts/build-plugins-normalize.mts`
- **涉及模块**：`scripts/build-plugins.mts`、`examples/plugins/*/dist/`、`examples/plugins/*/worker/`

---

## 1. 问题与范围

`npm run build:plugins` 产出的 bundle（`dist/client/index.mjs` 与 `worker/index.mjs`）中，esbuild 会在每个内联模块前写入 `// <相对路径>` 形式的模块路径注释。该注释的基准目录是构建时的**进程 cwd**（JS API 可用 `absWorkingDir` 覆盖），且 esbuild **没有任何公开选项可以关闭或自定义这些注释**（`legalComments` 仅控制许可证注释）。

由此产生两类漂移：

1. **基准随 cwd 漂移**：在仓库子目录（如 `desktop/`）执行 `tsx ../scripts/build-plugins.mts` 时，同一源码产出 `// ../examples/plugins/...` 注释，与根目录构建产物不一致（本机实测复现）。
2. **依赖在基准目录外漂移**：2026-12-22 远程提交者在一个依赖位于 `../../../tmp/atelier-deps/` 的临时检出环境构建 `code-explorer-ide`，其产物内 62 行 `// ../../../tmp/atelier-deps/node_modules/lucide-react/...` 注释随提交入库，导致此后任何人在正常检出目录重建都会产生 62 行纯路径噪音 diff——这正是历史上反复出现 `chore(plugins): rebuild plugin bundles after sync` 提交的根源之一。

由于 `check:plugins` 门禁以「已提交产物 === 本机重建产物」逐字节比对，任何环境差异都会让门禁随机红灯，且 review 噪音掩盖真实变更。

**范围**：仅构建脚本的输出规范化；不改变插件分发格式（dist 仍入库）。

## 2. 查阅来源

- esbuild 官方 CHANGELOG/文档（经 Context7 `/evanw/esbuild`）：`absWorkingDir` 用于 JS/Go API 设定工作目录，路径解析与输出展示均以其为基准；检索未发现控制模块路径注释的选项。
- esbuild 内部 bundler 快照测试（`internal/bundler_tests/snapshots/`）：输出注释直接呈现相对工作目录的输入文件路径，佐证基准行为。
- 本机实验（2026-12-23，esbuild 0.28.2）：
  - 实验 A：`tsx scripts/build-plugins.mts code-explorer-ide` 分别在仓库根与 `desktop/` 下执行，产物注释分别为 `// examples/plugins/...` 与 `// ../examples/plugins/...`，确认基准为 cwd。
  - 实验 B：cwd 置于 `/tmp` 任意目录、`absWorkingDir` 设为仓库根构建，注释与根目录构建逐字节一致（`// examples/plugins/...`、`// node_modules/...`），确认 `absWorkingDir` 可固定基准。

## 3. 候选对比

| 方案                                   | 结论                 | 理由                                                                                                                                                                            |
| :------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A. `absWorkingDir: REPO_ROOT` 固定基准 | **采纳（必要一半）** | 一行配置消除 cwd 漂移；对依赖在仓库内的正常构建立即稳定                                                                                                                         |
| B. A + 后处理规范化依赖路径注释        | **采纳（完整方案）** | 仅 A 无法覆盖「依赖解析到基准目录外」的异构环境（如 tmp 检出）；将含 `../` 回溯且含 `node_modules/` 的注释截断到首个 `node_modules/` 段，使相同依赖版本下产物与依赖物理位置无关 |
| C. 删除全部模块路径注释                | 否决                 | 700KB 级 bundle 失去导航锚点；且后处理正则更易出错、信息损失不可逆                                                                                                              |
| D. dist 不入库（.gitignore）           | 否决                 | `check:plugins` 的 `--check` 逐字节门禁依赖已提交产物；Tier 2 插件分发格式本身以 `dist/client/index.mjs` 作为 `uiBundle` 安装加载，示例插件是实物样板                           |
| E. esbuild onLoad 插件改写路径         | 否决                 | 模块注释取自解析后的输入文件路径，onLoad 无法影响                                                                                                                               |
| F. 升级/替换打包器换取注释控制         | 否决                 | esbuild 无相关路线图；替换打包器代价与风险远超收益                                                                                                                              |

**B 的具体规则**：仅改写「整行注释且路径以 `../` 回溯开头且包含 `node_modules/`」的行，截断为从首个 `node_modules/` 起算的路径（如 `// ../../../tmp/atelier-deps/node_modules/lucide-react/dist/esm/x.mjs` → `// node_modules/lucide-react/dist/esm/x.mjs`）。插件自身源码与入口路径始终在仓库内，经 A 固定基准后天然稳定，不做改写。正则整行锚定，不触碰代码内容。

## 4. 结论与理由

在 `scripts/build-plugins.mts` 中：

1. client 与 worker 两类构建选项均显式设置 `absWorkingDir: REPO_ROOT`；
2. 新增纯函数模块 `scripts/build-plugins-normalize.mts`（`canonicalizeBundleModuleComments`），构建路径改为 `write: false` 后将规范化文本落盘，`--check` 模式对期望产物做同一规范化后再比对（避免未提交前误报漂移）；
3. `--watch` 开发模式维持 esbuild 直写：基准已被 A 固定，正常仓库内 watch 产物与规范产物一致；异构环境 watch 属开发态，由 `--check` 门禁兜底。

规范化函数独立成模块并配 `tests/build-plugins-normalize.test.ts` 单测（node:test），覆盖回溯截断、`node_modules` 起始路径不改写、代码行与 `// Built by ...` banner 不受影响等分支。

## 5. 验证与回退

**验证**：

1. `npm run build:plugins` 全量重建后 `git diff` 仅 `code-explorer-ide` 产物因旧 `tmp/atelier-deps` 路径被规范化而变化，其余插件产物逐字节不变（证明对正常构建零扰动）；
2. 在仓库子目录与根目录分别重建，产物逐字节一致（验证 A）；
3. `npm run check:plugins`、`tsc -p tsconfig.tools.json`、新增单测、`tests/workbench-plugins-scaffold.test.ts`、prettier 与 `check:headers` 全绿。

**回退**：revert 构建脚本与规范模块两个文件的提交并重跑 `npm run build:plugins` 即可恢复原行为；产物本身无格式依赖，新旧注释均能被宿主正常加载（注释不影响执行语义）。

**重新评估条件**：esbuild 未来若提供模块注释控制选项，可移除后处理正则，仅保留 `absWorkingDir` 固定基准。

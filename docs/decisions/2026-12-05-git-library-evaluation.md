# Git 访问库选型评估：不引入第三方 Git 库，保留系统 Git 薄封装

日期：2026-12-05
状态：已确认（仅调研，不改实现）

## 问题与范围

Windows 真机验收中，Git 工作区三个标签页全部失败，兜底文案为「操作失败。请检查系统 Git 和工作树后重试。」根因是 `server/modules/git/git-cli.ts` 把 Node 的 `os.devNull`（Windows 上为 `\\.\nul`）传给 `GIT_CONFIG_GLOBAL`/`core.hooksPath`/`core.attributesFile`，Git for Windows 拒绝访问该路径（`fatal: unable to access '\\.\nul': Invalid argument`），已用 `gitNullDevice`（Windows=`NUL`，POSIX=`/dev/null`）修复并加回归测试。

用户提出：是否有成熟的 Git 库可以直接使用，避免继续自行维护这类底层逻辑。本次评估覆盖四个候选：**simple-git、isomorphic-git、dugite、nodegit**，对照本项目实际使用到的 Git 能力面。

本项目对 Git 的使用不是简单的 status/commit：

- `status --porcelain=v2 -z` 自定义记录解析（重命名、未跟踪、嵌入仓库、submodule、忽略目录）；
- `worktree` 全流程（开发工作树、会话工作树、占用检测、回收），是右侧 Git 面板三个标签页之一；
- 索引级操作（`update-index`、多提交计划、丢弃改动、stash 面板）；
- **安全受限环境**：`safe.directory=*`、清空 hooksPath/attributesFile、`protocol.allow=never`、禁用系统与全局配置、`GIT_LITERAL_PATHSPECS=1`、禁止网络惰性拉取与终端提示；
- 发行约束：Linux 走系统包管理依赖，Windows 文档明确要求安装 Git for Windows；打包脚本 `scripts/windows/install.mts` 从 lock 闭包复制运行时依赖并逐个做 PE64 校验，不允许安装期联网下载。

## 查阅来源

- npm registry 元数据（2026-12-05 查询）：
  - `simple-git@4.1.0`（2026-11-16 发布，周下载约 1400 万，MIT，依赖系统 git 二进制）；
  - `isomorphic-git@1.45.1`（2026-12-04 发布，周下载约 332 万，MIT，纯 JS，零原生依赖）；
  - `dugite@3.3.3`（2026-11-10 发布，周下载约 6.6 万，MIT，GitHub Desktop 驱动）。
- 安全公告：CVE-2026-6951 / GHSA-hffm-xvc3-vprc（simple-git `<3.36.0`，`--config` 选项注入导致 `ext::` 协议 RCE，是 CVE-2022-25912 的不完整修复）；isomorphic-git 2026 年多起 checkout/cherry-pick 目录穿越与符号链接任意文件写入公告（CVE-2026-63395、CVE-2026-63478、CVE-2026-86017）。
- dugite 官方 README 与 npm 脚本：API 是 `exec(args, path)` 的系统 Git 等价 CLI，但 git 二进制由 `postinstall: script/download-git.js` 按平台从 GitHub Releases 联网下载（embedded git）。
- isomorphic-git 1.45.1 类型导出：无 worktree API；状态模型为 `statusMatrix`；无 GPG 签名；stash 为单一导出。
- 成熟项目对照：**GitHub Desktop** 用 dugite（因其不能假设用户装了 Git）；**VS Code** 至今自行封装系统 `git` CLI（参数数组 + 环境控制 + 输出解析），与本项目同一路线。

## 候选对比

| 维度 | simple-git | isomorphic-git | dugite | nodegit |
| --- | --- | --- | --- | --- |
| 模型 | 系统 git 进程的 Promise 封装 | 纯 JS 重写 Git | 内嵌官方 git 的 CLI 封装 | libgit2 原生绑定 |
| worktree | 透传 raw args，无数据模型 | **无 API** | 透传 CLI 参数 | 部分支持，原语级 |
| porcelain v2 / 重命名解析 | 不覆盖，仍需自解析 | 无（`statusMatrix` 模型不同） | 不覆盖 | 无对应 |
| 索引/stash/丢弃 | raw 透传，安全环境仍需自设 | stash 有，索引模型差异大 | 透传 CLI 参数 | 有但行为差异多 |
| 受限安全环境 | 库不管，仍须自行注入全部 `-c`/env，**本次 NUL bug 一样会发生** | 无 hooks/协议/全局配置的对应控制点 | 库不管，仍须自行注入 | 大部分无对应 |
| 发行适配 | 纯 JS 小包，可入 lock 闭包 | 纯 JS，可入闭包 | postinstall 按平台联网下载数十 MB git 归档，需重写闭包与 PE 校验 | 原生编译/prebuild，三端发行负担最大 |
| 安全记录 | 2022、2026 两次选项注入 RCE（解析层即攻击面） | 2026 多起打开他人仓库即触发的路径穿越/符号链接写入 | 上游为官方 git，封装层薄 | 维护停滞，历史 CVE 修复慢 |
| 维护活跃度（2026-12） | 活跃 | 活跃 | GitHub Desktop 驱动，更新低频 | 基本停更 |

## 结论与理由

**不引入新的 Git 库，保留 `server/modules/git/git-cli.ts` 的系统 Git 薄封装（VS Code 路线）。**

1. **库消除不了本次故障所属的底层逻辑。** `\\.\nul` 错误来自项目自有的安全环境配置，而不是 spawn/管道/编码原语：simple-git、dugite 都不负责设置 `GIT_CONFIG_GLOBAL`、hooksPath、`protocol.allow`，换成它们仍要写同一套 env，同类平台差异仍要自己踩。真正的修复只是集中为一个跨平台常量（`gitNullDevice`）。
2. **纯 JS 方案（isomorphic-git）能力面不够。** 右侧面板核心依赖 worktree 与 porcelain v2 语义（重命名、嵌入仓库、submodule、忽略匹配），isomorphic-git 无 worktree API、状态模型不兼容、无提交签名；且 2026 年连续多起「打开/检出不可信仓库」任意文件写入公告，与本项目打开任意用户目录的场景正面冲突。
3. **dugite 的内嵌 Git 与发行模型冲突。** 它的 postinstall 联网下载 git 归档，违反 `scripts/windows/install.mts` 的离线 lock 闭包与 PE64 校验，也会给每平台增加数十 MB 体积；本项目已明确把 Git for Windows 列为前置软件，没有「免装 Git」诉求。仅当未来决定开箱免装 Git 时，dugite 才是唯一对齐候选，届时需单独立项重做发行闭包与体积预算。
4. **simple-git 只省样板、不省风险。** 现有 `execFile` 参数数组已经零 shell 解释、跨平台可用（补 `windowsHide` 后无窗口）；simple-git 的高层解析不覆盖本项目用到的 porcelain v2/worktree 输出，迁移后大量调用仍走 `raw()`，却引入它的选项解析层与 RCE 历史（攻击面净增加）。nodegit 原生绑定与三端发行要求冲突且维护停滞，直接排除。

## 补强措施（低成本、针对真正缺口）

这次 bug 能逃逸到真机，根因是 Git 集成测试只在 Linux 跑（`tests/git-commit-plan-*.test.ts` 依赖 bwrap/Linux 文件语义），Windows CI 只跑 `test:cross-platform`。建议后续：

1. 把 `git-cli.ts` 的受限配置数组与环境对象构造抽成纯函数导出，在 `tests/platform-primitives.test.ts` 增加断言：Windows 下不出现 `\\.\nul`、统一为 `NUL`；安全项（`protocol.allow=never`、`GIT_LITERAL_PATHSPECS` 等）逐平台齐全。
2. Windows 安装态冒烟清单保留 Git 三标签页（文件变动/分支与提交/工作树）实机检查（已写入 `docs/windows-source-build.md` 故障排查表）。

## 验证与回退条件

- 已完成的修复验证：用服务端相同受限环境直跑 `LocalGit.open` + `readGitStatus`，两个绑定项目（atelier-handoff、dify）均成功；`tsc --noEmit`、Prettier、文件头检查、`npm run test:cross-platform`（68 项，新增 1 项回归）通过；打包产物中确认修复存在。
- 后续补强验证：新增纯函数测试纳入 `npm run test:cross-platform`，在 Windows 与 Linux 均为免仓库、免二进制的纯单测。
- 回退：本决策不强制代码变更；已落地的 NUL 修复如需回退，仅还原 `gitNullDevice` 四处引用即可，无 schema 与数据变更。

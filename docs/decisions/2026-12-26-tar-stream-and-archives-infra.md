# 引入 `tar-stream` 统一替换两套手写 512B TAR 解析并下沉归档基础设施（Wave 4A · T13）

- **关联阶段与计划**：[2026-12-25 架构加固与模块化总决策](./2026-12-25-architecture-hardening-and-modularization.md) · [执行计划 T13](../superpowers/plans/2026-12-25-architecture-hardening-and-modularization.md)
- **决策日期**：2026-12-26

## 1. 问题与范围

当前仓库在两个彼此独立的目录中维护了两套手写的 512 字节 TAR 二进制头解析器：

1. `server/http/projects/archive-tar.ts`（339 行）与同目录 `archive-preview.ts`（239 行）、`archive-common.ts`（257 行）：合计 835 行归档解析与安全校验逻辑直接堆积在 HTTP 路由层 `server/http/projects/` 下。
2. `server/modules/editor-extensions/tar-stream.ts`（337 行）：另一套手写 512B USTAR / PAX / GNU LongLink 解析器，且缺少 GNU base-256 扩展尺寸支持（仅实现 `parseOctal`）。

**本次范围**：
- **Phase A**：在 `package.json` 引入 `tar-stream`（`3.3.0`，MIT）与 `@types/tar-stream`（`3.1.5`）；将 `archive-{common,tar,preview}.ts` 下沉至 `server/infra/archives/`，`server/http/projects/` 仅保留薄 HTTP 响应适配层。
- **Phase B**：仅使用 `tar-stream` 替换上述两套手写 512 字节 TAR 解析层，统一收口到 `server/infra/archives/` 公共解析器；**严格保留** `.tar.gz` 的 `createGunzip()`、`.tar.xz` 的 `spawn('xz', ['-dc', '--', archivePath])` 外部流式解压管道、子进程退出码/stderr 校验、尾部解压字节上限熔断、防 Zip-Slip / 符号链接与硬链接拦截，以及总条目数与字节预算上限守卫。

## 2. 查阅来源（已读源码）

- **`mafintosh/tar-stream` `3.3.0`**（本地已安装并实际阅读源码 `node_modules/tar-stream/extract.js` 与 `node_modules/tar-stream/headers.js`）：
  - `headers.js:decode`：校验 512B 头校验和，支持 USTAR `prefix/name`、GNU/oldgnu、`allowUnknownFormat`、以及 `decodeOct` → `parse256`（源自 `npm/node-tar` 的 GNU base-256 正/负扩展尺寸解码）。
  - `headers.js:decodePax` & `extract.js:validatePax`：按 UTF-8 字节偏移解析 PAX 扩展记录，自动拒绝包含 `\0` 空字节的 `pax.path` 与 `pax.linkpath`。
  - `extract.js:_consumeHeader`：统一处理 `gnu-long-path`（`L`）、`gnu-long-link-path`（`K`）、`pax-header`（`x`）、`pax-global-header`（`g`），并将单扩展头体积限制在 `MAX_HEADER_SIZE = 4 MiB`；在 `_final` 校验 `this._missing === 0 && this._buffer.buffered === 0`，截断流会自动报 `Unexpected end of data`。
  - **源码核查发现的边界行为**：
    1. `headers.js:103` 先执行 `const type = toType(typeflag)`，再在 `headers.js:132` 修正尾斜杠目录 `typeflag = 5`，因此上层仍需同时判断 `header.type === 'directory' || header.name.endsWith('/')`。
    2. `tar-stream` 的 `Extract` 不会在遇到 1024 字节全零块后立即停止消费，而是继续扫描后续 512 字节块直至流结束；若 `.tar.xz` 存在尾部非零压缩炸弹，必须在输入流进入 `tar-stream` 前加总流字节预算闸门（或在提取结束后保留受限排空与 `SIGKILL`），确保超大尾部流触发 `413 FILE_TOO_LARGE` 而非误判为普通头错误或无限耗尽内存。
- **`@types/tar-stream` `3.1.5`**（已读 `node_modules/@types/tar-stream/index.d.ts`）：提供完整 `Headers`、`Extract`、`ExtractOptions`、`Pack` 类型声明，无 `any` 泄漏到业务签名。
- **`npm/node-tar`（对比候选）**：自带文件系统落盘、chmod/chown、symlink 创建与路径过滤，耦合过重，且无法无缝复用 Atelier 现有的只读预览（不落盘、仅按需抽取单条目）以及 `.tar.xz` 外部 `xz -dc` 子进程生命周期与错误语义。

## 3. 候选对比

| 方案 | 优点 | 缺点 / 风险 | 结论 |
| --- | --- | --- | --- |
| **保留两套手写 512B 解析器** | 零外部依赖 | 676 行重复二进制解析代码；扩展安装侧缺 GNU base-256；维护与边界修复需双改 | 淘汰 |
| **`npm/node-tar`** | 功能齐全 | 强耦合落盘行为，不适合无盘预览与自定义 `xz -dc` 管道，包体积与攻击面大 | 淘汰 |
| **`mafintosh/tar-stream@3.3.0`** | 纯流式 TAR 解析（MIT、零原生绑定），天然覆盖 USTAR / GNU base-256 / GNU LongLink / PAX，可统一服务“只读预览扫描”和“安全流式落盘” | 不含 gzip/xz 解压与路径/字节预算策略，需在 `server/infra/archives/` 封装安全边界 | **采用** |

## 4. 结论与理由

1. 采用 `tar-stream@3.3.0` + `@types/tar-stream@3.1.5` 仅替代 512B TAR 头部与数据块切分解析层。
2. 在 `server/infra/archives/` 建立公共归档基础设施：
   - `archive-common.ts`：共享路径归一化（Zip-Slip 拦截）、只读文件打开与 ZIP 流读取原语。
   - `archive-tar.ts`：基于 `tar-stream` 的公共 TAR 流式解析器，同时提供只读扫描/单条目提取（`scanTarStream` / `listTarEntries`）与安全流式解包（`extractTarReadableStream` / `extractTarGzStream` / `extractTarXzStream`），严格保留 `createGunzip()`、`spawn('xz', ['-dc', '--', archivePath])`、退出码/stderr 校验、符号链接/硬链接策略及条目数/字节预算即时熔断。
   - `archive-preview.ts`：纯基础设施层的归档列表与单条目读取，不依赖 `node:http`。
3. `server/http/projects/archive-preview.ts` 收敛为薄 HTTP 适配层，仅负责写出 `200` 响应与 `Content-Security-Policy: sandbox` / `X-Content-Type-Options: nosniff` / `Content-Disposition` 响应头。
4. `server/modules/editor-extensions/tar-stream.ts` 收敛为对 `server/infra/archives/` 公共解包原语的薄转发层，消除重复手写实现。

## 5. 验证与回退条件

- **验证**：原有归档预览（`tests/project-archive-pptx.test.ts`）与扩展安装（`tests/editor-extensions-t62-release-installer.test.ts`、`tests/editor-extensions-tar-error.test.ts`）全量通过；新增回归测试覆盖 GNU base-256 扩展尺寸、PAX 长路径/符号链接拦截、以及超大归档字节预算超限即刻中断；`npm run check`、`npm run check:headers`、`npm run test:cross-platform` 全绿。
- **回退条件**：若 `tar-stream` 在真实扩展包（含旧式非标准 tar 头或特殊 PAX 记录）中出现兼容性回归且无法通过 `allowUnknownFormat` 或前置适配解决，可单独回退 Phase B 提交恢复手写解析器，同时保留 Phase A 的 `server/infra/archives/` 模块下沉结构。

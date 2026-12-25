# Node 运行时基线升级到 26.13.1 与版本钉版分层

## 问题与范围

- 仓库存在多处 Node 版本声明且互相漂移：`.node-version` 与 CI 为 `24.21.0`，本机 mise 已切到 `26.13.1`（`arkcli` 仅安装在 `26.13.1`，`mise use node@26.13.1` 生成 `mise.toml`），打包脚本 `scripts/linux/package.mts`、`scripts/package-platform-preview.mts`、`scripts/windows/install.mts` 各自硬编码 `24.21.0`。
- 用户疑问：仓库版本是否需要强制到某个固定版本。结论是**按用途分层**：
  - **发行运行时（打进安装包的 Node）必须精确钉版**：`scripts/linux/package.mts` 会校验 Node 二进制 `process.versions.node` 字面量、Node 发行版 `LICENSE` 的 SHA-256、staged Node 的终端探针版本；范围版本会让安装包内容不可复现、许可证与审计哈希失效。Windows 安装脚本的 `PREFERRED_NODE_VERSION` 同理作为 CI 对齐基线。
  - **开发/CI 环境无需在多处重复写死**：以 `.node-version` 为唯一来源，CI 改用 `actions/setup-node` 的 `node-version-file: .node-version` 读取，避免再次出现两处漂移。`.node-version` 自身仍写具体版本（fnm/mise 的标准用法），但只需维护这一处。

## 改动

1. `.node-version`：`24.21.0` → `26.13.1`（与 `mise.toml` 一致）。
2. `scripts/linux/package.mts`：`NODE_VERSION = '26.13.1'`，`NODE_LICENSE_SHA256` 更新为 Node 26.13.1 发行版 LICENSE 哈希 `8e603aa87c70d36e497004f0dec63111511cb61b7d65ace12e10ea791599286c`（取自本机 mise 安装的官方发行版 LICENSE）。
3. `scripts/package-platform-preview.mts`：`nodeVersion = '26.13.1'`。
4. `scripts/windows/install.mts`：`PREFERRED_NODE_VERSION = '26.13.1'`。
5. `.github/workflows/dependency-checks.yml`：两处 `node-version: "24.21.0"` 改为 `node-version-file: .node-version`（单一来源）。`openwiki-update.yml` 的文档自动化任务保留 `node-version: "24"`，与项目构建无关。
6. `docs/windows-source-build.md`：前置 Node 版本说明更新为 26.13.1。

## 验证与回退

- 本机 Node 26.13.1 身份：`version=26.13.1 arch=x64 platform=linux glibc=2.44`，`process.versions.modules=147 napi=10`。
- 原生依赖兼容性：`better-sqlite3`（N-API prebuild `linux-x64.node`）在 Node 26.13.1 下建表/插入/查询通过；`@napi-rs/keyring` 可正常导入。
- 静态检查：`tsc --noEmit`、`npm run check:tools`、Prettier、文件头检查通过。
- 回退：将上述 6 处版本号与 LICENSE 哈希改回 `24.21.0` / `5888dbb9...` 即可；`mise.toml` 可删除或改回。
- 未在本次执行完整 `npm run package:linux` 打包与安装态验收（需要构建产物与 makepkg），升级发行基线后建议按既有发行流程复验一次。

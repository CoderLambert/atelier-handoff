# Linux x64 安装件与跨引擎运行验收

2027-01-01 · [ATELIER-107](http://127.0.0.1:8091/atelier/browse/ATELIER-107/) · [用户指南](../../../guides/agent-interop.md) · [故障恢复](../../../guides/agent-interop-recovery.md)

[编辑器实测](editor.md) · [脱敏输出及失败用例清单](runtime.txt) · [恢复演练](../resilience/README.md)

## 环境和范围

以 `ab549b7d` 加 IA20 的委派中断恢复修复（产品源码与主线 `565f564e` 一致）构建。运行 `npm run desktop:build`、`npm run check:bundle` 和 `node --import tsx scripts/linux/package.mts`，均退出 0。Node 26.13.1，SDK 0.3.358，SDK CLI 2.1.358，Codex CLI 0.180.0。入口 gzip 49.19 KiB，初始图 gzip 384.67 KiB，9 个初始分块，未引入禁止的大包。

| 产物                               |      字节 | SHA-256                                                            |
| ---------------------------------- | --------: | ------------------------------------------------------------------ |
| atelier-0.2.0-1-x86_64.pkg.tar.zst | 342269405 | `90f6351618b1f455e273ccf8fe28a8ed0b5f5357b01e33a7b6a5b9da7ec0d70a` |
| atelier-0.2.0-linux-x64.tar.zst    | 341456986 | `ab75db97f39760389975dd95a972f68fa74e828a67d250411d758ae708a6ed5f` |

解包系统包到临时目录，从其中的 `opt/atelier/atelier` 启动。Electron 报告已打包、版本 0.2.0。用独立 HOME、用户配置、项目、SQLite 和 Xvfb，网络命名空间仅启用回环。未替换菜单版、未验证系统包管理器升级、未请求付费模型。真实 SDK 和 CLI 使用本地脚本生成的模型响应，未评价模型自主规划能力。Copilot ACP 另由真实 CLI 的隔离集成测试覆盖，未在本次安装件中启用。

## 在实际运行时验证

通过 Electron 页面调用配对的 HTTP 与 WebSocket 接口。驱动程序按待审批记录的种类、目标和版本提交测试决策。安装件内执行工具和产生回执，审批不是由真实用户点击。编辑器场景单独通过图形界面操作。下表为修复后的一次实测，从发送返回到轮次结束，以 80 ms 轮询观测，包含审批和本地响应，不代表线上模型延迟。

| 场景                 | 结果                                                                                                                                                                            |    耗时 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------: |
| Codex 操作终端及插件 | 接入 120 × 24 PTY，批准算式命令后看到 743。拒绝创建标记文件的命令，终端无对应输入、磁盘无标记。读取示例 Worker 一次成功，第二次在授权期间禁用插件，模型请求中无第二份成功结果。 | 2077 ms |
| Claude 委派给 Codex  | 批准委派和显式回信，父运行取得指定结果，任务已完成且仅一条回信。                                                                                                                | 2084 ms |
| Codex 委派给 Claude  | 反向使用新任务 ID 读取回信，拒绝把历史任务当作本轮结果，协作视图无私有子会话正文。                                                                                              | 1346 ms |

关闭窗口后核对隔离进程集合为空。对应回环场景见 [Codex 宿主测试](../../../../tests/interop/codex-host.test.ts)、[两种委派方向](../../../../tests/interop/composition.test.ts)和[项目插件夹具](../../../../tests/interop/fixtures/project-plugin.ts)。在只允许回环的测试环境运行以下命令，执行前确认两个 CLI 路径、安装版本和临时目录权限。

```sh
node_bin=$(node -p process.execPath)
test_home=$(mktemp -d)
mkdir -p "$test_home/.codex"
env -i HOME="$test_home" CODEX_HOME="$test_home/.codex" SHELL=/bin/bash PATH=/usr/bin:/bin \
  ATELIER_TEST_ACP_BIN=/usr/bin/copilot ATELIER_TEST_CODEX_BIN=/usr/lib/openai-codex/bin/codex \
  unshare -Urn sh -c 'ip link set lo up && exec "$1" --import tsx --test --test-concurrency=3 tests/interop/*.test.ts tests/agent-runtime-adapter.test.ts tests/run-mcp-tools.test.ts tests/session-evidence-resume.test.ts' _ "$node_bin"
```

## 全仓复核

`ab549b7d` 的 `npm test` 在后端阶段退出 1。单独执行后续前端和插件测试。以下是原始计数，未用重跑结果覆盖。

| 测试       | 通过 | 失败 | 跳过 |
| ---------- | ---: | ---: | ---: |
| 后端及共享 | 2890 |   13 |   19 |
| 前端       |  898 |    9 |    1 |
| 示例插件   |  159 |    0 |    0 |

- 两项 PTY 测试受全新 HOME 中 zsh 首次配置提示影响。临时 HOME 创建空 `.zshrc` 并对该目录设置 `ATELIER_TEST_KEEP_HOST_HOME=1` 后，HTTP 重连及插件环境隔离均通过。
- 用相同 Node、依赖和测试脚本在选择器合并前的主线 `68a6395a` 对照失败文件，115 项后端中 11 项失败。前端 9 项失败。按路径、测试名称和错误首行逐项比对一致。另对照模块开工前的 `3464edc5`，会话内边距断言的变化来自并行改版 `fe6bae00`。
- 后端涉及 API Studio、检查器夹具、代码浏览器、搜索、规则注入、时间线及会话样式。前端涉及代码与 Schema 预览、浏览器授权、Diff 和工单。存量问题见 [ATELIER-145](http://127.0.0.1:8091/atelier/browse/ATELIER-145/)。本次未跳过这些失败、未修改原断言或放宽门禁。

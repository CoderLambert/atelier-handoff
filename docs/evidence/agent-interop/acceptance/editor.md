# IA19 · Linux 安装件的编辑器诊断交接

2027-01-01，ATELIER-107。工作树 `atelier-ia19` 从 `ab549b7d` 开始。复验使用该基线加 IA20 的 `delegation.ts` 恢复补丁，解包 `atelier-0.2.0-1-x86_64.pkg.tar.zst` 后运行安装件，SHA-256 为 `90f6351618b1f455e273ccf8fe28a8ed0b5f5357b01e33a7b6a5b9da7ec0d70a`。

## 结果

- Playwright 驱动真实 Electron 45.4.1 窗口，Xvfb 1440 × 900，随包 Node 26.13.1，真实 Codex CLI 0.180.0 和 LSP。Responses 仅回环模拟，无真实模型或账号。通过本机 API 初始化项目、Claude 空会话及额外安装的仓内示例插件 `community.code-explorer-ide` 2.1.0，预览摘要为 `fdc01b21ef76721859e09d1a2c36aa9c5fa23e677f3f19299d743485beb81553`。
- 在引擎菜单创建 Codex 会话，输入 30 字节草稿。打开 36 字节的 `file.ts`，从 Monaco 的 TS2322 标记按 Ctrl+.，选择发给 AI。预览默认未勾选代码，投递体无片段。四个模型请求均无源码行和草稿，正文长度依次为 46074、47542、47842、49015 字节。
- 两轮分别点击允许本次操作，审批前无宿主工具记录，批准后每轮仅执行一次。第 2、4 次请求按 `call_1`、`call_3` 解析 `function_call_output`，宿主调用 ID、状态和完整结果与本地记录相同。两个运行均在目标会话。重启后草稿原样保留，重放请求数为零。
- 用户在编辑器将字符串改成数字 42 并按 Ctrl+S，红色标记消失。重启后主动用复查请求替换草稿。工具结果从 TS2322 一条变为零条，两次均匹配磁盘摘要。**外部语言服务没有提供诊断版本，两次均为 stale。** 修复由仓库锁定的独立 TypeScript 7.1.2 编译器复核，修复前仅报 TS2322，退出码 2，修复后无诊断，退出码 0。

| 单次样本 | 主窗口 DOM 就绪 | 允许至核对回执 | 采样 RSS 峰值 | 退出检查 | 残留进程 |
| -------- | --------------: | -------------: | ------------: | -------: | -------: |
| 初次启动 |         1230 ms |         327 ms |   2190036 KiB |    78 ms |        0 |
| 重启复查 |         1282 ms |        1338 ms |   1999064 KiB |    62 ms |        0 |

打开文件至错误标记 1205 ms，保存至标记消失并核对磁盘 802 ms。每 250 ms 统计同一隔离网络命名空间较启动前新增的进程，包含 Electron、Node、Shunt、Codex 与语言服务。RSS 相加含共享页重复计数。

## 复现与清理

在仓库根使用 Node 26、已安装的仓库依赖、已构建的示例插件、可信的 `/usr/bin/codex` 和上述安装包。需要本机已缓存两项 npm 依赖、用户命名空间、ip、Xvfb、xauth 与 bsdtar。将 `PACKAGE` 指向安装包。

```sh
set -eu
node --import tsx --test tests/interop/acceptance.test.ts
sample=$(mktemp -d)
mkdir -p "$sample/installed" "$sample/home" "$sample/workspace"
bsdtar -xf "$PACKAGE" -C "$sample/installed"
printf '%s\n' 'export const value: number = "bad";' > "$sample/workspace/file.ts"
printf '%s\n' '{"compilerOptions":{"strict":true,"noEmit":true,"types":[]}}' > "$sample/workspace/tsconfig.json"
printf '%s\n' '{"private":true,"name":"isolated-lsp-fixture","version":"1.0.0","dependencies":{"typescript":"5.9.3","typescript-language-server":"6.1.0"}}' > "$sample/workspace/package.json"
npm install --prefix "$sample/workspace" --ignore-scripts --offline --no-audit --no-fund
env -i PATH=/usr/bin:/bin HOME="$sample/home" unshare -Urn sh -c '
  ip link set lo up && exec xvfb-run -a -s "-screen 0 1440x900x24" "$1" --import tsx scripts/e2e/interop/editor.e2e.mts "$2" "$3" "$4"
' _ "$(node -p process.execPath)" "$sample/installed/opt/atelier/atelier" "$sample/workspace" "$sample/screens" > "$sample/editor.log" 2>&1
cat "$sample/editor.log"
```

四项离线断言覆盖错误码、结果时效、错投、截断、重复和旧回执。安装件脚本另生成八张截图，失败时保存失败窗口。测试自动关闭窗口与回环服务，删除临时项目、配置、数据根和 profile。核对日志和截图后可删除本次 `sample` 目录。回退仅移除验收用例，无产品和数据格式变更。

# ATELIER-62 · 单窗格与分屏共用 Vim 命令分发

分支 `workbench/vim-dispatch/refactor/shared`，基线 main 45a39c76。与 Gemini 的调度改造分别验收，不依赖 P3 才能使用。

## 真实任务与代码来源

ATELIER-164 的隔离 Atelier 通过 GPT-6.2 Sol 调度项目专属 Gemini Web MCP，提交十条命令的类型、回调签名和分派要求，后续追问穷尽检查和关闭回调的行为测试。三份远端作业均返回任务模式、同一会话和完成状态。只提交任务必要的纯文本，没有上传项目文件或赋予远端工作树写入权限。

- 将首轮回答的 `switch (command)` 至 `default` 末尾与 [vim-commands.ts](../../examples/plugins/code-explorer-ide/src/client/code-viewer/vim-commands.ts) 比对，去空白后相同，SHA-256 为 `72545ced057a6da15f181e7c6804efb8edfcdc3f40af118afbf0cfba201b1c99`。
- 复用 SDK 的 `AtelierEditorVimCommand` 联合类型，保留 `never` 检查。本地接入最新宿主回调和两种布局各自的关闭逻辑。Gemini 给出的 Vitest 示例仅用于审阅，实际测试沿用仓库已有测试工具。
- 单窗格与分屏共用速查弹窗。分屏关闭核对当前组和文件，保留共享脏缓冲与最后视图关闭确认。宿主在异步保存完成时再校验项目、文件、模型和锁，防止 `:wq` 切换后关掉另一个文件。

## 验收

基线暴露分屏速查缺失、旧回调关错组。另用真实 Vim 命令处理器和受控写盘模拟复现保存中切换文件误关。修复后插件定向 40 项、宿主 Monaco 与 Vim 定向 20 项通过，覆盖十条命令、旧组和同组旧路径、共享脏文件以及正常和切换文件时的 `:wq`。本地 Code Explorer 客户端和 Worker 构建校验、前端与插件类型检查、格式、静态检查、维护头和 `npm run check` 12 项通过。未做日用安装或发布。

手工复核时在单窗格及分屏打开 Vim 速查，再让两组显示同一脏文件，关闭活动组后应保留另一组内容。最后视图关闭须出现确认。写盘期间切换文件，新的文件应保持打开。

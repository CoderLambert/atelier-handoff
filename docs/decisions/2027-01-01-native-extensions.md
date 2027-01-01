# ATELIER-160 · 原生扩展的信任范围

核对 [0.180.0 app-server](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/src/protocol/common.rs)、本机实验 schema 的 skills/list、plugin/installed、mcpServerStatus/list、hooks/list 以及现有 personalOverrides 与授权回执。原有插件只投影技能目录，不执行插件或钩子。

操作员同时指定 ATELIER_CODEX_BIN、ATELIER_CODEX_HOME、ATELIER_CODEX_TRUSTED_PROJECT 三个绝对路径，表示允许该专用配置和指定项目的原生扩展运行。信任范围包括该项目配置、已启用插件、原生 MCP 服务与 CLI 已信任的钩子，它们可在模型沙箱以外执行。只对可控项目和已审查的本地配置使用。不自动接受 CLI 的 hook 信任挑战，不把个人目录当专用配置。按规范路径、目录身份及配置隔离；当前显式配置不用于其他项目、子目录或工作树。原有线程不能静默升级。移除变量并重启撤销，新旧配置互不冒用。

继续保留 atelier 服务名和工作台逐次审批。只向前端返回有界名字、来源类别及状态，不传命令、地址、参数、路径或账户。目录部分缺失明确标记。UI 不代用户安装、登录或启用第三方代码。实际验收使用断网隔离、临时专用 HOME 与受控无害样例。无 SQLite 迁移。

## 验收与残余风险

在 Linux 隔离网络、全新 HOME 与本机 Responses 替身中，用真实 0.180.0 CLI 列出测试插件 safe@lab、技能 safe:hello、demo MCP。对 demo:ping 的拒绝未产生动作，明确批准后才写入测试标记。sessionStart 钩子保留 untrusted，未代替用户签署信任，也未验证已信任钩子执行。UI 验收使用 HTTP 替身。未借用个人账号和安装目录。

启用信任代表授权整个专用配置和项目，包括后续配置变化。启动前重新核验目录身份不等同于文件不可变或操作系统隔离。不能用于可能被不可信进程改写的项目。原生审批与工作台票据分开核验，第三方服务无法核销工作台授权。

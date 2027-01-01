# Orca 原包抽样 · P2

2027-01-01 从官方和社区 catalogVersion 2 目录按发布顺序合并。官方 52 项，社区 1882 项。取各条目首个发行版，按 data、declarative、sandboxed-ui、trusted-worker 顺序，用 Python Random(126) 对每组分别 sample 5 项。此分层样本用于检查不同执行方式，不按市场占比外推。

每个链接固定到对应提交。下载源码归档，仅读取普通源码和清单文件，不安装依赖、不运行上游 Worker。对照目录核实 20 个清单的版本。逐项在独立目录运行 `node --import tsx scripts/orca/inspect.mts <原包目录>`。P2 在新增转换器之前给出的建议为 0 项直接转换、15 项补充公共支持、5 项需要专属适配。这是当时的静态估计，后续以当前版本重新分析为准。

| 样本 | 版本 | 类型 | P2 建议 | 读取限制 |
| --- | --- | --- | --- | --- |
| [xidoke.showroom](https://github.com/stablyai/orca-community-mirror/tree/121ed3e25e8f25b8f554a81f8c65ad3829bd707a) | 1.0.0 | data | 补公共支持 | 未报读取限制 |
| [stablyai.orca-one-dark-pro-theme](https://github.com/stablyai/orca-plugins/tree/3ad7e2c36acf9fabb4148b99359dca95d345ba4c/plugins/one-dark-pro-theme) | 1.0.0 | data | 补公共支持 | 未报读取限制 |
| [yyxxd.onyx](https://github.com/stablyai/orca-community-mirror/tree/06b33ed4ab704f0e3704fcf6bb614cf0cf4e9666) | 0.1.4 | data | 补公共支持 | 未报读取限制 |
| [renanleonel.vesper-theme](https://github.com/stablyai/orca-community-mirror/tree/234f7e759f6ce9bc7a9bf9ee304e7bb1857b84b7) | 0.1.0 | data | 补公共支持 | 未报读取限制 |
| [feifeifeimoon.neo-brutalism](https://github.com/stablyai/orca-community-mirror/tree/7a77d43254ccd7094b889c3f648011da46943ec6) | 1.0.1 | data | 补公共支持 | 未报读取限制 |
| [mattgagliardi.agent37-sandbox](https://github.com/stablyai/orca-community-mirror/tree/95f4daea19a7a7b8fea103cb6b282b83b405cead) | 0.1.0 | declarative | 补公共支持 | 未报读取限制 |
| [chloebian-cyber.boxlite-cloud](https://github.com/stablyai/orca-community-mirror/tree/db54f62287184ad658f241bb35ce78773983d87e) | 0.2.0 | declarative | 补公共支持 | 未报读取限制 |
| [kay-pcplace.pc-place](https://github.com/stablyai/orca-community-mirror/tree/8cd31964457de865f339d73854e205c5e426fdbd) | 0.1.1 | declarative | 补公共支持 | 未报读取限制 |
| [witzwp.cubesandbox](https://github.com/stablyai/orca-community-mirror/tree/1ad5dab74fcb940f117a8736bce846a303ffb859) | 0.2.1 | declarative | 补公共支持 | 未报读取限制 |
| [controlplane-com.controlplane-sandbox](https://github.com/stablyai/orca-community-mirror/tree/ed71f4fecb172c29c24da8bb142bd167d24a7751/orca/versions/1.2.0/plugin) | 1.2.1 | declarative | 补公共支持 | 未报读取限制 |
| [faisalmuhammad.json-visualizer](https://github.com/stablyai/orca-community-mirror/tree/f78ec0eb71a8854ce8d4a17cafcfb7271710b8f5) | 0.1.0 | sandboxed-ui | 补公共支持 | external_dependency、unresolved_import、文件预算 |
| [dosomethingplace.orkit-pod](https://github.com/stablyai/orca-community-mirror/tree/ea8ccb2c6cec08a9a33e575e2761f8d981a6b31a/plugins/pod) | 1.2.0 | sandboxed-ui | 补公共支持 | 未报读取限制 |
| [xiaomingio.neat-md](https://github.com/stablyai/orca-community-mirror/tree/cbe7a559b993f00fb5dafdf10e24d41570cfd059) | 0.2.1 | sandboxed-ui | 补公共支持 | 文件预算 |
| [brian-rey-development.dbml](https://github.com/stablyai/orca-community-mirror/tree/5eacd54a093cd28eb7785786aece8b792eb97d08) | 1.1.0 | sandboxed-ui | 补公共支持 | dynamic_method、文件预算 |
| [markup-carve.carve-preview](https://github.com/stablyai/orca-community-mirror/tree/c617db4de4da36d56d8af1d4cb050cd9c38dab1b) | 0.2.3 | sandboxed-ui | 补公共支持 | 文件预算 |
| [santigamo.purser](https://github.com/stablyai/orca-community-mirror/tree/538c80fc7ddcd9914ec77e1f533a2b12cbb003a1) | 0.2.0 | trusted-worker | 专属适配 | 未报读取限制 |
| [confuseddays.session-usage](https://github.com/stablyai/orca-community-mirror/tree/d0aad5006e4903b74eede8a33b80295742d2020e) | 1.3.0 | trusted-worker | 专属适配 | 未报读取限制 |
| [kelvicthrust.agent-productivity-hq](https://github.com/stablyai/orca-community-mirror/tree/e1447243ed329307e870f686ddeda8a4c2eaf4fa) | 1.10.2 | trusted-worker | 专属适配 | missing_entry、scan_limit、文件预算 |
| [erom.agent-claude-managed](https://github.com/stablyai/orca-community-mirror/tree/e4a7bde3df51409b195293664396308bf21b382a) | 0.1.1 | trusted-worker | 专属适配 | 未报读取限制 |
| [plumbagoooo-commits.agent-usage](https://github.com/stablyai/orca-community-mirror/tree/8a424b3eff6d4b00ec836538cc9f6104d90b209d) | 0.1.10 | trusted-worker | 专属适配 | dynamic_method |

未报告读取限制不代表运行成功。源码中的动态调用、外部依赖和压缩包可能导致漏识别。原包 Worker 需要隔离与业务替代，不能通过提高权限直接运行。

## P3 重测

在相同 20 份输入上重跑 CLI。4 项可直接生成颜色主题，11 项还需增加通用能力，5 项仍需专属适配。成功转换的是 stablyai.orca-one-dark-pro-theme、yyxxd.onyx、renanleonel.vesper-theme、feifeifeimoon.neo-brutalism。xidoke.showroom 还提供字体，未静默丢弃这一贡献。其他样本中包括依赖原生目录启动脚本的 MCP、虚拟机配方、编辑器和后台 Worker。只统计转换条件，未声称全部原版交互已通过测试。

另用先前收集的 42 份社区纯 MCP 清单做本地静态验证。按目录 ID 和版本复核后，其中 23 份能生成独立 HTTPS 配置并通过 Atelier 导入解析器，其余 19 份不满足自动转换边界。另通过 GitHub 完整读取 CodeRabbit 1.3.0 固定提交 994a4a84c41a9ba6c7c119d53f93fcdc03a846d0。未启动这些服务。此前调研中可通过一般 MCP 配置校验的条目可能包含本地命令，本次仅计入适合自动生成受控导入预览的条目。

## P4 至 P6 的真实样例

下列验收不计入 20 个样本的三档统计。验证机器为 Linux x64，桌面使用临时项目、独立 HOME 和数据根。

| 场景 | 观察到的结果 | 边界 |
| --- | --- | --- |
| Excalidraw 2.7.0 | 两个标签保存了不同图形。关闭重开后 ID 匹配。外部编辑触发冲突，异常文件内容保持原样。普通 JSON 仍使用源码编辑器 | 左栏项目白板独立保存，工具读磁盘上的文件 |
| 三个固定适配包 | 真实 Git 仓库读取改动和历史。脚本被取消后无副作用，确认执行返回 32639，停止后子进程退出 | 无 Git 写操作。脚本执行是本机权限 |
| Codex 0.180.0 | 在仅启用回环网络的新命名空间中启动原生客户端和 stdio 代理，发现并调用内含已安装白板 Worker 的工具目录，从项目文件读出 Orca scene from disk | 使用工具协议，无在线模型推理。其他客户端未逐个真机验证 |
| [Release Downloads 1.0.0](https://github.com/stablyai/orca-community-mirror/tree/333aeecc2de7536c7a77d56506024fd7498c456b) | P3 拒绝交互脚本。P6 使用[离线配方](../../../scripts/orca/generator/recipes/release-downloads.json)和上游 MIT 声明，验证差值与累计值的切换，实际安装、操作和卸载均成功 | 仅验证两个示例动作。未验证联网、系统剪贴板或所有原生功能 |
| [Purser 0.2.0](https://github.com/stablyai/orca-community-mirror/tree/538c80fc7ddcd9914ec77e1f533a2b12cbb003a1) | trusted-worker 只返回 blocked 和 unsupported_manifest，无 package 目录 | 未运行其后台代码 |

首次在线验证使用锁定的 Release Downloads 原件。修正带属性 head 的脚本哈希策略后，GitHub 匿名 API 限流。使用固定提交补齐本机缺失的 9 个源码文件，逐一匹配原始报告全部 11 项输入的 SHA-256，核对 LICENSE 一致后离线重建。最终 Chromium 和 Electron 在同一派生包上验证。失败的下载不计入通过次数。上游源码、许可证与派生包保留在本机，未随仓库提交。

# 项目角色描述修订与撤回

[ATELIER-1 设计](../dynamic-subagent-registry-design.md)要求手写文件经表单修改仍能被 CLI 识别，撤回只能作用于本次产物。旧版只有新建，目录里的内容指纹无法区分同字节替换。

## 依据和选择

查阅 [YAML 节点范围](https://eemeli.org/yaml/#content-nodes) 与 [Linux rename](https://man7.org/linux/man-pages/man2/rename.2.html)，核对 eemeli/yaml 2.8.3 的 dist/compose/compose-scalar.js 中 composeScalar 对块和行内标量的范围赋值，沿用本仓 e6ea95d6 的 publication.ts 目录固定与身份检查。重新序列化整个对象会改变未知字段和排版，故只允许替换描述标量，服务端重新验证修改。原子更名本身不提供版本比较，需独立校验目标及目录。无法安全判定时保留原件。

## 边界与预审

手动确认只针对项目，个人目录与模型写权限不扩展。既有创建服务管理有界撤回记录，重启失效，避免让项目文件充当授权记录。更新撤回恢复原件，创建撤回仅移除已核实的产物。出现外部变更、链接或身份失配即拒绝。文件描述符由操作方在 finally 关闭。不增加数据库和后台进程。普通对话和提案只对独立任务建议同轮派发，不授予后台权限。

## 验证与回退

检查多行中文、CRLF、注释、未知字段、链接、版本漂移、CLI 重读与撤回，检查工具并发编辑和两支真实执行的时间区间。失配时撤下编辑入口和管理路由，保留可复制源码，禁用自动重放。

## 复核

普通标量与单引号标量统一检查 Unicode 分隔符，必要时使用双引号转义。原文返回和修改也执行草稿凭据检查。撤回前由宿主明确区分恢复、移除和不可用，最近一次操作记录限 128 条。同步检查与文件操作之间仍有同一系统用户的其他进程竞争窗口，不宣称跨进程原子版本比较。独立任务并行提示参考 [Anthropic 的多代理示例](https://github.com/anthropics/claude-cookbooks/blob/main/patterns/agents/prompts/research_lead_agent.md)，不改变 SDK 调用协议。

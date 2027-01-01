# IA20 故障注入与恢复演练

2027-01-01 · ATELIER-108 · `interop/agent-bridge/test/resilience` · 基线 `ab549b7d9ece4655d0bce1d30fdb4be268a21d6d` · Linux x64 · Node 26.13.1

[处置手册](../../../guides/agent-interop-recovery.md) · [脱敏测试输出和校验值](checks.txt) · [故障用例](../../../../tests/interop/resilience.test.ts)

## 发现与结果

用 SIGKILL 终止临时 SQLite 写者。基线重开后，已认领和执行中的委派进入待核对，排队任务仍显示 `queued`。原调度器随进程消失，无法再取消这一项。修复后，恢复事务将未认领委派标为 `cancelled`，原因为 `interrupted`。两次重开均无新运行、重复认领或追加回信。已完成记录保留结果引用，已认领与执行中的记录保持 `uncertain`。同一中断运行的待审批工具已取消，迟到的同版本审批返回 `PERMISSION_EXPIRED`。

| 注入点                                                                | 观测                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同一终端文字，两个待审批项，改变回车标志、终端或会话                  | 歧义匹配失败。仅原参数和原身份可核销一次。                                                                                                                                                                    |
| 在 `permission.resolved` 已写入允许后，替换会话、换包、撤权或降为只读 | 4 种变化均拒绝，计数处理器执行 0 次。安装记录和执行器为替身，审批服务及 SQLite 为真实实现。                                                                                                                   |
| 写入已开始，改变参数重用请求 ID，随后断线并返回迟到结果               | 仅执行 1 次，原请求和在途重复请求均返回 `unknown`。迟到结果只记 1 条不含内容的审计，未改写原工具记录。                                                                                                        |
| 分别只启用一个引擎，用旧版和静默 CLI 替身拒绝正常退出                 | 另一引擎报告 `disabled`。旧版报告 `unsupported_version`。静默握手中重复关闭，两个引擎各 2 个进程均收到 SIGTERM，关闭返回后 4 个 PID 全部不存在。                                                              |
| v39 自动备份恢复到新目录，当前根另有写入                              | 验证原备份为 v39，在隔离副本上重新迁移并检查完整性和外键。无引擎字段的旧会话通过真实 Claude SDK 和本地响应替身完成两轮，中间关闭并重开存储，第二轮复用同一 SDK 会话。原根保留升级后项目名，未写入副本的对话。 |

本机 `node:ffi.dlopen` 与 `peerReader()` 均可用，Codex 旧版与静默两个故障进程实际执行。缺少 FFI 的环境只检查 `interop_peer_unavailable`，不能据此认定 Codex 进程回收已验证。

本次恢复演练覆盖数据库和当前运行时，未安装旧版程序，未使用真实账号、付费模型或用户工作区。真实外部 CLI 及安装件另验。

## 目录与项目范围

与[初始注册快照](../registration.json)按名比对，8 个示例包的编辑态 25 项、只读态 17 项和停用态 0 项均一致。当前报告对撤权、缺后端权限、卸载及另一已禁用项目均为 0 项。包含 5 个 LSP 处理器、7 个协作工具、14 项宿主权限描述及 16 个工作台动作，其中 3 个动作对模型注册。对账失败 0 项。注册数量不能证明所有第三方方法已被实际调用。

只读态隐藏的 8 项为 `api_send_request`、`api_run_collection`、`git_release_write_changelog`、`memory_remember`、`memory_forget`、`run_project_script`、`todo_upsert`、`todo_delete`。混合声明 `todo_move` 在只读态只允许读取。存量同包重名项被隔离，跨包同名按来源路由，反转安装顺序仍指向正确处理器。项目开关、包摘要和权限变更在执行前复查。测试只使用临时项目及内存安装清单。

## 复现

在仓库根使用锁定依赖和独立临时 HOME，不设置 `ATELIER_TEST_CODEX_BIN` 或 `ATELIER_TEST_ACP_BIN`。本轮卡片测试 25/25 通过，补充回归 71 项通过、1 项显式真实 Codex CLI 用例跳过。单独的绑定与协作回归 22 项通过。定向严格 TypeScript、Oxfmt、Oxlint、4 份维护头及架构门禁通过。Node 的 FFI 实验性提示和丢失工具回执的故障注入告警保留在原始记录中。

```sh
node --import tsx --test tests/interop/resilience.test.ts tests/workbench-plugins-external-mcp-permissions.test.ts tests/terminal-agent-input.test.ts
node --import tsx --test tests/interop/binding.test.ts tests/interop/collaboration.test.ts
node --import tsx --test --test-concurrency=2 tests/interop/{catalog,reachability,name-conflicts,plugin-projection,dispatch,terminal,codex,acp,runner}.test.ts
node --import tsx scripts/checks/agent-interop/reachability.mts
npm run check:architecture
```

过程复盘。原有崩溃测试在退出前认领了每条活动委派，遗漏未认领分支。新用例同时保留四种边界状态和未决审批，恢复两次并核对实际记录，避免只凭“不重派”推断任务已正常结束。

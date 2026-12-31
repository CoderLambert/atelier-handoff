# ATELIER-66 · 项目偏好：发现、确认、复用

用户在多个会话重复说明偏好。已安装插件的只读探测显示自动注入开启、0 条记录；源码 `search.ts` 丢失中文，`store.ts` 写失败仅改 storageMode，`commands.remember` 仍返回 Saved。本轮只实现项目内低风险偏好，不扫历史、不共享 SDK 目录、不新增模型请求。验收见[日志](../../openspec/roadmaps/build-atelier-desktop/task-logs/2026-12-31.md)。

## 依据与选择

- [Gemini 产品说明](https://blog.google/products-and-platforms/products/gemini/temporary-chats-privacy-controls/)只说明体验；[Google ADK](https://adk.dev/sessions/memory/)区分提炼记忆与整段 RAG。[google/adk-python 2.17.1 main](https://github.com/google/adk-python/blob/main/src/google/adk/memory/in_memory_memory_service.py) 的 `_user_key`、`_extract_searchable_words`、`_merge_events` 提示分域、混合文字和重放边界。[langchain-ai/langmem 0.0.30 main](https://github.com/langchain-ai/langmem/blob/main/src/langmem/knowledge/tools.py) 的 `create_manage_memory_tool` 校验动作、命名空间与更新 ID。仅读源码，未运行。版本取查阅时包声明。
- [Claude Code](https://code.claude.com/docs/en/memory) 区分工程规则与学习记录。沿用已安装插件 Worker 的 projectId 隔离、自动注入开关、宿主原子文件写入和 v1 文件，不为项目条目另建第二写者。仓库文件可能被提交，保存前展示路径；不承诺本机私有。个人记忆需要独立授权和宿主存储，延期。
- 复用本仓 discovery/search.ts 的 Intl.Segmenter 思路保留中文双字词、保留路径和标识符。仅接受完整短句匹配的低风险规范化值，不截取任意提示词、密钥、网页或代码；自由文本仍走原有手动入口。长期表达一次或普通纠正来自两个不同会话才建议；不具备语义理解的说法宁缺毋滥。未确认记录只在当前 Worker 内存中，关闭、退出或重启不保留。接受仅凭一次性候选 ID 重新定位，不接收 UI 传入正文；纠正按稳定键替换。普通 MCP 列表、导出、检索不返回候选。项目成员若共用文件仍能自行修改，记忆不是授权。

## 预审与回退

1. 不引入向量库、Python 或新后台任务。2. 复用 Worker 生命周期和宿主桥超时，串行处理请求；落盘失败不发布新值，损坏文件拒绝覆盖。3. 只在允许的项目编辑轮次提出建议；不改权限与 SDK，关闭注入同时停止学习，已发给模型的历史不可撤回。4. 现有记忆工作台和宿主控件即可完成确认。验证真实 Worker 重启、隔离、撤销、并发、中文负样本、存储失败，浏览器替身验证双主题。误召回或隔离故障先关闭自动注入，必要时退回原插件，保留兼容 v1 的已确认规则；手动删除不再需要的条目。

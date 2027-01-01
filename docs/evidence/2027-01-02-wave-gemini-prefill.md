# ATELIER-167 · Gemini 波次预填复验

[决策与边界](../decisions/2027-01-02-wave-gemini-prefill.md)。Linux x64，Node 26.13.1，开发构建 Electron 45.4.1，分支 git/wave/fix/gemini-prefill，基线 34eaab3a。

## 复现与保护测试

- 原始 tests-layout-waves-parallel.json 按界面默认追加开发规范后，Wave 1 的四份提示词与原项目只读查询结果逐字相同。四个标签不同，原记录为一个 prefilled 和三个 fallback_clipboard。
- 旧代码在恢复草稿的驱动替身中只写入 T01。首轮访问线上页面触发 GEMINI_VERIFICATION_REQUIRED，等待人工验证。验证后在真实 Gemini 重现四个输入框都是 T01。第一次修复的回读检测到多余段落换行，拒绝标记为成功。修正段落读取后，服务层四个任务回读成功。首次统计误含一个未绑定的默认首页，验收脚本断言失败，改按绑定标签检查。
- 定向测试覆盖同波恢复、旧任务编辑、非任务草稿、富文本、失焦或内容变化、写入后不匹配、工具参数隔离和自动发送既有路径。命令为 `node --import tsx --test tests/{desktop-browser-gemini,branch-orchestration-service,cloud-session-launcher,cloud-gemini-turns,branch-orchestration-m4,branch-orchestration-post-mvp}.test.ts`，140 项通过。
- npm run check 12/12，10 个改动源码文件的维护头、差异检查、桌面与前端生产构建通过。未执行全仓 npm test，未更新菜单版。

## 真实桌面操作

使用临时 Git 项目、独立数据根和 userData，复用已验证的独立验收登录分区。最终 UI 测试将该分区的 Local Storage 挂载在临时内存目录内，从空草稿开始，整个波次共享同一项目分区。没有清空日常浏览器数据。基线分支在隔离仓库与本地构造的远端跟踪引用一致，没有执行推送。

Playwright 操作真实工作台的「并行分支编排工作台 → 导入 JSON → 选择原文件 → 批量导入为草稿」，导入 3 波 14 项，选择 Wave 1，保持默认「预填待确认」并点击「批量发射云端任务」。请求为 prefill，间隔 2 秒。实际返回后等待 2 秒，核对四个 tabId 与分支绑定、浏览器标签顺序、原生页面中的任务开关、编辑区逐段正文和用户消息数。默认首页不参与统计。

| 任务 | 分支尾段            | 逐字匹配的字符数 | 模式 | 用户消息 |
| ---- | ------------------- | ---------------: | ---- | -------: |
| T01  | w1-plugins          |             3698 | 任务 |        0 |
| T02  | w1-editor-lsp       |             3613 | 任务 |        0 |
| T03  | w1-git-branch       |             3786 | 任务 |        0 |
| T04  | w1-desktop-channels |             3565 | 任务 |        0 |

四项均为 prefilled，标签唯一，另 10 项仍为草稿。未点击 Gemini 发送、执行清单内的迁移命令或运行后续波次。编辑器选区和 CDP 输入均在目标标签内完成，无系统剪贴板操作。网页服务的草稿留存与跨重启恢复由网站管理。

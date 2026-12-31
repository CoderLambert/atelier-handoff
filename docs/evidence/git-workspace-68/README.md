# ATELIER-68 · Git 工作区本地验收

基于 `575975a6` 的独立工作树 `git/workspace-redesign/feat/history`。验收范围为 Linux x64 开发构建和 Chromium，使用临时项目、数据目录及浏览器配置。截图中的仓库、提交、草稿均为测试数据。

| 场景           | 证据                                                                                                       | 结果                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 对话并排       | [拖动后](history-alongside-classic.png) · [窄栏](history-docked-midnight.png)                              | 真实分隔条拖动后仍保留搜索词、分支与选中项                                                 |
| 专注查看       | [三栏历史](history-expanded-classic.png) · [文件审查](history-review-midnight.png)                         | 先显示摘要，选择文件后再请求补丁，返回时恢复文件焦点                                       |
| 面板宽度       | [719](panel-719.png) · [720](panel-720.png) · [1099](panel-1099.png) · [1100](panel-1100.png)              | 直接设置容器 CSS 宽度，依次为单栏、双栏、双栏、三栏，无横向溢出                            |
| 同负载提交列表 | 340px [改前](before-340.png) · [改后](after-340.png)，460px [改前](before-460.png) · [改后](after-460.png) | Chromium 组件样例在 480px 高度下由 10 行增加到 13 行。标签与标题不再重叠，复制按钮独立可用 |

## 验收记录

- `npm run build:frontend`、`npm run build:desktop`、`npm run build:plugins` 通过。首屏 CSS 163786 字节，预算 163840 字节。未调整门槛。
- `npm run test:frontend -- frontend/src/app/__tests__/drafts.test.ts features/git/ features/chat/editor/ workspace-state.test.ts` 64 项通过。覆盖附件、草稿修订、引用去重和上限，以及提交图、分支、文件树、快捷键。
- `node --import tsx --test tests/git-workbench.test.ts tests/git-commit-reviews.test.ts tests/git-commit-summary.test.ts tests/workbench-actions-mcp.test.ts` 30 项通过。包含隔离真实 Git 的工作树、暂存、分页、审阅、根提交和忽略空白，以及动作暴露范围。
- `npm run test:browser -- features/git/ features/chat/editor/` 分批执行，Git 18 项、输入编辑器 1 项通过。组件测试使用受控数据、桌面桥与 HTTP 替身验证中英文、图线、重试、切换工作树、同步确认、取消、输入法和撤销。未连接真实远端进行推拉。
- `npm run test:e2e -- git-history-workspace git-image-preview` 与 `xvfb-run -a npm run test:e2e:desktop -- git-history-workspace git-image-preview` 在上述构建上各通过 2 项。真实仓库包含 34 个提交，测试分支与标签、筛选、键盘菜单、面板还原、单文件审查、空白参数、标记已审和分支比较。覆盖 1280×800、1440×900、1920×1080 及 Classic、Midnight。文件变动另验暂存、取消暂存及图片预览。
- 切换 HEAD 后仍引用原提交的完整 OID、主题和增删统计，不含补丁。重复操作只得到一条可删除引用，光标回到原文第 2 个字符后。切至另一仓库会引导选择同项目会话，原草稿保持不变。未发送消息或调用模型。
- 独立审查的七处问题均已修复并复核。包括旧标签对应提交未加载时补取元数据、仅匹配标签的检索、脏工作区变基确认、忽略空白、浮层关闭、流式顺序和键盘菜单焦点。普通提交读取按可选参数调用原生 Git `-w`，查询缓存区分空白选项，摘要仍呈现原始统计。

## 回退

可按本切片整体回退前端、动作、词条、测试和只读差异参数。旧请求不带参数时仍返回完整差异。草稿沿用既有文本引用格式，无迁移。未替换本机菜单版或发布安装包。

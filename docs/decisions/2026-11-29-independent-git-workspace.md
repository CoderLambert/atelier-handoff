# 独立的 Git 工作区

## 问题与范围

`WorkspaceToolbar` 及快捷键原先把当前会话项目传给 `openGit`，收起恢复也对比会话项目 ID。在无 Git 的会话打开后，运行时正确拒绝 `LocalGit.open`，但 Git 面板内没有切换或添加仓库的入口。需要只切换 Git 工作区的目标，不改当前会话的项目、路由、终端或浏览器。不创建/克隆仓库，不授权扫描本机目录。

## 来源与取舍

- [GitHub Desktop 添加本地仓库](https://docs.github.com/en/desktop/adding-and-cloning-repositories/adding-a-repository-from-your-local-computer-to-github-desktop) 和 `desktop/desktop` `development` 的 [`repositories-list.tsx`](https://github.com/desktop/desktop/blob/development/app/src/ui/repositories-list/repositories-list.tsx)：已添加仓库可单独选择，路径由用户确认。借用目标选择和明确添加，避免把切换传播到整个应用。
- `microsoft/vscode` `main` 的 [`extensions/git/src/model.ts`](https://github.com/microsoft/vscode/blob/main/extensions/git/src/model.ts) `openRepository`：区分仓库身份和当前 workspace，以规范化路径去重。Atelier 已有 ID 化的项目授权，不另做扫描、去重数据库或权限模型。
- [Git rev-parse](https://git-scm.com/docs/git-rev-parse)：`--show-toplevel` 可从子目录找到根。这里保留 `LocalGit.open` 的检出根校验，不悄悄向上扩大项目授权。
- [shadcn Dialog](https://ui.shadcn.com/docs/components/radix/dialog) 与 [Radix Dialog](https://www.radix-ui.com/docs/primitives/components/dialog.md)：复用可控对话框和焦点恢复，不引入新的组件包。

## 决策

Git 成为一个工作台级面板；仓库是面板内独立选择，不是面板的会话作用域。布局实例稳定，切换目标只重置依赖仓库的视图和操作状态，查询、变更订阅和 Git 操作继续按所选项目 ID 或受验证的检出路径寻址。已确认的切换记住项目 ID，不保存路径；无记忆时用当前项目作为初始候选；无 Git 的当前项目直接显示添加/切换入口。会话里的工作树直达入口仍使用会话项目。跨项目引用代码继续不可用；显式新建开发会话仍按 Git 所选项目创建并进入新会话。

新增仓库走现有项目绑定 API 的 Git 校验选项。运行时先检查绝对路径、规范化和私有目录，再用 `LocalGit.open` 验证 Git 检出根，成功后复用同一项目记录；失败不写入。原生目录选择沿用已有 preload 与宿主接口，不改变授权或迁移数据库。允许没有提交的真实仓库；不初始化目录。

## 界面

```
[ Git │ 当前仓库 ⌄                          全屏  收起 ]
[ 原有文件 / 分支与提交 / 工作树，以及仓库的操作工具栏 ]
```

用现有系统无衬线字体、14px 控件和 12px 次级路径。沿用 Classic 主题角色（画布 `#f3f6f0`、内容 `#ffffff`、前景 `#1e261d`、次级文字 `#566151`、选中 `#dde8d6`、强调 `#3f5e34`，其他主题自动映射），不声明新颜色。对比另做仓库页和顶部选择器：选择器放在原有项目名的位置，避免加一层工具栏；对话框左对齐显示名称与路径，先切换已有仓库，再用独立路径字段添加。空面板给出同一入口，不让用户对非 Git 目录重复点击“重试”。

## 验证与回退

用隔离仓库验证非 Git 会话打开、无效目录拒绝、有效仓库去重与持久化、A/B 切换、文件和操作目标、收起恢复与工作树直达入口；桌面检查中英文和键盘焦点。回退本次代码即可；通过已有绑定流程成功添加的项目记录保持可用，无需迁移或清理磁盘仓库。

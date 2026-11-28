# Git 分支删除与搜索入口

本地分支已有右键删除，但入口不明显；远端跟踪分支没有删除服务器分支的入口。历史工具栏与分支栏搜索默认占空间。沿用现有 Git 工作区、主题和 IPC 来源守卫，不改桌面授权。

- [Git push](https://git-scm.com/docs/git-push) 和 [GitHub Desktop `branch.ts`](https://github.com/desktop/desktop/blob/development/app/src/lib/git/branch.ts) 使用空源 refspec 删除服务器分支。这里保持本地与远端分开确认。用完整 `refs/heads/` 和显式 OID lease，保护在用户查看后有更新的分支。不在远端失败后假装成功删除本地跟踪引用。只支持能唯一匹配标准跟踪映射的远端，不猜自定义映射。
- [Git fetch](https://git-scm.com/docs/git-fetch) 的 prune 按 refspec 工作，不能直接对所有用户配置无条件启用，否则可能清理本地标签。仅对已确认所有 fetch 映射都是各自独立的标准远端分支映射时启用，并关闭 prune-tags；其他仓库保留原同步默认。远端删除成功后 Git 会更新对应跟踪引用，页面主动刷新。
- 按钮和确认弹窗沿用设计令牌；Classic 参考色为背景 `#f3f6f0`、内容 `#ffffff`、正文 `#1e261d`、次级 `#566151`、选中 `#dde8d6`。系统无衬线排正文，保留 Hash 等宽。`[筛选图标] → [筛选输入 | 关闭]`，不用固定搜索栏或遮挡列表的浮层。行内菜单与右键共用命令，键盘同样可达。
- 验证使用临时本地及 bare 远端，不操作实际仓库。回退撤销 UI 与 IPC 改动即可；无数据迁移。

# ATELIER-170 Gemini 敏感操作审批

基于 b8a8af28 的 git/wave/fix/gemini-approval。截图显示 gh pr merge、敏感操作提示、不允许和允许按钮、正在等待你输入。仅模拟网页，未操作真实账户或执行命令。

## 复现与修复

用系统 Chromium 加载本地卡片，通过真实 CDP 无障碍树和 Atelier 的 snapshotAccessibilityTree、createCloudSessionWatcher.pollTask 采样。短会话脚本中同时含 npm test 和 gh pr merge，修复前返回 needs_approval / low。前置 310 条历史时，桌面快照只输出 250/319 个节点，修复前返回 running。

修复后检查可见合并命令、敏感提示和中英文按钮组合。Gemini 快照截断时通过原标签的 find 查询按钮，缺少上下文时不提供远程批准。高风险卡片沿用单标签人工接管。独立审查后补测了摘要窗口外的合并操作和重复审批提醒。

## 结果

- 隔离 userData 的真实 Electron 加载本地网页，使用模拟 Gemini URL 和真实 CDP 采样。短会话和长会话均返回 needs_approval / high。短会话摘要只含操作名称及按钮，长会话只显示按钮。禁用允许或移除审批卡均返回 running。驱动仅接受 browser_snapshot。
- node --import tsx --test tests/branch-orchestration*.test.ts 通过 92/92。npm run check 通过 12/12，六个源码维护头通过。
- 监听适用于已绑定且可采样的波次标签页。人工接管时暂停，交还后重新观察。短于采样间隔的请求和不可访问的页面控件可能无法捕获。未测试线上 Gemini，未更新菜单版。

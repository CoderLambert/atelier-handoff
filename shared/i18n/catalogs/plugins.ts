/**
 * @file 定义工作台插件系统、内置模块说明、设置管理、外部插件安装与 Tier 2 受信宿主高危确认的双语词条。
 * @implementation 以中英文成对元组维护内置与外部插件分组、状态徽章、权限说明、停用确认、受信宿主风险提示与槽位异常降级文案。
 * @updated 2026-12-17T23:03:00+08:00
 */
export const plugins = {
  settingsTitle: ['工作台插件', 'Workbench plugins'],
  settingsNavDescription: [
    '管理工作台内置功能模块开关与外部独立插件安装',
    'Manage built-in workbench modules and external plugin installations',
  ],
  'settings.heading': ['插件与工作台模块', 'Plugins & workbench modules'],
  'settings.description': [
    '按需启用或停用工作台视图、右侧工具面板与关联 AI 工具，或通过 GitHub 仓库链接安装独立定制插件。',
    'Enable or disable workbench views, right-side tool panels, and linked AI tools, or install standalone plugins from a GitHub repository URL.',
  ],
  'group.workspace': ['核心工作区', 'Core workspace'],
  'group.tools': ['右侧工具面板', 'Right-side tool panels'],
  'group.manage': ['自动化与管理', 'Automation & management'],
  'group.contextual': ['上下文辅助面板', 'Contextual panels'],
  'group.external': ['外部独立插件', 'External plugins'],
  'tier.core': ['核心常驻', 'Core'],
  'tier.builtin': ['内置模块', 'Built-in'],
  'tier.external': ['外部安装', 'External'],
  'availability.available': ['就绪', 'Available'],
  'availability.degraded': ['降级运行', 'Degraded'],
  'availability.unavailable': ['当前环境不可用', 'Unavailable'],
  'availability.desktopRequired': [
    '需在桌面客户端运行（当前 Web 环境不可用）',
    'Requires the desktop app (unavailable in web mode)',
  ],
  'availability.webPreviewDegraded': [
    '当前为 Web 环境，已自动降级为只读网页预览面板',
    'Running in web mode; degraded to read-only browser preview',
  ],
  'availability.ptyUnavailable': [
    '本机 PTY 终端服务不可用',
    'Local PTY terminal runtime is unavailable',
  ],
  'status.enabled': ['已启用', 'Enabled'],
  'status.disabled': ['已停用', 'Disabled'],
  'status.coreLocked': ['核心模块常驻启用', 'Core module is always enabled'],
  'action.enable': ['启用 {{name}}', 'Enable {{name}}'],
  'action.disable': ['停用 {{name}}', 'Disable {{name}}'],
  'scope.label': ['配置范围', 'Scope'],
  'scope.global': ['全局默认', 'Global default'],
  'scope.projectInherit': ['跟随全局（{{state}}）', 'Inherit global ({{state}})'],
  'scope.projectEnabled': ['仅本项目启用', 'Enabled for this project'],
  'scope.projectDisabled': ['仅本项目停用', 'Disabled for this project'],
  'confirm.terminalTitle': [
    '停用终端模块并关闭活跃终端？',
    'Disable Terminal and close active shells?',
  ],
  'confirm.terminalDescription': [
    '当前共有 {{count}} 个活跃终端会话正在运行。确认停用后将安全终止这些终端进程并释放关联的 Git 工作树占用。',
    'There are {{count}} active terminal sessions running. Disabling Terminal will terminate these shell processes and release their Git worktree leases.',
  ],
  'confirm.terminalConfirm': ['终止终端并停用', 'Terminate & disable'],
  'confirm.schedulesTitle': ['停用自动化任务管理界面？', 'Hide Scheduled Tasks management UI?'],
  'confirm.schedulesDescription': [
    '当前仍有 {{count}} 个已启用的后台定时任务将继续按计划运行。停用该插件仅隐藏工作台管理界面并暂停 AI 新建调度任务。',
    '{{count}} active scheduled tasks will continue running in the background as configured. Disabling this plugin only hides the management UI and pauses AI schedule creation.',
  ],
  'confirm.schedulesConfirm': ['确认隐藏界面', 'Hide management UI'],
  'error.gitBusy': [
    '当前正在执行 Git 提交分析或工作树变更，请等待操作完成后再停用 Git 模块。',
    'A Git commit analysis or worktree operation is in progress. Wait for it to finish before disabling Git.',
  ],
  'error.toggleFailed': ['插件状态更新失败。', 'Could not update plugin status.'],
  'toast.disabledAction': [
    '「{{name}}」插件已停用，可在「设置 → 工作台插件」中重新开启。',
    'The “{{name}}” plugin is disabled. Re-enable it in Settings → Workbench plugins.',
  ],
  'slot.renderError': [
    '插件「{{pluginId}}」渲染异常，已自动隔离。',
    'Plugin “{{pluginId}}” crashed while rendering and was isolated.',
  ],
  'slot.disablePlugin': ['停用插件', 'Disable plugin'],
  'trusted.policyTitle': [
    '允许受信宿主扩展（Tier 2 · Trusted Host）',
    'Allow Trusted Host extensions (Tier 2)',
  ],
  'trusted.policyDescription': [
    '开启后，经红色高危确认的外部插件可在主工作台渲染原生 React 槽位并拥有与当前用户等效的本机运行能力。关闭总开关将立即终止全部受信插件后台进程并触发工作台净空刷新。',
    'When enabled, explicitly approved external plugins can render native React UI in the main workbench and run with full host-equivalent local permissions. Disabling this switch immediately stops all trusted workers and reloads the workbench.',
  ],
  'trusted.policyToggleLabel': [
    '切换允许受信宿主扩展总开关',
    'Toggle Allow Trusted Host extensions policy',
  ],
  'trusted.badgeTrustedHost': ['受信宿主 · Tier 2', 'Trusted Host · Tier 2'],
  'trusted.badgeSandboxed': ['沙箱隔离 · Tier 1', 'Sandboxed · Tier 1'],
  'trusted.digestLabel': ['包内容 SHA-256 摘要', 'Package SHA-256 digest'],
  'trusted.policyDisabledAlert': [
    '当前已关闭「允许受信宿主扩展」总开关，无法安装或升级 Tier 2 受信宿主插件。请先在设置页顶部开启总开关。',
    'The global “Allow Trusted Host extensions” switch is off. Enable it in Settings before installing or upgrading a Tier 2 plugin.',
  ],
  'trusted.escalationAlert': [
    '高危提权警告：该插件正在从 Tier 1（沙箱隔离）升级为 Tier 2（受信宿主扩展），请务必核对来源与代码摘要后再确认。',
    'Privilege escalation warning: this plugin is upgrading from Tier 1 (sandboxed) to Tier 2 (Trusted Host). Carefully verify the source and digest before approving.',
  ],
  'trusted.riskHeading': [
    '高危信任确认（Full Host Equivalence）',
    'High-risk confirmation (Full Host Equivalence)',
  ],
  'trusted.riskDescription': [
    '受信宿主插件的代码直接运行在主工作台窗口与本机 Node 进程中，不具备操作系统沙箱隔离。仅在完全信任该插件作者与当前锁定摘要时确认安装。',
    'Trusted Host plugins run directly in the main renderer and local Node process without an OS sandbox. Only approve if you fully trust the author and pinned package digest.',
  ],
  'trusted.riskCheckboxLabel': [
    '我已核对来源与 SHA-256 摘要，理解并接受该插件拥有与宿主等效的本机权限',
    'I have verified the source and SHA-256 digest and accept full host-equivalent permissions',
  ],
  'trusted.localDevReloadHint': [
    '检测到受控 local: 开发源且权限与信任等级未变更，可直接执行开发态摘要热重载（无需重复高危确认）。',
    'Controlled local: development source detected with unchanged permissions and trust level; fast development hot-reload is enabled.',
  ],
  'external.empty': [
    '尚未安装外部独立插件。后续可通过 GitHub 仓库链接或本机开发目录一键安装定制看板与工具。',
    'No external plugins installed yet. Install custom boards and tools from a GitHub repository URL or local folder.',
  ],
  'external.installButton': ['安装外部插件', 'Install plugin'],
  'external.officialExamplesHeading': ['官方示例插件', 'Official example plugins'],
  'external.installExampleButton': ['一键安装', 'One-click install'],
  'external.exampleInstalled': ['已安装', 'Installed'],
  'external.example.todoKanban.title': ['Todo 看板', 'Todo Kanban'],
  'external.example.todoKanban.description': [
    '按项目隔离的 Backlog / Doing / Done 看板，支持 AI 对话工具实时同步卡片。',
    'Project-scoped Backlog / Doing / Done Kanban board with real-time AI tool sync.',
  ],
  'external.installTitle': ['安装外部独立插件', 'Install external plugin'],
  'external.installDescription': [
    '输入公开 GitHub 仓库/子目录链接（或已启用的 local:/abs/path 本地目录），预览锁定提交与权限后再确认安装。',
    'Enter a public GitHub repository/subdirectory URL (or enabled local:/abs/path), review the pinned commit and permissions, then confirm.',
  ],
  'external.sourceLabel': ['插件来源', 'Plugin source'],
  'external.sourcePlaceholder': [
    'https://github.com/owner/repo/tree/main/plugin 或 local:/path/to/plugin',
    'https://github.com/owner/repo/tree/main/plugin or local:/path/to/plugin',
  ],
  'external.previewButton': ['解析并预览', 'Inspect & preview'],
  'external.previewing': ['正在解析…', 'Inspecting…'],
  'external.confirmInstall': ['授权并安装', 'Approve & install'],
  'external.confirmUpgrade': ['授权并升级', 'Approve & upgrade'],
  'external.confirmDevReload': ['开发态热重载', 'Dev hot-reload'],
  'external.installing': ['正在安装…', 'Installing…'],
  'external.commitSha': ['锁定提交 SHA', 'Pinned commit SHA'],
  'external.localSource': ['本地目录', 'Local folder'],
  'external.packageFiles': [
    '包文件（{{count}} 个，{{size}} KB）',
    'Package files ({{count}} files, {{size}} KB)',
  ],
  'external.permissionsHeading': ['申请权限', 'Requested permissions'],
  'external.permissionsNone': [
    '该插件未申请额外敏感权限。',
    'This plugin requests no extra permissions.',
  ],
  'external.addedPermissionBadge': ['新增权限', 'New permission'],
  'external.upgradeNotice': [
    '检测到已安装版本 v{{current}}，确认后将升级至 v{{next}}。',
    'Installed v{{current}} detected; confirming will upgrade to v{{next}}.',
  ],
  'external.checkUpdate': ['检查更新', 'Check updates'],
  'external.checkingUpdate': ['检查中…', 'Checking…'],
  'external.upToDate': ['已是最新版本', 'Up to date'],
  'external.updateAvailable': ['发现新版本 v{{version}}', 'Update available: v{{version}}'],
  'external.uninstallButton': ['卸载', 'Uninstall'],
  'external.uninstallTitle': ['卸载外部插件「{{name}}」？', 'Uninstall “{{name}}”?'],
  'external.uninstallDescription': [
    '卸载后将移除插件文件与侧栏入口，并立即停止相关后台进程。',
    'Uninstalling removes the plugin files and rail entry and stops any running worker immediately.',
  ],
  'external.clearDataLabel': [
    '同时清除该插件保存的全部 PluginStorage 数据',
    'Also delete all PluginStorage data saved by this plugin',
  ],
  'external.confirmUninstall': ['确认卸载', 'Uninstall plugin'],
  'panel.expand': ['全屏展开面板', 'Expand panel'],
  'panel.dock': ['还原为右侧分栏', 'Dock to right panel'],
  'panel.collapse': ['收起右侧面板', 'Collapse panel'],
  'panel.close': ['关闭面板', 'Close panel'],
  'surface.regionLabel': ['插件工作区视图', 'Plugin workspace views'],
  'surface.tabsLabel': ['已打开的插件标签页', 'Open plugin tabs'],
  'surface.closeTab': ['关闭标签页 {{title}}', 'Close tab {{title}}'],
  'surface.closeAll': ['全部关闭', 'Close all'],
  'toast.close': ['关闭通知', 'Dismiss notification'],
  'toast.viewDetails': ['查看详情', 'View details'],
  'toast.detailsTitle': ['通知详情', 'Notification details'],
  'code.copy': ['复制', 'Copy'],
  'code.copied': ['已复制', 'Copied'],
  'code.truncated': [
    '文件行数过多，已降级为纯文本预览。',
    'File is too large; showing plain text preview.',
  ],
  'diff.unified': ['统一视图', 'Unified'],
  'diff.split': ['分栏视图', 'Split'],
  'diff.empty': ['无差异变更。', 'No diff changes.'],
  'diff.truncated': [
    '差异行数过多，已降级为原始补丁预览。',
    'Diff is too large; showing raw patch preview.',
  ],
  'permission.storage': [
    '读写插件独立存储（按全局/项目隔离）',
    'Read and write isolated plugin storage',
  ],
  'permission.mcpTools': [
    '向当前会话暴露受控 AI 工具',
    'Expose controlled AI tools to active sessions',
  ],
  'permission.backendWorker': [
    '在受限隔离进程运行后端脚本',
    'Run backend worker in an isolated process',
  ],
  'permission.network': ['访问声明的外部网络域名', 'Connect to declared external network domains'],
  'permission.workspaceFsRead': [
    '读取并监听绑定项目的工作区文件（受信宿主）',
    'Read and watch bound project workspace files (trusted host)',
  ],
  'permission.workspaceFsWrite': [
    '修改、新建或删除绑定项目的工作区文件（受信宿主）',
    'Write, create, or delete bound project workspace files (trusted host)',
  ],
  'permission.gitRead': [
    '读取绑定项目的 Git 状态、差异与提交历史（受信宿主）',
    'Read Git status, diffs, and history for the bound project (trusted host)',
  ],
  'permission.gitWrite': [
    '执行绑定项目的 Git 暂存与提交操作（受信宿主）',
    'Stage and commit Git changes for the bound project (trusted host)',
  ],
  'permission.credentials': [
    '读写按插件分域隔离的加密凭据库（受信宿主）',
    'Read and write plugin-scoped encrypted credentials (trusted host)',
  ],
  'permission.workspaceEvents': [
    '订阅当前项目与会话的非敏感工作区事件（受信宿主）',
    'Subscribe to non-sensitive project and session workspace events (trusted host)',
  ],
  'permission.terminal': [
    '创建并控制编程式 PTY 终端进程（受信宿主）',
    'Create and control programmatic PTY terminal processes (trusted host)',
  ],
  'builtin.chat.title': ['对话工作区', 'Chat workspace'],
  'builtin.chat.description': [
    '主会话流式对话、推理审批、文件附件与多模型切换核心视图。',
    'Core conversational workspace with streaming runs, approvals, attachments, and model switching.',
  ],
  'builtin.tickets.title': ['项目工单看板', 'Project tickets'],
  'builtin.tickets.description': [
    '按 Backlog / 规划 / 执行管理项目拆单看板，并向会话提供工单查询与拆单 AI 工具。',
    'Kanban board for project tickets with AI backlog breakdown and status tracking tools.',
  ],
  'builtin.git.title': ['Git 工作区', 'Git workspace'],
  'builtin.git.description': [
    '右侧文件差异审阅、分支历史图谱、多提交规划及工作树管理面板。',
    'Right-side file diffs, branch graph, multi-commit planner, and worktree manager.',
  ],
  'builtin.terminal.title': ['集成终端', 'Integrated terminal'],
  'builtin.terminal.description': [
    '绑定当前会话目录或独立工作树的本机交互式 PTY 终端面板。',
    'Interactive local PTY shell bound to the active session workspace or worktree.',
  ],
  'builtin.browser.title': ['内置浏览器', 'Built-in browser'],
  'builtin.browser.description': [
    '按项目隔离登录态的桌面原生网页视图、人工接管与 AI 网页操作工具组。',
    'Project-isolated native desktop browser view with human takeover and AI web tools.',
  ],
  'builtin.extensions.title': ['技能与外部 MCP', 'Skills & external MCP'],
  'builtin.extensions.description': [
    '管理 Agent 运行时 Skills、GitHub 技能包、外部 MCP 服务器与技能继承。',
    'Manage Agent runtime Skills, GitHub skill packages, external MCP servers, and inheritance.',
  ],
  'builtin.agents.title': ['智能体与顾问', 'Agents & advisors'],
  'builtin.agents.description': [
    '配置自定义智能体提示词、专业评审顾问与角色编排目录。',
    'Configure custom agent profiles, specialist advisors, and role templates.',
  ],
  'builtin.schedules.title': ['自动化定时任务', 'Scheduled tasks'],
  'builtin.schedules.description': [
    '管理项目周期性与手动触发的 AI / Bash 脚本任务主视图、右侧检视面板与调度工具。',
    'Manage recurring or manual AI and Bash automation tasks across the main view, drawer, and AI tools.',
  ],
  'builtin.sideChat.title': ['侧边问答（Side Chat）', 'Side chat'],
  'builtin.sideChat.description': [
    '在不打断主会话上下文的前提下选中内容发起轻量并行追问面板。',
    'Lightweight parallel Q&A panel anchored to selected text without polluting the main session.',
  ],
  'builtin.plan.title': ['方案审阅面板', 'Plan review panel'],
  'builtin.plan.description': [
    '审阅、批注与批准只读规划阶段产出的实施计划面板。',
    'Contextual panel for reviewing, annotating, and approving implementation plans.',
  ],
} as const;

/**
 * @file 提供桌面宿主、恢复、迁入与原生文件操作的双语词条。
 * @implementation 以稳定语义键和整句插值提供中文及英文，诊断原文由宿主作为数据保留。
 * @updated 2026-12-02T22:20:00-06:00
 */
export const desktop = {
  'host.failure.portInUse': [
    '工作台端口已被占用。释放端口后重试。',
    'The workspace port is in use. Free the port and try again.',
  ],
  'host.failure.dataLocked': [
    '工作台数据正在被其他实例使用。关闭该实例后重试。',
    'Another instance is using this workspace data. Close it and try again.',
  ],
  'host.failure.dataPath': [
    '工作台数据目录不可用。请检查目录及所有者。',
    'The workspace data directory is unavailable. Check its location and owner.',
  ],
  'host.failure.startupFailed': [
    '工作台服务启动失败。请查看运行日志。',
    'The workspace service could not start. Check the runtime logs.',
  ],
  'host.failure.startupTimeout': [
    '工作台服务启动超时。',
    'The workspace service took too long to start.',
  ],
  'host.failure.startupCanceled': [
    '工作台服务启动已取消。',
    'Workspace service startup was canceled.',
  ],
  'host.failure.connectionFailed': [
    '无法启动或连接工作台服务。',
    'The workspace service could not be started or reached.',
  ],
  'host.failure.disconnected': [
    '工作台服务连接已断开。',
    'The workspace service was disconnected.',
  ],
  'host.failure.exited': ['工作台服务已退出。', 'The workspace service has stopped.'],
  'host.failure.protocolMismatch': [
    '工作台服务协议不兼容。',
    'The workspace service protocol is incompatible.',
  ],
  'host.failure.notStopped': ['工作台服务尚未停止。', 'The workspace service has not stopped yet.'],
  'host.failure.rendererGone': [
    '工作台窗口意外退出。',
    'The workspace window closed unexpectedly.',
  ],
  'host.failure.windowTimeout': [
    '工作台窗口加载超时。',
    'The workspace window took too long to load.',
  ],
  'host.recovery.detail': [
    '重新启动服务后可查看历史。中断的任务不会自动重跑。',
    'Restart the service to view your history. Interrupted tasks will not run again automatically.',
  ],
  'host.recovery.diagnostic': ['诊断详情：\n{{diagnostic}}', 'Diagnostic details:\n{{diagnostic}}'],
  'host.recovery.restart': ['重新启动服务', 'Restart service'],
  'host.action.exit': ['退出', 'Exit'],
  'host.action.cancel': ['取消', 'Cancel'],
  'host.action.ok': ['确定', 'OK'],
  'host.migration.chooseTitle': [
    '选择旧版工作台的数据目录',
    'Choose the old workspace data directory',
  ],
  'host.migration.chooseMessage': [
    '先退出使用该数据目录的旧版。请选择包含 atelier.sqlite 的目录。',
    'Close the old version using this data directory first. Choose the directory containing atelier.sqlite.',
  ],
  'host.migration.chooseButton': ['选择目录', 'Choose directory'],
  'host.migration.confirmTitle': ['迁入旧工作台数据', 'Import old workspace data'],
  'host.migration.confirmMessage': [
    '将旧工作台迁入新目录？',
    'Import the old workspace into a new directory?',
  ],
  'host.migration.confirmDetail': [
    '来源 {{source}}\n目标 {{destination}}\n原项目目录及旧数据保留。网页可能需要重新登录。',
    'Source: {{source}}\nDestination: {{destination}}\nYour original project directories and old data will be kept. Websites may require you to sign in again.',
  ],
  'host.migration.import': ['迁入', 'Import'],
  'host.migration.completeTitle': ['工作台数据已迁入', 'Workspace data imported'],
  'host.migration.completeMessage': [
    '已迁入 {{projects}} 个项目和 {{sessions}} 个会话',
    'Imported projects: {{projects}}; conversations: {{sessions}}',
  ],
  'host.migration.completeDetail': [
    '附件 {{attachments}} 个，交付物 {{artifacts}} 个。\n回退副本 {{backupPath}}',
    'Attachments: {{attachments}}; deliverables: {{artifacts}}.\nRollback copy: {{backupPath}}',
  ],
  'host.migration.open': ['打开工作台', 'Open workspace'],
  'host.migration.failedTitle': ['未迁入旧数据', 'Old data was not imported'],
  'host.migration.failedMessage': [
    '无法迁入所选工作台数据。',
    'The selected workspace data could not be imported.',
  ],
  'host.migration.worktreesLive': [
    '请先在旧工作台完成工作树操作并回收独立检出，再迁入到新数据目录。',
    'Finish the Git operations and reclaim the linked worktrees in the original workspace before importing to a new data directory.',
  ],
  'host.migration.worktreeSnapshotInvalid': [
    '工作树快照未通过完整性校验。',
    'A worktree snapshot failed verification.',
  ],
  'host.migration.failedDetail': [
    '检查来源目录及目标位置，再启动迁入向导。',
    'Check the source directory and destination, then start the import wizard again.',
  ],
  'host.files.chooseDirectory': ['选择项目目录', 'Choose project directory'],
  'host.files.chooseButton': ['选择目录', 'Choose directory'],
  'host.files.saveArtifact': ['另存交付物', 'Save deliverable as'],
  'host.files.saveButton': ['保存', 'Save'],
  'host.files.exportDiagnostics': ['导出工作台诊断', 'Export workspace diagnostics'],
  'host.files.exportButton': ['导出', 'Export'],
  'host.files.invalidSource': [
    '文件操作来源无效。',
    'The file operation came from an untrusted source.',
  ],
  'host.files.connectionChanged': ['工作台连接已更新。', 'The workspace connection has changed.'],
  'host.files.readFailed': [
    '无法读取交付物，请重新打开后重试。',
    'The deliverable could not be read. Open it again and retry.',
  ],
  'host.files.tooLarge': [
    '交付物超过另存大小限制。',
    'The deliverable exceeds the size limit for saving a copy.',
  ],
  'host.rpc.invalidSource': [
    '桌面 RPC 请求来源无效。',
    'The desktop RPC request came from an untrusted source.',
  ],
  'host.rpc.connectionChanged': [
    '工作台连接已更新，请重试。',
    'The workspace connection has changed. Please try again.',
  ],
  'host.rpc.invalidInput': [
    '桌面 RPC 请求参数无效。',
    'The desktop RPC request input is invalid.',
  ],
  'host.rpc.invalidOutput': [
    '桌面 RPC 返回结果无效。',
    'The desktop RPC response payload is invalid.',
  ],
  'host.clipboard.invalidInput': [
    '剪贴板内容无效或超出长度限制。',
    'Clipboard content is invalid or exceeds the maximum length.',
  ],
  'host.files.saveFailed': ['无法保存选定的文件。', 'The selected file could not be saved.'],
  'host.channels.telegramAuthentication': [
    'Telegram 拒绝了 Bot Token（HTTP {{code}}）。请检查 Token。',
    'Telegram rejected the Bot Token (HTTP {{code}}). Check the token.',
  ],
  'host.channels.telegramConflict': [
    '同一 Bot 正在其他实例中轮询（HTTP 409）。请停止另一实例后重试。',
    'Another instance is polling this bot (HTTP 409). Stop it and retry.',
  ],
  'host.channels.telegramApi': [
    'Telegram API 返回错误（HTTP {{code}}）。',
    'The Telegram API returned an error (HTTP {{code}}).',
  ],
  'host.channels.telegramCertificate': [
    '无法验证 Telegram 的安全连接（{{code}}）。请检查系统时间和网络证书。',
    'Could not verify the secure Telegram connection ({{code}}). Check your system clock and certificates.',
  ],
  'host.channels.telegramNetworkCode': [
    '无法连接 Telegram Bot API（{{code}}）。请检查网络或代理。',
    'Could not reach the Telegram Bot API ({{code}}). Check your network or proxy.',
  ],
  'host.channels.telegramQueued': ['已接收，等待执行。', 'Received; queued for execution.'],
  'host.channels.telegramQueuedBehindApproval': [
    '已接收并排队：当前会话有待审批操作，处理后将自动继续（发送 /status 查看，/stop 可中止当前任务）。',
    'Queued: the current session is waiting for approval and will continue once resolved (send /status to inspect or /stop to cancel the active run).',
  ],
  'host.channels.telegramQueuedBehindRun': [
    '已接收并排队：当前会话正在处理上一条任务，完成后将自动继续（发送 /stop 可中止当前任务）。',
    'Queued: the current session is busy with an active task and will continue automatically once it finishes (send /stop to cancel the active run).',
  ],
  'host.channels.batchQueued': [
    '已将 {{count}} 条消息合并为一轮，等待执行。',
    'Combined {{count}} messages into one turn; queued for execution.',
  ],
  'host.channels.telegramCompleted': ['已完成，请在桌面查看结果。', 'Completed; see the desktop.'],
  'host.channels.telegramWithdrawn': ['待办已撤回。', 'The queued message was withdrawn.'],
  'host.channels.telegramStopped': ['已停止。', 'Stopped.'],
  'host.channels.telegramInterrupted': [
    '运行中断，请在桌面核对。',
    'Interrupted; check the desktop.',
  ],
  'host.channels.telegramFailed': ['运行失败，请在桌面查看详情。', 'Failed; see the desktop.'],
  'host.channels.telegramNotAdmitted': [
    '这条消息未能入队，请查看 /status 或稍后重发。',
    'This message was not queued. Check /status or retry later.',
  ],
  'host.channels.telegramNetwork': [
    '无法完成 Telegram Bot API 请求。请检查网络后重试。',
    'The Telegram Bot API request could not be completed. Check your connection and retry.',
  ],
  'host.channels.telegramTimeout': [
    '等待 Telegram Bot API 响应超时。请检查网络或代理。',
    'The Telegram Bot API took too long to respond. Check your network or proxy.',
  ],
  'host.channels.telegramCommandMenu': [
    '打开主控面板（会话/模型/权限/定时任务/运维）',
    'Open unified control panel (sessions/models/tasks/ops)',
  ],
  'host.channels.telegramCommandProjects': ['查看并切换本地项目', 'View and switch local projects'],
  'host.channels.telegramCommandStatus': [
    '查看运行、排队和待审批任务',
    'View running, queued and approval activity',
  ],
  'host.channels.telegramCommandNew': ['开启新会话', 'Start a new conversation'],
  'host.channels.telegramCommandStop': ['中止本聊天的当前任务', 'Stop this chat’s current task'],
  'host.channels.telegramCommandTasks': ['查看并管理定时任务', 'View and manage scheduled tasks'],
  'host.channels.telegramCommandRebuild': [
    '远程拉取代码、编译并重启应用',
    'Pull, rebuild, and restart desktop app',
  ],
  'host.channels.sessionRebuildPrivateOnly': [
    '仅支持在已配对的本人私聊中执行远程编译重启。',
    'Remote rebuild and restart is only available in a paired private chat.',
  ],
  'host.channels.sessionRebuildUnavailable': [
    '当前运行模式未启用远程编译重启。',
    'Remote rebuild and restart is not available in this runtime.',
  ],
  'host.channels.sessionPaired': [
    '✅ 配对已批准。可以发送消息，或使用 /projects、/status、/new、/stop。',
    '✅ Pairing approved. Send a message or use /projects, /status, /new, or /stop.',
  ],
  'host.channels.sessionProjectsPrivate': [
    '请在已配对的 Bot 私聊中查看或切换项目。',
    'View or switch projects in a paired private chat with the bot.',
  ],
  'host.channels.sessionProjectsChoose': [
    '选择这个聊天要使用的项目：',
    'Choose a project for this chat:',
  ],
  'host.channels.sessionProjectsEmpty': [
    '没有可用的本地项目。请先在桌面端绑定项目。',
    'No local projects are available. Add one in the desktop app first.',
  ],
  'host.channels.sessionProjectsPrevious': ['上一页', 'Previous page'],
  'host.channels.sessionProjectsNext': ['下一页', 'Next page'],
  'host.channels.sessionAssistantButton': ['独立助手', 'Standalone assistant'],
  'host.channels.sessionProjectUnavailable': [
    '这个项目已不可用。请重新发送 /projects。',
    'This project is no longer available. Send /projects again.',
  ],
  'host.channels.sessionProjectAlreadySelected': [
    '当前已选：{{name}}。',
    'Already selected: {{name}}.',
  ],
  'host.channels.sessionProjectSwitched': [
    '已切换到：{{name}}。下一条消息将发到该会话。',
    'Switched to {{name}}. Your next message will go to this conversation.',
  ],
  'host.channels.sessionActivity': [
    '运行中：{{running}} · 排队：{{queued}} · 待审批：{{approvals}}',
    'Active: {{running}} · Queued: {{queued}} · Pending approvals: {{approvals}}',
  ],
  'host.channels.sessionPausedQueue': [
    '{{count}} 条队列消息需要在桌面复核。',
    '{{count}} queued messages require desktop review.',
  ],
  'host.channels.sessionUnknownDelivery': [
    '{{count}} 条消息的发送结果待确认，请在桌面核对。',
    'Delivery is unconfirmed for {{count}} messages. Check the desktop.',
  ],
  'host.channels.sessionStatusRunning': ['运行中', 'Running'],
  'host.channels.sessionStatusQueued': ['排队', 'Queued'],
  'host.channels.sessionApprovalCard': [
    '等待审批 · {{project}}\n在项目沙箱中执行\n{{command}}',
    'Approval requested · {{project}}\nRun in the project sandbox\n{{command}}',
  ],
  'host.channels.sessionApprovalDesktop': [
    '⚠️ 当前任务正在等待审批，但此对话尚未开启「手机审批」。请回到桌面端处理，或在 /menu → 模型与权限 中开启手机审批。',
    '⚠️ The active task is waiting for approval, but mobile approval is off for this chat. Approve on desktop or enable mobile approval in /menu.',
  ],
  'host.channels.sessionApprovalAllow': ['允许本次', 'Allow once'],
  'host.channels.sessionApprovalDeny': ['拒绝', 'Deny'],
  'host.channels.sessionApprovalAllowed': ['已允许本次操作。', 'Allowed this operation.'],
  'host.channels.sessionApprovalDenied': ['已拒绝本次操作。', 'Denied this operation.'],
  'host.channels.sessionApprovalStale': [
    '此审批已处理、失效或操作发生变化。请查看 Atelier 桌面。',
    'This approval was resolved, expired, or changed. Check Atelier on your desktop.',
  ],
  'host.channels.sessionApprovalRetry': [
    '暂时无法提交审批，请重试或在桌面处理。',
    'Could not submit the decision. Retry or review it on your desktop.',
  ],
  'host.channels.sessionStatusApproval': ['待审批', 'Awaiting approval'],
  'host.channels.sessionStatusStopping': ['正在停止', 'Stopping'],
  'host.channels.sessionAssistant': ['范围：独立对话', 'Scope: standalone chat'],
  'host.channels.sessionProject': ['项目：{{name}}', 'Project: {{name}}'],
  'host.channels.sessionNew': ['已开启新会话 {{id}}。', 'Started a new conversation: {{id}}.'],
  'host.channels.sessionCurrent': ['当前会话：{{id}}', 'Current conversation: {{id}}'],
  'host.channels.sessionMissing': [
    '发消息或使用 /new 开始对话。',
    'Send a message or use /new to start a conversation.',
  ],
  'host.channels.sessionIdle': ['当前空闲。', 'No task is running.'],
  'host.channels.sessionRunning': ['当前正在执行任务。', 'A task is running.'],
  'host.channels.sessionStopping': ['已发送中止请求。', 'Stop requested.'],
  'host.channels.sessionMode': ['运行模式：{{mode}}', 'Run mode: {{mode}}'],
  'host.channels.sessionModeReadonly': ['只读', 'Read only'],
  'host.channels.sessionModeEdit': ['受控修改', 'Controlled edits'],
  'host.channels.sessionModeAutomatic': ['全工具自动化', 'Full tool automation'],
  'host.channels.sessionModeNative': ['本机信任', 'Trust this device'],
  'host.channels.sessionPrivateRequired': [
    '此模式仅可用于已配对的 Telegram 私聊。',
    'This mode is available in paired Telegram direct chats.',
  ],
  'host.channels.sessionNativeUnavailable': [
    '当前会话或设备无法使用本机信任。请在桌面更改关联模式。',
    'Trust this device is unavailable for this conversation or device. Change the mode in the desktop app.',
  ],
  'host.channels.sessionAgentModeDenied': [
    '关联的智能体限制了运行模式，请在桌面重新选择。',
    'The linked agent limits the execution mode. Change the mode in the desktop app.',
  ],
  'host.channels.sessionChanged': [
    '会话关联已切换，请在新会话中重发。',
    'The conversation link changed. Send your message again in the new conversation.',
  ],
  'host.channels.sessionBindingChanged': [
    '当前配对已变化，请重新发送消息。',
    'The pairing has changed. Send the message again.',
  ],
  'host.channels.sessionUnavailable': [
    '关联会话或项目不可用，请在桌面端重新选择。',
    'The linked conversation or project is unavailable. Choose another in the desktop app.',
  ],
  'host.channels.sessionNewScope': [
    '当前会话使用特定智能体或独立工作树，请在桌面端选择新的会话。',
    'This conversation uses a specific agent or worktree. Choose a new conversation in the desktop app.',
  ],
  'host.channels.sessionBusy': [
    '此会话正在桌面端执行任务，请稍后重发。',
    'The desktop app is running a task in this conversation. Send your message again later.',
  ],
  'host.channels.sessionRunFailed': [
    '⚠️ 无法启动或完成任务：{{message}}',
    '⚠️ Could not start or finish the task: {{message}}',
  ],
  'host.tray.tooltip': ['atelier 工作台', 'atelier Workbench'],
  'host.tray.show': ['显示工作台', 'Show atelier'],
  'host.tray.minimizeToTray': ['关闭窗口时最小化到托盘', 'Minimize to tray on close'],
  'host.tray.quit': ['退出 atelier', 'Quit atelier'],
} as const;

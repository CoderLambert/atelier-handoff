/**
 * @file 定义斜杠命令双语词条。
 * @implementation 维护 commands 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const chatCommands = {
  'commands.approveHelp': [
    '批准此版本会开启新的受控修改任务。后续工具仍按原有权限处理。',
    'Approving this version starts a new controlled-edit run. Normal tool permissions still apply.',
  ],
  'commands.approvePlan': ['批准并开始实施', 'Approve and start implementation'],
  'commands.modeActive': ['规划中', 'Plan mode'],
  'commands.modePendingOn': ['待开启规划', 'Plan mode pending'],
  'commands.modePendingOff': ['待关闭规划', 'Exit Plan mode pending'],
  'commands.planMode': ['规划模式', 'Plan mode'],
  'commands.modeOn': ['开启规划模式', 'Enable Plan mode'],
  'commands.modeOff': ['关闭规划模式', 'Exit Plan mode'],
  'commands.modeLocked': ['当前还不能切换规划模式。', 'Plan mode cannot be changed right now.'],
  'commands.modeChanged': [
    '规划模式已变化。请确认输入框中的模式后重试。草稿已保留。',
    'Plan mode changed. Check the mode in the composer before retrying. Your draft was kept.',
  ],
  'commands.planUsage': [
    '用 /plan 开启，/plan off 关闭，或在 /plan 后输入规划目标。',
    'Use /plan to enable, /plan off to exit, or type a goal after /plan to start planning.',
  ],
  'commands.planReadOnlyHelp': [
    '消息将用于只读规划，不会直接实施。',
    'Messages start read-only planning, not implementation.',
  ],
  'commands.planWaitRun': [
    '当前任务与已有队列处理完毕后才能发送规划目标。草稿会保留。',
    'Wait for the current task and queued messages before sending a planning goal. Your draft will be kept.',
  ],
  'commands.planTextOnly': [
    '规划仅支持文本。请移除附件、上下文和 Skill 或命令选择，或关闭规划模式。草稿已保留。',
    'Planning only supports text. Remove attachments, context, and skill or command selections, or exit Plan mode. Your draft was kept.',
  ],
  'commands.approveContinue': ['批准并继续', 'Approve and continue'],
  'commands.approveContinueHelp': [
    '批准后在本轮继续；写入和命令仍需单独授权。',
    'Approval continues this turn. Writes and commands still require separate authorization.',
  ],
  'commands.continuePlanning': ['继续规划', 'Keep planning'],
  'commands.revising': ['正在发送反馈…', 'Sending feedback…'],
  'commands.dismissReview': ['收回评审', 'Dismiss review'],
  'commands.dismissing': ['正在收回评审…', 'Dismissing review…'],
  'commands.feedbackLabel': ['反馈（可选）', 'Feedback (optional)'],
  'commands.feedbackPlaceholder': [
    '希望下一版如何调整？',
    'What should change in the next revision?',
  ],
  'commands.feedbackTooLong': [
    '反馈不能超过 {{count}} 个字符。',
    'Feedback must be at most {{count}} characters.',
  ],
  'commands.revisionNumber': ['第 {{number}} 版', 'Revision {{number}}'],
  'commands.openRevision': [
    '预览第 {{number}} 版：{{title}}',
    'Preview revision {{number}}: {{title}}',
  ],
  'commands.openLegacyPreview': ['预览旧版方案', 'Preview legacy plan'],
  'commands.planRevised': ['已反馈', 'Feedback sent'],
  'commands.planDismissed': ['已收回', 'Dismissed'],
  'commands.planExpired': ['已超时', 'Expired'],
  'commands.planInterrupted': ['已中断', 'Interrupted'],
  'commands.previewTitle': ['方案预览', 'Plan preview'],
  'commands.previewExpand': ['全屏显示方案', 'Expand plan preview'],
  'commands.previewDock': ['停靠方案预览', 'Dock plan preview'],
  'commands.previewCollapse': ['收起方案预览', 'Collapse plan preview'],
  'commands.previewClose': ['关闭此方案预览', 'Close this plan preview'],
  'commands.previewLoading': ['正在加载此修订…', 'Loading this revision…'],
  'commands.previewFailed': [
    '无法加载此修订。该版本可能已不可用。',
    'Could not load this revision. It may no longer be available.',
  ],
  'commands.previewRetry': ['重试加载', 'Retry loading'],
  'commands.cancelPlan': ['取消方案', 'Cancel plan'],
  'commands.close': ['关闭命令面板', 'Close command panel'],
  'commands.decisionFailed': ['无法保存决定，请重试。', 'Could not save the decision. Try again.'],
  'commands.goal': ['规划目标', 'Planning goal'],
  'commands.keyboard': [
    'Enter 提交，Shift+Enter 换行，Esc 关闭。',
    'Enter submits, Shift+Enter inserts a line break, and Esc closes the panel.',
  ],
  'commands.menu': ['会话命令', 'Session commands'],
  'commands.menuPlan': ['/plan 规划方案', '/plan Draft a plan'],
  'commands.planApproved': ['已批准', 'Approved'],
  'commands.planApproving': ['正在批准…', 'Approving…'],
  'commands.planBlocked': [
    '请等待当前任务和队列结束，并确认项目目录和智能体可用。',
    'Wait for the current run and queue to finish, and make sure the project directory and agent are available.',
  ],
  'commands.planCancelled': ['已取消', 'Cancelled'],
  'commands.planCancelling': ['正在取消…', 'Cancelling…'],
  'commands.planFailed': [
    '无法开始规划，目标已保留。',
    'Could not start planning. Your goal was kept.',
  ],
  'commands.compactFailed': [
    '无法压缩上下文，请稍后重试。',
    'Could not compact context. Try again.',
  ],
  'commands.compactUnavailable': [
    '当前会话还没有可压缩的原生上下文。',
    'This session has no resumable native context to compact yet.',
  ],
  'commands.compactShort': ['压缩上下文', 'Compact'],
  'commands.compactShortHelp': [
    '把较早对话压缩为紧凑摘要，可在 /compact 后补充要保留的重点',
    'Summarize earlier turns into a compact context; optionally add focus after /compact',
  ],
  'commands.compactPending': ['正在压缩上下文…', 'Compacting context…'],
  'commands.compactUsage': [
    '回车压缩当前会话上下文，也可在 /compact 后附加要保留的重点。',
    'Press Enter to compact session context, or add focus instructions after /compact.',
  ],
  'commands.compactTooLong': [
    '压缩焦点过长，请精简后再试。',
    'Compaction focus is too long. Shorten it and try again.',
  ],
  'commands.planHelp': [
    '先调查并生成待审方案，不改动项目文件。',
    'Investigate and draft a plan for review without editing project files.',
  ],
  'commands.planOutdated': ['已过期', 'Out of date'],
  'commands.planPending': ['正在提交规划目标…', 'Submitting planning goal…'],
  'commands.planPlaceholder': ['描述要规划的目标…', 'Describe what to plan…'],
  'commands.planPreparing': ['正在收尾', 'Finishing planning'],
  'commands.planReadonly': [
    '当前智能体为只读，无法批准实施。',
    'The current agent is read-only and cannot implement this plan.',
  ],
  'commands.planReview': ['待评审', 'Ready for review'],
  'commands.addGroup': ['添加', 'Add'],
  'commands.globalSkill': ['全局 Skill', 'Global Skill'],
  'commands.legacySkill': ['旧项目 Skill', 'Legacy project Skill'],
  'commands.commandGroup': ['指令', 'Commands'],
  'commands.planShort': ['规划方案', 'Plan'],
  'commands.planShortHelp': [
    '开启只读规划；输入 off 退出，或填写规划目标',
    'Enable read-only planning; add off to exit or enter a planning goal',
  ],
  'commands.planStale': ['会话已变化，请重新规划。', 'The session has changed. Draft a new plan.'],
  'commands.planTitle': ['/plan 规划方案', '/plan Draft a plan'],
  'commands.proposalText': ['方案正文', 'Plan content'],
  'commands.proposalTitle': ['实施方案', 'Implementation plan'],
  'commands.reviseHelp': [
    '要调整方案，请用 /plan 说明需要修改的内容。',
    'To revise the plan, use /plan and describe what should change.',
  ],
  'commands.startPlan': ['开始规划', 'Start planning'],
  'commands.unavailable': [
    '此会话当前无法使用该命令。',
    'This command is unavailable in the current session.',
  ],
} as const;

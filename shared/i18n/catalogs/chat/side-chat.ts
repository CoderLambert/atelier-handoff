/**
 * @file 定义侧边对话双语词条。
 * @implementation 维护 sideChat 词条。
 * @updated 2026-12-26T10:12:00-06:00
 */
export const chatSideChat = {
  'sideChat.title': ['侧边对话', 'Side chat'],
  'sideChat.untitled': ['侧聊 · {{date}}', 'Side chat · {{date}}'],
  'sideChat.anchorIncomplete': [
    '等助手回复完成后，再从此消息开启侧聊。',
    'Wait for the assistant to finish replying before starting from this message.',
  ],
  'sideChat.configuring': [
    '侧聊正在配置工作树，请稍后重试。',
    'The side chat is setting up a worktree. Try again in a moment.',
  ],
  'sideChat.routeChanged': [
    '模型路线已变化。请恢复原路线，或新建空白侧聊。',
    'The model route changed. Restore the original route or start a blank side chat.',
  ],
  'sideChat.routeUnavailable': [
    '侧聊需要可验证的本机模型路线。',
    'Side chat needs a verifiable local model route.',
  ],
  'sideChat.modeDenied': [
    '当前侧聊模式不允许选定的工具或权限。',
    'This side chat mode does not allow the selected tools or permissions.',
  ],
  'sideChat.tabs': ['侧边对话标签', 'Side chat tabs'],
  'sideChat.new': ['新建侧边对话', 'New side chat'],
  'sideChat.newDesc': ['在右侧面板开启新的侧边对话', 'Start a new side chat in the right panel'],
  'sideChat.newLatest': ['从最新消息新建', 'Start from latest message'],
  'sideChat.newBlank': ['新建空白对话', 'Start a blank chat'],
  'sideChat.history': ['侧边对话历史', 'Side chat history'],
  'sideChat.noHistory': ['没有已关闭的侧边对话', 'No closed side chats'],
  'sideChat.closeTab': ['关闭标签：{{title}}', 'Close tab: {{title}}'],
  'sideChat.anchorAction': ['从此消息开启侧边对话', 'Start a side chat from this message'],
  'sideChat.noOpenTabs': ['标签已关闭，可从历史重新打开。', 'Reopen a chat from history.'],
  'sideChat.archivedSource': [
    '恢复主会话后即可开启侧边对话。',
    'Restore the main session to start a side chat.',
  ],
  'sideChat.welcomeTitle': ['在这里继续讨论', 'Continue the discussion here'],
  'sideChat.welcomeHelp': [
    '这段对话和草稿独立于主会话。',
    'This conversation has its own history and draft.',
  ],
  'sideChat.contextNone': ['空白上下文', 'No inherited context'],
  'sideChat.contextReady': ['已固定主会话上下文', 'Main conversation context pinned'],
  'sideChat.contextLimited': ['已固定部分主会话上下文', 'Partial main conversation context pinned'],
  'sideChat.discussionHelp': ['讨论模式 · 不调用工具', 'Discussion mode · No tools'],
  'sideChat.inputPlaceholder': ['在侧边讨论…', 'Discuss on the side…'],
  'sideChat.imagesOnly': [
    '讨论模式仅支持 PNG 和 JPEG 图片附件。',
    'Discussion mode only supports PNG and JPEG image attachments.',
  ],
  'sideChat.enableProject': ['启用项目模式', 'Enable project mode'],
  'sideChat.projectMode': ['项目模式', 'Project mode'],
  'sideChat.projectHelp': [
    '项目模式允许工具访问项目。写操作仍需审批，并且只可在此侧聊独立的工作树中执行。',
    'Project mode gives tools access to the project. Edits still require approval and must run in a worktree dedicated to this side chat.',
  ],
  'sideChat.projectShortHelp': [
    '工具可访问项目；更改文件需审批。',
    'Tools can access the project. File changes require approval.',
  ],
  'sideChat.switchDiscussion': ['切换到讨论模式', 'Switch to discussion mode'],
  'sideChat.switchDiscussionHelp': [
    '保留对话和草稿，后续消息不再调用工具。',
    'Keep the conversation and draft, but disallow tool use for future messages.',
  ],
  'sideChat.worktreeRequired': [
    '创建此侧聊的独立工作树后才可进行写操作。',
    'Create a worktree dedicated to this side chat to enable edits.',
  ],
  'sideChat.createWorktree': ['创建独立工作树', 'Create a dedicated worktree'],
  'sideChat.busyHint': [
    '请先结束运行并处理消息队列。',
    'Finish the current run and clear the message queue first.',
  ],
  'sideChat.actions': ['侧边对话操作', 'Side chat actions'],
  'sideChat.promote': ['转为普通会话', 'Promote to main session'],
  'sideChat.promoteHelp': [
    '保留同一段对话和草稿，移出侧边历史，并在会话列表中打开。',
    'Keep this conversation and its draft, remove it from side chat history, and open it in the session list.',
  ],
  'sideChat.delete': ['删除侧边对话', 'Delete side chat'],
  'sideChat.deleteHelp': [
    '此对话及其草稿将被删除。仅关闭标签可保留历史。',
    'Delete this conversation and its draft. Close the tab instead to keep them in history.',
  ],
  'sideChat.cancel': ['取消', 'Cancel'],
  'sideChat.retry': ['重试', 'Retry'],
  'sideChat.loading': ['正在加载侧边对话…', 'Loading side chats…'],
  'sideChat.creating': ['正在新建侧边对话…', 'Creating side chat…'],
  'sideChat.createFailed': ['无法新建侧边对话。', 'Could not create a side chat.'],
  'sideChat.loadFailed': ['无法加载侧边对话。', 'Could not load side chats.'],
  'sideChat.actionFailed': ['未能完成侧边对话操作。', 'Could not complete the side chat action.'],
  'sideChat.quoteToParent': ['引用到主会话草稿', 'Quote in main session draft'],
  'sideChat.quoteAdded': [
    '引用已加入主会话草稿，尚未发送。',
    'Quote added to the main session draft. Nothing was sent.',
  ],
  'sideChat.quoteUnavailable': [
    '主会话草稿当前不可用。',
    'The main session draft is unavailable right now.',
  ],
  'sideChat.trace': ['侧边对话运行详情', 'Side chat run details'],
  'sideChat.expand': ['全屏查看侧边对话', 'Expand side chat to full window'],
  'sideChat.dock': ['还原侧边对话侧栏', 'Dock side chat sidebar'],
  'sideChat.collapse': ['收起侧边对话', 'Hide side chat'],
  'sideChat.deleteParentList': [
    '以下未转正的侧边对话也将被删除：',
    'These unpromoted side chats will also be deleted:',
  ],
  'sideChat.deleteParentPromoted': [
    '已转正的侧边对话及其已继承的内容不会被删除。',
    'Promoted side chats and the context they already inherited will not be deleted.',
  ],
  'sideChat.deleteParentChanged': [
    '侧边对话列表已变化，请核对后重新确认删除。',
    'The side chat list changed. Review it before confirming deletion again.',
  ],
  'sideChat.deleteParentBusy': [
    '请先在侧边对话中结束运行并处理消息队列。',
    'Finish runs and clear queues in the side chats before deleting this session.',
  ],
  'sideChat.deleteParentChecking': ['正在检查侧边对话…', 'Checking side chats…'],
} as const;

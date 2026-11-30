import { useUiTranslation } from '@/i18n';

// Renderer-only catalog: Batch 3A's shared files are owned by the runtime change.
const messages = {
  previewLoading: ['正在读取删除影响…', 'Checking deletion impact…'],
  previewFailed: ['无法读取删除预览。请重试。', 'Could not load the deletion preview. Try again.'],
  refresh: ['刷新预览', 'Refresh preview'],
  empty: ['没有额外的删除影响。', 'There are no additional impacts.'],
  irreversible: ['删除一经接受便无法撤销。', 'Once accepted, deletion cannot be undone.'],
  blocker: ['必须先处理', 'Resolve before deleting'],
  detach: ['将自动解除的关联', 'Links removed automatically'],
  retain: ['将保留', 'Kept'],
  delete: ['将删除', 'Deleted'],
  blockerHelp: ['处理以下事项后，请刷新预览。', 'Resolve these items, then refresh the preview.'],
  failure: [
    '未能确认删除。请检查刷新后的预览，再决定是否删除。',
    'Deletion could not be confirmed. Review the refreshed preview before trying again.',
  ],
  changed: [
    '删除影响已变化。请核对新预览，再确认删除。',
    'The deletion impact changed. Review the new preview before confirming again.',
  ],
  blocked: [
    '删除暂时受阻。请根据新预览处理阻塞项。',
    'Deletion is blocked. Review the updated preview for items to resolve.',
  ],
  submitting: ['正在提交删除…', 'Submitting deletion…'],
  cleanup: ['会话删除记录', 'Session deletion activity'],
  cleanupPending: ['清理中', 'Cleaning up'],
  cleanupRetrying: ['等待重试', 'Cleanup retrying'],
  cleanupComplete: ['清理完成', 'Cleanup complete'],
  cleanupUnknown: ['清理状态未知', 'Cleanup status unknown'],
  pending: ['删除已接受，正在后台清理。', 'Deletion accepted. Cleaning up in the background.'],
  retrying: [
    '删除已接受，清理遇到问题，系统将自动重试。',
    'Deletion accepted. Cleanup hit a problem and will retry automatically.',
  ],
  completed: ['会话清理已完成。', 'Session cleanup complete.'],
  statusLoading: ['正在检查清理状态…', 'Checking cleanup status…'],
  statusFailed: ['暂时无法读取清理状态。', 'Could not check cleanup status.'],
  retry: ['重试查询', 'Retry status check'],
  dismiss: ['关闭记录', 'Dismiss record'],
  unknown: ['其他影响', 'Other impact'],
} as const satisfies Record<string, readonly [string, string]>;

const impacts = new Map<string, readonly [string, string]>(
  Object.entries({
    active_run: ['有运行尚未结束', 'A run is still active'],
    pending_permission: ['有权限请求待处理', 'A permission request is pending'],
    pending_queue: ['有消息仍在队列中', 'Messages are still queued'],
    active_upload: ['有上传尚未结束', 'An upload is still active'],
    active_terminal: ['终端中有进程尚未结束', 'A terminal process is still running'],
    active_fork: ['正在派生会话', 'A session fork is in progress'],
    session_configuring: ['正在配置会话', 'The session is being configured'],
    active_worktree: ['工作树操作尚未结束', 'A worktree operation is still active'],
    project_ref: ['项目与会话的关联', 'Project link to this session'],
    workspace_location: [
      '指向该会话的恢复位置',
      'Saved workspace location pointing to this session',
    ],
    schedule_reselect: [
      '定时任务暂停，需重新选择目标会话',
      'Schedule pauses until a new target session is selected',
    ],
    schedule_recreate: [
      '定时任务解除当前会话关联，下次运行时新建会话',
      'Schedule unlinks this session and creates a new one on its next run',
    ],
    channel_reselect: [
      '通道解除绑定，需重新选择会话',
      'Channel unlinks and needs a new session selected',
    ],
    channel_recreate: [
      '通道解除当前会话关联，下次使用时新建会话',
      'Channel unlinks this session and creates a new one the next time it is used',
    ],
    channel_assistant_reference: ['通道助手关联', 'Channel assistant reference'],
    side_chat: ['未转正的侧聊', 'Unpromoted side chat'],
    side_chat_provenance: ['已转正侧聊及其来源记录', 'Promoted side chat and its source record'],
    worktree_binding: [
      '工作树及其快照（仅清除会话绑定）',
      'Worktree and snapshots (only the session binding is removed)',
    ],
    fork_provenance: ['派生会话及其来源记录', 'Forked session and its source record'],
    session_content: [
      '会话内容、草稿和自有附件',
      'Session content, draft, and attachments owned by the session',
    ],
  } satisfies Record<string, readonly [string, string]>),
);

export function useSessionDeletionText() {
  const { locale } = useUiTranslation('workbench');
  const index = locale === 'zh-CN' ? 0 : 1;
  const text = (key: keyof typeof messages) => messages[key][index];
  return {
    text,
    impactText: (code: string) => (impacts.get(code) ?? messages.unknown)[index],
    number: new Intl.NumberFormat(locale),
  };
}

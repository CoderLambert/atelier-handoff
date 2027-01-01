/**
 * @file 提供诊断预览、接收回执与复查的双语词条。
 * @implementation 区分本地标记、磁盘与未保存文本、语言服务证据及队列状态。
 * @updated 2027-01-01T03:22:00+08:00
 */
export const diagnosticHandoff = {
  title: ['发送诊断', 'Send diagnostic'],
  description: [
    '请智能体只读分析并建议修复。保留目标会话的草稿。',
    'Ask for a read-only analysis and suggested fix. The session draft stays intact.',
  ],
  loading: ['正在核对文件和会话…', 'Checking file and session…'],
  failed: [
    '无法核对文件或会话。请重试，或重新选择诊断。',
    'Could not verify the file or session. Retry or select the diagnostic again.',
  ],
  retry: ['重试', 'Retry'],
  stale: [
    '文件、诊断或目标已变化。请在编辑器中重新选择。',
    'The file, diagnostic or target changed. Select the issue again in the editor.',
  ],
  unavailable: [
    '当前目标不可用。请选择其他引擎新建会话。',
    'This target is unavailable. Choose another engine to start a session.',
  ],
  tree: [
    '编辑器使用项目根目录，此会话使用另一工作树。',
    'The editor uses the project root. This session uses a different worktree.',
  ],
  source: ['语言服务标记', 'Language server marker'],
  marker: ['编辑器标记', 'Editor marker'],
  issue: ['选择诊断', 'Select issue'],
  saved: ['编辑器 v{{version}}，与磁盘一致', 'Editor v{{version}} matches disk'],
  unsaved: [
    '编辑器 v{{version}} 与磁盘不同，可能含未保存修改',
    'Editor v{{version}} differs from disk and may contain unsaved edits',
  ],
  target: ['目标会话 · 项目根目录', 'Destination · project root'],
  current: ['当前会话 · {{name}}', 'Current session · {{name}}'],
  create: ['新建会话 · {{engine}}', 'New session · {{engine}}'],
  model: ['模型', 'Model'],
  include: ['附上这段代码', 'Include this excerpt'],
  busy: [
    '会话忙碌。先排队，支持插话时可选择立即插入。',
    'This session is busy. Queue first, then insert into the active run if available.',
  ],
  send: ['发送', 'Send'],
  queue: ['加入队列', 'Queue'],
  cancel: ['取消', 'Cancel'],
  sending: ['正在发送…', 'Sending…'],
  unknown: [
    '未确认接收。请先查看目标会话，重试会沿用本次编号。',
    'Receipt unconfirmed. Check the destination first. Retrying uses the same request ID.',
  ],
  accepted: ['会话已接收诊断', 'The session accepted the diagnostic'],
  queued: ['已加入目标会话队列', 'Queued in the destination session'],
  runFailed: [
    '会话已接收，但运行失败。请打开会话查看。',
    'The session accepted the diagnostic, but the run failed. Open the session for details.',
  ],
  live: ['插入当前运行', 'Send to active run'],
  inserting: ['正在等待插话回执…', 'Waiting for insertion confirmation…'],
  uncertain: ['插话结果待核对，请在会话中查看。', 'Insertion is unconfirmed. Check the session.'],
  inserted: ['已插入运行', 'Inserted into the run'],
  open: ['打开会话', 'Open session'],
  close: ['关闭', 'Close'],
  recheck: ['复查文件', 'Recheck file'],
  reviewing: ['正在复查…', 'Rechecking…'],
  fresh: [
    '最新语言服务结果共 {{total}} 条诊断。',
    'Latest language server results for this file · {{total}} diagnostics.',
  ],
  outdated: [
    '结果已过期或来自缓存，无法确认修复。',
    'Results are stale or cached. A fix cannot be confirmed.',
  ],
  noProof: [
    '未获得最新语言服务结果，无法确认修复。',
    'No current language server result. A fix cannot be confirmed.',
  ],
  editorOnly: [
    '语言服务结果不涵盖编辑器专属标记。',
    'Language server results do not cover editor-only markers.',
  ],
} as const;

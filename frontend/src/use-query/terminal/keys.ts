/**
 * @file 定义人工终端查询身份和会话入口。
 * @implementation 列表缓存按 runtime 与 session 隔离，快捷命令提供前缀与按 projectId 隔离的查询键，所有操作仅传已知实体 ID。
 * @updated 2026-12-25T09:12:00-08:00
 */
export const terminalKeys = {
  capabilities: ['terminal', 'capabilities'] as const,
  sshHosts: ['terminal', 'ssh-hosts'] as const,
  quickCommandsAll: ['terminal', 'quick-commands'] as const,
  quickCommands: (projectId: string | null) =>
    ['terminal', 'quick-commands', projectId ?? 'global'] as const,
  list: (runtimeId: string, sessionId: string) => ['terminal', runtimeId, sessionId] as const,
};
export const terminalSessionUrl = (sessionId: string) =>
  `/api/sessions/${encodeURIComponent(sessionId)}/terminals`;
export const terminalUrl = (sessionId: string, terminalId: string) =>
  `${terminalSessionUrl(sessionId)}/${encodeURIComponent(terminalId)}`;

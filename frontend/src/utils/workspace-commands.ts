/**
 * @file 提供工作台跨视图命令通道与跨视图上下文项目推导工具。
 * @implementation 封装强类型 WorkspaceCommand 派发/订阅并校验事件载荷，同时按会话与草稿上下文推导当前项目（不回落到项目列表首项）。
 * @updated 2026-12-14T23:21:00-08:00
 */
import type { Session } from '@shared/types';

export type WorkspaceCommand = 'view.chat' | 'view.tickets' | 'tickets.create' | 'tickets.search';

const WORKSPACE_COMMAND_EVENT = 'atelier-workspace-command';
const WORKSPACE_COMMANDS: ReadonlySet<string> = new Set<WorkspaceCommand>([
  'view.chat',
  'view.tickets',
  'tickets.create',
  'tickets.search',
]);

function isWorkspaceCommand(value: unknown): value is WorkspaceCommand {
  return typeof value === 'string' && WORKSPACE_COMMANDS.has(value);
}

export function dispatchWorkspaceCommand(
  command: WorkspaceCommand,
  target: EventTarget = window,
): void {
  target.dispatchEvent(
    new CustomEvent<WorkspaceCommand>(WORKSPACE_COMMAND_EVENT, { detail: command }),
  );
}

export function subscribeWorkspaceCommand(
  handler: (command: WorkspaceCommand) => void,
  target: EventTarget = window,
): () => void {
  const listener = (event: Event) => {
    if (!(event instanceof CustomEvent)) return;
    if (!isWorkspaceCommand(event.detail)) return;
    handler(event.detail);
  };
  target.addEventListener(WORKSPACE_COMMAND_EVENT, listener);
  return () => target.removeEventListener(WORKSPACE_COMMAND_EVENT, listener);
}

export interface ContextProjectInput {
  snapshotProjectId?: string;
  draftProjectId?: string;
  lastDraftProjectId?: string;
  sessionId?: string;
  lastSessionId?: string | null;
  sessions?: readonly Pick<Session, 'id' | 'projectId'>[];
}

export function resolveContextProjectId(input: ContextProjectInput): string | undefined {
  if (input.snapshotProjectId) return input.snapshotProjectId;
  if (input.draftProjectId) return input.draftProjectId;
  if (input.sessionId && input.sessions) {
    const active = input.sessions.find((item) => item.id === input.sessionId);
    if (active?.projectId) return active.projectId;
  }
  if (input.lastDraftProjectId) return input.lastDraftProjectId;
  if (input.lastSessionId && input.sessions) {
    const recent = input.sessions.find((item) => item.id === input.lastSessionId);
    if (recent?.projectId) return recent.projectId;
  }
  return undefined;
}

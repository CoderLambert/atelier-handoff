/**
 * @file 定义人工终端管理器的配置选项、作用域过滤与内部生命周期上下文契约。
 * @implementation 供 manager/terminal-manager、manager/tickets 与 manager/io-lifecycle 共享，消除循环依赖。
 * @updated 2026-12-26T07:38:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { TerminalCapabilities } from '#shared/terminal.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import type { TerminalProcessProvider } from '../process.js';
import type { DetectedTerminalProfile } from '../profiles.js';
import type { TerminalAttachmentSession } from '../attachment-session.js';
import type { TerminalInstance } from '../terminal-instance.js';

export interface TerminalTicket {
  sessionId: string;
  terminalId: string;
  origin: string;
  expiresAt: number;
}

export interface TerminalScopeFilter {
  projectId?: string;
  shouldAffectProject?: (projectId: string) => boolean;
}

export interface TerminalActiveSummary {
  activeCount: number;
  projectIds: string[];
}

export interface TerminalManagerOptions {
  store: Store;
  worktrees: DevelopmentWorktrees;
  supported: boolean;
  unavailableReason?: TerminalCapabilities['reason'];
  isSessionDeleting(id: string): boolean;
  processProvider?: TerminalProcessProvider;
  profiles?: readonly DetectedTerminalProfile[];
}

export interface TerminalLifecycleHost {
  readonly runtimeId: string;
  isStopping(): boolean;
  assertCurrent(entry: TerminalInstance, attachment: TerminalAttachmentSession): void;
  assertTerminalSession(entry: TerminalInstance): void;
  resolveTerminalCwd(baseCwd: string, cwdRelative?: string): Promise<string>;
  revokeTickets(terminalId: string): void;
}

export const terminalError = (code: string, status = 409) =>
  new AppError(code, '终端操作无法完成，请检查当前状态。', status);

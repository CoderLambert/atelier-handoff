/**
 * @file 人工终端会话管理器（TerminalManager）：协调会话归属、创建、挂载与批量关闭。
 * @implementation 票据签发/核销委托给 manager/tickets.ts，I/O 流控与进程启停委托给 manager/io-lifecycle.ts。
 * @updated 2026-12-26T07:38:00-06:00
 */
import { randomUUID } from 'node:crypto';
import {
  terminalHasActiveProcess,
  terminalLimits,
  type TerminalCapabilities,
  type TerminalCloseResponse,
  type TerminalCreateRequest,
  type TerminalListResponse,
  type TerminalRecord,
  type TerminalTicketResponse,
} from '#shared/terminal.js';
import type {
  AgentTerminalListItem,
  TerminalInputOptions,
  TerminalInputResult,
  TerminalSnapshotOptions,
  TerminalSnapshotResult,
} from '#shared/terminal/agent.js';
import { AppError } from '#shared/errors.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { requireConsumerWorkspace } from '#server/modules/runs/index.js';
import { createTerminalProcessProvider, type TerminalProcessProvider } from '../process.js';
import {
  detectTerminalProfiles,
  toPublicTerminalProfile,
  type DetectedTerminalProfile,
} from '../profiles.js';
import { sendTerminalInput } from '../agent/input-driver.js';
import { captureTerminalSnapshot, listAgentTerminals } from '../agent/observer.js';
import {
  TerminalAttachmentSession,
  type TerminalAttachment,
  type TerminalConnection,
} from '../attachment-session.js';
import {
  isTerminalClosedOrClosing,
  isTerminalRetained,
  TerminalInstance,
} from '../terminal-instance.js';
import { closeTerminalEntry, pauseTerminalEntry, receiveTerminalFrame } from './io-lifecycle.js';
import { createTerminalEntry, provisionTerminal } from './provisioning.js';
import { closeTerminalsByScope, summarizeActiveTerminals } from './scope-shutdown.js';
import { consumeTerminalTicket, issueTerminalTicket, revokeTerminalTickets } from './tickets.js';
import {
  terminalError,
  type TerminalActiveSummary,
  type TerminalLifecycleHost,
  type TerminalManagerOptions,
  type TerminalScopeFilter,
  type TerminalTicket,
} from './types.js';

export type {
  TerminalActiveSummary,
  TerminalAttachment,
  TerminalConnection,
  TerminalManagerOptions,
  TerminalScopeFilter,
};

export class TerminalManager {
  private readonly runtimeId = randomUUID();
  private readonly entries = new Map<string, TerminalInstance>();
  private readonly tickets = new Map<string, TerminalTicket>();
  private readonly provider?: TerminalProcessProvider;
  private readonly profiles: readonly DetectedTerminalProfile[];
  private readonly unavailableReason: TerminalCapabilities['reason'];
  private stopping = false;
  private shutdownWork?: Promise<{ closed: number; failed: string[] }>;

  constructor(private readonly options: TerminalManagerOptions) {
    this.unavailableReason = options.supported
      ? 'available'
      : (options.unavailableReason ?? 'runtime-unavailable');
    let detectedProfiles: readonly DetectedTerminalProfile[] = [];
    if (options.supported) {
      try {
        this.provider = options.processProvider ?? createTerminalProcessProvider();
        detectedProfiles =
          options.profiles ?? (options.processProvider ? [] : detectTerminalProfiles());
      } catch {
        this.unavailableReason = 'runtime-unavailable';
      }
    }
    this.profiles = detectedProfiles;
  }

  capabilities(): TerminalCapabilities {
    const publicProfiles = this.profiles.map(toPublicTerminalProfile);
    return {
      supported: !!this.provider && !this.stopping,
      reason: this.stopping ? 'runtime-unavailable' : this.unavailableReason,
      runtimeId: this.runtimeId,
      shellName: this.provider?.shellName ?? null,
      ...(publicProfiles.length > 0 ? { profiles: publicProfiles } : {}),
      protocolVersion: 1,
      limits: { perRuntime: terminalLimits.perRuntime, perSession: terminalLimits.perSession },
    };
  }

  private assertRuntime(runtimeId: string): void {
    if (runtimeId !== this.runtimeId) throw terminalError('TERMINAL_RUNTIME_CHANGED');
  }

  private assertSupported(): void {
    if (this.stopping) throw terminalError('SHUTTING_DOWN', 503);
    if (!this.provider) throw terminalError('TERMINAL_UNAVAILABLE', 403);
  }

  private session(sessionId: string, creating = false) {
    const session = this.options.store.get('sessions', sessionId);
    if (creating) {
      this.assertSupported();
      if (this.options.isSessionDeleting(sessionId)) throw terminalError('SESSION_DELETING');
      if (session.creatingFork) throw terminalError('FORK_NOT_READY');
      if (session.status !== 'active') throw terminalError('SESSION_ARCHIVED');
    }
    return session;
  }

  private assertTerminalSession(entry: TerminalInstance) {
    const { sessionId, projectId, workspaceId } = entry.record;
    this.session(sessionId, true);
    const scope = requireConsumerWorkspace(this.options.store, sessionId, projectId);
    if ((scope.worktreeId ?? null) !== workspaceId) throw terminalError('TERMINAL_CLOSED');
  }

  private owned(sessionId: string, terminalId: string): TerminalInstance {
    this.session(sessionId);
    const entry = this.entries.get(terminalId);
    if (!entry || entry.record.sessionId !== sessionId)
      throw terminalError('TERMINAL_NOT_FOUND', 404);
    return entry;
  }

  list(sessionId: string): TerminalListResponse {
    this.session(sessionId);
    return {
      runtimeId: this.runtimeId,
      terminals: [...this.entries.values()]
        .filter(
          (entry) => entry.record.sessionId === sessionId && isTerminalRetained(entry.record.state),
        )
        .map((entry) => entry.snapshotRecord()),
    };
  }

  listForAgent(sessionId: string): AgentTerminalListItem[] {
    this.session(sessionId);
    return listAgentTerminals(this.entries.values(), sessionId);
  }

  async snapshot(
    sessionId: string,
    terminalId: string,
    options?: TerminalSnapshotOptions,
  ): Promise<TerminalSnapshotResult> {
    return captureTerminalSnapshot(this.owned(sessionId, terminalId), options);
  }

  async sendInput(
    sessionId: string,
    terminalId: string,
    options: TerminalInputOptions,
  ): Promise<TerminalInputResult> {
    return sendTerminalInput(this.owned(sessionId, terminalId), options);
  }

  private async resolveTerminalCwd(baseCwd: string, cwdRelative?: string): Promise<string> {
    if (!cwdRelative) return baseCwd;
    return resolveProjectPath(baseCwd, cwdRelative, { directory: true });
  }

  async create(
    sessionId: string,
    raw: TerminalCreateRequest,
  ): Promise<{ terminal: TerminalRecord }> {
    return provisionTerminal(
      {
        runtimeId: this.runtimeId,
        store: this.options.store,
        worktrees: this.options.worktrees,
        provider: this.provider,
        profiles: this.profiles,
        entries: this.entries,
        lifecycleHost: this.lifecycleHost,
        assertRuntime: (runtimeId) => this.assertRuntime(runtimeId),
        session: (sid, creating) => this.session(sid, creating),
        resolveTerminalCwd: (baseCwd, cwdRelative) => this.resolveTerminalCwd(baseCwd, cwdRelative),
      },
      sessionId,
      raw,
    );
  }

  assertSessionIdle(sessionId: string): void {
    if (
      [...this.entries.values()].some(
        (entry) =>
          entry.record.sessionId === sessionId && terminalHasActiveProcess(entry.record.state),
      )
    )
      throw terminalError('TERMINAL_ACTIVE');
  }

  async disposeSession(sessionId: string): Promise<void> {
    this.assertSessionIdle(sessionId);
    await Promise.all(
      [...this.entries.values()]
        .filter((entry) => entry.record.sessionId === sessionId)
        .map((entry) => closeTerminalEntry(this.lifecycleHost, entry)),
    );
  }

  private readonly lifecycleHost: TerminalLifecycleHost = {
    runtimeId: this.runtimeId,
    isStopping: () => this.stopping,
    assertCurrent: (entry, attachment) => this.current(entry, attachment),
    assertTerminalSession: (entry) => this.assertTerminalSession(entry),
    resolveTerminalCwd: (baseCwd, cwdRelative) => this.resolveTerminalCwd(baseCwd, cwdRelative),
    revokeTickets: (terminalId) => revokeTerminalTickets(this.tickets, terminalId),
  };

  private readonly ticketHost = {
    assertRuntime: (runtimeId: string) => this.assertRuntime(runtimeId),
    assertSupported: () => this.assertSupported(),
    owned: (sessionId: string, terminalId: string) => this.owned(sessionId, terminalId),
    assertTerminalSession: (entry: TerminalInstance) => this.assertTerminalSession(entry),
  };

  ticket(
    sessionId: string,
    runtimeId: string,
    terminalId: string,
    origin: string,
  ): TerminalTicketResponse {
    return issueTerminalTicket(
      this.tickets,
      this.ticketHost,
      sessionId,
      runtimeId,
      terminalId,
      origin,
    );
  }

  consumeTicket(ticket: string, origin: string): { sessionId: string; terminalId: string } {
    return consumeTerminalTicket(this.tickets, this.ticketHost, ticket, origin);
  }

  attach(
    sessionId: string,
    terminalId: string,
    connection: TerminalConnection,
  ): TerminalAttachment {
    this.assertSupported();
    const entry = this.owned(sessionId, terminalId);
    if (!entry.screen || isTerminalClosedOrClosing(entry.record.state)) {
      throw terminalError('TERMINAL_CLOSED');
    }
    if (entry.record.state !== 'exited') this.assertTerminalSession(entry);
    entry.attachment?.close('TERMINAL_REPLACED');

    const attachment = new TerminalAttachmentSession(randomUUID(), connection, entry.seq, {
      onSetPause: (reason, paused) => pauseTerminalEntry(this.lifecycleHost, entry, reason, paused),
      onClosed: (closedAttachment) => {
        if (entry.attachment === closedAttachment) entry.attachment = undefined;
        pauseTerminalEntry(this.lifecycleHost, entry, closedAttachment.id, false);
      },
    });
    entry.attachment = attachment;
    pauseTerminalEntry(this.lifecycleHost, entry, attachment.id, true);

    void entry
      .enqueue(async () => {
        this.current(entry, attachment);
        const screen = entry.screen;
        if (!screen) throw terminalError('TERMINAL_CLOSED');
        await attachment.sendSnapshotAndWait(entry.seq, screen, entry.snapshotRecord());
      })
      .catch((error: unknown) =>
        attachment.close(error instanceof AppError ? error.code : 'TERMINAL_SNAPSHOT_FAILED'),
      );

    return {
      attachmentId: attachment.id,
      receive: (frame) => receiveTerminalFrame(this.lifecycleHost, entry, attachment, frame),
      detach: () => attachment.close(),
    };
  }

  private current(entry: TerminalInstance, attachment: TerminalAttachmentSession): void {
    if (attachment.closed || entry.attachment !== attachment)
      throw terminalError('TERMINAL_REPLACED');
    if (isTerminalClosedOrClosing(entry.record.state) || this.stopping)
      throw terminalError('TERMINAL_CLOSED');
  }

  async close(
    sessionId: string,
    runtimeId: string,
    terminalId: string,
  ): Promise<TerminalCloseResponse> {
    this.assertRuntime(runtimeId);
    this.session(sessionId);
    let entry = this.entries.get(terminalId);
    if (entry && entry.record.sessionId !== sessionId)
      throw terminalError('TERMINAL_NOT_FOUND', 404);
    if (!entry) {
      if (this.entries.size >= terminalLimits.ledger)
        return { runtimeId, terminalId, state: 'closed' };
      const scope = requireConsumerWorkspace(this.options.store, sessionId);
      entry = createTerminalEntry(
        this.runtimeId,
        this.provider?.shellName ?? '',
        sessionId,
        terminalId,
        scope.projectId,
      );
      this.entries.set(terminalId, entry);
    }
    return closeTerminalEntry(this.lifecycleHost, entry);
  }

  projectIdFor(sessionId: string, terminalId: string): string | undefined {
    const entry = this.entries.get(terminalId);
    if (!entry || entry.record.sessionId !== sessionId) return undefined;
    return entry.record.projectId;
  }

  hasActiveProcesses = () => this.activeSummary().activeCount > 0;
  activeSummary = (filter?: TerminalScopeFilter) => summarizeActiveTerminals(this.entries, filter);
  closeByScope = (filter?: TerminalScopeFilter) =>
    closeTerminalsByScope(this.entries, this.lifecycleHost, filter);

  shutdown(): Promise<{ closed: number; failed: string[] }> {
    this.stopping = true;
    if (this.shutdownWork) return this.shutdownWork;
    this.shutdownWork = this.closeByScope();
    return this.shutdownWork;
  }
}

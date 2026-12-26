/**
 * @file 封装人工终端实例的创建、幂等去重、配额校验、工作树预留与首帧超时调度。
 * @implementation 从 TerminalManager 拆出的终端创建协作者，通过 TerminalProvisionHost 回调访问会话与生命周期服务。
 * @updated 2026-12-26T07:40:00-06:00
 */
import {
  terminalCreateRequestSchema,
  terminalLimits,
  type TerminalCreateRequest,
  type TerminalRecord,
} from '#shared/terminal.js';
import { now } from '#shared/errors.js';
import type { Session } from '#shared/types.js';
import type { Store } from '#server/store.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import { requireConsumerWorkspace } from '#server/modules/runs/index.js';
import type { TerminalProcessProvider } from '../process.js';
import {
  resolveProfileSpawnArgs,
  resolveTerminalProfile,
  type DetectedTerminalProfile,
} from '../profiles.js';
import { TerminalScreen } from '../screen.js';
import {
  isTerminalClosedOrClosing,
  isTerminalRetained,
  TerminalInstance,
} from '../terminal-instance.js';
import { closeTerminalEntry } from './io-lifecycle.js';
import { terminalError, type TerminalLifecycleHost } from './types.js';

export interface TerminalProvisionHost {
  readonly runtimeId: string;
  readonly store: Store;
  readonly worktrees: DevelopmentWorktrees;
  readonly provider?: TerminalProcessProvider;
  readonly profiles: readonly DetectedTerminalProfile[];
  readonly entries: Map<string, TerminalInstance>;
  readonly lifecycleHost: TerminalLifecycleHost;
  assertRuntime(runtimeId: string): void;
  session(sessionId: string, creating?: boolean): Session;
  resolveTerminalCwd(baseCwd: string, cwdRelative?: string): Promise<string>;
}

export function createTerminalEntry(
  runtimeId: string,
  defaultShellName: string,
  sessionId: string,
  terminalId: string,
  projectId: string,
  cols = 80,
  rows = 24,
  extra?: { title?: string; ownerPluginId?: string; cwdRelative?: string; shellName?: string },
): TerminalInstance {
  const instance = new TerminalInstance({
    runtimeId,
    terminalId,
    sessionId,
    projectId,
    workspaceId: null,
    initialCwd: '',
    shellName: extra?.shellName ?? defaultShellName,
    ...(extra?.title ? { title: extra.title } : {}),
    ...(extra?.ownerPluginId ? { ownerPluginId: extra.ownerPluginId } : {}),
    cols,
    rows,
    state: 'creating',
    createdAt: now(),
    exitCode: null,
    exitSignal: null,
  });
  instance.cwdRelative = extra?.cwdRelative;
  return instance;
}

export async function provisionTerminal(
  host: TerminalProvisionHost,
  sessionId: string,
  raw: TerminalCreateRequest,
): Promise<{ terminal: TerminalRecord }> {
  const input = terminalCreateRequestSchema.parse(raw);
  host.assertRuntime(input.runtimeId);
  const session = host.session(sessionId, true);
  const scope = requireConsumerWorkspace(host.store, sessionId, input.projectId);
  const fingerprint = JSON.stringify(input);
  const prior = host.entries.get(input.terminalId);
  if (prior) {
    if (
      prior.record.sessionId !== sessionId ||
      (prior.fingerprint && prior.fingerprint !== fingerprint)
    )
      throw terminalError('TERMINAL_ID_CONFLICT');
    if (isTerminalClosedOrClosing(prior.record.state)) throw terminalError('TERMINAL_CLOSED');
    if (
      prior.record.projectId !== scope.projectId ||
      (scope.worktreeId ?? null) !== input.expectedWorkspaceId
    )
      throw terminalError('TERMINAL_ID_CONFLICT');
    if (prior.creation) await prior.creation;
    if (isTerminalClosedOrClosing(prior.record.state)) throw terminalError('TERMINAL_CLOSED');
    return { terminal: prior.snapshotRecord() };
  }
  const retained = [...host.entries.values()].filter((entry) =>
    isTerminalRetained(entry.record.state),
  );
  if (
    host.entries.size >= terminalLimits.ledger ||
    retained.length >= terminalLimits.perRuntime ||
    retained.filter((entry) => entry.record.sessionId === sessionId).length >=
      terminalLimits.perSession
  )
    throw terminalError('TERMINAL_LIMIT');
  const selectedProfile = resolveTerminalProfile(host.profiles, input.profileId);
  const entry = createTerminalEntry(
    host.runtimeId,
    host.provider?.shellName ?? '',
    sessionId,
    input.terminalId,
    scope.projectId,
    input.cols,
    input.rows,
    {
      title: input.title,
      ownerPluginId: input.ownerPluginId,
      cwdRelative: input.cwdRelative,
      shellName: selectedProfile?.shellName,
    },
  );
  entry.fingerprint = fingerprint;
  host.entries.set(input.terminalId, entry);
  entry.firstReadyTimer = setTimeout(() => {
    void closeTerminalEntry(host.lifecycleHost, entry);
  }, terminalLimits.firstReadyMs);
  entry.firstReadyTimer.unref();
  entry.creation = (async () => {
    try {
      entry.reservation = host.worktrees.reserveTerminalWorkspace(
        session,
        input.expectedWorkspaceId,
        scope,
      );
      const provider = host.provider;
      if (!provider) throw terminalError('TERMINAL_UNAVAILABLE', 403);
      const [baseCwd, spawn] = await Promise.all([
        entry.reservation.resolve(),
        provider.prepare(
          selectedProfile
            ? {
                shell: selectedProfile.executable,
                args: resolveProfileSpawnArgs(selectedProfile, {
                  terminalId: input.terminalId,
                }),
              }
            : undefined,
        ),
      ]);
      const cwd = await host.resolveTerminalCwd(baseCwd, entry.cwdRelative);
      host.session(sessionId, true);
      if (isTerminalClosedOrClosing(entry.record.state)) throw terminalError('TERMINAL_CLOSED');
      entry.reservation.assertSpawnAllowed();
      entry.spawn = spawn;
      entry.screen = new TerminalScreen(input.cols, input.rows);
      Object.assign(entry.record, {
        initialCwd: cwd,
        workspaceId: entry.reservation.workspaceId,
        state: 'awaiting-attach',
      });
      return { terminal: entry.snapshotRecord() };
    } catch (error) {
      entry.failStart(error);
      throw error;
    }
  })();
  return entry.creation;
}

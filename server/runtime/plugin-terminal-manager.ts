/**
 * @file 实现 Tier 2 受信宿主插件的编程式 PTY 终端管理器（PluginHostTerminalPort）。
 * @implementation 复用 server/modules/terminal/process.ts 的跨平台 PTY 生成器（启用严格插件环境变量白名单）与 WorktreeLeaseManager.reserveTerminal 目录预留，不耦合人工会话终端状态机；按 (ownerPluginId, projectId) 强归属隔离，支持 pause/resume 流控与 SIGTERM→SIGKILL 确定性销毁。
 * @updated 2026-12-25T10:02:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { AppError } from '#shared/errors.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  createTerminalProcessProvider,
  type TerminalProcess,
  type TerminalProcessProvider,
} from '#server/modules/terminal/process.js';
import type {
  PluginHostTerminalPort,
  PluginResourceScope,
  PluginTerminalCreateOptions,
  PluginTerminalCreateResult,
} from '#server/modules/plugins/index.js';
export interface PluginTerminalProjectLookup {
  getProject(projectId: string): { id: string; path: string } | undefined;
}

export const MAX_PLUGIN_TERMINALS_PER_PLUGIN = 4;
export const MAX_PLUGIN_TERMINALS_TOTAL = 12;
export const MAX_PLUGIN_TERMINAL_WRITE_BYTES = 64 * 1024;
const DEFAULT_GRACEFUL_KILL_MS = 1500;

interface ActivePluginPtyEntry {
  readonly terminalId: string;
  readonly ownerPluginId: string;
  readonly projectId: string;
  readonly cwd: string;
  cols: number;
  rows: number;
  readonly proc: TerminalProcess;
  readonly reservation?: { isActive(): boolean; release(): void };
  exited: boolean;
  closePromise?: Promise<void>;
  notifyExitLoop?: () => void;
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function matchesScope(projectId: string, scope?: PluginResourceScope): boolean {
  if (!scope) return true;
  if (scope.projectId) return projectId === scope.projectId;
  if (scope.shouldAffectProject) return scope.shouldAffectProject(projectId);
  return true;
}

export interface CreatePluginHostTerminalAdapterOptions {
  projects: PluginTerminalProjectLookup;
  worktrees?: {
    reserveTerminal(path: string): { isActive(): boolean; release(): void };
  };
  supported?: boolean;
  processProvider?: TerminalProcessProvider;
  maxPerPlugin?: number;
  maxTotal?: number;
  gracefulKillTimeoutMs?: number;
}

export function createPluginHostTerminalAdapter(
  options: CreatePluginHostTerminalAdapterOptions,
): PluginHostTerminalPort {
  const {
    projects,
    worktrees,
    maxPerPlugin = MAX_PLUGIN_TERMINALS_PER_PLUGIN,
    maxTotal = MAX_PLUGIN_TERMINALS_TOTAL,
    gracefulKillTimeoutMs = DEFAULT_GRACEFUL_KILL_MS,
  } = options;
  const isSupported = options.processProvider !== undefined || options.supported !== false;
  let provider: TerminalProcessProvider | undefined = options.processProvider;
  let stopping = false;
  let globalCloseEpoch = 0;
  let pendingTotal = 0;
  const pendingByPlugin = new Map<string, number>();
  const closeEpochByPlugin = new Map<string, number>();
  const entries = new Map<string, ActivePluginPtyEntry>();

  function getCloseEpoch(pluginId: string): { global: number; plugin: number } {
    return {
      global: globalCloseEpoch,
      plugin: closeEpochByPlugin.get(pluginId) ?? 0,
    };
  }

  function isEpochStale(pluginId: string, snapshot: { global: number; plugin: number }): boolean {
    return (
      stopping ||
      globalCloseEpoch !== snapshot.global ||
      (closeEpochByPlugin.get(pluginId) ?? 0) !== snapshot.plugin
    );
  }

  function resolveProvider(): TerminalProcessProvider {
    if (stopping) {
      throw new AppError('SHUTTING_DOWN', '服务正在关闭，禁止新建插件 PTY。', 503);
    }
    if (!isSupported) {
      throw new AppError('TERMINAL_UNAVAILABLE', '当前运行环境未开放本机 PTY 终端能力。', 403);
    }
    if (!provider) {
      provider = createTerminalProcessProvider({ envMode: 'plugin' });
    }
    return provider;
  }

  function requireOwnedEntry(
    pluginId: string,
    projectId: string,
    terminalId: string,
  ): ActivePluginPtyEntry {
    const entry = entries.get(terminalId);
    if (
      !entry ||
      entry.exited ||
      entry.ownerPluginId !== pluginId ||
      entry.projectId !== projectId
    ) {
      throw new AppError('PLUGIN_TERMINAL_NOT_FOUND', `未找到插件终端会话「${terminalId}」。`, 404);
    }
    return entry;
  }

  function finalizeEntry(entry: ActivePluginPtyEntry): void {
    if (entry.exited) return;
    entry.exited = true;
    entries.delete(entry.terminalId);
    try {
      entry.proc.dispose();
    } catch {
      /* Ignore idempotent PTY listener disposal errors. */
    }
    try {
      entry.reservation?.release();
    } catch {
      /* Ignore idempotent worktree reservation release errors. */
    }
    entry.notifyExitLoop?.();
  }

  function closeEntry(entry: ActivePluginPtyEntry): Promise<void> {
    if (entry.exited) return Promise.resolve();
    if (entry.closePromise) return entry.closePromise;

    entry.closePromise = new Promise<void>((resolve) => {
      let forceTimer: ReturnType<typeof setTimeout> | undefined;
      const done = () => {
        if (forceTimer !== undefined) clearTimeout(forceTimer);
        finalizeEntry(entry);
        resolve();
      };
      entry.notifyExitLoop = done;

      try {
        entry.proc.kill('SIGTERM');
      } catch {
        done();
        return;
      }

      forceTimer = setTimeout(
        () => {
          try {
            entry.proc.kill('SIGKILL');
          } catch {
            /* Process already exited. */
          }
          done();
        },
        Math.max(10, gracefulKillTimeoutMs),
      );
      forceTimer.unref?.();
    });

    return entry.closePromise;
  }

  return {
    async create(
      pluginId: string,
      projectId: string,
      createOptions?: PluginTerminalCreateOptions,
    ): Promise<PluginTerminalCreateResult> {
      const ptyProvider = resolveProvider();

      if (entries.size + pendingTotal >= maxTotal) {
        throw new AppError(
          'PLUGIN_TERMINAL_LIMIT',
          `活跃插件 PTY 总数已达上限（${maxTotal}）。`,
          429,
        );
      }
      let pluginCount = pendingByPlugin.get(pluginId) ?? 0;
      for (const existing of entries.values()) {
        if (existing.ownerPluginId === pluginId) pluginCount += 1;
      }
      if (pluginCount >= maxPerPlugin) {
        throw new AppError(
          'PLUGIN_TERMINAL_LIMIT',
          `插件「${pluginId}」活跃 PTY 数量已达上限（${maxPerPlugin}）。`,
          429,
        );
      }

      const project = projects.getProject(projectId);
      if (!project) {
        throw new AppError('PROJECT_NOT_FOUND', `未找到项目「${projectId}」。`, 404);
      }

      const epochSnapshot = getCloseEpoch(pluginId);
      pendingTotal += 1;
      pendingByPlugin.set(pluginId, (pendingByPlugin.get(pluginId) ?? 0) + 1);
      const releasePending = () => {
        pendingTotal = Math.max(0, pendingTotal - 1);
        const nextPluginPending = (pendingByPlugin.get(pluginId) ?? 1) - 1;
        if (nextPluginPending <= 0) {
          pendingByPlugin.delete(pluginId);
        } else {
          pendingByPlugin.set(pluginId, nextPluginPending);
        }
      };

      try {
        const root = await realpath(project.path).catch(() => {
          throw new AppError('PROJECT_UNAVAILABLE', '绑定项目目录不存在或不可访问。', 409);
        });
        const targetCwd = await resolveProjectPath(root, createOptions?.cwd ?? '.', {
          directory: true,
        });

        if (isEpochStale(pluginId, epochSnapshot)) {
          throw new AppError(
            stopping ? 'SHUTTING_DOWN' : 'PLUGIN_DISABLED',
            stopping ? '服务正在关闭，已取消插件 PTY 创建。' : '插件已停用，已取消 PTY 创建。',
            stopping ? 503 : 403,
          );
        }

        const cols = clampInt(createOptions?.cols, 80, 20, 400);
        const rows = clampInt(createOptions?.rows, 24, 5, 200);
        const reservation = worktrees?.reserveTerminal(targetCwd);

        let spawner: Awaited<ReturnType<TerminalProcessProvider['prepare']>>;
        try {
          spawner = await ptyProvider.prepare();
        } catch (error) {
          reservation?.release();
          throw error;
        }

        if (isEpochStale(pluginId, epochSnapshot)) {
          reservation?.release();
          throw new AppError(
            stopping ? 'SHUTTING_DOWN' : 'PLUGIN_DISABLED',
            stopping ? '服务正在关闭，已取消插件 PTY 创建。' : '插件已停用，已取消 PTY 创建。',
            stopping ? 503 : 403,
          );
        }

        const terminalId = `pterm-${randomUUID()}`;
        let entryRef: ActivePluginPtyEntry | undefined;
        let earlyExit: { exitCode: number; signal: number | null } | undefined;

        let proc: TerminalProcess;
        try {
          proc = spawner({
            cwd: targetCwd,
            cols,
            rows,
            onData: (chunk) => {
              if (entryRef?.exited) return;
              try {
                createOptions?.onData?.(chunk);
              } catch {
                /* Isolate plugin callback errors from PTY pump. */
              }
            },
            onExit: (exit) => {
              if (entryRef) {
                finalizeEntry(entryRef);
              } else {
                earlyExit = exit;
              }
              try {
                createOptions?.onExit?.(exit);
              } catch {
                /* Isolate plugin callback errors. */
              }
            },
          });
        } catch (error) {
          reservation?.release();
          throw error;
        }

        const entry: ActivePluginPtyEntry = {
          terminalId,
          ownerPluginId: pluginId,
          projectId,
          cwd: targetCwd,
          cols,
          rows,
          proc,
          reservation,
          exited: false,
        };
        entryRef = entry;

        if (earlyExit) {
          finalizeEntry(entry);
        } else {
          entries.set(terminalId, entry);
        }

        return {
          terminalId,
          pid: proc.pid,
          cols,
          rows,
        };
      } finally {
        releasePending();
      }
    },

    write(pluginId: string, projectId: string, terminalId: string, data: string): void {
      if (Buffer.byteLength(data, 'utf8') > MAX_PLUGIN_TERMINAL_WRITE_BYTES) {
        throw new AppError(
          'INVALID_INPUT',
          `单次 PTY 写入超过上限（${MAX_PLUGIN_TERMINAL_WRITE_BYTES} 字节）。`,
          413,
        );
      }
      const entry = requireOwnedEntry(pluginId, projectId, terminalId);
      entry.proc.write(data);
    },

    resize(
      pluginId: string,
      projectId: string,
      terminalId: string,
      cols: number,
      rows: number,
    ): void {
      const entry = requireOwnedEntry(pluginId, projectId, terminalId);
      const nextCols = clampInt(cols, entry.cols, 20, 400);
      const nextRows = clampInt(rows, entry.rows, 5, 200);
      entry.cols = nextCols;
      entry.rows = nextRows;
      entry.proc.resize(nextCols, nextRows);
    },

    pause(pluginId: string, projectId: string, terminalId: string): void {
      const entry = requireOwnedEntry(pluginId, projectId, terminalId);
      entry.proc.pause();
    },

    resume(pluginId: string, projectId: string, terminalId: string): void {
      const entry = requireOwnedEntry(pluginId, projectId, terminalId);
      entry.proc.resume();
    },

    async close(
      pluginId: string,
      projectId: string,
      terminalId: string,
    ): Promise<{ closed: boolean }> {
      const entry = entries.get(terminalId);
      if (
        !entry ||
        entry.exited ||
        entry.ownerPluginId !== pluginId ||
        entry.projectId !== projectId
      ) {
        return { closed: false };
      }
      await closeEntry(entry);
      return { closed: true };
    },

    activeCountForPlugin(pluginId: string, scope?: PluginResourceScope): number {
      let count = 0;
      for (const entry of entries.values()) {
        if (
          !entry.exited &&
          entry.ownerPluginId === pluginId &&
          matchesScope(entry.projectId, scope)
        ) {
          count += 1;
        }
      }
      return count;
    },

    hasActiveProcesses(): boolean {
      for (const entry of entries.values()) {
        if (!entry.exited) return true;
      }
      return false;
    },

    async closeForPlugin(pluginId: string, scope?: PluginResourceScope): Promise<void> {
      closeEpochByPlugin.set(pluginId, (closeEpochByPlugin.get(pluginId) ?? 0) + 1);
      const targets: ActivePluginPtyEntry[] = [];
      for (const entry of entries.values()) {
        if (entry.ownerPluginId === pluginId && matchesScope(entry.projectId, scope)) {
          targets.push(entry);
        }
      }
      if (targets.length > 0) {
        await Promise.all(targets.map((entry) => closeEntry(entry)));
      }
    },

    async closeAll(closeOptions?: { permanent?: boolean }): Promise<void> {
      if (closeOptions?.permanent) {
        stopping = true;
      }
      globalCloseEpoch += 1;
      const targets = [...entries.values()];
      if (targets.length > 0) {
        await Promise.all(targets.map((entry) => closeEntry(entry)));
      }
    },
  };
}

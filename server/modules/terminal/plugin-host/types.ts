/**
 * @file 定义受信宿主插件编程式 PTY 终端管理器的常量、类型与纯范围匹配辅助函数。
 * @implementation 供 plugin-terminal-manager.ts 与 terminal 根出口复用，无运行时副作用。
 * @updated 2026-12-26T07:35:00-06:00
 */
import type { PluginResourceScope } from '#server/modules/plugins/index.js';
import type { TerminalProcess, TerminalProcessProvider } from '../process.js';

export interface PluginTerminalProjectLookup {
  getProject(projectId: string): { id: string; path: string } | undefined;
}

export const MAX_PLUGIN_TERMINALS_PER_PLUGIN = 4;
export const MAX_PLUGIN_TERMINALS_TOTAL = 12;
export const MAX_PLUGIN_TERMINAL_WRITE_BYTES = 64 * 1024;
export const DEFAULT_GRACEFUL_KILL_MS = 1500;

export interface ActivePluginPtyEntry {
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

export function clampInt(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function matchesScope(projectId: string, scope?: PluginResourceScope): boolean {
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

/**
 * @file 封装快捷命令与脚本的运行前参数渲染、脚本防篡改（TOCTOU）复检与后台执行。
 * @implementation 从 QuickCommandsStore 拆出的执行协作者，项目级命令强制保持 requiresConfirm 不变量。
 * @updated 2026-12-26T07:45:00-06:00
 */
import { existsSync } from 'node:fs';
import { AppError } from '#shared/errors.js';
import {
  buildScriptInvocationLine,
  renderQuickCommandLine,
  type QuickCommandPrepareRunResponse,
  type QuickCommandShellKind,
  type QuickCommandsListResponse,
} from '#shared/terminal/quick-commands.js';
import { runScheduledScript, type ScriptRunResult } from '#server/infra/platform/script-runner.js';
import { readSafeScriptBody } from './fs-helpers.js';

export interface QuickCommandRunnerHost {
  list(projectRoot?: string | null): Promise<QuickCommandsListResponse>;
  resolveScopeDir(scope: 'project' | 'global', projectRoot?: string | null): string;
}

export async function prepareQuickCommandRun(
  host: QuickCommandRunnerHost,
  options: {
    readonly id: string;
    readonly projectRoot?: string | null;
    readonly params?: Readonly<Record<string, string>>;
    readonly shellKind?: QuickCommandShellKind;
  },
): Promise<QuickCommandPrepareRunResponse> {
  const { commands } = await host.list(options.projectRoot);
  const item = commands.find((entry) => entry.id === options.id && !entry.hidden);
  if (!item) {
    throw new AppError('QUICK_COMMAND_NOT_FOUND', `找不到快捷命令：${options.id}`, 404);
  }

  const shellKind = options.shellKind ?? 'posix';
  const resolvedParams: Record<string, string> = {};
  for (const param of item.params ?? []) {
    const value = options.params?.[param.name] ?? param.default ?? '';
    if (param.required && value.trim() === '') {
      throw new AppError('QUICK_COMMAND_PARAM_MISSING', `缺少必填参数：${param.label}`, 400);
    }
    if (/[\r\n\0]/.test(value)) {
      throw new AppError('INVALID_QUICK_COMMAND', `参数 ${param.name} 不能包含换行或空字节。`, 400);
    }
    resolvedParams[param.name] = value;
  }

  // Security invariant: project-scoped commands ALWAYS require confirmation regardless of manifest flag.
  const requiresConfirm = item.scope === 'project' || Boolean(item.confirmBeforeRun);

  if (item.kind === 'command') {
    const commandLine = renderQuickCommandLine(
      item.command ?? '',
      item.params ?? [],
      resolvedParams,
      shellKind,
    );
    return {
      id: item.id,
      label: item.label,
      scope: item.scope,
      kind: item.kind,
      commandLine,
      preview: commandLine,
      requiresConfirm,
    };
  }

  const baseDir = host.resolveScopeDir(
    item.scope === 'project' ? 'project' : 'global',
    options.projectRoot,
  );
  const { resolvedPath, body } = await readSafeScriptBody(baseDir, item.scriptPath ?? '');
  const commandLine = buildScriptInvocationLine({
    interpreter: item.interpreter ?? 'bash',
    absoluteScriptPath: resolvedPath,
    params: resolvedParams,
    shellKind,
  });

  return {
    id: item.id,
    label: item.label,
    scope: item.scope,
    kind: item.kind,
    commandLine,
    preview: body,
    requiresConfirm,
  };
}

export async function verifyPreparedQuickCommandScript(
  host: QuickCommandRunnerHost,
  options: {
    readonly projectRoot?: string | null;
    readonly scope: 'project' | 'global';
    readonly scriptPath: string;
    readonly expectedBody: string;
  },
): Promise<void> {
  const baseDir = host.resolveScopeDir(options.scope, options.projectRoot);
  const { body } = await readSafeScriptBody(baseDir, options.scriptPath);
  if (body !== options.expectedBody) {
    throw new AppError('QUICK_COMMAND_MODIFIED', '脚本内容在审批期间已变更，已中止执行。', 409);
  }
}

export async function executePreparedQuickCommandBackground(
  host: QuickCommandRunnerHost,
  options: {
    readonly projectRoot: string;
    readonly commandLine: string;
    readonly cwd?: string | null;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly verifyScript?: {
      readonly scope: 'project' | 'global';
      readonly scriptPath: string;
      readonly expectedBody: string;
    };
  },
): Promise<ScriptRunResult> {
  if (!existsSync(options.projectRoot)) {
    throw new AppError('PROJECT_REQUIRED', '项目目录不存在。', 400);
  }
  if (options.verifyScript) {
    await verifyPreparedQuickCommandScript(host, {
      projectRoot: options.projectRoot,
      ...options.verifyScript,
    });
  }

  return runScheduledScript({
    script: options.commandLine,
    projectRoot: options.projectRoot,
    scriptCwd: options.cwd ?? null,
    timeoutMs: options.timeoutMs ?? 60_000,
    signal: options.signal,
  });
}

export async function executeQuickCommandBackground(
  host: QuickCommandRunnerHost,
  options: {
    readonly id: string;
    readonly projectRoot: string;
    readonly params?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  },
): Promise<ScriptRunResult> {
  const { commands } = await host.list(options.projectRoot);
  const item = commands.find((entry) => entry.id === options.id && !entry.hidden);
  if (!item) {
    throw new AppError('QUICK_COMMAND_NOT_FOUND', `找不到快捷命令：${options.id}`, 404);
  }

  const prepared = await prepareQuickCommandRun(host, {
    id: options.id,
    projectRoot: options.projectRoot,
    params: options.params,
    shellKind: 'posix',
  });

  return executePreparedQuickCommandBackground(host, {
    projectRoot: options.projectRoot,
    commandLine: prepared.commandLine,
    cwd: item.cwd ?? null,
    timeoutMs: options.timeoutMs,
    signal: options.signal,
  });
}

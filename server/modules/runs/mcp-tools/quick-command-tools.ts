/**
 * @file 注册终端快捷命令与脚本库的按需 MCP 工具（quick_command_list / quick_command_run）。
 * @implementation 仅当存在自定义 aiCallable 快捷命令或提示词显式提及快捷命令/脚本库时按需挂载；project 作用域零信任强制 requireManual 审批（忽略 native 与 confirmBeforeRun=false）且审批后执行 verifyCurrent() 防 TOCTOU；支持后台脚本与共享终端双通道执行。
 * @updated 2026-12-25T09:10:00-08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  detectShellKindFromName,
  filterQuickCommands,
  type QuickCommandShellKind,
} from '#shared/terminal/quick-commands.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type {
  QuickCommandToolService,
  RunMcpToolHost,
  TerminalToolService,
  ToolRegistration,
} from './types.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const RUN_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

const MAX_OUTPUT_CHARS = 24_000;

const QUICK_COMMAND_INTENT_PATTERN =
  /快捷命令|常用命令|脚本库|快捷脚本|quick[\s_-]?command|command\s+library|\.atelier\/commands/iu;

export type QuickCommandToolHost = Pick<
  RunMcpToolHost,
  | 'run'
  | 'projectId'
  | 'workingDirectory'
  | 'allowed'
  | 'isPluginEnabled'
  | 'verifyCurrent'
  | 'toolSignal'
  | 'approve'
> & {
  readonly native?: boolean;
  readonly automaticApproval?: RunMcpToolHost['automaticApproval'];
  readonly getCurrentRun?: RunMcpToolHost['getCurrentRun'];
  readonly getTool?: RunMcpToolHost['getTool'];
  readonly terminals?: TerminalToolService;
  readonly quickCommands?: QuickCommandToolService;
};

function sanitizeOutput(raw: string): { readonly text: string; readonly truncated: boolean } {
  const redacted = redactSecrets(raw, 'diagnostic');
  if (redacted.length <= MAX_OUTPUT_CHARS) {
    return { text: redacted, truncated: false };
  }
  return {
    text: redacted.slice(-MAX_OUTPUT_CHARS),
    truncated: true,
  };
}

function previewForApproval(commandLine: string, preview: string): string {
  const snippet = (preview || commandLine).trim();
  return snippet.length > 400 ? `${snippet.slice(0, 400)}…` : snippet;
}

export function shouldRegisterQuickCommandTools(host: QuickCommandToolHost): boolean {
  const { projectId, workingDirectory, allowed, isPluginEnabled, run, quickCommands } = host;
  if (!quickCommands || !projectId || !workingDirectory) return false;
  if (!allowed('read') && !allowed('command')) return false;
  if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) return false;
  if (QUICK_COMMAND_INTENT_PATTERN.test(run.prompt)) return true;
  return quickCommands.hasAiCallableCustomCommandsSync(workingDirectory);
}

export function registerQuickCommandTools(
  host: QuickCommandToolHost,
  registration: ToolRegistration,
): void {
  if (!shouldRegisterQuickCommandTools(host)) return;
  const {
    projectId,
    workingDirectory,
    run,
    allowed,
    isPluginEnabled,
    verifyCurrent,
    toolSignal,
    quickCommands: store,
  } = host;
  if (!store || !projectId || !workingDirectory) return;

  const { custom, mcpTools } = registration;

  const assertTerminalPluginEnabled = () => {
    verifyCurrent();
    if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
    }
  };

  mcpTools.push(
    custom(
      'quick_command_list',
      'List available AI-callable terminal quick commands and scripts in the current project and global ~/.atelier/commands/ library. Use this before calling quick_command_run, or inspect .atelier/commands/manifest.json & scripts/ when creating or editing reusable scripts via Write/Edit.',
      {
        scope: z
          .enum(['project', 'global', 'builtin'])
          .optional()
          .describe('Optional scope filter: project, global, or builtin.'),
        query: z
          .string()
          .max(120)
          .optional()
          .describe('Optional keyword filter matching label, description, command, or scriptPath.'),
      },
      async (args) => {
        assertTerminalPluginEnabled();
        const aiCallable = await store.listAiCallable(workingDirectory);
        const filtered = filterQuickCommands(aiCallable, args.query ?? '', args.scope);
        return {
          items: filtered.map((item) => ({
            id: item.id,
            label: item.label,
            ...(item.description ? { description: item.description } : {}),
            scope: item.scope,
            kind: item.kind,
            ...(item.command ? { command: item.command } : {}),
            ...(item.scriptPath ? { scriptPath: item.scriptPath } : {}),
            ...(item.interpreter ? { interpreter: item.interpreter } : {}),
            ...(item.cwd ? { cwd: item.cwd } : {}),
            ...(item.params && item.params.length > 0 ? { params: item.params } : {}),
            defaultMode: item.defaultMode,
            requiresConfirm: item.scope === 'project' || Boolean(item.confirmBeforeRun),
          })),
        };
      },
      { annotations: READ_ONLY_ANNOTATIONS },
    ),
  );

  if (run.mode !== 'edit' || !allowed('command') || run.retryOf) {
    return;
  }

  mcpTools.push(
    custom(
      'quick_command_run',
      'Execute an AI-callable terminal quick command or script from the command library. Defaults to target="background" (runs headlessly and returns stdout/stderr/exitCode). Pass target="terminal" to run visibly inside the user\'s active shared terminal. Project-scoped commands and scripts always require explicit manual user confirmation.',
      {
        id: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .describe('Command ID returned by quick_command_list.'),
        params: z
          .record(z.string(), z.string())
          .optional()
          .describe('Optional key-value map for template {{param}} or CMD_PARAM_<NAME> inputs.'),
        target: z
          .enum(['background', 'terminal'])
          .default('background')
          .describe('Execution target: "background" (default) or "terminal" (shared PTY).'),
        terminalId: z
          .uuid()
          .optional()
          .describe(
            'Target terminal ID when target="terminal" (optional if only one terminal is open).',
          ),
        timeoutMs: z
          .number()
          .int()
          .min(1_000)
          .max(300_000)
          .optional()
          .describe('Execution timeout in milliseconds (1000..300000).'),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .optional()
          .describe('Short user-facing explanation shown on the manual approval card.'),
      },
      async (args, toolCallId) => {
        assertTerminalPluginEnabled();
        const assertEditMode = () => {
          const current = host.getCurrentRun ? host.getCurrentRun() : run;
          if (current.mode !== 'edit') {
            throw new AppError('FORBIDDEN', '只读模式下禁止执行快捷命令或脚本。', 403);
          }
        };
        assertEditMode();

        if (args.target === 'terminal' && host.getTool?.(toolCallId)?.subagentId) {
          throw new AppError('FORBIDDEN', '子代理禁止向人工终端执行快捷命令。', 403);
        }

        const aiCallable = await store.listAiCallable(workingDirectory);
        const item = aiCallable.find((entry) => entry.id === args.id);
        if (!item) {
          throw new AppError(
            'QUICK_COMMAND_NOT_FOUND',
            `找不到允许 AI 调用的快捷命令：${args.id}`,
            404,
          );
        }

        let targetTerminalId: string | undefined;
        let shellKind: QuickCommandShellKind = 'posix';

        if (args.target === 'terminal') {
          if (!host.terminals) {
            throw new AppError('TERMINAL_UNAVAILABLE', '当前会话没有可用的共享终端服务。', 400);
          }
          const listed = host.terminals.listForAgent(run.sessionId);
          const resolved = args.terminalId
            ? listed.find((t) => t.terminalId === args.terminalId)
            : listed.length === 1
              ? listed[0]
              : undefined;
          if (!resolved) {
            if (listed.length === 0) {
              throw new AppError('TERMINAL_NOT_FOUND', '当前会话没有打开的终端。', 404);
            }
            throw new AppError(
              'INVALID_INPUT',
              '当前会话存在多个终端，请指定 terminalId，或改用 target="background"。',
              400,
            );
          }
          if (resolved.state !== 'running') {
            throw new AppError('TERMINAL_NOT_RUNNING', '目标终端未处于运行状态。', 409);
          }
          targetTerminalId = resolved.terminalId;
          shellKind = detectShellKindFromName(resolved.shellName);
        }

        const prepared = await store.prepareRun({
          id: item.id,
          projectRoot: workingDirectory,
          params: args.params,
          shellKind,
        });

        // Zero-trust security invariant: project-scoped items ALWAYS require manual approval,
        // even when host.native === true or automaticApproval is enabled.
        if (prepared.requiresConfirm) {
          await host.approve(
            {
              toolCallId,
              kind: 'mcp',
              command: `quick_command_run [${prepared.scope}/${prepared.kind}]: ${prepared.label}\n${previewForApproval(prepared.commandLine, prepared.preview)}`,
              reason:
                args.reason ??
                (prepared.scope === 'project'
                  ? `执行项目仓库内的快捷${prepared.kind === 'script' ? '脚本' : '命令'}「${prepared.label}」需要人工确认。`
                  : `执行快捷${prepared.kind === 'script' ? '脚本' : '命令'}「${prepared.label}」需要人工确认。`),
              requireManual: true,
            },
            toolSignal(),
          );
          assertTerminalPluginEnabled();
          assertEditMode();
        } else if (!host.native) {
          await host.approve(
            {
              toolCallId,
              kind: 'mcp',
              command: `quick_command_run [${prepared.scope}/${prepared.kind}]: ${prepared.label}\n${previewForApproval(prepared.commandLine, prepared.preview)}`,
              reason: args.reason ?? `执行快捷命令「${prepared.label}」。`,
            },
            toolSignal(),
          );
          assertTerminalPluginEnabled();
          assertEditMode();
        }

        const verifyScript =
          item.kind === 'script' &&
          item.scriptPath &&
          (item.scope === 'project' || item.scope === 'global')
            ? {
                scope: item.scope,
                scriptPath: item.scriptPath,
                expectedBody: prepared.preview,
              }
            : undefined;

        if (args.target === 'terminal' && host.terminals && targetTerminalId) {
          if (verifyScript) {
            await store.verifyPreparedScript({
              projectRoot: workingDirectory,
              ...verifyScript,
            });
          }
          const snap = await host.terminals.sendInput(run.sessionId, targetTerminalId, {
            actions: [{ type: 'text', value: prepared.commandLine, appendEnter: true }],
            waitForIdle: true,
            timeoutMs: args.timeoutMs ?? 15_000,
            signal: toolSignal(),
          });
          const sanitized = sanitizeOutput(snap.text);
          return {
            id: prepared.id,
            label: prepared.label,
            scope: prepared.scope,
            kind: prepared.kind,
            target: 'terminal' as const,
            terminalId: targetTerminalId,
            reason: snap.reason,
            commandPhase: snap.commandPhase,
            lastExitCode: snap.lastExitCode,
            truncated: snap.truncated || sanitized.truncated,
            text: sanitized.text,
          };
        }
        const result = await store.executePreparedBackground({
          projectRoot: workingDirectory,
          commandLine: prepared.commandLine,
          cwd: item.cwd ?? null,
          timeoutMs: args.timeoutMs,
          signal: toolSignal(),
          verifyScript,
        });
        const stdout = sanitizeOutput(result.stdout);
        const stderr = sanitizeOutput(result.stderr);
        return {
          id: prepared.id,
          label: prepared.label,
          scope: prepared.scope,
          kind: prepared.kind,
          target: 'background' as const,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs: result.durationMs,
          stdout: stdout.text,
          stderr: stderr.text,
          truncated: stdout.truncated || stderr.truncated,
        };
      },
      { annotations: RUN_ANNOTATIONS },
    ),
  );
}

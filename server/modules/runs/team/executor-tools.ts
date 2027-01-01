/**
 * @file 将具名子任务的 SDK 工具调用约束在已授权工作区。
 * @implementation 用一次性调用票据绑定子任务和输入，复核角色与父运行权限，并在现有审批和项目写锁下原子发布文本。
 * @updated 2027-01-02T16:00:00+08:00
 */
import { posix, relative, resolve, sep } from 'node:path';
import {
  createSdkMcpServer,
  tool,
  type HookCallback,
  type Options,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { AppError, now, type Run, type ToolCall } from '#shared/types.js';
import {
  MAX_TEXT,
  applyText,
  findProjectFiles,
  isSensitiveProjectParts,
  readProjectText,
  resolveProjectPath,
  searchProject,
} from '#server/infra/attachments/files.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import type { PermissionService } from '#server/infra/agent/permissions.js';
import type { Store } from '#server/store.js';
import { ToolInvocationGate, type ProjectWrites } from '../tools/invocation-gate.js';
import type { TeamTask } from './scheduler-types.js';

export interface TeamExecutionToolHost {
  run: Run;
  workingDirectory: string;
  store: Store;
  permissions: Pick<PermissionService, 'request'>;
  writes: ProjectWrites;
  allowedTools(): readonly string[];
  verifyCurrent(): void;
  verifyWorkspace?(): Promise<void>;
}

interface TeamExecutionToolsOptions extends TeamExecutionToolHost {
  privateRoot: string;
  task: TeamTask;
  subagentId: string;
  sdkSessionId: string;
  isStarted(): boolean;
  signal: AbortSignal;
  verify(): void;
  verifyDispatch(): Promise<void>;
  errorText(error: unknown): string;
  roleTools?: readonly string[];
}

const prefix = 'mcp__atelier_child__';
const path = z.string().min(1).max(4096);
const toolInputs = {
  read_file: z.object({
    path,
    offset: z.number().int().min(1).default(1),
    limit: z.number().int().min(1).max(500).default(100),
  }),
  find_files: z.object({ query: z.string().max(1024).default('') }),
  search_files: z.object({ query: z.string().min(1).max(1024) }),
  write_file: z.object({ path, content: z.string().max(MAX_TEXT) }),
};
type ToolName = keyof typeof toolInputs;
const capabilities: Record<ToolName, string> = {
  read_file: 'Read',
  find_files: 'Glob',
  search_files: 'Grep',
  write_file: 'Write',
};
const params = z.record(z.string(), z.unknown());
const ticketKey = 'atelierTicket';
const canUseSchema = z.enum(['read_file', 'find_files', 'search_files', 'write_file']);

export function createTeamExecutionTools(deps: TeamExecutionToolsOptions) {
  const {
    run,
    workingDirectory,
    store,
    permissions,
    writes,
    task,
    subagentId,
    sdkSessionId,
    signal,
    verify,
    verifyDispatch,
    roleTools,
    errorText,
  } = deps;
  const running = new Set<string>();
  const work = new Set<Promise<unknown>>();
  const gate = new ToolInvocationGate((actor) => actor === subagentId && !signal.aborted);
  const { privateRoot } = deps;
  const privateParts = relative(workingDirectory, privateRoot).split(sep).filter(Boolean);
  if (
    isPathInside(privateRoot, workingDirectory) ||
    (isPathInside(workingDirectory, privateRoot) &&
      !isSensitiveProjectParts(privateParts, { directory: true }))
  )
    throw new AppError(
      'TEAM_WORKSPACE_DATA_OVERLAP',
      '工作区与工作台私有数据目录重叠，无法安全提供子任务文件工具。',
      409,
    );

  // Direct inputs may use different casing on a case-insensitive filesystem.
  // Recursive search uses actual directory entries and excludes sensitive parts.
  const assertOutsidePrivateData = (path: string) => {
    if (isPathInside(privateRoot.toLowerCase(), resolve(workingDirectory, path).toLowerCase()))
      throw new AppError('PATH_DENIED', '凭据、内部数据或依赖目录不向 Agent 开放。', 403);
  };
  const writePaths = task.writes?.map((file) => resolve(workingDirectory, file)) ?? [];

  const allows = (name: ToolName) =>
    deps.allowedTools().includes(capabilities[name]) &&
    (!task.role || roleTools?.includes(capabilities[name]) === true) &&
    (name !== 'write_file' || (!task.readOnly && writePaths.length > 0 && run.mode === 'edit'));
  const requireAllowed = (name: ToolName) => {
    verify();
    if (!deps.isStarted() || !allows(name))
      throw new AppError('AGENT_CAPABILITY_DENIED', '当前子任务未获此工具权限。', 403);
  };
  const finish = (id: string, status: ToolCall['status'], output: string) => {
    if (!running.delete(id)) return;
    const prior = store.get('tools', id);
    const terminal =
      prior.status === 'denied' || prior.status === 'canceled' ? prior.status : status;
    store.update('tools', id, {
      status: terminal,
      output: output.slice(0, 32_000),
      outputLength: output.length,
      outputTruncated: output.length > 32_000,
      endedAt: prior.endedAt ?? now(),
    });
    store.event(run.id, run.sessionId, 'tool.finished', { toolCallId: id, status: terminal });
  };
  const pre: HookCallback = async (event) => {
    try {
      if (event.hook_event_name !== 'PreToolUse') return {};
      if (
        event.session_id !== sdkSessionId ||
        event.agent_id ||
        !event.tool_name.startsWith(prefix)
      )
        throw new AppError('TEAM_TOOL_DENIED', '工具不属于当前子任务。', 403);
      const name = canUseSchema.parse(event.tool_name.slice(prefix.length));
      await verifyDispatch();
      requireAllowed(name);
      const { atelierTicket: _untrustedTicket, ...raw } = params.parse(event.tool_input);
      const args = toolInputs[name].parse(raw);
      const id = `${subagentId}:${event.tool_use_id}`;
      const ticket = gate.issue(id, event.tool_name, args, subagentId, event.prompt_id);
      if (!running.has(id)) {
        store.put('tools', {
          id,
          runId: run.id,
          sessionId: run.sessionId,
          subagentId,
          name: event.tool_name,
          inputSummary: JSON.stringify('content' in args ? { path: args.path } : args).slice(
            0,
            4000,
          ),
          status: 'running',
          output: '',
          startedAt: now(),
          endedAt: null,
        });
        running.add(id);
        store.event(run.id, run.sessionId, 'tool.started', { toolCallId: id });
      }
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          updatedInput: { ...args, [ticketKey]: ticket },
        },
      };
    } catch (error) {
      if (event.hook_event_name === 'PreToolUse' && !signal.aborted)
        store.event(run.id, run.sessionId, 'tool.blocked', {
          tool: event.tool_name.slice(0, 200),
          subagentId,
          code: error instanceof AppError ? error.code : 'TEAM_TOOL_DENIED',
          reason: errorText(error),
        });
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: errorText(error),
        },
      };
    }
  };
  const execute = <T extends Record<string, unknown>>(
    name: ToolName,
    input: T & { atelierTicket?: string },
    effect: (args: Omit<T, 'atelierTicket'>, toolCallId: string) => Promise<string>,
  ) => {
    const { atelierTicket, ...args } = input;
    const claimed = gate.claim(atelierTicket, prefix + name, args);
    const execution = (async () => {
      try {
        if (!claimed || !running.has(claimed.id))
          throw new AppError('TEAM_TOOL_DENIED', '子任务工具票据缺失、已使用或无效。', 403);
        await verifyDispatch();
        requireAllowed(name);
        const text = await effect(args, claimed.id);
        if (name !== 'write_file') requireAllowed(name);
        finish(claimed.id, 'succeeded', text);
        return { content: [{ type: 'text' as const, text }] };
      } catch (error) {
        const text = errorText(error);
        if (claimed) finish(claimed.id, signal.aborted ? 'canceled' : 'failed', text);
        return { isError: true, content: [{ type: 'text' as const, text }] };
      }
    })();
    work.add(execution);
    void execution.then(
      () => work.delete(execution),
      () => work.delete(execution),
    );
    return execution;
  };
  const ticket = z.string().optional();
  const read = tool(
    'read_file',
    'Read numbered text lines from a file in the authorized working directory.',
    { ...toolInputs.read_file.shape, atelierTicket: ticket },
    (input) =>
      execute('read_file', input, async ({ path, offset, limit }) => {
        assertOutsidePrivateData(path);
        const text = await readProjectText(workingDirectory, path);
        return text
          .split('\n')
          .slice(offset - 1, offset - 1 + limit)
          .map((line, index) => `${offset + index}\t${line}`)
          .join('\n')
          .slice(0, 32_000);
      }),
  );
  const find = tool(
    'find_files',
    'Find up to 50 authorized project paths by name or partial path.',
    { ...toolInputs.find_files.shape, atelierTicket: ticket },
    (input) =>
      execute('find_files', input, async ({ query }) => {
        const normalized = query
          .trim()
          .replace(/^[/\\]+/u, '')
          .replaceAll('\\', '/');
        assertOutsidePrivateData(posix.dirname(normalized));
        return JSON.stringify(await findProjectFiles(workingDirectory, query));
      }),
  );
  const search = tool(
    'search_files',
    'Find lines containing a literal string in authorized project files.',
    { ...toolInputs.search_files.shape, atelierTicket: ticket },
    (input) =>
      execute('search_files', input, async ({ query }) =>
        JSON.stringify(await searchProject(workingDirectory, query, signal)),
      ),
  );
  const write = tool(
    'write_file',
    'Replace or create one declared project text file through the workbench approval policy.',
    { ...toolInputs.write_file.shape, atelierTicket: ticket },
    (input) =>
      execute('write_file', input, async ({ path, content }, toolCallId) => {
        if (Buffer.byteLength(content, 'utf8') > MAX_TEXT)
          throw new AppError('FILE_TOO_LARGE', '写入内容超过单文件文本大小限制。', 413);
        assertOutsidePrivateData(path);
        const target = await resolveProjectPath(workingDirectory, path, { create: true });
        if (!writePaths.some((file) => pathsEqual(file, target)))
          throw new AppError('TEAM_WRITE_SCOPE', '该文件不在子任务声明的写入范围内。', 403);
        const rel = relative(workingDirectory, target);
        if (rel.split(sep).some((part) => /^\.(atelier|claude|codex|git)$/iu.test(part)))
          throw new AppError('TEAM_WRITE_SCOPE', '子任务不能写入工作台或 Agent 配置。', 403);
        let before: string | null;
        try {
          before = await readProjectText(workingDirectory, rel);
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'FILE_UNAVAILABLE') throw error;
          before = null;
        }
        const verifyWrite = () => {
          requireAllowed('write_file');
          if (store.get('runs', run.id).mode !== 'edit')
            throw new AppError('AGENT_CAPABILITY_DENIED', '父运行未开放文件写入。', 403);
        };
        verifyWrite();
        await permissions.request(
          run,
          workingDirectory,
          {
            toolCallId,
            kind: 'write',
            path: rel,
            before,
            after: content,
            reason: `子任务「${task.name}」写入 ${rel}`,
          },
          signal,
        );
        await writes.run(
          async () => {
            await verifyDispatch();
            verifyWrite();
          },
          () => applyText(workingDirectory, rel, before, content, signal, verifyWrite),
          workingDirectory,
        );
        return `已写入 ${rel}`;
      }),
  );
  const tools = [
    [read, 'read_file'],
    [find, 'find_files'],
    [search, 'search_files'],
    [write, 'write_file'],
  ] as const;
  const selected = tools.filter(([, name]) => allows(name));
  const options: Options = {
    tools: [],
    strictMcpConfig: true,
    permissionMode: 'default',
    settings: { disableSkillShellExecution: true },
    settingSources: [],
    allowedTools: [],
    canUseTool: async () => ({ behavior: 'deny', message: '子任务仅使用授权的项目工具。' }),
    mcpServers: selected.length
      ? {
          atelier_child: createSdkMcpServer({
            name: 'atelier_child',
            tools: selected.map(([definition]) => definition),
            alwaysLoad: true,
          }),
        }
      : {},
    persistSession: true,
  };
  return {
    options,
    hooks: { PreToolUse: [{ onFailure: 'block' as const, hooks: [pre] }] },
    async dispose() {
      gate.clear();
      await Promise.allSettled(work);
      for (const id of running) finish(id, 'canceled', '子任务已结束。');
    },
  };
}

/**
 * @file Phase 0 探针：验证 SDK 0.3.332 在移除裸 allowedTools 后的 PreToolUse → canUseTool → 执行 → PostToolUse 行为边界。
 * @implementation 复用回环 /v1/messages 夹具、真实 Store/PermissionService 与内置 RTK 插件，零生产改动验证时序、ID 一致性、异步审批挂起、基线漂移拦截、并发取消与中断清理。
 * @updated 2026-12-06T02:25:00-06:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  query,
  type PostToolUseFailureHookInput,
  type PostToolUseHookInput,
  type Query,
  type SDKResultMessage,
  type SDKTaskNotificationMessage,
  type SDKTaskStartedMessage,
  type SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { mountBuiltinRtkPlugin, publishBuiltinRtkPlan } from '#server/infra/rtk/builtin.js';
import { Store } from '#server/store.js';
import { AppError, now, type Permission, type Run } from '#shared/types.js';
import { sendModelReply, type FixtureTool } from './fixtures/subagent-gateway.js';

const execute = promisify(execFile);
const MODEL = 'sdk-phase0-probe';

const requestSchema = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
});

const toolResultSchema = z.object({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.union([z.string(), z.array(z.object({ type: z.literal('text'), text: z.string() }))]),
  is_error: z.boolean().optional(),
});
type ToolResultBlock = z.infer<typeof toolResultSchema>;

function extractToolResults(messages: Array<{ content: unknown }>): ToolResultBlock[] {
  const results: ToolResultBlock[] = [];
  for (const message of messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      const parsed = toolResultSchema.safeParse(block);
      if (parsed.success) results.push(parsed.data);
    }
  }
  return results;
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function makeProbeEnv(root: string, port: number, extra?: Record<string, string>) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: root,
    SHELL: '/bin/bash',
    LANG: 'C',
    TMPDIR: root,
    CLAUDE_CONFIG_DIR: join(root, 'sdk'),
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
    CLAUDE_AGENT_SDK_DISABLE_BUILTIN_AGENTS: '1',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`,
    ANTHROPIC_AUTH_TOKEN: 'phase0-probe',
    ...extra,
  };
}

function createStreamingPrompt(text: string, signal: AbortSignal) {
  return async function* (): AsyncGenerator<SDKUserMessage> {
    yield {
      type: 'user',
      message: { role: 'user', content: text },
      session_id: '',
      parent_tool_use_id: null,
    };
    await new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  };
}

function seedRunContext(store: Store, projectPath: string): { run: Run } {
  const timestamp = now();
  const project = store.put('projects', {
    id: 'proj_probe',
    name: 'Probe Project',
    path: projectPath,
    branch: 'main',
    available: true,
    createdAt: timestamp,
  });
  const session = store.put('sessions', {
    id: 'sess_probe',
    projectId: project.id,
    title: 'Phase 0 Probe',
    status: 'active',
    sdkSessionId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
    draft: {
      text: '',
      contextPaths: [],
      attachmentIds: [],
      mode: 'edit',
    },
  });
  const run = store.put('runs', {
    id: 'run_probe',
    sessionId: session.id,
    projectId: project.id,
    prompt: 'MAIN_SUSPEND_PROMPT',
    mode: 'edit',
    status: 'running',
    workspacePath: projectPath,
    createdAt: timestamp,
    startedAt: timestamp,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: store.config(),
  });
  return { run };
}

test(
  'Probe 1: removing bare allowedTools + PreToolUse returning {} or ask enforces PreToolUse -> canUseTool -> execution -> PostToolUse with matching IDs and hard deny guard',
  { timeout: 60_000 },
  async (context) => {
    context.diagnostic(
      'SDK 0.3.332; allowedTools=[]; verifies {}, ask, deny, outside-cwd Read block, and main + subagent ID parity',
    );
    const root = await mkdtemp(join(tmpdir(), 'atelier-phase0-order-'));
    const repo = join(root, 'repo');
    await mkdir(repo);
    const outsideSecretFile = join(root, 'outside-secret.txt');
    const existingFile = join(repo, 'existing.txt');
    const createdFile = join(repo, 'created.txt');
    const askCreatedFile = join(repo, 'ask-created.txt');
    const bashMarker = join(repo, 'bash-ran.txt');
    const subagentFile = join(repo, 'subagent-created.txt');
    const blockedFile = join(repo, 'blocked.txt');
    await writeFile(outsideSecretFile, 'TOP_SECRET_OUTSIDE_CWD\n', 'utf8');
    await writeFile(existingFile, 'hello before\n', 'utf8');

    const events: string[] = [];
    const preIds = new Map<string, { toolUseId: string; agentId?: string }>();
    const canUseIds = new Map<string, { toolUseId: string; agentId?: string }>();
    const stderr: string[] = [];
    const readToolCanUseCalls: string[] = [];
    const startedTasks = new Map<string, string | undefined>();
    const requestFailures: string[] = [];
    const observedRequestBodies: string[] = [];

    const mainSteps: FixtureTool[] = [
      { name: 'Read', id: 'toolu_read_1', input: { file_path: existingFile } },
      { name: 'Read', id: 'toolu_read_outside_1', input: { file_path: outsideSecretFile } },
      { name: 'Glob', id: 'toolu_glob_1', input: { pattern: '*.txt', path: repo } },
      { name: 'Grep', id: 'toolu_grep_1', input: { pattern: 'hello', path: repo } },
      {
        name: 'Write',
        id: 'toolu_write_1',
        input: { file_path: createdFile, content: 'written via probe\n' },
      },
      {
        name: 'Write',
        id: 'toolu_write_ask_1',
        input: { file_path: askCreatedFile, content: 'written via ask\n' },
      },
      {
        name: 'Edit',
        id: 'toolu_edit_1',
        input: { file_path: existingFile, old_string: 'hello before', new_string: 'hello after' },
      },
      {
        name: 'Bash',
        id: 'toolu_bash_1',
        input: { command: `printf 'ok' > '${bashMarker}'`, description: 'Create bash marker' },
      },
      {
        name: 'Write',
        id: 'toolu_blocked_1',
        input: { file_path: blockedFile, content: 'must never exist\n' },
      },
      {
        name: 'Agent',
        id: 'toolu_agent_1',
        input: {
          description: 'Subagent write probe',
          prompt: 'SUBAGENT_WRITE_PROBE',
          subagent_type: 'worker',
          run_in_background: false,
        },
      },
    ];
    let mainStepIndex = 0;

    const gateway = createServer(async (req, res) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const parsed = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        const rawText = JSON.stringify(parsed.messages);
        observedRequestBodies.push(rawText);
        const isSubagent =
          rawText.includes('SUBAGENT_WRITE_PROBE') && !rawText.includes('PHASE0_ORDER_MAIN');

        if (isSubagent) {
          if (!rawText.includes('toolu_sub_write_1')) {
            sendModelReply(res, MODEL, [
              {
                name: 'Write',
                id: 'toolu_sub_write_1',
                input: { file_path: subagentFile, content: 'from subagent\n' },
              },
            ]);
          } else {
            sendModelReply(res, MODEL, 'SUBAGENT_DONE');
          }
          return;
        }

        const nextStep = mainSteps[mainStepIndex];
        if (nextStep) {
          mainStepIndex += 1;
          sendModelReply(res, MODEL, [nextStep]);
          return;
        }
        sendModelReply(res, MODEL, 'PHASE0_ORDER_COMPLETE');
      } catch (error) {
        requestFailures.push(String(error));
        res.writeHead(500).end();
      }
    });

    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');

    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 45_000);
    const sdk = query({
      prompt: createStreamingPrompt('PHASE0_ORDER_MAIN', abortController.signal)(),
      options: {
        cwd: repo,
        model: MODEL,
        settingSources: [],
        permissionMode: 'default',
        tools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash', 'Agent'],
        allowedTools: [],
        persistSession: false,
        strictMcpConfig: true,
        abortController,
        stderr: (line) => stderr.push(line),
        env: makeProbeEnv(root, address.port),
        agents: {
          worker: {
            description: 'Worker subagent for probe',
            prompt: 'Execute requested tool once.',
            tools: ['Write'],
            model: 'inherit',
            omitClaudeMd: true,
          },
        },
        canUseTool: async (toolName, input, options) => {
          const key = `${options.agentID ?? 'main'}:${options.toolUseID}`;
          events.push(`canUseTool:${toolName}:${key}`);
          canUseIds.set(key, { toolUseId: options.toolUseID, agentId: options.agentID });

          // Verify execution has NOT happened yet when canUseTool runs.
          if (options.toolUseID === 'toolu_write_1') {
            assert.equal(
              await pathExists(createdFile),
              false,
              'Write must not execute before canUseTool resolves',
            );
          } else if (options.toolUseID === 'toolu_write_ask_1') {
            assert.equal(
              await pathExists(askCreatedFile),
              false,
              'Write(ask) must not execute before canUseTool resolves',
            );
          } else if (options.toolUseID === 'toolu_edit_1') {
            assert.equal(
              await readFile(existingFile, 'utf8'),
              'hello before\n',
              'Edit must not execute before canUseTool resolves',
            );
          } else if (options.toolUseID === 'toolu_bash_1') {
            assert.equal(
              await pathExists(bashMarker),
              false,
              'Bash must not execute before canUseTool resolves',
            );
          } else if (options.toolUseID === 'toolu_sub_write_1') {
            assert.equal(
              await pathExists(subagentFile),
              false,
              'Subagent Write must not execute before canUseTool resolves',
            );
          }

          if (toolName === 'Read' || toolName === 'Glob' || toolName === 'Grep') {
            readToolCanUseCalls.push(toolName);
          }
          return { behavior: 'allow', updatedInput: input };
        },
        hooks: {
          PreToolUse: [
            {
              onFailure: 'block',
              hooks: [
                async (event) => {
                  if (event.hook_event_name !== 'PreToolUse') return {};
                  const key = `${event.agent_id ?? 'main'}:${event.tool_use_id}`;
                  events.push(`pre:${event.tool_name}:${key}`);
                  preIds.set(key, { toolUseId: event.tool_use_id, agentId: event.agent_id });
                  if (
                    event.tool_use_id === 'toolu_blocked_1' ||
                    event.tool_use_id === 'toolu_read_outside_1'
                  ) {
                    return {
                      hookSpecificOutput: {
                        hookEventName: 'PreToolUse',
                        permissionDecision: 'deny',
                        permissionDecisionReason: 'Blocked by PreToolUse path/security guard',
                      },
                    };
                  }
                  if (event.tool_use_id === 'toolu_write_ask_1') {
                    return {
                      hookSpecificOutput: {
                        hookEventName: 'PreToolUse',
                        permissionDecision: 'ask',
                        permissionDecisionReason: 'Explicit ask for Write',
                      },
                    };
                  }
                  if (event.tool_name === 'Agent') {
                    return {
                      hookSpecificOutput: {
                        hookEventName: 'PreToolUse',
                        permissionDecision: 'allow',
                        permissionDecisionReason: 'Allow subagent spawn',
                      },
                    };
                  }
                  // Return {} so SDK must proceed to canUseTool for mutating tools (no short-circuit allow).
                  return {};
                },
              ],
            },
          ],
          PostToolUse: [
            {
              hooks: [
                async (event) => {
                  if (event.hook_event_name !== 'PostToolUse') return {};
                  const key = `${event.agent_id ?? 'main'}:${event.tool_use_id}`;
                  events.push(`post:${event.tool_name}:${key}`);
                  if (event.tool_use_id === 'toolu_write_1') {
                    assert.equal(await readFile(createdFile, 'utf8'), 'written via probe\n');
                  } else if (event.tool_use_id === 'toolu_write_ask_1') {
                    assert.equal(await readFile(askCreatedFile, 'utf8'), 'written via ask\n');
                  } else if (event.tool_use_id === 'toolu_edit_1') {
                    assert.equal(await readFile(existingFile, 'utf8'), 'hello after\n');
                  } else if (event.tool_use_id === 'toolu_bash_1') {
                    assert.equal(await readFile(bashMarker, 'utf8'), 'ok');
                  } else if (event.tool_use_id === 'toolu_sub_write_1') {
                    assert.equal(await readFile(subagentFile, 'utf8'), 'from subagent\n');
                  }
                  return {};
                },
              ],
            },
          ],
        },
      },
    });

    try {
      let finalResult: string | undefined;
      for await (const message of sdk) {
        if (message.type === 'system' && message.subtype === 'task_started') {
          startedTasks.set(message.task_id, message.tool_use_id);
        }
        if (message.type === 'result') {
          finalResult = message.subtype === 'success' ? message.result : message.errors.join('\n');
          break;
        }
      }

      assert.deepEqual(requestFailures, []);
      assert.equal(finalResult, 'PHASE0_ORDER_COMPLETE');
      assert.equal(
        stderr.join('\n').includes('CLAUDE_SDK_CAN_USE_TOOL_SHADOWED'),
        false,
        `Unexpected shadowed warning in stderr: ${stderr.join('\n')}`,
      );

      // 1. Write ({}), Write (ask), Edit, Bash on main agent strictly follow PreToolUse -> canUseTool -> PostToolUse
      for (const [toolName, toolUseId] of [
        ['Write', 'toolu_write_1'],
        ['Write', 'toolu_write_ask_1'],
        ['Edit', 'toolu_edit_1'],
        ['Bash', 'toolu_bash_1'],
      ] as const) {
        const key = `main:${toolUseId}`;
        const preIdx = events.indexOf(`pre:${toolName}:${key}`);
        const canIdx = events.indexOf(`canUseTool:${toolName}:${key}`);
        const postIdx = events.indexOf(`post:${toolName}:${key}`);
        assert.ok(preIdx >= 0, `Missing PreToolUse for ${key}; events=${JSON.stringify(events)}`);
        assert.ok(canIdx > preIdx, `canUseTool must run after PreToolUse for ${key}`);
        assert.ok(postIdx > canIdx, `PostToolUse must run after canUseTool for ${key}`);
        assert.deepEqual(preIds.get(key), { toolUseId, agentId: undefined });
        assert.deepEqual(canUseIds.get(key), { toolUseId, agentId: undefined });
      }

      // 2. PreToolUse deny stops Write and outside-cwd Read before canUseTool and execution
      assert.ok(events.includes('pre:Write:main:toolu_blocked_1'));
      assert.equal(events.includes('canUseTool:Write:main:toolu_blocked_1'), false);
      assert.equal(events.includes('post:Write:main:toolu_blocked_1'), false);
      assert.equal(await pathExists(blockedFile), false);

      assert.ok(events.includes('pre:Read:main:toolu_read_outside_1'));
      assert.equal(events.includes('canUseTool:Read:main:toolu_read_outside_1'), false);
      assert.equal(events.includes('post:Read:main:toolu_read_outside_1'), false);
      assert.equal(
        observedRequestBodies.some((body) => body.includes('TOP_SECRET_OUTSIDE_CWD')),
        false,
        'Outside-cwd secret content must never leak to model after PreToolUse deny',
      );

      // 3. Agent allowed in PreToolUse skips canUseTool
      assert.ok(events.includes('pre:Agent:main:toolu_agent_1'));
      assert.equal(events.includes('canUseTool:Agent:main:toolu_agent_1'), false);
      assert.ok(events.includes('post:Agent:main:toolu_agent_1'));

      // 4. Subagent Write strictly follows PreToolUse -> canUseTool -> PostToolUse with matching toolUseID & agentID
      const subagentIds = [...startedTasks.keys()];
      assert.equal(subagentIds.length, 1, 'Expected exactly one started subagent task');
      const subagentId = subagentIds[0]!;
      const subKey = `${subagentId}:toolu_sub_write_1`;
      const subPreIdx = events.indexOf(`pre:Write:${subKey}`);
      const subCanIdx = events.indexOf(`canUseTool:Write:${subKey}`);
      const subPostIdx = events.indexOf(`post:Write:${subKey}`);
      assert.ok(subPreIdx >= 0, `Missing subagent PreToolUse for ${subKey}`);
      assert.ok(subCanIdx > subPreIdx, `Subagent canUseTool must run after PreToolUse`);
      assert.ok(subPostIdx > subCanIdx, `Subagent PostToolUse must run after canUseTool`);
      assert.deepEqual(preIds.get(subKey), {
        toolUseId: 'toolu_sub_write_1',
        agentId: subagentId,
      });
      assert.deepEqual(canUseIds.get(subKey), {
        toolUseId: 'toolu_sub_write_1',
        agentId: subagentId,
      });

      // Read/Glob/Grep inside cwd are auto-allowed by SDK permissionMode:'default' without hitting canUseTool.
      assert.deepEqual(readToolCanUseCalls, []);
      context.diagnostic(
        `Read-only tools hitting canUseTool when PreToolUse returns {}: [${readToolCanUseCalls.join(', ')}]`,
      );
    } finally {
      clearTimeout(timeout);
      abortController.abort();
      sdk.close();
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      await rm(root, { recursive: true, force: true });
    }
  },
);

test(
  'Probe 2: canUseTool async suspension with PermissionService covers allow, deny, timeout, cancel, subagent abort, baseline drift, parallel cancel, and no orphan Bash process',
  { timeout: 120_000 },
  async (context) => {
    context.diagnostic(
      'SDK 0.3.332; real Store + PermissionService; verifies 8 suspension/lifecycle paths with zero hanging tools or orphan processes',
    );

    type SuspensionOutcome =
      | 'allow'
      | 'allow-bash'
      | 'deny'
      | 'timeout'
      | 'cancel'
      | 'parallel-cancel'
      | 'baseline-drift'
      | 'subagent-abort';

    async function runSuspensionCase(outcome: SuspensionOutcome) {
      const root = await mkdtemp(join(tmpdir(), `atelier-phase0-${outcome}-`));
      const repo = join(root, 'repo');
      await mkdir(repo);
      const store = new Store(join(root, 'data'));
      const { run } = seedRunContext(store, repo);
      const ttlMs = outcome === 'timeout' ? 250 : 30_000;
      const permissions = new PermissionService(store, ttlMs);
      const appToolId = (id: string, agentId?: string) =>
        agentId ? `${run.id}:${agentId}:${id}` : `${run.id}:${id}`;

      const targetFile = join(repo, 'approved.txt');
      const bashMarker = join(repo, 'bash-approved.txt');
      const bashPidFile = join(repo, 'bash.pid');
      const subagentMarker = join(repo, 'subagent-bash-ran.txt');
      if (outcome === 'baseline-drift') {
        await writeFile(targetFile, 'original v1\n', 'utf8');
      }

      const abortController = new AbortController();
      const timeout = setTimeout(() => abortController.abort(), 30_000);

      let canUseSignalAborted = false;
      let canUseReturnedCount = 0;
      const postToolUseNames: string[] = [];
      const postToolFailureNames: string[] = [];
      const toolResultsSeen: ToolResultBlock[] = [];
      const startedTasks: SDKTaskStartedMessage[] = [];
      const taskNotifications: SDKTaskNotificationMessage[] = [];
      const results: SDKResultMessage[] = [];
      const requestFailures: string[] = [];

      let mainIssued = 0;
      const gateway = createServer(async (req, res) => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const parsed = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          const rawText = JSON.stringify(parsed.messages);
          const isSubagent =
            rawText.includes('SUBAGENT_ABORT_PROBE') && !rawText.includes('MAIN_SUSPEND_PROMPT');

          if (isSubagent) {
            if (!rawText.includes('toolu_sub_bash_1')) {
              sendModelReply(res, MODEL, [
                {
                  name: 'Bash',
                  id: 'toolu_sub_bash_1',
                  input: {
                    command: `printf 'ran' > '${subagentMarker}'`,
                    description: 'Subagent gated command',
                  },
                },
              ]);
            } else {
              sendModelReply(res, MODEL, 'SUBAGENT_FINISHED');
            }
            return;
          }

          toolResultsSeen.push(...extractToolResults(parsed.messages));
          if (outcome === 'baseline-drift' && mainIssued === 0) {
            mainIssued += 1;
            sendModelReply(res, MODEL, [
              {
                name: 'Read',
                id: 'toolu_baseline_read_1',
                input: { file_path: targetFile },
              },
            ]);
            return;
          }
          if (outcome === 'baseline-drift' && mainIssued === 1) {
            mainIssued += 1;
            sendModelReply(res, MODEL, [
              {
                name: 'Write',
                id: 'toolu_gated_write_1',
                input: {
                  file_path: targetFile,
                  content: 'proposed v2\n',
                },
              },
            ]);
            return;
          }
          if (mainIssued === 0) {
            mainIssued += 1;
            if (outcome === 'subagent-abort') {
              sendModelReply(res, MODEL, [
                {
                  name: 'Agent',
                  id: 'toolu_spawn_sub_1',
                  input: {
                    description: 'Subagent waiting for approval',
                    prompt: 'SUBAGENT_ABORT_PROBE',
                    subagent_type: 'worker',
                    run_in_background: false,
                  },
                },
              ]);
            } else if (outcome === 'allow-bash') {
              sendModelReply(res, MODEL, [
                {
                  name: 'Bash',
                  id: 'toolu_gated_bash_1',
                  input: {
                    command: `printf '%s' "$$" > '${bashPidFile}' && printf 'done' > '${bashMarker}'`,
                    description: 'Record shell pid and marker',
                  },
                },
              ]);
            } else if (outcome === 'parallel-cancel') {
              sendModelReply(res, MODEL, [
                {
                  name: 'Write',
                  id: 'toolu_par_write_1',
                  input: { file_path: targetFile, content: 'parallel write\n' },
                },
                {
                  name: 'Bash',
                  id: 'toolu_par_bash_1',
                  input: {
                    command: `printf 'ran' > '${bashMarker}'`,
                    description: 'Parallel gated bash',
                  },
                },
              ]);
            } else {
              sendModelReply(res, MODEL, [
                {
                  name: 'Write',
                  id: 'toolu_gated_write_1',
                  input: {
                    file_path: targetFile,
                    content: outcome === 'baseline-drift' ? 'proposed v2\n' : 'approved content\n',
                  },
                },
              ]);
            }
            return;
          }
          sendModelReply(res, MODEL, `MAIN_DONE_${outcome}`);
        } catch (error) {
          requestFailures.push(String(error));
          res.writeHead(500).end();
        }
      });

      await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');

      let sdk: Query | undefined;
      let consuming: Promise<void> | undefined;
      let streamError: unknown;
      let closing = false;
      let spawnedBashPid: number | undefined;

      try {
        sdk = query({
          prompt: createStreamingPrompt('MAIN_SUSPEND_PROMPT', abortController.signal)(),
          options: {
            cwd: repo,
            model: MODEL,
            settingSources: [],
            permissionMode: 'default',
            tools: ['Read', 'Write', 'Bash', 'Agent'],
            allowedTools: [],
            persistSession: false,
            strictMcpConfig: true,
            abortController,
            env: makeProbeEnv(root, address.port),
            agents: {
              worker: {
                description: 'Worker subagent',
                prompt: 'Run the requested Bash tool once.',
                tools: ['Bash'],
                model: 'inherit',
                omitClaudeMd: true,
              },
            },
            canUseTool: async (toolName, input, options) => {
              const toolCallId = appToolId(options.toolUseID, options.agentID);
              // Verify ToolCall was already persisted by PreToolUse before canUseTool ran.
              const storedTool = store.get('tools', toolCallId);
              assert.equal(storedTool.name, toolName);

              options.signal.addEventListener(
                'abort',
                () => {
                  canUseSignalAborted = true;
                },
                { once: true },
              );
              const combined = AbortSignal.any([options.signal, abortController.signal]);
              try {
                const beforeContent =
                  toolName === 'Write' && outcome === 'baseline-drift'
                    ? await readFile(targetFile, 'utf8')
                    : toolName === 'Write'
                      ? null
                      : undefined;
                await permissions.request(
                  run,
                  repo,
                  {
                    toolCallId,
                    kind: toolName === 'Bash' ? 'command' : 'write',
                    path: typeof input.file_path === 'string' ? 'approved.txt' : undefined,
                    command: typeof input.command === 'string' ? input.command : undefined,
                    before: beforeContent,
                    after: typeof input.content === 'string' ? input.content : undefined,
                    reason: `Approve ${toolName}`,
                  },
                  combined,
                );
                canUseReturnedCount += 1;
                return { behavior: 'allow', updatedInput: input };
              } catch (error) {
                canUseReturnedCount += 1;
                const message =
                  error instanceof AppError
                    ? error.message
                    : error instanceof Error
                      ? error.message
                      : String(error);
                return { behavior: 'deny', message };
              }
            },
            hooks: {
              PreToolUse: [
                {
                  onFailure: 'block',
                  hooks: [
                    async (event) => {
                      if (event.hook_event_name !== 'PreToolUse') return {};
                      const id = appToolId(event.tool_use_id, event.agent_id);
                      const ts = now();
                      store.put('tools', {
                        id,
                        runId: run.id,
                        sessionId: run.sessionId,
                        name: event.tool_name,
                        inputSummary: JSON.stringify(event.tool_input),
                        status: 'running',
                        output: '',
                        ...(event.agent_id ? { subagentId: event.agent_id } : {}),
                        startedAt: ts,
                        endedAt: null,
                      });
                      if (event.tool_name === 'Agent' || event.tool_name === 'Read') {
                        return {
                          hookSpecificOutput: {
                            hookEventName: 'PreToolUse',
                            permissionDecision: 'allow',
                            permissionDecisionReason: 'Allow read or subagent spawn',
                          },
                        };
                      }
                      return {
                        hookSpecificOutput: {
                          hookEventName: 'PreToolUse',
                          permissionDecision: 'ask',
                          permissionDecisionReason: 'Require workbench approval',
                        },
                      };
                    },
                  ],
                },
              ],
              PostToolUse: [
                {
                  hooks: [
                    async (event) => {
                      if (event.hook_event_name === 'PostToolUse')
                        postToolUseNames.push(event.tool_name);
                      return {};
                    },
                  ],
                },
              ],
              PostToolUseFailure: [
                {
                  hooks: [
                    async (event) => {
                      if (event.hook_event_name === 'PostToolUseFailure')
                        postToolFailureNames.push(event.tool_name);
                      return {};
                    },
                  ],
                },
              ],
            },
          },
        });

        const connection = sdk;
        consuming = (async () => {
          for await (const message of connection) {
            if (message.type === 'system' && message.subtype === 'task_started') {
              startedTasks.push(message);
            }
            if (message.type === 'system' && message.subtype === 'task_notification') {
              taskNotifications.push(message);
            }
            if (message.type === 'result') {
              results.push(message);
              break;
            }
          }
        })().catch((error: unknown) => {
          if (!closing && outcome !== 'cancel' && outcome !== 'parallel-cancel')
            streamError = error;
        });

        const waitFor = async (predicate: () => boolean, label: string, ms = 15_000) => {
          const deadline = Date.now() + ms;
          while (!predicate()) {
            if (streamError) throw streamError;
            assert.ok(Date.now() < deadline, `Timed out waiting for ${label} (${outcome})`);
            await delay(20);
          }
        };

        let pendingPermissions: Permission[] = [];
        await waitFor(() => {
          pendingPermissions = store.repos.permissions.listPendingByRun(run.id);
          return pendingPermissions.length > 0;
        }, 'pending permission');
        const pendingPermission = pendingPermissions[0]!;
        assert.equal(store.get('runs', run.id).status, 'awaiting_permission');
        assert.equal(
          store.get('tools', pendingPermission.toolCallId).status,
          'awaiting_permission',
        );

        if (outcome === 'allow') {
          assert.equal(await pathExists(targetFile), false);
          await permissions.decide(pendingPermission.id, 'allow', pendingPermission.version);
          await waitFor(() => results.length > 0, 'result after allow');
          assert.equal(await readFile(targetFile, 'utf8'), 'approved content\n');
          assert.equal(store.get('permissions', pendingPermission.id).status, 'allowed');
          assert.equal(store.get('runs', run.id).status, 'running');
          assert.deepEqual(postToolUseNames, ['Write']);
          assert.equal(canUseReturnedCount, 1);
        } else if (outcome === 'allow-bash') {
          assert.equal(await pathExists(bashMarker), false);
          await permissions.decide(pendingPermission.id, 'allow', pendingPermission.version);
          await waitFor(() => results.length > 0, 'result after allow-bash');
          assert.equal(await readFile(bashMarker, 'utf8'), 'done');
          spawnedBashPid = Number((await readFile(bashPidFile, 'utf8')).trim());
          assert.ok(Number.isInteger(spawnedBashPid) && spawnedBashPid > 0);
          assert.equal(store.get('permissions', pendingPermission.id).status, 'allowed');
          assert.equal(store.get('runs', run.id).status, 'running');
          assert.deepEqual(postToolUseNames, ['Bash']);
          assert.equal(canUseReturnedCount, 1);
        } else if (outcome === 'deny') {
          await permissions.decide(pendingPermission.id, 'deny', pendingPermission.version);
          await waitFor(() => results.length > 0, 'result after deny');
          assert.equal(await pathExists(targetFile), false);
          assert.equal(store.get('permissions', pendingPermission.id).status, 'denied');
          assert.equal(store.get('tools', pendingPermission.toolCallId).status, 'denied');
          assert.ok(store.get('tools', pendingPermission.toolCallId).endedAt);
          assert.equal(store.get('runs', run.id).status, 'running');
          assert.deepEqual(postToolUseNames, []);
          assert.equal(canUseReturnedCount, 1);
          const deniedReceipt = toolResultsSeen.find(
            (r) => r.tool_use_id === 'toolu_gated_write_1',
          );
          assert.ok(deniedReceipt, 'Model should receive tool_result for denied Write');
          assert.equal(deniedReceipt.is_error, true);
        } else if (outcome === 'baseline-drift') {
          // Mutate file externally while approval card is open; decide('allow') must reject TOCTOU.
          await writeFile(targetFile, 'external v3\n', 'utf8');
          await assert.rejects(
            () => permissions.decide(pendingPermission.id, 'allow', pendingPermission.version),
            (error: unknown) => error instanceof AppError && error.code === 'OPERATION_CHANGED',
          );
          await waitFor(() => results.length > 0, 'result after baseline-drift');
          assert.equal(await readFile(targetFile, 'utf8'), 'external v3\n');
          assert.equal(store.get('permissions', pendingPermission.id).status, 'denied');
          assert.equal(store.get('tools', pendingPermission.toolCallId).status, 'denied');
          assert.equal(store.get('runs', run.id).status, 'running');
          assert.deepEqual(postToolUseNames, ['Read']);
          assert.equal(canUseReturnedCount, 1);
          const driftReceipt = toolResultsSeen.find((r) => r.tool_use_id === 'toolu_gated_write_1');
          assert.ok(driftReceipt, 'Model should receive tool_result after baseline drift denial');
          assert.equal(driftReceipt.is_error, true);
        } else if (outcome === 'timeout') {
          await waitFor(
            () => store.get('permissions', pendingPermission.id).status === 'expired',
            'permission expiration',
          );
          await waitFor(() => results.length > 0, 'result after timeout');
          assert.equal(await pathExists(targetFile), false);
          assert.equal(store.get('tools', pendingPermission.toolCallId).status, 'denied');
          assert.ok(store.get('tools', pendingPermission.toolCallId).endedAt);
          assert.equal(store.get('runs', run.id).status, 'running');
          assert.deepEqual(postToolUseNames, []);
          assert.equal(canUseReturnedCount, 1);
          const expiredReceipt = toolResultsSeen.find(
            (r) => r.tool_use_id === 'toolu_gated_write_1',
          );
          assert.ok(expiredReceipt, 'Model should receive tool_result after timeout');
          assert.equal(expiredReceipt.is_error, true);
        } else if (outcome === 'cancel' || outcome === 'parallel-cancel') {
          const canceledIds = pendingPermissions.map((p) => p.id);
          const canceledToolIds = pendingPermissions.map((p) => p.toolCallId);
          permissions.cancelRun(run.id);
          abortController.abort();
          await waitFor(() => canUseReturnedCount >= canceledIds.length, 'canUseTool return');
          await consuming;
          assert.equal(await pathExists(targetFile), false);
          assert.equal(await pathExists(bashMarker), false);
          for (const id of canceledIds) {
            assert.equal(store.get('permissions', id).status, 'canceled');
          }
          for (const toolId of canceledToolIds) {
            assert.equal(store.get('tools', toolId).status, 'canceled');
            assert.ok(store.get('tools', toolId).endedAt);
          }
          assert.deepEqual(postToolUseNames, []);
        } else if (outcome === 'subagent-abort') {
          await waitFor(() => startedTasks.length === 1, 'subagent task_started');
          const taskId = startedTasks[0]!.task_id;
          assert.equal(pendingPermission.subagentId, taskId);
          await connection.stopTask(taskId);
          await waitFor(() => canUseReturnedCount === 1, 'subagent canUseTool exit after stopTask');
          await waitFor(() => results.length > 0, 'parent run completion after stopTask');
          assert.equal(await pathExists(subagentMarker), false);
          assert.equal(
            canUseSignalAborted,
            true,
            'SDK stopTask(taskId) must abort options.signal in subagent canUseTool',
          );
          assert.equal(store.get('permissions', pendingPermission.id).status, 'canceled');
          assert.equal(store.get('tools', pendingPermission.toolCallId).status, 'canceled');
          assert.ok(store.get('tools', pendingPermission.toolCallId).endedAt);
          assert.equal(
            postToolUseNames.includes('Bash'),
            false,
            'Aborted subagent Bash must not fire PostToolUse',
          );
          if (taskNotifications.length > 0) {
            assert.equal(taskNotifications[0]!.task_id, taskId);
          }
        }

        assert.equal(
          store.repos.permissions.hasPendingByRun(run.id),
          false,
          `No pending permissions should remain after ${outcome}`,
        );
        assert.deepEqual(requestFailures, []);
        context.diagnostic(
          `[${outcome}] ok; canUseSignalAborted=${canUseSignalAborted} postToolUse=[${postToolUseNames.join(',')}] postToolFailure=[${postToolFailureNames.join(',')}] taskNotifications=${taskNotifications.length} results=${results.length}`,
        );
      } finally {
        closing = true;
        clearTimeout(timeout);
        abortController.abort();
        sdk?.close();
        await consuming;
        gateway.closeAllConnections();
        if (gateway.listening) await new Promise<void>((resolve) => gateway.close(() => resolve()));
        store.close();
        if (spawnedBashPid !== undefined) {
          assert.equal(
            isProcessAlive(spawnedBashPid),
            false,
            `Approved Bash shell pid ${spawnedBashPid} must not survive after completion and close`,
          );
        }
        await rm(root, { recursive: true, force: true });
      }
    }

    await runSuspensionCase('allow');
    await runSuspensionCase('allow-bash');
    await runSuspensionCase('deny');
    await runSuspensionCase('baseline-drift');
    await runSuspensionCase('timeout');
    await runSuspensionCase('cancel');
    await runSuspensionCase('parallel-cancel');
    await runSuspensionCase('subagent-abort');
  },
);

test(
  'Probe 3: built-in RTK plugin does not rewrite or allow commands before approval under approval tier (and exposes read-only Bash {} vs ask nuance)',
  { skip: process.platform !== 'linux', timeout: 60_000 },
  async (context) => {
    context.diagnostic(
      'SDK 0.3.332; real production RTK plugin; verifies PreToolUse ask vs {} on read-only Bash (git status) and mutating Bash',
    );

    const inertLauncher = `#!/bin/sh
printf '%s\\n' "$*" >> "$RTK_PROBE_MARKER"
exec /usr/bin/git status --short
`;

    async function runRtkApprovalCase(options: {
      command: string;
      preDecision: 'empty' | 'ask';
      mountPlugin: boolean;
      publishPlan: boolean;
      approve: boolean;
      expectCanUseTool: boolean;
    }) {
      const root = await mkdtemp(join(tmpdir(), 'atelier-phase0-rtk-'));
      const repo = join(root, 'repo');
      const marker = join(root, 'wrapper-calls');
      const launcherDir = join(root, 'launcher');
      const launcher = join(launcherDir, 'rtk');
      const wrappedCommand = `'${launcher}' ${options.command}`;

      await mkdir(repo);
      await mkdir(launcherDir);
      await writeFile(launcher, inertLauncher, { mode: 0o700 });
      await execute('/usr/bin/git', ['init', '--quiet'], {
        cwd: repo,
        env: { PATH: '/usr/bin:/bin', HOME: root, GIT_CONFIG_NOSYSTEM: '1' },
      });
      await writeFile(join(repo, 'sample.txt'), 'rtk approval probe\n', 'utf8');

      const plugin = options.mountPlugin ? await mountBuiltinRtkPlugin(root) : undefined;
      const canUseCommands: unknown[] = [];
      const afterInputs: PostToolUseHookInput[] = [];
      const failures: PostToolUseFailureHookInput[] = [];
      const toolResults: ToolResultBlock[] = [];
      let issued = 0;

      const gateway = createServer(async (req, res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const parsed = requestSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        if (issued === 0) {
          issued += 1;
          sendModelReply(res, MODEL, [
            {
              id: 'toolu_rtk_approval_1',
              name: 'Bash',
              input: { command: options.command, description: 'Check repository command' },
            },
          ]);
        } else {
          toolResults.push(...extractToolResults(parsed.messages));
          sendModelReply(res, MODEL, 'RTK_PROBE_DONE');
        }
      });

      gateway.listen(0, '127.0.0.1');
      await once(gateway, 'listening');
      const address = gateway.address();
      assert.ok(address && typeof address === 'object');

      const abortController = new AbortController();
      const timeout = setTimeout(() => abortController.abort(), 30_000);
      const sdk = query({
        prompt: createStreamingPrompt('Check repository status.', abortController.signal)(),
        options: {
          cwd: repo,
          model: MODEL,
          settingSources: [],
          permissionMode: 'default',
          tools: ['Bash'],
          allowedTools: [],
          persistSession: false,
          strictMcpConfig: true,
          abortController,
          plugins: plugin ? [{ type: 'local', path: plugin }] : [],
          env: makeProbeEnv(root, address.port, {
            PATH: '/usr/bin:/bin',
            GIT_CONFIG_NOSYSTEM: '1',
            RTK_PROBE_MARKER: marker,
          }),
          canUseTool: async (_toolName, input) => {
            canUseCommands.push(input.command);
            return options.approve
              ? { behavior: 'allow', updatedInput: input }
              : { behavior: 'deny', message: 'Denied by approval tier' };
          },
          hooks: {
            PreToolUse: [
              {
                onFailure: 'block',
                hooks: [
                  async (event) => {
                    if (event.hook_event_name !== 'PreToolUse') return {};
                    if (plugin && options.publishPlan && event.tool_use_id) {
                      await publishBuiltinRtkPlan(plugin, event.tool_use_id, {
                        hook: 'builtin-rtk',
                        originalCommand: options.command,
                        executedCommand: wrappedCommand,
                      });
                    }
                    if (options.preDecision === 'ask') {
                      return {
                        hookSpecificOutput: {
                          hookEventName: 'PreToolUse',
                          permissionDecision: 'ask',
                          permissionDecisionReason: 'Require workbench approval for Bash',
                        },
                      };
                    }
                    return {};
                  },
                ],
              },
            ],
            PostToolUse: [
              {
                hooks: [
                  async (event) => {
                    if (event.hook_event_name === 'PostToolUse') afterInputs.push(event);
                    return {};
                  },
                ],
              },
            ],
            PostToolUseFailure: [
              {
                hooks: [
                  async (event) => {
                    if (event.hook_event_name === 'PostToolUseFailure') failures.push(event);
                    return {};
                  },
                ],
              },
            ],
          },
        },
      });

      try {
        for await (const message of sdk) {
          if (message.type === 'result') break;
        }
        const wrapperCalls = (await readFile(marker, 'utf8').catch(() => ''))
          .split('\n')
          .filter(Boolean);

        // Wrapper must NEVER launch when PreToolUse does not return allow.
        assert.deepEqual(wrapperCalls, []);
        assert.deepEqual(failures, []);

        if (options.expectCanUseTool) {
          assert.deepEqual(canUseCommands, [options.command]);
          if (options.approve) {
            assert.equal(afterInputs.length, 1);
            assert.equal(
              (afterInputs[0]!.tool_input as Record<string, unknown>).command,
              options.command,
            );
            assert.notEqual(toolResults[0]?.is_error, true);
          } else {
            assert.equal(afterInputs.length, 0);
            assert.equal(toolResults[0]?.is_error, true);
          }
        } else {
          // Key SDK 0.3.332 finding: read-only Bash (git status) auto-allows under permissionMode:'default'
          // when PreToolUse returns {}, bypassing canUseTool — so approval tier MUST return permissionDecision:'ask'.
          assert.deepEqual(canUseCommands, []);
          assert.equal(afterInputs.length, 1);
          assert.equal(
            (afterInputs[0]!.tool_input as Record<string, unknown>).command,
            options.command,
          );
        }
      } finally {
        clearTimeout(timeout);
        abortController.abort();
        sdk.close();
        gateway.closeAllConnections();
        if (gateway.listening) await new Promise<void>((resolve) => gateway.close(() => resolve()));
        await rm(root, { recursive: true, force: true });
      }
    }

    // 1. Document SDK 0.3.332 pitfall: PreToolUse returning {} lets SDK's read-only Bash classifier
    //    auto-allow `git status` without hitting canUseTool (still no RTK rewrite).
    await runRtkApprovalCase({
      command: 'git status',
      preDecision: 'empty',
      mountPlugin: true,
      publishPlan: true,
      approve: false,
      expectCanUseTool: false,
    });

    // 2. PreToolUse returning permissionDecision:'ask' forces EVERY Bash command (including read-only git status & env)
    //    through canUseTool with the original command, even if RTK plugin+plan are present.
    await runRtkApprovalCase({
      command: 'git status',
      preDecision: 'ask',
      mountPlugin: true,
      publishPlan: true,
      approve: false,
      expectCanUseTool: true,
    });
    await runRtkApprovalCase({
      command: 'git status',
      preDecision: 'ask',
      mountPlugin: true,
      publishPlan: true,
      approve: true,
      expectCanUseTool: true,
    });
    await runRtkApprovalCase({
      command: 'env',
      preDecision: 'ask',
      mountPlugin: true,
      publishPlan: true,
      approve: false,
      expectCanUseTool: true,
    });

    // 3. Target production approval tier: permissionDecision:'ask' + plugins:[] (RTK unmounted).
    await runRtkApprovalCase({
      command: 'git status',
      preDecision: 'ask',
      mountPlugin: false,
      publishPlan: false,
      approve: false,
      expectCanUseTool: true,
    });
    await runRtkApprovalCase({
      command: 'git status',
      preDecision: 'ask',
      mountPlugin: false,
      publishPlan: false,
      approve: true,
      expectCanUseTool: true,
    });
  },
);

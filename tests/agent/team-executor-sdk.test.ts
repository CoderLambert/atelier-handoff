/**
 * @file 验证具名子任务通过实际 SDK 与回环网关执行和恢复。
 * @implementation 固定 SSE 脚本驱动授权文件读取、输入追加、精确续线和审批写入，核对 SQLite 中的关联记录。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { ClaudeAgentSdkAdapter } from '#server/modules/runs/sdk/runtime-adapter.js';
import { createTeamExecutor } from '#server/modules/runs/team/executor.js';
import { TeamScheduler } from '#server/modules/runs/team/scheduler.js';
import type { TeamExecution, TeamTask } from '#server/modules/runs/team/scheduler-types.js';
import { ProjectWrites } from '#server/modules/runs/tools/invocation-gate.js';
import { Store } from '#server/store.js';
import { AppError, emptyDraft, now } from '#shared/types.js';
import { sendModelReply } from '../fixtures/subagent-gateway.js';

const baseModel = 'fixture-main';
const childModel = 'fixture-child';
const marker = `READ_${randomUUID()}`;
const bodySchema = z.object({
  model: z.string(),
  messages: z.array(z.unknown()),
  tools: z.array(z.object({ name: z.string() })).optional(),
});

test(
  'SDK child dispatch, live input, exact resume, scoped write and timeout',
  { timeout: 40000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-team-executor-'));
    const projectPath = join(dir, 'project');
    const store = new Store(join(dir, 'data'));
    await mkdir(projectPath);
    await writeFile(join(projectPath, 'README.md'), marker);
    await writeFile(join(projectPath, '.env'), 'PRIVATE_ENV_VALUE');
    const errors: unknown[] = [];
    let successfulRetryRequests = 0;
    let appendInput: () => void = () => {};
    let revoked = false;
    let revokeBlocked = false;
    let noteTimeoutRequest: () => void = () => {};
    const timeoutReceived = new Promise<void>((resolve) => {
      noteTimeoutRequest = resolve;
    });
    const gateway = createServer(async (request, response) => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const { model, messages, tools } = bodySchema.parse(
          JSON.parse(Buffer.concat(chunks).toString()),
        );
        assert.equal(model, childModel);
        const history = JSON.stringify(messages);
        if (history.includes('RETRY_STARTUP_TASK')) {
          successfulRetryRequests += 1;
          sendModelReply(response, model, 'Ready after retry');
          return;
        }
        if (history.includes('NO_LIMIT_TASK')) {
          sendModelReply(response, model, 'Allowed to finish', undefined, 100);
          return;
        }
        if (history.includes('TIMEOUT_TASK')) {
          noteTimeoutRequest();
          return;
        }
        if (history.includes('CANCEL_WRITE')) {
          if (history.includes('toolu_cancel_write')) {
            assert.match(history, /was interrupted before a result/);
            sendModelReply(response, model, [
              {
                name: 'mcp__atelier_child__write_file',
                id: 'toolu_late_write',
                input: { path: 'canceled.md', content: 'late write must remain blocked' },
              },
            ]);
            return;
          }
          sendModelReply(response, model, [
            {
              name: 'mcp__atelier_child__write_file',
              id: 'toolu_cancel_write',
              input: { path: 'canceled.md', content: 'must remain absent' },
            },
          ]);
          return;
        }
        if (history.includes('REVOKE_TASK')) {
          assert.deepEqual(
            tools?.map(({ name }) => name),
            ['mcp__atelier_child__read_file'],
          );
          if (history.includes('toolu_after_revoke')) {
            assert.doesNotMatch(history, new RegExp(marker));
            assert.match(history, /ROLE_REVOKED/);
            revokeBlocked = true;
            sendModelReply(response, model, 'Revocation blocked read');
          } else {
            revoked = true;
            sendModelReply(response, model, [
              {
                name: 'mcp__atelier_child__read_file',
                id: 'toolu_after_revoke',
                input: { path: 'README.md' },
              },
            ]);
          }
          return;
        }
        if (history.includes('WRITE_TASK')) {
          assert.deepEqual(tools?.map(({ name }) => name).sort(), [
            'mcp__atelier_child__read_file',
            'mcp__atelier_child__write_file',
          ]);
          if (!history.includes('toolu_rewrite'))
            sendModelReply(response, model, [
              {
                name: 'mcp__atelier_child__write_file',
                id: 'toolu_outside',
                input: { path: 'undeclared.md', content: 'bad' },
              },
              {
                name: 'mcp__atelier_child__write_file',
                id: 'toolu_write_to_config',
                input: { path: '.claude/agents/hidden.md', content: 'bad' },
              },
              {
                name: 'mcp__atelier_child__read_file',
                id: 'toolu_private_read',
                input: { path: '.env' },
              },
              {
                name: 'mcp__atelier_child__write_file',
                id: 'toolu_rewrite',
                input: { path: 'output.md', content: 'verified write' },
              },
            ]);
          else {
            assert.match(history, /已写入 output.md/);
            assert.match(history, /不在子任务声明的写入范围/);
            assert.match(history, /不能写入工作台或 Agent 配置/);
            assert.doesNotMatch(history, /PRIVATE_ENV_VALUE/);
            sendModelReply(response, model, 'WRITE_RESULT');
          }
          return;
        }

        assert.deepEqual(
          tools?.map(({ name }) => name),
          ['mcp__atelier_child__read_file'],
        );
        assert.match(history, /INITIAL_TASK/);
        if (history.includes('RESUME_TASK')) {
          assert.match(history, new RegExp(marker));
          assert.match(history, /APPEND_TASK/);
          assert.match(history, /APPEND_RESULT/);
          sendModelReply(response, model, 'RESUME_RESULT');
        } else if (history.includes('APPEND_TASK')) {
          sendModelReply(response, model, 'APPEND_RESULT');
        } else if (history.includes('toolu_read')) {
          assert.match(history, new RegExp(marker));
          appendInput();
          sendModelReply(response, model, 'INITIAL_RESULT', undefined, 100);
        } else {
          sendModelReply(response, model, [
            {
              name: 'mcp__atelier_child__read_file',
              id: 'toolu_read',
              input: { path: 'README.md' },
            },
          ]);
        }
      } catch (error) {
        errors.push(error);
        response.writeHead(400).end();
      }
    });
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      gateway.closeAllConnections();
      await new Promise<void>((resolve) => gateway.close(() => resolve()));
      store.close();
      await rm(dir, { recursive: true, force: true });
    });
    const address = gateway.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const project = store.put('projects', {
      id: randomUUID(),
      name: 'Fixture',
      path: projectPath,
      branch: '',
      available: true,
      createdAt: now(),
    });
    const session = store.put('sessions', {
      id: randomUUID(),
      projectId: project.id,
      title: 'Fixture',
      status: 'active',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: now(),
      updatedAt: now(),
    });
    const run = store.put('runs', {
      id: randomUUID(),
      projectId: project.id,
      sessionId: session.id,
      prompt: 'Parent',
      mode: 'edit',
      approvalMode: 'auto_edits',
      executor: 'project-v1',
      status: 'running',
      createdAt: now(),
      startedAt: now(),
      endedAt: null,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: {
        gateway: origin,
        model: baseModel,
        limitExecution: true,
        maxTurns: 10,
        timeoutMs: 12000,
      },
    });
    const executorOptions: Parameters<typeof createTeamExecutor>[0] = {
      run,
      workingDirectory: projectPath,
      store,
      runtimeAdapter: new ClaudeAgentSdkAdapter(),
      env: {
        HOME: dir,
        PATH: process.env.PATH,
        ANTHROPIC_BASE_URL: origin,
        ANTHROPIC_AUTH_TOKEN: 'fixture-only',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS: '1',
      },
      permissions: new PermissionService(store),
      writes: new ProjectWrites(),
      verifyCurrent() {},
      allowedTools: () => ['Read', 'Write'],
      async loadRole() {
        return {
          identity: {
            displayName: 'Fixture reader',
            roleSource: 'project_file',
            roleVersion: 'version-1',
          },
          definition: {
            description: 'Fixture reader',
            prompt: 'Read the requested file.',
            tools: ['Read'],
          },
          verify() {
            if (revoked) throw new AppError('ROLE_REVOKED', 'ROLE_REVOKED', 403);
          },
        };
      },
      async modelCatalog() {
        return {
          config: run.config,
          catalog: {
            routesAvailable: true,
            defaultModel: baseModel,
            models: [{ id: childModel }],
            discovery: {
              routes: { status: 'ready', modelCount: 1 },
              codex: { status: 'skipped', modelCount: 0 },
            },
          },
        };
      },
      cleanError: (error) => String(error),
    };
    const execute = createTeamExecutor(executorOptions);

    const makeTask = (edits: Partial<TeamTask> = {}): TeamTask => ({
      id: randomUUID(),
      turn: 1,
      attempt: 1,
      status: 'running',
      createdAt: now(),
      messages: [],
      name: 'Check read',
      prompt: 'INITIAL_TASK',
      readOnly: true,
      model: childModel,
      ...edits,
    });
    const acknowledged: string[] = [];
    const threads: string[] = [];
    const actual = (task: TeamTask, request: Partial<TeamExecution> = {}): TeamExecution => ({
      task,
      prompt: task.prompt,
      signal: AbortSignal.timeout(12000),
      onThread: (thread) => threads.push(thread),
      receive: async () => undefined,
      acknowledge: (id) => acknowledged.push(id),
      ...request,
    });
    const initial = makeTask();
    let noteInput: (message: { id: string; text: string }) => void = () => {};
    const next = new Promise<{ id: string; text: string }>((resolve) => {
      noteInput = resolve;
    });
    const append = { id: randomUUID(), text: 'APPEND_TASK' };
    appendInput = () => noteInput(append);
    let handedOff = false;
    const first = await execute(
      actual(initial, {
        receive: async () => {
          if (handedOff) return;
          handedOff = true;
          return next;
        },
      }),
    );
    assert.equal(first.status, 'completed', JSON.stringify({ first, errors }));
    assert.equal(first.result, 'APPEND_RESULT');
    assert.deepEqual(acknowledged, [append.id]);
    assert.equal(threads.length, 1);
    assert.ok(first.nativeThreadId);
    const resumeInput = randomUUID();
    const second = await execute(
      actual(
        { ...initial, turn: 2, attempt: 2, nativeThreadId: first.nativeThreadId },
        { prompt: 'RESUME_TASK', inputMessageId: resumeInput },
      ),
    );
    assert.equal(second.status, 'completed', JSON.stringify({ second, errors }));
    assert.equal(second.result, 'RESUME_RESULT');
    assert.deepEqual(acknowledged, [append.id, resumeInput]);
    assert.deepEqual(threads, [first.nativeThreadId, first.nativeThreadId]);
    const missing = await execute(
      actual(
        { ...initial, id: randomUUID(), nativeThreadId: first.nativeThreadId },
        { prompt: 'RESUME_TASK' },
      ),
    );
    assert.equal(missing.status, 'failed', 'a different task cannot resume the same SDK UUID');

    const write = await execute(
      actual(
        makeTask({
          prompt: 'WRITE_TASK',
          readOnly: false,
          writes: ['output.md', '.claude/agents/hidden.md'],
        }),
      ),
    );
    assert.equal(write.status, 'completed', JSON.stringify({ write, errors }));
    assert.equal(await readFile(join(projectPath, 'output.md'), 'utf8'), 'verified write');
    await assert.rejects(readFile(join(projectPath, 'undeclared.md'), 'utf8'));
    await assert.rejects(readFile(join(projectPath, '.claude/agents/hidden.md'), 'utf8'));
    const snapshot = store.sessionSnapshots.read(session.id);
    assert.equal(snapshot.subagents.length, 3);
    assert.ok(snapshot.subagents.every((child) => child.status === 'completed'));
    assert.deepEqual(errors, []);
    const revoke = await execute(
      actual(
        makeTask({
          prompt: 'REVOKE_TASK',
          role: {
            id: 'role-1',
            slug: 'fixture-reader',
            version: 'version-1',
            source: 'project_file',
          },
        }),
      ),
    );
    assert.equal(revoke.status, 'completed', JSON.stringify({ revoke, errors }));
    assert.ok(revokeBlocked);
    assert.ok(
      !store.sessionSnapshots
        .read(session.id)
        .tools.some((tool) => tool.id.includes('toolu_after_revoke')),
    );

    const cancel = new AbortController();
    const pending = execute(
      actual(makeTask({ prompt: 'TIMEOUT_TASK' }), { signal: cancel.signal }),
    );
    await timeoutReceived;
    cancel.abort(new Error('deadline elapsed'));
    assert.equal((await pending).status, 'interrupted');
    assert.ok(
      store.sessionSnapshots.read(session.id).subagents.some((child) => child.status === 'stopped'),
    );
    const limited = createTeamExecutor({
      ...executorOptions,
      run: { ...run, config: { ...run.config, timeoutMs: 1300 } },
    });
    const timeout = await limited(actual(makeTask({ prompt: 'TIMEOUT_TASK' })));
    assert.equal(timeout.status, 'failed');
    assert.match(timeout.error ?? '', /子任务超过运行时限/);
    const unlimited = createTeamExecutor({
      ...executorOptions,
      run: { ...run, config: { ...run.config, limitExecution: false, timeoutMs: 20 } },
    });
    const notTimedOut = await unlimited(actual(makeTask({ prompt: 'NO_LIMIT_TASK' })));
    assert.equal(notTimedOut.status, 'completed');
    assert.equal(notTimedOut.result, 'Allowed to finish');

    store.update('runs', run.id, { approvalMode: undefined });
    const cancelApproval = new AbortController();
    const onPermission = () => cancelApproval.abort(new Error('fixture stopped during approval'));
    store.events.on('event', (event) => {
      if (event.type === 'permission.requested') onPermission();
    });
    const abortedWrite = await execute(
      actual(
        makeTask({
          prompt: 'CANCEL_WRITE',
          readOnly: false,
          writes: ['canceled.md'],
        }),
        { signal: cancelApproval.signal },
      ),
    );
    assert.equal(abortedWrite.status, 'interrupted');
    const final = store.sessionSnapshots.read(session.id);
    const stoppedCall = final.tools.find((tool) => tool.id.includes('toolu_cancel_write'));
    assert.equal(stoppedCall?.status, 'canceled');
    assert.ok(!final.tools.some((tool) => tool.id.includes('toolu_late_write')));
    assert.equal(
      final.permissions.find((permission) => permission.id === stoppedCall.permissionId)?.status,
      'canceled',
    );
    await assert.rejects(readFile(join(projectPath, 'canceled.md'), 'utf8'));
    assert.deepEqual(errors, []);

    const startError = Object.assign(new Error('Fixture spawn resource exhaustion'), {
      code: 'EAGAIN',
      syscall: 'spawn',
    });
    let starts = 0;
    const retry = new TeamScheduler({
      run: createTeamExecutor({
        ...executorOptions,
        runtimeAdapter: {
          start(params) {
            starts += 1;
            if (starts === 1) throw startError;
            return executorOptions.runtimeAdapter.start(params);
          },
        },
      }),
    });
    try {
      retry.spawn({
        id: 'retry-read',
        name: 'Retry read',
        readOnly: true,
        prompt: 'RETRY_STARTUP_TASK',
        model: childModel,
      });
      const restored = (await retry.wait(['retry-read']))[0];
      assert.equal(restored?.status, 'completed', JSON.stringify(restored));
      assert.equal(restored.attempt, 2);
      assert.equal(restored.result, 'Ready after retry');
      assert.equal(starts, 2);
      assert.equal(successfulRetryRequests, 1);
    } finally {
      await retry.close();
    }

    const nonRetrying = createTeamExecutor({
      ...executorOptions,
      runtimeAdapter: {
        start() {
          throw startError;
        },
      },
    });
    const writerRejected = await nonRetrying(
      actual(
        makeTask({
          readOnly: false,
          writes: ['never-written.md'],
        }),
      ),
    );
    assert.equal(writerRejected.status, 'failed');
    assert.equal(writerRejected.retryable, undefined);

    const continuedRejected = await nonRetrying(
      actual(
        { ...initial, turn: 2, attempt: 2, nativeThreadId: first.nativeThreadId },
        { prompt: 'RESUME_TASK', inputMessageId: randomUUID() },
      ),
    );
    assert.equal(continuedRejected.status, 'failed');
    assert.equal(continuedRejected.retryable, undefined);

    for (const temporaryOutsideSpawn of [
      Object.assign(new Error('Fixture permission error'), { code: 'EACCES', syscall: 'spawn' }),
      Object.assign(new Error('Fixture source is unknown'), { code: 'EAGAIN' }),
    ]) {
      const rejected = await createTeamExecutor({
        ...executorOptions,
        runtimeAdapter: {
          start() {
            throw temporaryOutsideSpawn;
          },
        },
      })(actual(makeTask()));
      assert.equal(rejected.status, 'failed');
      assert.equal(rejected.retryable, undefined);
    }

    const canceledStart = new AbortController();
    const canceledStartup = await createTeamExecutor({
      ...executorOptions,
      runtimeAdapter: {
        start() {
          canceledStart.abort();
          throw startError;
        },
      },
    })(actual(makeTask(), { signal: canceledStart.signal }));
    assert.equal(canceledStartup.status, 'interrupted');
    assert.equal(canceledStartup.retryable, undefined);

    const overlap = await createTeamExecutor({ ...executorOptions, workingDirectory: dir })(
      actual(makeTask()),
    );
    assert.equal(overlap.status, 'failed');
    assert.match(overlap.error ?? '', /私有数据目录重叠/);

    const threadRoot = join(store.directory, 'sdk', session.id, 'team-threads');
    const redirected = join(dir, 'redirected-threads');
    await rename(threadRoot, redirected);
    await symlink(redirected, threadRoot, 'junction');
    const existingScopes = await readdir(redirected, { recursive: true });
    const displacedResume = await execute(
      actual(
        { ...initial, turn: 2, attempt: 2, nativeThreadId: first.nativeThreadId },
        { prompt: 'RESUME_TASK', inputMessageId: randomUUID() },
      ),
    );
    assert.equal(displacedResume.status, 'failed');
    assert.match(displacedResume.error ?? '', /私有会话目录无法访问/);
    const displacedSpawn = await execute(actual(makeTask()));
    assert.equal(displacedSpawn.status, 'failed');
    assert.match(displacedSpawn.error ?? '', /私有会话目录无法访问/);
    assert.deepEqual(await readdir(redirected, { recursive: true }), existingScopes);
    assert.deepEqual(errors, []);
  },
);

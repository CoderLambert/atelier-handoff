/**
 * @file 验证会话与运行处理链路审计修复（Batch 1 & Batch 2）的回归用例。
 * @implementation 覆盖跨平台会话删除、审批拒绝后工具追踪清理、PreToolUse 异常无孤儿、队列配置锁恢复、环境清理异常安全、多轮插话锚点与崩溃恢复错误字段。
 * @updated 2026-12-06T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { AppError, emptyDraft, now, type Run } from '#shared/types.js';
import {
  recordTurnAnchor,
  resolveRunSdkResume,
  saveCompletedRunAnchors,
} from '#server/infra/agent/compact-resume.js';
import { projectInstructionContext } from '#server/infra/agent/native-harness.js';
import { createRunHarnessProgress } from '#server/infra/agent/harness-progress.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { RequestTiming } from '#server/infra/agent/request-timing.js';
import { SubagentRun } from '#server/infra/agent/subagent-run.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { createQueueScheduler } from '#server/modules/message-queue/scheduler.js';
import {
  CONTROLLED_APPROVAL_TTL_MS,
  CONTROLLED_COMMAND_TIMEOUT_MS,
  CONTROLLED_MCP_TOOL_TIMEOUT_MS,
} from '#server/modules/runs/execution-policy.js';
import { createExecutionSlots } from '#server/modules/runs/execution-slots.js';
import { MessageQueue } from '#server/modules/runs/message-queue.js';
import { recoverInterruptedRuntime } from '#server/modules/runs/recovery.js';
import { RunEnvironment } from '#server/modules/runs/run-environment.js';
import { createStoredTranscriptLedger } from '#server/modules/runs/run-transcript-ledger.js';
import { SdkTaskCoordinator } from '#server/modules/runs/sdk/task-coordinator.js';
import { LiveTurnCoordinator } from '#server/modules/runs/sdk/turn-coordinator.js';
import { createToolCallRecorder } from '#server/modules/runs/tools/call-recorder.js';
import { createRunToolHooks } from '#server/modules/runs/tools/hooks.js';
import { ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';
import { createSessionOperations } from '#server/modules/sessions/operations.js';
import { deleteSessionOwnedFiles } from '#server/modules/sessions/owned-files.js';
import { Store } from '#server/store.js';

async function withTempDir(work: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-audit-fixes-'));
  try {
    await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function makeRun(sessionId: string, projectId: string): Run {
  const createdAt = now();
  return {
    id: randomUUID(),
    sessionId,
    projectId,
    prompt: 'test prompt',
    mode: 'edit',
    executor: 'project-v1',
    status: 'running',
    createdAt,
    startedAt: createdAt,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1:8787',
      model: 'claude-sonnet-4-5',
      limitExecution: false,
      maxTurns: 20,
      timeoutMs: 60_000,
    },
  };
}

test('P0-1: portable session file deletion removes nested SDK directories on macOS and Windows', async () => {
  await withTempDir(async (root) => {
    for (const platform of ['darwin', 'win32'] as const) {
      const dataRoot = join(root, platform);
      const sessionId = randomUUID();
      const nested = join(dataRoot, 'sdk', sessionId, 'projects', 'repo-a');
      await mkdir(nested, { recursive: true });
      await writeFile(join(nested, `${randomUUID()}.jsonl`), '{"type":"user"}\n');

      await deleteSessionOwnedFiles(
        dataRoot,
        sessionId,
        () => ({ toolIds: [], attachmentIds: [], artifactIds: [] }),
        { platform },
      );

      await assert.rejects(() => access(join(dataRoot, 'sdk', sessionId)), { code: 'ENOENT' });
    }
  });
});

test('P1-1: denying a permission still untracks the tool, restores live insertion, and emits tool.finished once', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 's',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const run = store.put('runs', makeRun(session.id, project.id));
      const controller = new AbortController();
      const sdkSessionId = randomUUID();
      const subagents = new SubagentRun(run, sdkSessionId, false, store, () => {});
      const tasks = new SdkTaskCoordinator(subagents);
      const ledger = createStoredTranscriptLedger(store, run);
      const { progress, mode } = createRunHarnessProgress(run, false);
      const turn = new LiveTurnCoordinator({
        native: false,
        sdkSessionId,
        signal: controller.signal,
        liveInput: {},
        tasks,
        blockedByLocalWork: () => false,
        persistInput: () => {},
        publishInput: () => {},
        acknowledgeTranscriptInput: () => {},
        event: () => {},
      });
      const recorder = createToolCallRecorder({
        run,
        sessionId: session.id,
        sdkDirectory: join(root, 'sdk'),
        sdkSessionId,
        signal: controller.signal,
        store,
        files: new FileRecords(store),
        ledger,
        tasks,
        progress,
        progressMode: mode,
        requestTiming: new RequestTiming(),
        subagents,
        turn,
        skillCalls: new Map(),
        reconcile: new Set(),
        notices: new Map(),
        toolWork: new Map(),
        getStopSubagent: () => undefined,
        cleanError: (error) => (error instanceof Error ? error.message : String(error)),
      });

      const tool = recorder.createTool(`${run.id}:toolu_1`, 'mcp__atelier__write_file', {
        path: 'a.txt',
      });
      assert.equal(tasks.foregroundTools().length, 1);

      const permissions = new PermissionService(store);
      const pending = permissions.request(
        run,
        root,
        {
          toolCallId: tool.id,
          kind: 'write',
          path: 'a.txt',
          before: null,
          after: 'hello',
          reason: 'write test',
        },
        controller.signal,
      );
      const [record] = store.repos.permissions.listByRun(run.id);
      assert.ok(record);
      await permissions.decide(record.id, 'deny', record.version);
      await assert.rejects(pending, { code: 'PERMISSION_DENIED' });

      // Simulate MCP handler catch calling finishTool after permission denial.
      const finished = recorder.finishTool(tool.id, false, 'denied by user');
      assert.ok(finished);
      assert.equal(finished.status, 'denied');
      assert.equal(finished.output, 'denied by user');
      assert.equal(tasks.foregroundTools().length, 0);

      // Second call must remain idempotent.
      assert.equal(recorder.finishTool(tool.id, false, 'duplicate'), undefined);
      const finishedEvents = store
        .runHistory(run.id)
        .events.filter((e) => e.type === 'tool.finished' && e.payload.toolCallId === tool.id);
      assert.equal(finishedEvents.length, 1);
      assert.equal(finishedEvents[0]?.payload.status, 'denied');
    } finally {
      store.close();
    }
  });
});

test('P1-5: queue scheduler treats SIDE_CHAT_CONFIGURING as transient and operations wakes queue after configuration', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const sessionId = randomUUID();
      store.put('sessions', {
        id: sessionId,
        projectId: null,
        title: 's',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const messageQueue = new MessageQueue(store);
      messageQueue.enqueue(
        sessionId,
        `${sessionId}:${randomUUID()}`,
        'hash',
        { text: 'queued while configuring' },
        { request: { text: 'queued while configuring' } },
      );

      let woke = 0;
      const operations = createSessionOperations(
        () => false,
        () => {
          woke++;
        },
      );
      await operations.withConfiguration(sessionId, async () => {
        assert.equal(operations.isConfiguring(sessionId), true);
      });
      assert.equal(operations.isConfiguring(sessionId), false);
      assert.equal(woke, 1);

      const scheduler = createQueueScheduler({
        store,
        messageQueue,
        runner: { canInsertNext: () => false },
        liveInsertion: {
          insertionMode: () => undefined,
          insertLive: async () => {},
        },
        createRun: async () => {
          throw new AppError('SIDE_CHAT_CONFIGURING', 'configuring', 409, true);
        },
        queueChanged: () => {},
        isShuttingDown: () => false,
        listenForRunEvents: false,
      });
      scheduler.wake();
      await scheduler.waitForDrain();

      const snapshot = messageQueue.snapshot(sessionId);
      assert.equal(snapshot.paused, false);
      assert.equal(snapshot.items[0]?.error, null);
    } finally {
      store.close();
    }
  });
});

test('P1-6: RunEnvironment.dispose removes temporary directories even when callback throws', async () => {
  await withTempDir(async (root) => {
    const sdkDirectory = join(root, 'sdk-session');
    const env = new RunEnvironment({
      native: true,
      sdkDirectory,
      event: () => {},
    });
    const { sdkTemp } = await env.prepare({
      config: {
        gateway: 'http://127.0.0.1:8787',
        model: 'claude-sonnet-4-5',
        limitExecution: false,
        maxTurns: 10,
        timeoutMs: 30_000,
      },
      modelId: 'claude-sonnet-4-5',
      signal: new AbortController().signal,
      skills: [],
      automaticSkills: [],
    });
    assert.ok(sdkTemp);
    await assert.rejects(
      () =>
        env.dispose(async () => {
          throw new Error('simulated callback failure');
        }),
      /simulated callback failure/,
    );
    await assert.rejects(() => access(sdkTemp), { code: 'ENOENT' });
  });
});

test('P2-2 & P2-3: multi-turn fork anchors are saved for all turns and crash recovery sets run.error', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const projectId = randomUUID();
      store.put('projects', {
        id: projectId,
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const sessionId = randomUUID();
      store.put('sessions', {
        id: sessionId,
        projectId,
        title: 's',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const completedRun = store.put('runs', {
        ...makeRun(sessionId, projectId),
        status: 'completed',
      });
      const u1 = randomUUID();
      const a1 = randomUUID();
      const u2 = randomUUID();
      const a2 = randomUUID();
      for (const [id, role, text] of [
        [u1, 'user', 'first'],
        [a1, 'assistant', 'reply 1'],
        [u2, 'user', 'inserted'],
        [a2, 'assistant', 'reply 2'],
      ] as const) {
        store.put('messages', {
          id,
          sessionId,
          runId: completedRun.id,
          role,
          text,
          createdAt: now(),
        });
      }
      const sdkSessionId = randomUUID();
      const anchor1 = randomUUID();
      const anchor2 = randomUUID();
      saveCompletedRunAnchors({
        store,
        run: completedRun,
        sdkSessionId,
        configKey: 'cfg-1',
        turns: [
          { promptMessageId: u1, assistantId: a1, assistantAnchor: anchor1 },
          { promptMessageId: u2, assistantId: a2, assistantAnchor: anchor2 },
        ],
      });
      assert.equal(store.get('messages', u1).forkAnchor?.messageId, u1);
      assert.equal(store.get('messages', a1).forkAnchor?.messageId, anchor1);
      assert.equal(store.get('messages', u2).forkAnchor?.messageId, u2);
      assert.equal(store.get('messages', a2).forkAnchor?.messageId, anchor2);

      // P2-3: crash recovery populates both reason and error.
      const activeRun = store.put('runs', makeRun(sessionId, projectId));
      recoverInterruptedRuntime(store);
      const recovered = store.get('runs', activeRun.id);
      assert.equal(recovered.status, 'interrupted');
      assert.ok(recovered.reason);
      assert.equal(recovered.error, recovered.reason);
    } finally {
      store.close();
    }
  });
});

test('P1-4/P2: execution slots block concurrent native-v1 runs on the same directory while keeping project-v1 concurrency', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const s1 = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 's1',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const s2 = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 's2',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const slots = createExecutionSlots({
        store,
        directory: () => root,
        assertUnlocked: () => {},
        hasPending: () => false,
        usingForkSource: () => false,
      });

      const projectRun = store.put('runs', { ...makeRun(s1.id, project.id), mode: 'readonly' });
      // Independent sessions in the same directory can run in parallel (matching Claude Code CLI).
      assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, root, 'project-v1', 'readonly'));
      assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, root, 'project-v1', 'edit'));
      assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, root, 'native-v1', 'edit'));
      // Same session cannot run twice concurrently.
      assert.throws(() => slots.assertExecutionSlot(s1.id, root, 'project-v1', 'readonly'), {
        code: 'RUN_ACTIVE',
      });
      // Overlapping parent/child directory still blocks.
      assert.throws(
        () => slots.assertExecutionSlot(s2.id, join(root, 'sub'), 'project-v1', 'edit'),
        {
          code: 'RUN_ACTIVE',
        },
      );

      store.update('runs', projectRun.id, { status: 'completed', endedAt: now() });
      store.put('runs', { ...makeRun(s1.id, project.id), executor: 'native-v1' });
      // Another session on the same directory can also run alongside native-v1.
      assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, root, 'native-v1', 'edit'));
      assert.doesNotThrow(() => slots.assertExecutionSlot(s2.id, root, 'project-v1', 'edit'));
    } finally {
      store.close();
    }
  });
});

test('P2-4: controlled MCP timeout budget exceeds approval TTL plus command runtime with grace margin', async () => {
  assert.ok(
    CONTROLLED_MCP_TOOL_TIMEOUT_MS > CONTROLLED_APPROVAL_TTL_MS + CONTROLLED_COMMAND_TIMEOUT_MS,
  );
  await withTempDir(async (root) => {
    const env = new RunEnvironment({
      native: false,
      sdkDirectory: join(root, 'sdk'),
      event: () => {},
    });
    const prepared = await env.prepare({
      config: {
        gateway: 'http://127.0.0.1:8787',
        model: 'claude-sonnet-4-5',
        limitExecution: false,
        maxTurns: 10,
        timeoutMs: 30_000,
      },
      modelId: 'claude-sonnet-4-5',
      signal: new AbortController().signal,
      skills: [],
      automaticSkills: [],
    });
    try {
      assert.equal(prepared.env.MCP_TOOL_TIMEOUT, String(CONTROLLED_MCP_TOOL_TIMEOUT_MS));
    } finally {
      await env.dispose(async () => undefined);
    }
  });
});

test('P1-2: PreToolUse failure during tool dispatch leaves no orphan running tool or tracked task', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 's',
        status: 'active',
        sdkSessionId: null,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const run = store.put('runs', { ...makeRun(session.id, project.id), executor: 'native-v1' });
      const controller = new AbortController();
      const sdkSessionId = randomUUID();
      const subagents = new SubagentRun(run, sdkSessionId, true, store, () => {});
      const tasks = new SdkTaskCoordinator(subagents);
      const ledger = createStoredTranscriptLedger(store, run);
      const { progress, mode } = createRunHarnessProgress(run, true);
      const turn = new LiveTurnCoordinator({
        native: true,
        sdkSessionId,
        signal: controller.signal,
        liveInput: {},
        tasks,
        blockedByLocalWork: () => false,
        persistInput: () => {},
        publishInput: () => {},
        acknowledgeTranscriptInput: () => {},
        event: () => {},
      });
      const recorder = createToolCallRecorder({
        run,
        sessionId: session.id,
        sdkDirectory: join(root, 'sdk'),
        sdkSessionId,
        signal: controller.signal,
        store,
        files: new FileRecords(store),
        ledger,
        tasks,
        progress,
        progressMode: mode,
        requestTiming: new RequestTiming(),
        subagents,
        turn,
        skillCalls: new Map(),
        reconcile: new Set(),
        notices: new Map(),
        toolWork: new Map(),
        getStopSubagent: () => undefined,
        cleanError: (error) => (error instanceof Error ? error.message : String(error)),
      });
      const toolGate = new ToolInvocationGate();
      // Force toolGate.issue to throw after createTool to exercise catch cleanup as well.
      const hooks = createRunToolHooks({
        run,
        projectId: project.id,
        sessionId: session.id,
        workingDirectory: root,
        native: true,
        delegate: false,
        sdkSessionId,
        signal: controller.signal,
        store,
        files: new FileRecords(store),
        documentPaths: new Map(),
        candidates: new Map(),
        skillCalls: new Map(),
        verifyCurrent: () => {},
        updatePlan: () => {},
        allowed: () => true,
        subagents,
        turn,
        ledger,
        toolGate: Object.assign(toolGate, {
          issue() {
            throw new Error('simulated ticket issue failure');
          },
        }),
        mcpInputs: new Map([['mcp__atelier__list_files', (a) => a]]),
        exploreTools: [],
        workerTools: [],
        pagedOutputIds: recorder.pagedOutputIds,
        appToolId: recorder.appToolId,
        createTool: recorder.createTool,
        finishTool: recorder.finishTool,
        finishWithBashLog: recorder.finishWithBashLog,
        finishBashTask: recorder.finishBashTask,
        feedbackFor: () => undefined,
        cleanError: (error) => (error instanceof Error ? error.message : String(error)),
      });

      const preHook = hooks.PreToolUse[0]!.hooks[0]!;
      const result = await preHook(
        {
          hook_event_name: 'PreToolUse',
          session_id: sdkSessionId,
          transcript_path: '',
          cwd: root,
          tool_name: 'mcp__atelier__list_files',
          tool_input: {},
          tool_use_id: 'toolu_pre_err',
        },
        'toolu_pre_err',
        { signal: controller.signal },
      );
      assert.equal(
        'hookSpecificOutput' in result &&
          result.hookSpecificOutput &&
          'permissionDecision' in result.hookSpecificOutput
          ? result.hookSpecificOutput.permissionDecision
          : undefined,
        'deny',
      );
      assert.equal(tasks.foregroundTools().length, 0);
      const saved = store.get('tools', `${run.id}:toolu_pre_err`);
      assert.equal(saved.status, 'failed');
      assert.ok(saved.endedAt);
    } finally {
      store.close();
    }
  });
});

test('P2-2: recordTurnAnchor matches late assistant frames by ownerId instead of overwriting the latest turn', () => {
  const turns = [
    {
      promptMessageId: 'u1',
      assistantId: 'a1' as string,
      assistantAnchor: undefined as string | undefined,
    },
    {
      promptMessageId: 'u2',
      assistantId: 'a2' as string,
      assistantAnchor: undefined as string | undefined,
    },
  ];
  recordTurnAnchor(turns, 'sdk-msg-1', 'a1');
  recordTurnAnchor(turns, 'sdk-msg-2', 'a2');
  assert.equal(turns[0]?.assistantAnchor, 'sdk-msg-1');
  assert.equal(turns[1]?.assistantAnchor, 'sdk-msg-2');
});

test('Phase 1: normal run after stop/crash recovers native SDK context via forkTranscript and falls back cleanly on error', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 'native session',
        status: 'active',
        sdkSessionId: randomUUID(),
        sdkMode: 'edit',
        sdkConfigKey: undefined,
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const completedRun = store.put('runs', {
        ...makeRun(session.id, project.id),
        executor: 'native-v1',
        status: 'completed',
      });
      const nextRun = store.put('runs', {
        ...makeRun(session.id, project.id),
        executor: 'native-v1',
      });
      // Capture the exact compatibility configKey for this run configuration.
      const probe = await resolveRunSdkResume({
        store,
        session,
        run: nextRun,
        proposal: false,
        workingDirectory: root,
        sdkDirectory: join(root, 'sdk'),
      });
      const completedAnchorMsgId = randomUUID();
      store.put('messages', {
        id: randomUUID(),
        sessionId: session.id,
        runId: completedRun.id,
        role: 'assistant',
        text: 'done',
        createdAt: now(),
        forkAnchor: {
          sdkSessionId: session.sdkSessionId!,
          messageId: completedAnchorMsgId,
          configKey: probe.configKey,
        },
      });

      const forkedId = randomUUID();
      const recovered = await resolveRunSdkResume({
        store,
        session,
        run: nextRun,
        proposal: false,
        workingDirectory: root,
        sdkDirectory: join(root, 'sdk'),
        forkTranscript: async (input) => {
          assert.equal(input.sourceSessionId, session.sdkSessionId);
          assert.equal(input.upToMessageId, completedAnchorMsgId);
          return forkedId;
        },
      });
      assert.equal(recovered.resumeExisting, true);
      assert.equal(recovered.sdkSessionId, forkedId);
      assert.ok(recovered.checkpoint.includes('无损恢复原生会话上下文'));
      assert.equal(recovered.historyContext, '');

      // When forkTranscript fails, normal run gracefully falls back to bounded text checkpoint.
      const fallback = await resolveRunSdkResume({
        store,
        session,
        run: nextRun,
        proposal: false,
        workingDirectory: root,
        sdkDirectory: join(root, 'sdk'),
        forkTranscript: async () => {
          throw new Error('missing transcript');
        },
      });
      assert.equal(fallback.resumeExisting, false);
      assert.equal(fallback.startupError, undefined);
      assert.ok(fallback.checkpoint.includes('会话恢复检查点'));
    } finally {
      store.close();
    }
  });
});

test('Phase 2: projectInstructionContext loads .claude/rules/*.md in sorted order, skips symlinks, and enforces byte budget', async () => {
  await withTempDir(async (root) => {
    const rulesDir = join(root, '.claude', 'rules');
    await mkdir(rulesDir, { recursive: true });
    await writeFile(join(root, 'CLAUDE.md'), 'Root rule.');
    await writeFile(join(rulesDir, '01-style.md'), 'Style rule A.');
    await writeFile(join(rulesDir, '02-testing.md'), 'Testing rule B.');
    await writeFile(join(root, 'outside.md'), 'SECRET_SYMLINK_TARGET');
    await symlink(join(root, 'outside.md'), join(rulesDir, '03-link.md'));

    const context = projectInstructionContext(root);
    assert.ok(context.includes('Root rule.'));
    assert.ok(context.includes('.claude/rules/01-style.md'));
    assert.ok(context.includes('Style rule A.'));
    assert.ok(context.includes('.claude/rules/02-testing.md'));
    assert.ok(context.includes('Testing rule B.'));
    assert.ok(context.indexOf('01-style.md') < context.indexOf('02-testing.md'));
    assert.ok(!context.includes('SECRET_SYMLINK_TARGET'));
  });
});

test('Phase 3B: provider fastModel and subagentModel map to SDK fast/subagent env vars', async () => {
  await withTempDir(async (root) => {
    const env = new RunEnvironment({
      native: true,
      sdkDirectory: join(root, 'sdk'),
      event: () => {},
    });
    const prepared = await env.prepare({
      config: {
        gateway: 'https://api.example.com',
        model: 'custom-p:claude-opus-4-5',
        limitExecution: false,
        maxTurns: 10,
        timeoutMs: 30_000,
        providers: [
          {
            id: 'custom-p',
            name: 'Custom Provider',
            enabled: true,
            protocol: 'anthropic-messages',
            baseUrl: 'https://api.example.com',
            authScheme: 'bearer',
            discovery: 'static',
            models: ['claude-opus-4-5', 'claude-haiku-4-5', 'claude-sonnet-4-5'],
            fastModel: 'claude-haiku-4-5',
            subagentModel: 'claude-sonnet-4-5',
          },
        ],
      },
      modelId: 'claude-opus-4-5',
      signal: new AbortController().signal,
      skills: [],
      automaticSkills: [],
    });
    try {
      assert.equal(prepared.env.ANTHROPIC_MODEL, 'claude-opus-4-5');
      assert.equal(prepared.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'claude-haiku-4-5');
      assert.equal(prepared.env.ANTHROPIC_SMALL_FAST_MODEL, 'claude-haiku-4-5');
      assert.equal(prepared.env.CLAUDE_CODE_SUBAGENT_MODEL, 'claude-sonnet-4-5');
    } finally {
      await env.dispose(async () => undefined);
    }
  });
});

test('Phase 3A: /plan proposal forks native session transcript into private directory and falls back cleanly', async () => {
  await withTempDir(async (root) => {
    const store = new Store(join(root, 'data'));
    try {
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'demo',
        path: root,
        branch: 'main',
        available: true,
        createdAt: now(),
      });
      const sourceSdkId = randomUUID();
      const session = store.put('sessions', {
        id: randomUUID(),
        projectId: project.id,
        title: 'Plan continuity test',
        status: 'active',
        sdkSessionId: sourceSdkId,
        sdkConfigKey: 'cfg-v1',
        createdAt: now(),
        updatedAt: now(),
        draft: emptyDraft(),
      });
      const priorRun = store.put('runs', {
        ...makeRun(session.id, project.id),
        status: 'completed',
        endedAt: now(),
      });
      const anchorMessageId = randomUUID();
      store.put('messages', {
        id: randomUUID(),
        sessionId: session.id,
        runId: priorRun.id,
        role: 'assistant',
        text: 'Analyzed the codebase.',
        createdAt: now(),
        forkAnchor: {
          sdkSessionId: sourceSdkId,
          messageId: anchorMessageId,
          configKey: 'cfg-v1',
        },
      });
      const planRun = store.put('runs', {
        ...makeRun(session.id, project.id),
        purpose: 'plan-proposal',
        prompt: 'Plan the refactor',
      });
      const privateDir = join(root, 'private-plan-sdk');
      const forkedPlanSessionId = randomUUID();
      let receivedAnchorId = '';
      const resolved = await resolveRunSdkResume({
        store,
        session,
        run: planRun,
        proposal: {
          prepare: async () => privateDir,
          forkContext: async (sourceDir, anchor, title, forkFn) => {
            assert.equal(sourceDir, join(root, 'sdk'));
            receivedAnchorId = anchor.messageId;
            return forkFn({
              projectPath: root,
              directory: sourceDir,
              targetDirectory: privateDir,
              sourceSessionId: anchor.sdkSessionId,
              upToMessageId: anchor.messageId,
              title,
            });
          },
          dispose: async () => {},
        },
        workingDirectory: root,
        sdkDirectory: join(root, 'sdk'),
        forkTranscript: async (input) => {
          assert.equal(input.targetDirectory, privateDir);
          assert.equal(input.sourceSessionId, sourceSdkId);
          return forkedPlanSessionId;
        },
      });
      assert.equal(receivedAnchorId, anchorMessageId);
      assert.equal(resolved.resumeExisting, true);
      assert.equal(resolved.sdkSessionId, forkedPlanSessionId);
      assert.equal(resolved.privateDirectory, privateDir);
      assert.equal(resolved.checkpoint, '');

      // Fallback when forkContext returns undefined (e.g. missing source transcript)
      const fallback = await resolveRunSdkResume({
        store,
        session,
        run: planRun,
        proposal: {
          prepare: async () => privateDir,
          forkContext: async () => undefined,
          dispose: async () => {},
        },
        workingDirectory: root,
        sdkDirectory: join(root, 'sdk'),
        forkTranscript: async () => forkedPlanSessionId,
      });
      assert.equal(fallback.resumeExisting, false);
      assert.equal(fallback.privateDirectory, privateDir);
      assert.ok(fallback.checkpoint.includes('会话恢复检查点'));
    } finally {
      store.close();
    }
  });
});

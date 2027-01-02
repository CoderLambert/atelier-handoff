/**
 * @file 验证 Batch 2A 无项目独立会话、RunScope 受限运行、跨项目只读任务查询与 SDK/历史双隔离。
 * @implementation 覆盖 HTTP 无项目会话生命周期与守卫、workspace_free 工具与 SDK 禁用边界、跨项目只读定时任务单次查询，以及跨 scope 的 sdk-resume 与 session-checkpoint 隔离。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { channelAssistantProjectId } from '../../shared/channels/channels.js';
import { desktopPairingHeader } from '../../shared/desktop/host.js';
import { resolveRunScope, runScopeKey, type RunScope } from '../../shared/run/scope.js';
import { emptyDraft, now, type Project, type Run, type Session } from '../../shared/types.js';
import { createApp } from '../../server/app.js';
import { buildRunMcpTools } from '../../server/modules/runs/mcp-tools/index.js';
import { buildRunSdkToolOptions } from '../../server/modules/runs/sdk/tool-options.js';
import { prepareSdkResume } from '../../server/infra/agent/sdk-resume.js';
import {
  recentConversationContext,
  sessionRecoveryContext,
} from '../../server/infra/agent/session-checkpoint.js';
import { Store } from '../../server/store.js';

function makeRun(
  overrides: Partial<Run> & { id: string; sessionId: string; projectId: string | null },
): Run {
  const at = now();
  return {
    prompt: 'hello',
    status: 'completed',
    mode: 'readonly',
    createdAt: at,
    startedAt: at,
    endedAt: at,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1:7890',
      model: 'fixture-model',
      maxTurns: 4,
      timeoutMs: 10_000,
    },
    ...overrides,
  };
}

test('projectless session lifecycle, snapshot(project: null), guards, and workspace_free run creation via HTTP', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-session-independence-http-'));
  const dataDir = join(root, 'data');
  const projectDir = join(root, 'workspace-a');
  mkdirSync(projectDir, { recursive: true });

  const startedRuns: Run[] = [];
  const pairingToken = randomUUID();
  const app = await createApp({
    root,
    data: dataDir,
    desktopPairing: pairingToken,
    runnerFactory: (store) => ({
      start(run) {
        startedRuns.push(run);
        store.update('runs', run.id, { status: 'completed', endedAt: now() });
      },
      stop() {},
      async shutdown() {},
    }),
  });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const origin = `http://127.0.0.1:${address.port}`;

  try {
    const bootRes = (await fetch(`${origin}/api/bootstrap`, {
      headers: { [desktopPairingHeader]: pairingToken },
    }).then((r) => r.json())) as {
      csrfToken: string;
    };
    const headers = {
      'Content-Type': 'application/json',
      'X-Atelier-Token': bootRes.csrfToken,
      [desktopPairingHeader]: pairingToken,
    };

    // Bind a real project for contrast
    const bindRes = (await fetch(`${origin}/api/projects`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: projectDir }),
    }).then((r) => r.json())) as { project: Project };
    const projectId = bindRes.project.id;

    // 1. Create a projectless session with draftId (idempotent)
    const draftId = randomUUID();
    const create1 = await fetch(`${origin}/api/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ draftId }),
    });
    assert.equal(create1.status, 201);
    const { session: created1 } = (await create1.json()) as { session: Session };
    assert.equal(created1.id, draftId);
    assert.equal(created1.projectId, null);
    assert.equal(created1.draft.mode, 'readonly');

    const create2 = await fetch(`${origin}/api/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ projectId: null, draftId }),
    });
    assert.equal(create2.status, 201);
    const { session: created2 } = (await create2.json()) as { session: Session };
    assert.equal(created2.id, draftId);

    // Reject agentRevisionId on projectless session
    const badAgent = await fetch(`${origin}/api/sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ projectId: null, agentRevisionId: randomUUID() }),
    });
    assert.equal(badAgent.status, 400);

    // 2. Verify not in project_session_refs and not in project-filtered list, but visible in global/bootstrap lists
    assert.deepEqual(app.store.projectSessionRefs.listProjectIdsBySession(draftId), []);
    const projectList = (await fetch(`${origin}/api/sessions?projectId=${projectId}`, {
      headers,
    }).then((r) => r.json())) as { items: Session[] };
    assert.equal(
      projectList.items.some((item) => item.id === draftId),
      false,
    );
    const allList = (await fetch(`${origin}/api/sessions`, { headers }).then((r) => r.json())) as {
      items: Session[];
    };
    assert.equal(
      allList.items.some((item) => item.id === draftId),
      true,
    );
    const bootAfter = (await fetch(`${origin}/api/bootstrap`, { headers }).then((r) =>
      r.json(),
    )) as {
      sessions: Session[];
    };
    assert.equal(
      bootAfter.sessions.some((item) => item.id === draftId),
      true,
    );

    // 3. Snapshot returns project: null, canFork: false, no workspace
    const snap = (await fetch(`${origin}/api/sessions/${draftId}`, { headers }).then((r) =>
      r.json(),
    )) as {
      session: Session;
      project: Project | null;
      canFork?: boolean;
      workspace?: unknown;
    };
    assert.equal(snap.session.id, draftId);
    assert.equal(snap.project, null);
    assert.equal(snap.canFork, false);
    assert.equal(snap.workspace, undefined);

    // 4. Guards: reject /plan, side-chats, fork, worktree restore, edit draft
    const planModeRes = await fetch(`${origin}/api/sessions/${draftId}/commands/plan/mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'on', expectedVersion: null }),
    });
    assert.equal(planModeRes.status, 403);

    const sideChatRes = await fetch(`${origin}/api/sessions/${draftId}/side-chats`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ idempotencyKey: randomUUID(), empty: true }),
    });
    assert.equal(sideChatRes.status, 404);

    const forkRes = await fetch(`${origin}/api/sessions/${draftId}/fork`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ messageId: randomUUID(), idempotencyKey: randomUUID() }),
    });
    assert.equal(forkRes.status, 409);

    const editDraftRes = await fetch(`${origin}/api/sessions/${draftId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        draft: { ...emptyDraft(), mode: 'edit' },
      }),
    });
    assert.equal(editDraftRes.status, 403);

    // 5. Messages: reject edit / native / contextPaths / automatic, allow readonly text
    const rejectedPayloads = [
      { text: 'hi', mode: 'edit', idempotencyKey: randomUUID() },
      {
        text: 'hi',
        mode: 'readonly',
        executionPreference: 'native-v1',
        idempotencyKey: randomUUID(),
      },
      { text: 'hi', mode: 'readonly', contextPaths: ['README.md'], idempotencyKey: randomUUID() },
    ];
    for (const payload of rejectedPayloads) {
      const res = await fetch(`${origin}/api/sessions/${draftId}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 403, `Expected 403 for ${JSON.stringify(payload)}`);
    }

    const okMsgRes = await fetch(`${origin}/api/sessions/${draftId}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text: '请汇总当前所有项目的定时任务状态',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
      }),
    });
    assert.equal(okMsgRes.status, 202);
    const { run } = (await okMsgRes.json()) as { run: Run };
    assert.equal(run.projectId, null);
    assert.deepEqual(run.runScope, { kind: 'workspace_free' });
    assert.equal(run.mode, 'readonly');
    assert.equal(run.workspaceFreeToolPolicy, 'cross_project_readonly');
    assert.equal(startedRuns.length, 1);
    assert.deepEqual(startedRuns[0]?.runScope, { kind: 'workspace_free' });
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('workspace_free SDK options disable all native tools/settingSources and MCP exposes only read-only cross-project schedules', async () => {
  const sdkOptions = buildRunSdkToolOptions({
    native: false,
    read: true,
    workspaceFree: true,
    delegate: true,
    exploreTools: ['Read'],
    workerTools: ['Write'],
    skills: ['some-skill'],
    plugins: [{ type: 'local', path: '/tmp/fake' }],
    mcpServers: {},
    planning: { enabledNativeTools: ['TodoWrite'], disabledNativeTools: [] },
  });
  assert.deepEqual(sdkOptions.settingSources, []);
  assert.deepEqual(sdkOptions.tools, []);
  assert.deepEqual(sdkOptions.skills, []);
  assert.deepEqual(sdkOptions.plugins, []);
  assert.equal(sdkOptions.agents, undefined);
  for (const forbidden of [
    'Read',
    'Glob',
    'Grep',
    'Bash',
    'Write',
    'Edit',
    'WebFetch',
    'WebSearch',
    'Agent',
    'Task',
    'Skill',
  ]) {
    assert.ok(
      sdkOptions.disallowedTools?.includes(forbidden),
      `Missing disallowed tool ${forbidden}`,
    );
  }
  const toolCtx = {
    signal: new AbortController().signal,
    toolUseID: 'u1',
    requestId: 'req-1',
  };
  const allowReadonly = await sdkOptions.canUseTool!(
    'mcp__atelier__list_cross_project_scheduled_tasks',
    { status: 'active' },
    toolCtx,
  );
  assert.equal(allowReadonly?.behavior, 'allow');
  for (const blocked of ['Read', 'Bash', 'mcp__atelier__update_scheduled_task']) {
    const decision = await sdkOptions.canUseTool!(blocked, {}, toolCtx);
    assert.equal(decision?.behavior, 'deny', `Expected deny for ${blocked}`);
  }

  // Verify buildRunMcpTools for workspace_free exposes ONLY list_cross_project_scheduled_tasks
  const root = mkdtempSync(join(tmpdir(), 'atelier-workspace-free-mcp-'));
  const store = new Store(join(root, 'data'));
  try {
    const p1: Project = {
      id: randomUUID(),
      name: 'Alpha',
      path: join(root, 'alpha'),
      branch: 'main',
      available: true,
      createdAt: now(),
    };
    const p2: Project = {
      id: randomUUID(),
      name: 'Beta',
      path: join(root, 'beta'),
      branch: 'main',
      available: true,
      createdAt: now(),
    };
    const assistantProj: Project = {
      id: channelAssistantProjectId,
      name: 'Telegram',
      path: join(root, 'assistant'),
      branch: '',
      available: true,
      createdAt: now(),
    };
    store.put('projects', p1);
    store.put('projects', p2);
    store.put('projects', assistantProj);

    const taskA = store.schedules.insert({
      id: randomUUID(),
      projectId: p1.id,
      slug: 'nightly-a',
      title: 'Nightly A',
      prompt: 'check A',
      timing: { kind: 'manual' },
      timeZone: 'UTC',
      targetMode: 'new_once',
      targetSessionId: null,
      agentRevisionId: null,
      model: null,
      effort: null,
      mode: 'readonly',
      executionPreference: 'project-v1',
      approvalMode: null,
      maxSearchChargeFen: 0,
      misfirePolicy: 'run_once',
      overlapPolicy: 'skip',
      notifyPolicy: 'on_error',
      status: 'active',
      pauseReason: null,
      nextRunAt: null,
      lastRunAt: null,
      consecutiveFailures: 0,
      timeoutMs: null,
      remoteTriggerEnabled: false,
      hasTriggerToken: false,
      createdBy: 'user',
      createdSessionId: null,
      createdAt: now(),
      updatedAt: now(),
    });
    const taskB = store.schedules.insert({
      id: randomUUID(),
      projectId: p2.id,
      slug: 'daily-b',
      title: 'Daily B',
      prompt: 'check B',
      timing: { kind: 'manual' },
      timeZone: 'UTC',
      targetMode: 'new_once',
      targetSessionId: null,
      agentRevisionId: null,
      model: null,
      effort: null,
      mode: 'readonly',
      executionPreference: 'project-v1',
      approvalMode: null,
      maxSearchChargeFen: 0,
      misfirePolicy: 'run_once',
      overlapPolicy: 'skip',
      notifyPolicy: 'on_error',
      status: 'paused',
      pauseReason: 'target_missing',
      nextRunAt: null,
      lastRunAt: '2026-11-30T01:00:00.000Z',
      consecutiveFailures: 2,
      timeoutMs: null,
      remoteTriggerEnabled: false,
      hasTriggerToken: false,
      createdBy: 'user',
      createdSessionId: null,
      createdAt: now(),
      updatedAt: now(),
    });

    const run = makeRun({
      id: randomUUID(),
      sessionId: randomUUID(),
      projectId: null,
      runScope: { kind: 'workspace_free' },
    });
    const controller = new AbortController();
    const { mcpTools } = buildRunMcpTools({
      run,
      projectId: null,
      runScope: { kind: 'workspace_free' },
      listProjectNames: () => new Map(store.list('projects').map((p) => [p.id, p.name])),
      workingDirectory: join(root, 'workspace-free'),
      native: false,
      automaticApproval: false,
      allowed: () => false,
      verifyCurrent: () => {},
      verifyDispatch: async () => {},
      signal: controller.signal,
      toolSignal: () => controller.signal,
      branchSignal: () => undefined,
      toolContext: new AsyncLocalStorage(),
      toolWork: new Map(),
      commands: new Set(),
      sendInsertion: () => {},
      claimTool: () => ({ id: 'tc-1' }),
      finishTool: () => undefined,
      cleanError: (e) => String(e),
      pagedOutputIds: new Set(),
      updatePlan: () => {},
      requestClarification: () => '',
      getTool: () => {
        throw new Error('unused');
      },
      getExtension: () => {
        throw new Error('unused');
      },
      event: () => {},
      approve: async () => ({}),
      writeProject: async (fn) => fn(),
      artifacts: {
        publish: async () => {
          throw new Error('unused');
        },
        publishScreenshot: async () => {
          throw new Error('unused');
        },
        toolOutput: async () => {
          throw new Error('unused');
        },
      },
      mcp: [],
      skillBindings: [],
      readSkillBindings: () => [],
      weatherEnabled: false,
      packages: new Map(),
      storage: root,
      executePackage: async () => ({}),
      schedules: {
        list: (filter) => store.schedules.list(filter),
        get: (id) => {
          const item = store.schedules.get(id);
          if (!item) throw new Error('not found');
          return item;
        },
        resolve: () => {
          throw new Error('unused');
        },
        getRun: () => {
          throw new Error('unused');
        },
        create: () => {
          throw new Error('unused');
        },
        update: () => {
          throw new Error('unused');
        },
        remove: () => {
          throw new Error('unused');
        },
        trigger: async () => {
          throw new Error('unused');
        },
      },
    });

    assert.deepEqual(
      mcpTools.map((t) => t.name),
      ['list_cross_project_scheduled_tasks', 'render_ui'],
    );
    const listTool = mcpTools.find((t) => t.name === 'list_cross_project_scheduled_tasks')!;
    const allRes = await listTool.handler({}, { signal: controller.signal });
    const parsedAll = JSON.parse((allRes.content[0] as { type: 'text'; text: string }).text) as {
      items: Array<{
        id: string;
        projectName: string | null;
        status: string;
        consecutiveFailures: number;
        pauseReason: string | null;
      }>;
    };
    assert.equal(parsedAll.items.length, 2);
    const byId = new Map(parsedAll.items.map((i) => [i.id, i]));
    assert.equal(byId.get(taskA.id)?.projectName, 'Alpha');
    assert.equal(byId.get(taskA.id)?.status, 'active');
    assert.equal(byId.get(taskB.id)?.projectName, 'Beta');
    assert.equal(byId.get(taskB.id)?.status, 'paused');
    assert.equal(byId.get(taskB.id)?.pauseReason, 'target_missing');
    assert.equal(byId.get(taskB.id)?.consecutiveFailures, 2);

    const pausedRes = await listTool.handler({ status: 'paused' }, { signal: controller.signal });
    const parsedPaused = JSON.parse(
      (pausedRes.content[0] as { type: 'text'; text: string }).text,
    ) as { items: Array<{ id: string }> };
    assert.deepEqual(
      parsedPaused.items.map((i) => i.id),
      [taskB.id],
    );
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('sdk-resume and session-checkpoint enforce strict RunScope double isolation across scopes', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-scope-isolation-'));
  const store = new Store(join(root, 'data'));
  try {
    const projectA = randomUUID();
    const projectB = randomUUID();
    const sessionId = randomUUID();
    store.put('projects', {
      id: projectA,
      name: 'A',
      path: join(root, 'a'),
      branch: 'main',
      available: true,
      createdAt: now(),
    });
    store.put('projects', {
      id: projectB,
      name: 'B',
      path: join(root, 'b'),
      branch: 'main',
      available: true,
      createdAt: now(),
    });

    const scopeA: RunScope = { kind: 'workspace', projectId: projectA, worktreeId: null };
    const scopeAWt: RunScope = { kind: 'workspace', projectId: projectA, worktreeId: 'wt-1' };
    const scopeB: RunScope = { kind: 'workspace', projectId: projectB, worktreeId: null };
    const scopeFree: RunScope = { kind: 'workspace_free' };

    const runA = makeRun({
      id: randomUUID(),
      sessionId,
      projectId: projectA,
      runScope: scopeA,
      prompt: 'SECRET_WORKSPACE_A_PROMPT',
    });
    const runFreePrev = makeRun({
      id: randomUUID(),
      sessionId,
      projectId: null,
      runScope: scopeFree,
      prompt: 'FREE_SCOPE_PRIOR_PROMPT',
    });
    const runFreeNext = makeRun({
      id: randomUUID(),
      sessionId,
      projectId: null,
      runScope: scopeFree,
      prompt: 'FREE_SCOPE_CURRENT_PROMPT',
    });
    const runAWt = makeRun({
      id: randomUUID(),
      sessionId,
      projectId: projectA,
      runScope: scopeAWt,
      prompt: 'WORKTREE_CURRENT_PROMPT',
    });
    const runB = makeRun({
      id: randomUUID(),
      sessionId,
      projectId: projectB,
      runScope: scopeB,
      prompt: 'PROJECT_B_PROMPT',
    });

    const session: Session = {
      id: sessionId,
      projectId: projectA,
      title: 'Scope Test',
      status: 'active',
      sdkSessionId: 'sdk-session-1',
      sdkMode: 'readonly',
      createdAt: now(),
      updatedAt: now(),
      draft: emptyDraft(),
      inheritedMessages: [
        {
          id: randomUUID(),
          role: 'user',
          text: 'SECRET_INHERITED_WORKSPACE_MESSAGE',
          createdAt: now(),
        },
      ],
    };
    store.put('sessions', session);
    store.put('runs', runA);
    store.put('runs', runFreePrev);
    store.put('runs', runFreeNext);

    // Compute configKey for scopeA and save on session
    const initialA = prepareSdkResume(store, session, runA);
    const savedSession = store.update('sessions', sessionId, {
      sdkConfigKey: initialA.configKey,
    });

    // 1. Same scope resumes
    const sameScope = prepareSdkResume(store, savedSession, { ...runA, id: randomUUID() });
    assert.equal(sameScope.resumeExisting, true);

    // 2. Different worktree, different project, and workspace_free MUST NOT resume
    assert.equal(prepareSdkResume(store, savedSession, runAWt).resumeExisting, false);
    assert.equal(prepareSdkResume(store, savedSession, runB).resumeExisting, false);
    assert.equal(prepareSdkResume(store, savedSession, runFreeNext).resumeExisting, false);

    // 3. Verify scopeKey determinism for legacy run without runScope
    const legacyRunA = makeRun({ id: randomUUID(), sessionId, projectId: projectA });
    assert.equal(runScopeKey(resolveRunScope(legacyRunA)), runScopeKey(scopeA));
    assert.equal(prepareSdkResume(store, savedSession, legacyRunA).resumeExisting, true);

    // 4. Verify sessionRecoveryContext & recentConversationContext block cross-scope history & tool output
    const messages = [
      {
        id: randomUUID(),
        sessionId,
        runId: runA.id,
        role: 'user' as const,
        text: 'SECRET_WORKSPACE_A_USER_MSG',
        createdAt: now(),
      },
      {
        id: randomUUID(),
        sessionId,
        runId: runA.id,
        role: 'assistant' as const,
        text: 'SECRET_WORKSPACE_A_ASSISTANT_MSG',
        createdAt: now(),
      },
      {
        id: randomUUID(),
        sessionId,
        runId: runFreePrev.id,
        role: 'user' as const,
        text: 'SAFE_WORKSPACE_FREE_USER_MSG',
        createdAt: now(),
      },
      {
        id: randomUUID(),
        sessionId,
        runId: runFreePrev.id,
        role: 'assistant' as const,
        text: 'SAFE_WORKSPACE_FREE_ASSISTANT_MSG',
        createdAt: now(),
      },
    ];
    const tools = [
      {
        id: randomUUID(),
        runId: runA.id,
        sessionId,
        name: 'mcp__atelier__read_file',
        inputSummary: '{"path":"secrets.env"}',
        status: 'succeeded' as const,
        output: 'TOP_SECRET_FILE_CONTENT',
        startedAt: now(),
        endedAt: now(),
      },
    ];
    const runs = [runA, runFreePrev, runFreeNext];

    const freeCheckpoint = sessionRecoveryContext(
      runFreeNext,
      { runs, messages, tools },
      session.inheritedMessages,
    );
    assert.ok(freeCheckpoint.includes('FREE_SCOPE_PRIOR_PROMPT'));
    assert.equal(freeCheckpoint.includes('SECRET_WORKSPACE_A'), false);
    assert.equal(freeCheckpoint.includes('SECRET_INHERITED_WORKSPACE_MESSAGE'), false);
    assert.equal(freeCheckpoint.includes('secrets.env'), false);
    assert.equal(freeCheckpoint.includes('TOP_SECRET_FILE_CONTENT'), false);

    const freeHistory = recentConversationContext(
      runFreeNext,
      messages,
      session.inheritedMessages ?? [],
      runs,
    );
    assert.ok(freeHistory.includes('SAFE_WORKSPACE_FREE_USER_MSG'));
    assert.ok(freeHistory.includes('SAFE_WORKSPACE_FREE_ASSISTANT_MSG'));
    assert.equal(freeHistory.includes('SECRET_WORKSPACE_A'), false);
    assert.equal(freeHistory.includes('SECRET_INHERITED_WORKSPACE_MESSAGE'), false);

    // Switching from workspace:projA: to workspace:projA:wt-1 also blocks prior workspace:projA: history
    const wtRuns = [runA, runAWt];
    const wtHistory = recentConversationContext(runAWt, messages, [], wtRuns);
    assert.equal(wtHistory.includes('SECRET_WORKSPACE_A'), false);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

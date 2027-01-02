/**
 * @file 核对父运行领取、普通会话准入和团队快照的归属。
 * @implementation 使用隔离 Store 和拒绝启动的 SDK 替身，验证状态回收、重启读取与跨工作区隔离。
 * @updated 2027-01-02T14:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { FileRecords } from '#server/infra/attachments/artifacts.js';
import { McpSessions } from '#server/infra/skills/extension-mcp.js';
import { createParentTeam } from '#server/modules/runs/team/host.js';
import { eligibleTeamRun } from '#server/modules/runs/team/host-policy.js';
import {
  createTeamPersistence,
  teamWorkspaceIdentity,
} from '#server/modules/runs/team/persistence.js';
import { ProjectWrites } from '#server/modules/runs/tools/invocation-gate.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';

test('ordinary parent must collect its latest child receipt and old task snapshots stay private', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-team-host-'));
  const store = new Store(join(directory, 'data'));
  t.after(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const workingDirectory = join(directory, 'project');
  await mkdir(workingDirectory);
  const projectId = randomUUID();
  const sessionId = randomUUID();
  store.put('projects', {
    id: projectId,
    name: 'fixture',
    path: workingDirectory,
    branch: '',
    available: true,
    createdAt: now(),
  });
  store.put('sessions', {
    id: sessionId,
    projectId,
    title: 'fixture',
    draft: emptyDraft(),
    status: 'active',
    sdkSessionId: null,
    createdAt: now(),
    updatedAt: now(),
  });
  const run = store.put('runs', {
    id: randomUUID(),
    projectId,
    sessionId,
    workspacePath: workingDirectory,
    prompt: 'fixture',
    status: 'running',
    mode: 'readonly',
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
      gateway: 'http://127.0.0.1:1',
      model: 'fixture',
      limitExecution: false,
      maxTurns: 8,
      timeoutMs: 1000,
    },
  });
  const signal = new AbortController().signal;
  const host = createParentTeam({
    run,
    projectId,
    workingDirectory,
    sdkSessionId: randomUUID(),
    signal,
    toolSignal: () => signal,
    verifyTool: () => undefined,
    getEnv: () => ({}),
    allowed: () => true,
    ctx: {
      store,
      files: new FileRecords(store),
      permissions: new PermissionService(store),
      mcpSessions: new McpSessions(),
      writes: new ProjectWrites(),
      runtimeAdapter: {
        id: 'fixture',
        start() {
          throw new Error('isolated child start failure');
        },
        async consume() {
          return { failure: null };
        },
      },
      cancel: () => undefined,
      cleanError: () => 'fixture start failure',
    },
  });
  assert.ok(host);
  t.after(() => host.close());
  assert.equal(existsSync(join(store.directory, 'sdk')), false);
  assert.equal(eligibleTeamRun(store, { ...run, attachmentIds: [randomUUID()] }, projectId), false);
  assert.equal(eligibleTeamRun(store, { ...run, purpose: 'plan-proposal' }, projectId), false);
  await assert.rejects(
    host.tools.spawn({
      id: 'edit',
      name: 'edit',
      prompt: 'write',
      readOnly: false,
      writes: ['README.md'],
    }),
    /不能管理/,
  );
  await host.tools.spawn({ id: 'reader', name: 'reader', prompt: 'private brief', readOnly: true });
  assert.match(host.incomplete() ?? '', /未领取终态/);
  const result = await host.tools.wait();
  assert.equal(result[0]?.status, 'failed');
  assert.equal(host.incomplete(), undefined);
  host.tools.closeAgent('reader');
  assert.equal(host.incomplete(), undefined);
  await host.close();

  const identity = teamWorkspaceIdentity(workingDirectory);
  const persistence = createTeamPersistence(store.directory, projectId, sessionId, identity);
  const [saved] = persistence.restore();
  assert.equal(saved?.prompt, 'private brief');
  assert.equal(saved?.closed, true);
  assert.deepEqual(
    createTeamPersistence(store.directory, randomUUID(), sessionId, identity).restore(),
    [],
  );
  assert.deepEqual(
    createTeamPersistence(store.directory, projectId, randomUUID(), identity).restore(),
    [],
  );
  const other = join(directory, 'other-worktree');
  await mkdir(other);
  assert.deepEqual(
    createTeamPersistence(
      store.directory,
      projectId,
      sessionId,
      teamWorkspaceIdentity(other),
    ).restore(),
    [],
  );
  assert.ok(saved);
  persistence.archive(saved);
  assert.deepEqual(persistence.restore(), []);
  assert.deepEqual(persistence.readArchived(saved.id), saved);
});

test('team persistence rejects a redirected private directory without touching its target', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'atelier-team-redirection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outside = join(directory, 'target');
  const dataRoot = join(directory, 'app');
  await mkdir(outside);
  await mkdir(dataRoot);
  await symlink(outside, join(dataRoot, 'sdk'), 'dir');
  const projectId = randomUUID();
  const sessionId = randomUUID();
  const persistence = createTeamPersistence(
    dataRoot,
    projectId,
    sessionId,
    teamWorkspaceIdentity(outside),
  );
  assert.throws(() => persistence.restore(), /Invalid private team directory/);
  assert.equal(existsSync(join(outside, sessionId)), false);
});

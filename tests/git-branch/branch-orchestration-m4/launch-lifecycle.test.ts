/**
 * @file 验证 M4 波次预检、重发射会话重置、失败自动重开标签页、串行依赖门禁与发射异常隔离。
 * @implementation 覆盖 preflightWave 远端提交统计、syncTaskCloudSession 锁定、feedbackTaskFailure 重绑定、dependsOnTaskIds 阻塞、单任务驱动异常隔离及延迟预检防复用旧任务。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { geminiWebProvider } from '#server/modules/cloud-sessions/providers.js';
import type { CloudSessionDriverCall } from '#server/modules/cloud-sessions/index.js';
import { createMemoryRepo, execFileAsync, setupRemoteGitFixture } from './helpers.js';

describe('M4 CloudSessionWatcher (preflight, relaunch, failure reopen, dependencies, isolation)', () => {
  test('preflightWave refreshes per-task remoteBranchExists and exact aheadOfParent commit counts', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    try {
      // Push 2 commits to feat/remote-pushed on origin; leave feat/remote-missing uncreated on origin
      await execFileAsync('git', ['checkout', '-b', 'feat/remote-pushed'], {
        cwd: fixture.repoDir,
      });
      writeFileSync(join(fixture.repoDir, 'a.txt'), 'commit 1\n', 'utf8');
      await execFileAsync('git', ['add', 'a.txt'], { cwd: fixture.repoDir });
      await execFileAsync('git', ['commit', '-m', 'commit 1'], { cwd: fixture.repoDir });
      writeFileSync(join(fixture.repoDir, 'a.txt'), 'commit 2\n', 'utf8');
      await execFileAsync('git', ['add', 'a.txt'], { cwd: fixture.repoDir });
      await execFileAsync('git', ['commit', '-m', 'commit 2'], { cwd: fixture.repoDir });
      const { stdout: pushedHead } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: fixture.repoDir,
      });
      await execFileAsync('git', ['push', '-u', 'origin', 'feat/remote-pushed'], {
        cwd: fixture.repoDir,
      });
      await execFileAsync('git', ['checkout', 'main'], { cwd: fixture.repoDir });

      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
      });
      const created = await service.createWave({
        projectId: 'proj-gitstate',
        title: 'Remote Git State Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Pushed Branch',
            branchName: 'feat/remote-pushed',
            executor: 'cloud-web',
            exclusivePaths: ['a.txt'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'pushed',
            dependsOnTaskIds: [],
          },
          {
            title: 'Missing Branch',
            branchName: 'feat/remote-missing',
            executor: 'cloud-web',
            exclusivePaths: ['b.txt'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'missing',
            dependsOnTaskIds: [],
          },
        ],
      });

      const preflight = await service.preflightWave('proj-gitstate', created.wave.id);
      assert.equal(preflight.ok, true);

      const detail = service.getWaveDetail('proj-gitstate', created.wave.id);
      const pushedTask = detail.tasks.find((t) => t.branchName === 'feat/remote-pushed');
      const missingTask = detail.tasks.find((t) => t.branchName === 'feat/remote-missing');

      assert.equal(pushedTask?.gitState?.remoteBranchExists, true);
      assert.equal(pushedTask?.gitState?.aheadOfParent, 2);
      assert.equal(pushedTask?.gitState?.latestCommit, pushedHead.trim());

      assert.equal(missingTask?.gitState?.remoteBranchExists, false);
      assert.equal(missingTask?.gitState?.aheadOfParent, 0);
      assert.equal(missingTask?.gitState?.latestCommit, undefined);
    } finally {
      fixture.cleanup();
    }
  });

  test('relaunch onto a new tab clears stale sessionUrl and syncTaskCloudSession locks first concrete sessionUrl', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    const oldTab = '77777777-7777-4777-8777-777777777771';
    const newTab = '77777777-7777-4777-8777-777777777772';
    try {
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        launchCloudBatch: async (tasks) =>
          tasks.map((req) => ({
            branchName: req.branchName,
            providerId: req.provider.id,
            status: 'prefilled',
            tabId: newTab,
            currentUrl: 'https://gemini.google.com/app',
            sessionUrl: undefined,
            promptText: req.promptText,
            message: 'prefilled',
          })),
      });
      const created = await service.createWave({
        projectId: 'proj-relaunch',
        title: 'Relaunch Session Reset Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Task T02',
            branchName: 'feat/relaunch-t02',
            executor: 'cloud-web',
            exclusivePaths: ['src/t02/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 't02',
            dependsOnTaskIds: [],
          },
        ],
      });
      const task = created.tasks[0];
      assert.ok(task);
      repo.upsertTask({
        ...task,
        status: 'ready_for_verify',
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'chat',
          launchMode: 'auto-send',
          repoConnected: false,
          tabId: oldTab,
          sessionUrl: 'https://gemini.google.com/app/oldstale1111',
          turnCount: 1,
          maxTurns: 3,
        },
        updatedAt: new Date().toISOString(),
      });

      // Relaunching in prefill mode onto a brand-new tab MUST clear stale sessionUrl
      await service.launchCloudTasks('proj-relaunch', created.wave.id, {
        providerId: 'gemini-web',
        sessionKind: 'task',
        mode: 'prefill',
        staggerMs: 0,
        taskIds: [task.id],
      });
      const afterRelaunch = service.getWaveDetail('proj-relaunch', created.wave.id).tasks[0];
      assert.ok(afterRelaunch);
      assert.equal(afterRelaunch.cloudBinding?.tabId, newTab);
      assert.equal(afterRelaunch.cloudBinding?.sessionUrl, undefined);

      // First concrete sessionUrl locks cleanly
      const synced1 = service.syncTaskCloudSession('proj-relaunch', created.wave.id, task.id, {
        sessionUrl: 'https://gemini.google.com/app/newreal2222',
      });
      assert.equal(
        synced1.tasks[0]?.cloudBinding?.sessionUrl,
        'https://gemini.google.com/app/newreal2222',
      );

      // Subsequent sidebar navigation to another chat does NOT overwrite the locked sessionUrl
      const synced2 = service.syncTaskCloudSession('proj-relaunch', created.wave.id, task.id, {
        sessionUrl: 'https://gemini.google.com/app/otherchat9999',
      });
      assert.equal(
        synced2.tasks[0]?.cloudBinding?.sessionUrl,
        'https://gemini.google.com/app/newreal2222',
      );
    } finally {
      fixture.cleanup();
    }
  });

  test('feedbackTaskFailure auto-reopens closed sessionUrl tab and rebinds cloudBinding.tabId', async () => {
    const fixture = await setupRemoteGitFixture();
    try {
      const repo = createMemoryRepo();
      const reopenedTabId = '11111111-2222-4333-8444-555555555555';
      const openedUrls: string[] = [];
      const typedPrompts: Array<{ tabId?: string; text?: string }> = [];

      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        createDriver: () => ({
          async invoke(call) {
            if (call.name === 'browser_open_tab') {
              const url = String(call.args.url ?? '');
              openedUrls.push(url);
              return {
                text: `已打开 ${url}\ntabId: ${reopenedTabId}\n页面标题：Gemini`,
              };
            }
            if (call.name === 'browser_snapshot') {
              if (call.tabId === 'closed-tab-id') {
                throw new Error('tab not found: closed-tab-id');
              }
              const find = call.args.find as { name?: string } | undefined;
              if (find?.name) {
                return {
                  text: `url: https://gemini.google.com/app/1a00012f\n- button "Send" [ref=r1-2]`,
                };
              }
              return {
                text: `url: https://gemini.google.com/app/1a00012f\n- textbox "Enter a prompt" [ref=r1-1]`,
              };
            }
            if (call.name === 'browser_type') {
              typedPrompts.push({ tabId: call.tabId, text: String(call.args.text ?? '') });
              return { text: 'typed' };
            }
            if (call.name === 'browser_click') {
              return { text: 'clicked' };
            }
            return { text: '' };
          },
        }),
      });

      const created = await service.createWave({
        projectId: 'proj-fb',
        title: 'Feedback Reopen Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'T01',
            branchName: 'feat/t01',
            executor: 'cloud-web',
            exclusivePaths: ['src/**'],
            sharedAppendPaths: [],
            verificationCommands: ['npm run check'],
            promptText: 't01',
            dependsOnTaskIds: [],
          },
        ],
      });
      const waveId = created.wave.id;
      const task = created.tasks[0];
      assert.ok(task);
      repo.upsertTask({
        ...task,
        status: 'failed',
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'chat',
          launchMode: 'auto-send',
          repoConnected: false,
          tabId: 'closed-tab-id',
          sessionUrl: 'https://gemini.google.com/app/1a00012f',
          turnCount: 1,
          maxTurns: 3,
        },
        updatedAt: new Date().toISOString(),
      });

      const res = await service.feedbackTaskFailure('proj-fb', waveId, task.id, {
        commandResults: [
          {
            command: 'npm run check',
            exitCode: 1,
            timedOut: false,
            durationMs: 120,
            output: 'TS2322: Type string is not assignable to number',
          },
        ],
        outOfScopeFiles: ['src/extra.ts'],
      });

      assert.equal(res.status, 'running');
      assert.equal(res.turnCount, 2);
      assert.deepEqual(openedUrls, ['https://gemini.google.com/app/1a00012f']);
      assert.equal(typedPrompts.length, 1);
      assert.equal(typedPrompts[0]?.tabId, reopenedTabId);
      assert.match(typedPrompts[0]?.text ?? '', /TS2322/);
      assert.equal(res.detail.tasks[0]?.cloudBinding?.tabId, reopenedTabId);
    } finally {
      fixture.cleanup();
    }
  });

  test('launchCloudTasks respects dependsOnTaskIds: skips blocked tasks in batch and rejects explicit blocked launch until prerequisite is verified', async () => {
    const fixture = await setupRemoteGitFixture();
    try {
      const repo = createMemoryRepo();
      const launchedBranches: string[] = [];

      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        launchCloudBatch: async (tasks) => {
          return tasks.map((task, idx) => {
            launchedBranches.push(task.branchName);
            return {
              branchName: task.branchName,
              providerId: task.provider.id,
              status: 'prefilled' as const,
              tabId: `11111111-1111-4111-8111-11111111111${idx}`,
              currentUrl: geminiWebProvider.entryUrl,
              promptText: task.promptText,
              message: 'ok',
            };
          });
        },
      });

      const created = await service.createWave({
        projectId: 'proj-deps',
        title: 'Serial Wave 1',
        parentBranch: 'main',
        tasks: [
          {
            title: 'T01 Foundation',
            branchName: 'feat/w1/t01-foundation',
            executor: 'cloud-web',
            exclusivePaths: ['src/t01/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Run T01',
            dependsOnTaskIds: [],
          },
          {
            title: 'T02 Packaging',
            branchName: 'feat/w1/t02-packaging',
            executor: 'cloud-web',
            exclusivePaths: ['src/t02/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Run T02',
            dependsOnTaskIds: [],
          },
        ],
      });
      const [t01, t02] = created.tasks;
      assert.ok(t01);
      assert.ok(t02);
      repo.upsertTask({
        ...t02,
        dependsOnTaskIds: [t01.id],
        updatedAt: new Date().toISOString(),
      });

      // Batch launch must ONLY launch T01 and leave T02 in draft
      const batch1 = await service.launchCloudTasks('proj-deps', created.wave.id, {
        providerId: 'gemini-web',
        sessionKind: 'task',
        mode: 'prefill',
        staggerMs: 0,
      });
      assert.deepEqual(launchedBranches, ['feat/w1/t01-foundation']);
      assert.equal(batch1.results.length, 1);
      assert.equal(batch1.detail.tasks.find((t) => t.id === t02.id)?.status, 'draft');

      // Explicit launch of T02 while T01 is not yet verified/merged must reject with BRANCH_DEPENDENCY_BLOCKED
      await assert.rejects(
        () =>
          service.launchCloudTasks('proj-deps', created.wave.id, {
            providerId: 'gemini-web',
            sessionKind: 'task',
            mode: 'prefill',
            staggerMs: 0,
            taskIds: [t02.id],
          }),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'BRANCH_DEPENDENCY_BLOCKED');
          assert.equal(err.status, 409);
          return true;
        },
      );

      // Batch launch when all remaining draft tasks are blocked must also reject with BRANCH_DEPENDENCY_BLOCKED
      await assert.rejects(
        () =>
          service.launchCloudTasks('proj-deps', created.wave.id, {
            providerId: 'gemini-web',
            sessionKind: 'task',
            mode: 'prefill',
            staggerMs: 0,
          }),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'BRANCH_DEPENDENCY_BLOCKED');
          assert.equal(err.status, 409);
          return true;
        },
      );

      // Once T01 reaches verified, T02 can launch cleanly
      const currentT01 = repo.listTasksByWave(created.wave.id).find((t) => t.id === t01.id);
      assert.ok(currentT01);
      repo.upsertTask({
        ...currentT01,
        status: 'verified',
        updatedAt: new Date().toISOString(),
      });
      const batch2 = await service.launchCloudTasks('proj-deps', created.wave.id, {
        providerId: 'gemini-web',
        sessionKind: 'task',
        mode: 'prefill',
        staggerMs: 0,
      });
      assert.deepEqual(launchedBranches, ['feat/w1/t01-foundation', 'feat/w1/t02-packaging']);
      assert.equal(batch2.results.length, 1);
      assert.equal(batch2.results[0]?.branchName, 'feat/w1/t02-packaging');
    } finally {
      fixture.cleanup();
    }
  });

  test('launchCloudTasks isolates per-task driver exceptions so sibling parallel tasks still launch and persist', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    try {
      let openCount = 0;
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        createDriver: () => ({
          async invoke(call: CloudSessionDriverCall) {
            if (call.name === 'browser_open_tab') {
              openCount += 1;
              if (openCount === 1) {
                throw new Error('模拟首个标签页渲染进程意外崩溃');
              }
              return {
                text: 'tabId: 11111111-2222-4333-8444-555555555555\n已打开 https://gemini.google.com/app\n页面标题：Gemini',
              };
            }
            if (call.name === 'browser_snapshot') {
              const find = call.args.find as { name?: string; editable?: boolean } | undefined;
              if (find?.name === '任务') {
                return {
                  text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- tab "任务" [ref=r1-1] [selected]',
                };
              }
              return {
                text: 'url: https://gemini.google.com/app\ntitle: Gemini\nmatches: 1\n- textbox "在这里输入提示" [ref=r2-1] [editable]',
              };
            }
            if (call.name === 'browser_type') {
              return { text: '已输入文本。\n当前地址：https://gemini.google.com/app' };
            }
            return { text: '' };
          },
        }),
      });

      const created = await service.createWave({
        projectId: 'proj-isolate',
        title: 'Per-Task Isolation Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'T01 Crash',
            branchName: 'feat/w1/t01-crash',
            executor: 'cloud-web',
            exclusivePaths: ['server/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Prompt A',
            dependsOnTaskIds: [],
          },
          {
            title: 'T02 Survives',
            branchName: 'feat/w1/t02-survives',
            executor: 'cloud-web',
            exclusivePaths: ['server/b/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'Prompt B',
            dependsOnTaskIds: [],
          },
        ],
      });

      const res = await service.launchCloudTasks('proj-isolate', created.wave.id, {
        providerId: 'gemini-web',
        sessionKind: 'task',
        mode: 'prefill',
        staggerMs: 0,
      });

      assert.equal(res.results.length, 2);
      assert.equal(res.results[0]?.status, 'failed');
      assert.match(res.results[0]?.message ?? '', /崩溃/);
      assert.equal(res.results[1]?.status, 'prefilled');
      assert.equal(res.results[1]?.tabId, '11111111-2222-4333-8444-555555555555');

      const persisted = repo.listTasksByWave(created.wave.id);
      assert.equal(persisted.find((t) => t.branchName === 'feat/w1/t01-crash')?.status, 'failed');
      assert.equal(
        persisted.find((t) => t.branchName === 'feat/w1/t02-survives')?.status,
        'prefilled',
      );
    } finally {
      fixture.cleanup();
    }
  });
});

test('a delayed launch preflight cannot reuse a stale Gemini task after another request submitted', async () => {
  const repo = createMemoryRepo();
  let preflights = 0;
  let batches = 0;
  let finishSecond: () => void = () => undefined;
  const waitForSecond = new Promise<void>((resolve) => {
    finishSecond = resolve;
  });
  const service = createBranchOrchestrationService({
    repo,
    resolveProjectRoot: () => '/tmp/nonexistent',
    resolveBaseCommit: async () => 'deadbeef0000',
    runPreflight: async () => {
      preflights += 1;
      if (preflights === 2) await waitForSecond;
      return {
        ok: true,
        parentBranch: 'main',
        remoteRef: 'origin/main',
        aheadCount: 0,
        behindCount: 0,
        issues: [],
      };
    },
    launchCloudBatch: async (targets) => {
      batches += 1;
      return targets.map((target) => ({
        branchName: target.branchName,
        providerId: target.provider.id,
        status: 'failed',
        tabId: '55555555-5555-4555-8555-555555555555',
        submissionUnconfirmed: true,
        promptText: target.promptText,
        message: 'Click outcome unknown',
      }));
    },
  });
  const projectId = 'proj-stale-preflight';
  const wave = await service.createWave({
    projectId,
    title: 'Stale launch',
    parentBranch: 'main',
    tasks: [
      {
        title: 'Task A',
        branchName: 'feat/task-a',
        executor: 'cloud-web',
        exclusivePaths: ['a.ts'],
        sharedAppendPaths: [],
        verificationCommands: [],
        promptText: 'Do A',
        dependsOnTaskIds: [],
      },
    ],
  });
  const taskId = wave.tasks[0]?.id;
  assert.ok(taskId);
  const args = {
    providerId: 'gemini-web',
    sessionKind: 'task',
    mode: 'auto-send',
    staggerMs: 0,
    taskIds: [taskId],
  } as const;
  const first = service.launchCloudTasks(projectId, wave.wave.id, { ...args, taskIds: [taskId] });
  const second = service.launchCloudTasks(projectId, wave.wave.id, { ...args, taskIds: [taskId] });
  const recorded = await first;
  assert.equal(recorded.detail.tasks[0]?.cloudBinding?.submissionUnconfirmed, true);
  finishSecond();
  await assert.rejects(second, { code: 'CLOUD_SUBMISSION_UNCONFIRMED' });
  assert.equal(batches, 1);
});

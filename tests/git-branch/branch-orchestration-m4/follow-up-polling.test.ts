/**
 * @file 验证 M4 追问回灌、服务层轮询编排、单任务故障隔离、并发互斥与监控墙缩略图采集。
 * @implementation 覆盖 sendCloudFollowUpPrompt 草稿清理与轮次上限、登录墙/发送按钮缺失报错、BranchOrchestrationService 审批恢复与未确认提交锁、SSE 变更事件、设计增量互斥及缩略图刷新。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import { sendCloudFollowUpPrompt } from '#server/modules/branch-orchestration/cloud/remote-actions.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { geminiWebProvider } from '#server/modules/cloud-sessions/providers.js';
import type {
  CloudSessionBrowserDriver,
  CloudSessionDriverCall,
} from '#server/modules/cloud-sessions/index.js';
import { createMemoryRepo, setupRemoteGitFixture } from './helpers.js';

describe('M4 CloudSessionWatcher (follow-up, polling isolation, mutex, thumbnails)', () => {
  test('sendCloudFollowUpPrompt uses clear:false on empty box, clear:true on stale draft, increments turnCount, and enforces maxTurns', async () => {
    const calls: CloudSessionDriverCall[] = [];
    let draftText = '';
    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        calls.push(call);
        if (call.name === 'browser_snapshot') {
          if (call.args.rootRef === 'r5-1') {
            return {
              text: draftText
                ? `url: https://gemini.google.com/app/s1234\n- textbox "Ask" [editable] [ref=r5-1]\n  - text "${draftText}"`
                : 'url: https://gemini.google.com/app/s1234\n- textbox "Ask" [editable] [ref=r5-1]',
            };
          }
          const find = call.args.find as Record<string, unknown> | undefined;
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app/s1234\n- textbox "Ask" [editable] [ref=r5-1]',
            };
          }
          if (find?.name === '提交' || find?.name === 'Send') {
            return {
              text: 'url: https://gemini.google.com/app/s1234\n- button "Send" [ref=r5-2]',
            };
          }
        }
        return { text: 'ok' };
      },
    };

    const res = await sendCloudFollowUpPrompt({
      tabId: '33333333-3333-4333-8333-333333333333',
      promptText: 'Fix failing test in src/a.test.ts',
      provider: geminiWebProvider,
      driver,
      turnCount: 1,
      maxTurns: 3,
    });
    assert.equal(res.turnCount, 2);
    const emptyTypeCall = calls.find((c) => c.name === 'browser_type');
    assert.ok(emptyTypeCall);
    assert.equal(emptyTypeCall.args.clear, false);
    assert.equal(emptyTypeCall.args.text, 'Fix failing test in src/a.test.ts');

    draftText = 'unrelated leftover draft text';
    calls.length = 0;
    const res2 = await sendCloudFollowUpPrompt({
      tabId: '33333333-3333-4333-8333-333333333333',
      promptText: 'Fix failing test in src/a.test.ts',
      provider: geminiWebProvider,
      driver,
      turnCount: 2,
      maxTurns: 3,
    });
    assert.equal(res2.turnCount, 3);
    const draftTypeCall = calls.find((c) => c.name === 'browser_type');
    assert.ok(draftTypeCall);
    assert.equal(draftTypeCall.args.clear, true);

    await assert.rejects(
      () =>
        sendCloudFollowUpPrompt({
          tabId: '33333333-3333-4333-8333-333333333333',
          promptText: 'Another turn',
          provider: geminiWebProvider,
          driver,
          turnCount: 3,
          maxTurns: 3,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'BRANCH_MAX_TURNS_REACHED',
    );
  });

  test('BranchOrchestrationService wires pollCloudTasks, sendTaskFollowUp, and resolveTaskApproval', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    let mode: 'approval' | 'settled' = 'approval';
    const clock = 5_000_000;
    let draft = '';
    let sent = '';
    let clicks = 0;
    const clickResponse = new AbortController();

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_type') {
          draft = String(call.args.text);
        }
        if (call.name === 'browser_click' && call.args.target === 'r1-2') {
          sent = draft;
          draft = '';
          clicks += 1;
          clickResponse.abort();
          throw new Error('IPC disconnected after click');
        }
        if (call.name === 'browser_snapshot' && call.args.geminiTask) {
          return {
            text: JSON.stringify({
              url: 'https://gemini.google.com/app/s555',
              mode: 'task',
              blocked: 'none',
              inputReady: true,
              inputText: draft,
              generating: Boolean(sent),
              inputRef: 'r1-1',
              sendRef: draft ? 'r1-2' : undefined,
              userCount: sent ? 2 : 1,
              lastUserText: sent || 'build m4',
              replyCount: 1,
              lastReplyText: sent ? '' : 'All done',
            }),
          };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as Record<string, unknown> | undefined;
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app/s555\n- textbox [editable] [ref=r1-1]',
            };
          }
          if (find?.name === '提交' || find?.name === 'Send') {
            return {
              text: 'url: https://gemini.google.com/app/s555\n- button "Send" [ref=r1-2]',
            };
          }
          if (find)
            return { text: 'url: https://gemini.google.com/app/s555\n(no matching elements)' };
          if (mode === 'approval') {
            return {
              text: 'url: https://gemini.google.com/app/s555\n- button "Approve" [ref=r2-1]\n- button "Reject" [ref=r2-2]',
            };
          }
          return { text: 'url: https://gemini.google.com/app/s555\n- paragraph "All done"' };
        }
        return { text: 'ok' };
      },
    };

    try {
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        createDriver: () => driver,
        nowMs: () => clock,
      });

      const created = await service.createWave({
        projectId: 'proj-m4',
        title: 'M4 Watcher Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Cloud Feature',
            branchName: 'feat/m4-svc',
            executor: 'cloud-web',
            exclusivePaths: ['src/m4/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'build m4',
            dependsOnTaskIds: [],
          },
        ],
      });
      const task = created.tasks[0];
      assert.ok(task);
      // Simulate launched running task
      repo.upsertTask({
        ...task,
        status: 'running',
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          tabId: '44444444-4444-4444-8444-444444444444',
          sessionUrl: 'https://gemini.google.com/app/s555',
          turnCount: 1,
          maxTurns: 3,
        },
        updatedAt: new Date().toISOString(),
      });

      // Poll detects approval bubble
      const polled = await service.pollCloudTasks('proj-m4', created.wave.id, {});
      assert.equal(polled.results[0]?.status, 'needs_approval');
      assert.ok(polled.detail.tasks[0]?.pendingApproval);

      // User completes manual takeover & clicks resume -> clears pendingApproval and restores running
      const resumed = await service.resolveTaskApproval('proj-m4', created.wave.id, task.id, {
        action: 'resume',
      });
      assert.equal(resumed.tasks[0]?.status, 'running');
      assert.equal(resumed.tasks[0]?.pendingApproval, null);

      mode = 'settled';
      const input = { promptText: 'Also add unit tests' };
      await assert.rejects(
        service.sendTaskFollowUp('proj-m4', created.wave.id, task.id, input, clickResponse.signal),
        { code: 'CLOUD_SUBMISSION_UNCONFIRMED' },
      );
      assert.equal(
        repo.getTask(created.wave.id, task.id)?.cloudBinding?.submissionUnconfirmed,
        true,
      );
      await assert.rejects(service.sendTaskFollowUp('proj-m4', created.wave.id, task.id, input), {
        code: 'CLOUD_SUBMISSION_UNCONFIRMED',
      });
      assert.equal(clicks, 1);
      const checked = await service.pollCloudTasks('proj-m4', created.wave.id, {
        taskIds: [task.id],
      });
      assert.equal(checked.detail.tasks[0]?.status, 'running');
      assert.equal(checked.detail.tasks[0]?.cloudBinding?.turnCount, 2);
      assert.equal(checked.detail.tasks[0]?.cloudBinding?.submissionUnconfirmed, undefined);
      assert.equal(clicks, 1);
    } finally {
      fixture.cleanup();
    }
  });

  test('pollCloudTasks isolates per-task errors so a human-controlled or crashed tab never aborts sibling polling', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    const tabA = '55555555-5555-4555-8555-555555555551';
    const tabB = '55555555-5555-4555-8555-555555555552';

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.tabId === tabA) {
          throw new AppError('DESKTOP_BROWSER_HUMAN_CONTROL', 'Tab A is under human control', 409);
        }
        if (call.name === 'browser_snapshot' && !call.args.find) {
          return {
            text: 'url: https://gemini.google.com/app/s-b\n- button "Approve" [ref=r1-1]',
          };
        }
        return { text: 'url: https://gemini.google.com/app/s-b\n(no matching elements)' };
      },
    };

    try {
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        createDriver: () => driver,
      });
      const created = await service.createWave({
        projectId: 'proj-iso',
        title: 'Isolation Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Task A',
            branchName: 'feat/iso-a',
            executor: 'cloud-web',
            exclusivePaths: ['src/a/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'a',
            dependsOnTaskIds: [],
          },
          {
            title: 'Task B',
            branchName: 'feat/iso-b',
            executor: 'cloud-web',
            exclusivePaths: ['src/b/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'b',
            dependsOnTaskIds: [],
          },
        ],
      });
      const taskA = created.tasks.find((t) => t.branchName === 'feat/iso-a');
      const taskB = created.tasks.find((t) => t.branchName === 'feat/iso-b');
      assert.ok(taskA);
      assert.ok(taskB);
      const ts = new Date().toISOString();
      repo.upsertTask({
        ...taskA,
        status: 'running',
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          tabId: tabA,
          turnCount: 1,
          maxTurns: 3,
        },
        updatedAt: ts,
      });
      repo.upsertTask({
        ...taskB,
        status: 'running',
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          tabId: tabB,
          turnCount: 1,
          maxTurns: 3,
        },
        updatedAt: ts,
      });

      const polled = await service.pollCloudTasks('proj-iso', created.wave.id, {});
      assert.equal(polled.results.length, 2);
      const resA = polled.results.find((r) => r.taskId === taskA.id);
      const resB = polled.results.find((r) => r.taskId === taskB.id);
      assert.equal(resA?.status, 'running');
      assert.match(resA?.message ?? '', /human control|采样失败/i);
      assert.equal(resB?.status, 'needs_approval');
    } finally {
      fixture.cleanup();
    }
  });

  test('sendCloudFollowUpPrompt rejects auth wall before typing and throws CLOUD_SEND_NOT_FOUND when submit cannot proceed', async () => {
    const typedCalls: CloudSessionDriverCall[] = [];
    const authDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_type') typedCalls.push(call);
        return {
          text: 'url: https://accounts.google.com/v3/signin\n- textbox "Email" [editable] [ref=r1-1]',
        };
      },
    };
    await assert.rejects(
      () =>
        sendCloudFollowUpPrompt({
          tabId: '66666666-6666-4666-8666-666666666661',
          promptText: 'secret test logs',
          provider: geminiWebProvider,
          driver: authDriver,
          turnCount: 0,
          maxTurns: 3,
          postTypeDelayMs: 0,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'CLOUD_AUTH_REQUIRED',
    );
    assert.equal(typedCalls.length, 0);

    const noSendProvider = { ...geminiWebProvider, submitViaEnterFallback: false };
    const noSendDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as Record<string, unknown> | undefined;
          if (find?.editable) {
            return {
              text: 'url: https://gemini.google.com/app/s1\n- textbox [editable] [ref=r2-1]',
            };
          }
          return { text: 'url: https://gemini.google.com/app/s1\n(no matching elements)' };
        }
        return { text: 'ok' };
      },
    };
    await assert.rejects(
      () =>
        sendCloudFollowUpPrompt({
          tabId: '66666666-6666-4666-8666-666666666662',
          promptText: 'retry',
          provider: noSendProvider,
          driver: noSendDriver,
          turnCount: 0,
          maxTurns: 3,
          postTypeDelayMs: 0,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'CLOUD_SEND_NOT_FOUND',
    );
  });

  test('UT-04 & SSE: sendTaskFollowUp enforces inFlightLaunch mutex and lifecycle actions emit onMutation', async () => {
    const repo = createMemoryRepo();
    const mutations: string[] = [];
    let releaseFirstFollowUp: (() => void) | null = null;
    const firstEntered = new Promise<void>((resolve) => {
      releaseFirstFollowUp = resolve;
    });
    let unblockFirst: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      unblockFirst = resolve;
    });

    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/tmp/nonexistent',
      resolveBaseCommit: async () => 'deadbeef0000',
      hooks: {
        onMutation: (_projectId, _waveId, reason) => {
          mutations.push(reason);
        },
      },
      createDriver: () => ({
        async invoke(call) {
          if (call.name === 'browser_snapshot') {
            if (call.args.rootRef === 'r9-1') {
              return {
                text: 'url: https://gemini.google.com/app/s9\n- textbox "Ask" [editable] [ref=r9-1]',
              };
            }
            const find = call.args.find as Record<string, unknown> | undefined;
            if (find?.editable) {
              releaseFirstFollowUp?.();
              await gate;
              return {
                text: 'url: https://gemini.google.com/app/s9\n- textbox "Ask" [editable] [ref=r9-1]',
              };
            }
            return { text: 'url: https://gemini.google.com/app/s9\n- button "Send" [ref=r9-2]' };
          }
          return { text: 'ok' };
        },
      }),
    });

    const detail = await service.createWave({
      projectId: 'proj-mutex',
      title: 'Mutex Wave',
      parentBranch: 'main',
      tasks: [
        {
          title: 'Task A',
          branchName: 'feat/task-a',
          executor: 'cloud-web',
          exclusivePaths: ['src/a.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'Do A',
          dependsOnTaskIds: [],
        },
      ],
    });
    const task = detail.tasks[0];
    assert.ok(task);
    repo.upsertTask({
      ...task,
      status: 'running',
      cloudBinding: {
        providerId: 'gemini-web',
        entryUrl: 'https://gemini.google.com/app',
        sessionKind: 'chat',
        launchMode: 'auto-send',
        repoConnected: true,
        tabId: '44444444-4444-4444-8444-444444444444',
        turnCount: 1,
        maxTurns: 3,
      },
    });

    const p1 = service.sendTaskFollowUp('proj-mutex', detail.wave.id, task.id, {
      promptText: 'First follow up',
    });
    await firstEntered;

    await assert.rejects(
      () =>
        service.sendTaskFollowUp('proj-mutex', detail.wave.id, task.id, {
          promptText: 'Concurrent second follow up',
        }),
      (err: unknown) => err instanceof AppError && err.code === 'BRANCH_LAUNCH_IN_FLIGHT',
    );

    unblockFirst?.();
    await p1;

    service.updateTaskStatus('proj-mutex', detail.wave.id, task.id, 'ready_for_verify');
    service.closeTask('proj-mutex', detail.wave.id, task.id);
    service.reopenTask('proj-mutex', detail.wave.id, task.id);

    assert.ok(mutations.includes('follow_up'));
    assert.ok(mutations.includes('status_updated'));
    assert.ok(mutations.includes('task_closed'));
    assert.ok(mutations.includes('task_reopened'));
  });

  test('dispatchDesignDocDelta respects inFlightLaunch mutex and pollCloudTasks cancels stagger sleep on abort', async () => {
    const repo = createMemoryRepo();
    let blockedOnce = false;
    let unblockFollowUp: (() => void) | undefined;
    const followUpGate = new Promise<void>((resolve) => {
      unblockFollowUp = resolve;
    });
    let followUpEntered: (() => void) | undefined;
    const enteredPromise = new Promise<void>((resolve) => {
      followUpEntered = resolve;
    });

    const service = createBranchOrchestrationService({
      repo,
      resolveProjectRoot: () => '/tmp/repo-minor',
      resolveBaseCommit: async () => 'abc1234',
      createDriver: () => ({
        async invoke(call) {
          if (call.name === 'browser_snapshot') {
            if (call.args.rootRef === 'r10-1') {
              return {
                text: 'url: https://gemini.google.com/app/s10\n- textbox "Ask" [editable] [ref=r10-1]',
              };
            }
            const find = call.args.find as Record<string, unknown> | undefined;
            if (find?.editable && !blockedOnce) {
              blockedOnce = true;
              followUpEntered?.();
              await followUpGate;
              return {
                text: 'url: https://gemini.google.com/app/s10\n- textbox "Ask" [editable] [ref=r10-1]',
              };
            }
            return { text: 'url: https://gemini.google.com/app/s10\n- button "Send" [ref=r10-2]' };
          }
          return { text: 'ok' };
        },
      }),
    });

    const detail = await service.createWave({
      projectId: 'proj-minor',
      title: 'Minor Cleanup Wave',
      parentBranch: 'main',
      tasks: [
        {
          title: 'Task 1',
          branchName: 'feat/task-1',
          executor: 'cloud-web',
          exclusivePaths: ['src/1.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'Do 1',
          dependsOnTaskIds: [],
        },
        {
          title: 'Task 2',
          branchName: 'feat/task-2',
          executor: 'cloud-web',
          exclusivePaths: ['src/2.ts'],
          sharedAppendPaths: [],
          verificationCommands: [],
          promptText: 'Do 2',
          dependsOnTaskIds: [],
        },
      ],
    });
    const [task1, task2] = detail.tasks;
    assert.ok(task1);
    assert.ok(task2);
    repo.upsertTask({
      ...task1,
      status: 'running',
      cloudBinding: {
        providerId: 'gemini-web',
        entryUrl: 'https://gemini.google.com/app',
        sessionKind: 'chat',
        launchMode: 'auto-send',
        repoConnected: true,
        tabId: '55555555-5555-4555-8555-555555555555',
        turnCount: 1,
        maxTurns: 3,
      },
    });
    repo.upsertTask({
      ...task2,
      status: 'running',
      cloudBinding: {
        providerId: 'gemini-web',
        entryUrl: 'https://gemini.google.com/app',
        sessionKind: 'chat',
        launchMode: 'auto-send',
        repoConnected: true,
        tabId: '66666666-6666-4666-8666-666666666666',
        turnCount: 1,
        maxTurns: 3,
      },
    });

    // 1) dispatchDesignDocDelta returns per-item contention error while sendTaskFollowUp holds inFlightLaunch
    const pFollowUp = service.sendTaskFollowUp('proj-minor', detail.wave.id, task1.id, {
      promptText: 'Follow up holding mutex',
    });
    await enteredPromise;

    const deltaResult = await service.dispatchDesignDocDelta('proj-minor', detail.wave.id, {
      items: [{ taskId: task1.id, promptText: 'Delta update during follow-up' }],
      extendMaxTurns: true,
    });
    assert.equal(deltaResult.results.length, 1);
    assert.equal(deltaResult.results[0]?.ok, false);
    assert.match(deltaResult.results[0]?.error ?? '', /正在发射或发送追问中/);

    unblockFollowUp?.();
    await pFollowUp;

    // 2) pollCloudTasks cancels taskStaggerMs immediately on AbortSignal
    const ac = new AbortController();
    const startMs = Date.now();
    const timer = setTimeout(() => ac.abort(new Error('cancelled')), 30);
    try {
      await assert.rejects(
        () =>
          service.pollCloudTasks('proj-minor', detail.wave.id, {}, ac.signal, {
            taskStaggerMs: 5_000,
            skipGitFetch: true,
          }),
        /cancelled|AbortError/,
      );
    } finally {
      clearTimeout(timer);
    }
    const elapsedMs = Date.now() - startMs;
    assert.ok(elapsedMs < 1_000, `expected stagger abort in <1000ms, took ${elapsedMs}ms`);
  });

  test('pollCloudTasks with captureThumbnails refreshes ready_for_verify thumbnails without regressing status and surfaces human-control errors', async () => {
    const fixture = await setupRemoteGitFixture();
    const repo = createMemoryRepo();
    const tabReady = '66666666-6666-4666-8666-666666666661';
    const tabHuman = '66666666-6666-4666-8666-666666666662';
    const tabFailShot = '66666666-6666-4666-8666-666666666663';

    const driver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.tabId === tabHuman) {
          throw new Error('浏览器由用户控制。');
        }
        if (call.tabId === tabFailShot && call.name === 'browser_take_screenshot') {
          throw new Error('capture failed');
        }
        if (call.tabId === tabReady && call.name === 'browser_take_screenshot') {
          return { png: 'iVBORw0KGgo=' };
        }
        return {
          text: 'url: https://gemini.google.com/app/s-ready\n- textbox "Prompt" [editable] [ref=r1-1]',
        };
      },
    };

    try {
      const service = createBranchOrchestrationService({
        repo,
        resolveProjectRoot: () => fixture.repoDir,
        resolveWorktreeRoot: () => fixture.worktreeRoot,
        createDriver: () => driver,
      });
      const created = await service.createWave({
        projectId: 'proj-thumb',
        title: 'Monitor Thumb Wave',
        parentBranch: 'main',
        tasks: [
          {
            title: 'Ready Ok',
            branchName: 'feat/thumb-ready',
            executor: 'cloud-web',
            exclusivePaths: ['src/r/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'r',
            dependsOnTaskIds: [],
          },
          {
            title: 'Ready Human',
            branchName: 'feat/thumb-human',
            executor: 'cloud-web',
            exclusivePaths: ['src/h/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'h',
            dependsOnTaskIds: [],
          },
          {
            title: 'Ready Shot Fail',
            branchName: 'feat/thumb-fail',
            executor: 'cloud-web',
            exclusivePaths: ['src/f/**'],
            sharedAppendPaths: [],
            verificationCommands: [],
            promptText: 'f',
            dependsOnTaskIds: [],
          },
        ],
      });

      const ts = new Date().toISOString();
      const bind = (branchName: string, tabId: string) => {
        const t = created.tasks.find((item) => item.branchName === branchName);
        assert.ok(t);
        repo.upsertTask({
          ...t,
          status: 'ready_for_verify',
          cloudBinding: {
            providerId: 'gemini-web',
            entryUrl: geminiWebProvider.entryUrl,
            sessionKind: 'task',
            launchMode: 'auto-send',
            repoConnected: true,
            tabId,
            turnCount: 1,
            maxTurns: 3,
          },
          updatedAt: ts,
        });
        return t;
      };

      const taskReady = bind('feat/thumb-ready', tabReady);
      const taskHuman = bind('feat/thumb-human', tabHuman);
      const taskFail = bind('feat/thumb-fail', tabFailShot);

      // Default poll (captureThumbnails omitted/false) skips already-settled ready_for_verify tasks
      const defaultPoll = await service.pollCloudTasks('proj-thumb', created.wave.id, {
        captureThumbnails: false,
      });
      assert.equal(defaultPoll.results.length, 0);

      // Monitor wall manual poll (captureThumbnails: true) includes ready_for_verify tasks,
      // captures thumbnails without regressing status, and isolates human-control errors.
      const monitorPoll = await service.pollCloudTasks('proj-thumb', created.wave.id, {
        captureThumbnails: true,
      });
      assert.equal(monitorPoll.results.length, 3);

      const resReady = monitorPoll.results.find((r) => r.taskId === taskReady.id);
      assert.equal(resReady?.status, 'ready_for_verify');
      assert.equal(resReady?.thumbnailDataUrl, 'data:image/png;base64,iVBORw0KGgo=');
      assert.equal(resReady?.pollErrorKind, undefined);

      const resHuman = monitorPoll.results.find((r) => r.taskId === taskHuman.id);
      assert.equal(resHuman?.status, 'ready_for_verify');
      assert.equal(resHuman?.pollErrorKind, 'human_controlled');
      assert.equal(resHuman?.thumbnailDataUrl, undefined);

      const resFail = monitorPoll.results.find((r) => r.taskId === taskFail.id);
      assert.equal(resFail?.status, 'ready_for_verify');
      assert.equal(resFail?.thumbnailDataUrl, undefined);
      assert.match(resFail?.message ?? '', /缩略图/);
    } finally {
      fixture.cleanup();
    }
  });
});

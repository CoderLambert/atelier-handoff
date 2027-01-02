/**
 * @file 覆盖并行分支编排独立后台调度器与有效事件门控的自动化单测（UT-05 ~ UT-10）。
 * @implementation 使用内存仓库与可控虚拟时钟验证自动启停与优雅停机、分层动态退避与高负载跳过 fetch、prefilled 防误判、冷启动保护与分场景 stalled、人工接管暂停与标签失联自愈、4 类有效事件指纹去重及降级开关。
 * @updated 2027-01-02T11:15:47+08:00
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type {
  BranchTaskCard,
  BranchTaskStatus,
  CloudTaskPollResult,
  OrchestrationWave,
} from '../../shared/branch-orchestration/index.js';
import { createBranchWaveScheduler } from '../../server/modules/branch-orchestration/scheduler/scheduler.js';
import { classifyBrowserPollError } from '../../server/modules/branch-orchestration/cloud/watcher-snapshot.js';

function makeWave(overrides: Partial<OrchestrationWave> = {}): OrchestrationWave {
  const now = '2026-12-23T00:00:00.000Z';
  return {
    id: overrides.id ?? 'wave-1',
    projectId: overrides.projectId ?? 'proj-1',
    title: overrides.title ?? 'Wave 1',
    parentBranch: overrides.parentBranch ?? 'main',
    baseCommit: overrides.baseCommit ?? 'abc1234',
    status: overrides.status ?? 'active',
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    ...overrides,
  };
}

function makeTask(overrides: Partial<BranchTaskCard> = {}): BranchTaskCard {
  const now = '2026-12-23T00:00:00.000Z';
  return {
    id: overrides.id ?? 'task-1',
    waveId: overrides.waveId ?? 'wave-1',
    title: overrides.title ?? 'Task 1',
    branchName: overrides.branchName ?? 'feat/task-1',
    baseCommit: overrides.baseCommit ?? 'abc1234',
    promptText: overrides.promptText ?? 'Implement feature',
    executor: overrides.executor ?? 'cloud-web',
    status: overrides.status ?? 'running',
    exclusivePaths: overrides.exclusivePaths ?? ['src/a.ts'],
    sharedAppendPaths: overrides.sharedAppendPaths ?? [],
    dependsOnTaskIds: overrides.dependsOnTaskIds ?? [],
    verificationCommands: overrides.verificationCommands ?? [],
    cloudBinding: overrides.cloudBinding ?? {
      providerId: 'gemini-web',
      entryUrl: 'https://gemini.google.com/app',
      sessionKind: 'task',
      launchMode: 'auto-send',
      repoConnected: true,
      tabId: 'tab-1',
      sessionUrl: 'https://gemini.google.com/app/session-1',
      turnCount: 1,
      maxTurns: 3,
    },
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
    ...overrides,
  };
}

function makeMemoryRepo(initialWaves: OrchestrationWave[], initialTasks: BranchTaskCard[]) {
  const waves = new Map(initialWaves.map((w) => [w.id, { ...w }]));
  const tasks = new Map(initialTasks.map((t) => [t.id, { ...t }]));
  return {
    waves,
    tasks,
    listActiveWaves: () => [...waves.values()].filter((w) => w.status !== 'archived'),
    listTasksByWave: (waveId: string) => [...tasks.values()].filter((t) => t.waveId === waveId),
  };
}

describe('BranchWaveScheduler (UT-05 ~ UT-10)', () => {
  test('UT-05: auto-starts when active tasks exist, stops timer when all terminal, and stop() cleanly cancels', async () => {
    const wave = makeWave();
    const task = makeTask({ status: 'running' });
    const repo = makeMemoryRepo([wave], [task]);

    let pollCount = 0;
    const scheduler = createBranchWaveScheduler({
      repo,
      service: {
        async pollCloudTasks(_projectId, waveId) {
          pollCount += 1;
          const current = repo.tasks.get(task.id)!;
          return {
            waveId,
            polledAt: new Date().toISOString(),
            results: [
              {
                taskId: current.id,
                branchName: current.branchName,
                previousStatus: current.status,
                status: current.status,
                settled: false,
                settledDurationMs: 0,
                pendingApproval: null,
                message: 'running',
                digest: `d-${pollCount}`,
                stopButtonPresent: true,
                inputEditable: false,
              },
            ],
            detail: { wave, tasks: [current], conflicts: [] },
          };
        },
      },
      activeIntervalMs: 50,
      backoffIntervalMs: 100,
    });

    scheduler.start();
    assert.equal(scheduler.isRunning(), true);
    await scheduler.runOnce();
    assert.equal(pollCount, 1);

    // Move task to terminal state -> timer clears automatically
    repo.tasks.set(task.id, { ...task, status: 'merged' });
    await scheduler.runOnce();
    assert.equal(scheduler.isRunning(), false);

    // Graceful stop leaves no active timer
    await scheduler.stop();
    assert.equal(scheduler.isRunning(), false);
  });

  test('UT-06: adaptive backoff 15s -> 30s after 4 unchanged rounds, reset on activity, and heavy op skips git fetch', async () => {
    const wave = makeWave();
    const task = makeTask({ status: 'running' });
    const repo = makeMemoryRepo([wave], [task]);
    const skipGitFetchCalls: Array<boolean | undefined> = [];

    const scheduler = createBranchWaveScheduler({
      repo,
      service: {
        async pollCloudTasks(_projectId, waveId, _req, _sig, internal) {
          skipGitFetchCalls.push(internal?.skipGitFetch);
          return {
            waveId,
            polledAt: new Date().toISOString(),
            results: [
              {
                taskId: task.id,
                branchName: task.branchName,
                previousStatus: 'running',
                status: 'running',
                settled: false,
                settledDurationMs: 0,
                pendingApproval: null,
                message: 'unchanged',
                digest: 'same-digest',
                stopButtonPresent: true,
                inputEditable: false,
              },
            ],
            detail: { wave, tasks: [task], conflicts: [] },
          };
        },
      },
      activeIntervalMs: 15_000,
      backoffIntervalMs: 30_000,
      noChangeThreshold: 4,
    });

    assert.equal(scheduler.getCurrentIntervalMs(wave.projectId), 15_000);
    for (let i = 0; i < 4; i += 1) {
      await scheduler.runOnce();
    }
    assert.equal(scheduler.getCurrentIntervalMs(wave.projectId), 30_000);

    // Activity resets backoff to 15s
    scheduler.notifyActivity(wave.projectId, wave.id, { resetBackoff: true });
    assert.equal(scheduler.getCurrentIntervalMs(wave.projectId), 15_000);

    // Heavy op -> 30s backoff + skipGitFetch: true
    scheduler.enterHeavyOperation(wave.projectId);
    assert.equal(scheduler.getCurrentIntervalMs(wave.projectId), 30_000);
    await scheduler.runOnce();
    assert.equal(skipGitFetchCalls.at(-1), true);
    scheduler.leaveHeavyOperation(wave.projectId);
    assert.equal(scheduler.getCurrentIntervalMs(wave.projectId), 15_000);
    await scheduler.stop();
  });

  test('UT-07: prefilled task stays prefilled when silent, and promotes to running when stop button appears', async () => {
    const wave = makeWave();
    const task = makeTask({ status: 'prefilled' });
    const repo = makeMemoryRepo([wave], [task]);
    let phase = 1;

    const scheduler = createBranchWaveScheduler({
      repo,
      service: {
        async pollCloudTasks(_projectId, waveId, _req, _sig, internal) {
          assert.equal(internal?.includePrefilled, true);
          const current = repo.tasks.get(task.id)!;
          if (phase === 1) {
            // Silent prefilled -> stays prefilled, never ready_for_verify
            return {
              waveId,
              polledAt: new Date().toISOString(),
              results: [
                {
                  taskId: task.id,
                  branchName: task.branchName,
                  previousStatus: 'prefilled',
                  status: 'prefilled',
                  settled: false,
                  settledDurationMs: 20_000,
                  pendingApproval: null,
                  message: 'still prefilled',
                  digest: 'draft-only',
                  stopButtonPresent: false,
                  inputEditable: true,
                },
              ],
              detail: { wave, tasks: [current], conflicts: [] },
            };
          }
          // Phase 2: stop button appeared -> promoted to running
          const next = { ...current, status: 'running' as BranchTaskStatus };
          repo.tasks.set(task.id, next);
          return {
            waveId,
            polledAt: new Date().toISOString(),
            results: [
              {
                taskId: task.id,
                branchName: task.branchName,
                previousStatus: 'prefilled',
                status: 'running',
                settled: false,
                settledDurationMs: 0,
                pendingApproval: null,
                message: 'started running',
                digest: 'gen-1',
                stopButtonPresent: true,
                inputEditable: false,
              },
            ],
            detail: { wave, tasks: [next], conflicts: [] },
          };
        },
      },
    });

    await scheduler.runOnce();
    assert.equal(repo.tasks.get(task.id)?.status, 'prefilled');
    assert.equal(scheduler.getActionableEvents(wave.projectId).length, 0);

    phase = 2;
    await scheduler.runOnce();
    assert.equal(repo.tasks.get(task.id)?.status, 'running');
    assert.equal(scheduler.getActionableEvents(wave.projectId).length, 0);
    await scheduler.stop();
  });

  test('UT-08: cold start ignores stale DB updatedAt, triggers stalled at 9m (with stop) or 3m (frozen), clears on progress', async () => {
    let clock = 1_700_000_000_000;
    const wave = makeWave();
    // Stale updatedAt from 2 hours ago in DB
    const task = makeTask({ status: 'running', updatedAt: '2026-12-20T00:00:00.000Z' });
    const repo = makeMemoryRepo([wave], [task]);

    let digest = 'digest-1';
    let stopButtonPresent = true;
    let inputEditable = false;

    const scheduler = createBranchWaveScheduler({
      repo,
      nowMs: () => clock,
      stalledWithStopButtonMs: 540_000,
      stalledFrozenMs: 180_000,
      service: {
        async pollCloudTasks(_projectId, waveId) {
          return {
            waveId,
            polledAt: new Date(clock).toISOString(),
            results: [
              {
                taskId: task.id,
                branchName: task.branchName,
                previousStatus: 'running',
                status: 'running',
                settled: false,
                settledDurationMs: 0,
                pendingApproval: null,
                message: 'running',
                digest,
                stopButtonPresent,
                inputEditable,
              },
            ],
            detail: { wave, tasks: [task], conflicts: [] },
          };
        },
      },
    });

    // Cold start first observation -> NOT stalled despite old DB updatedAt
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, false);

    // Advance 8 minutes with stop button -> still not stalled
    clock += 480_000;
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, false);

    // Advance to 9m+ -> stalled triggers once
    clock += 70_000;
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, true);
    assert.equal(
      scheduler.getActionableEvents(wave.projectId).filter((e) => e.kind === 'stalled').length,
      1,
    );

    // Digest changes -> stalled clears
    digest = 'digest-2';
    clock += 15_000;
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, false);

    // Frozen state (no stop button, input not editable) -> 3m triggers stalled
    stopButtonPresent = false;
    inputEditable = false;
    clock += 185_000;
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, true);
    await scheduler.stop();
  });

  test('UT-09: human control pauses without lastError/stalled, tabDetached stops retries and self-heals on new tabId', async () => {
    let clock = 1_700_000_000_000;
    const wave = makeWave();
    const task = makeTask({ status: 'running' });
    const repo = makeMemoryRepo([wave], [task]);

    assert.equal(classifyBrowserPollError(new Error('浏览器由用户控制')), 'human_controlled');
    assert.equal(classifyBrowserPollError(new Error('该标签不属于当前项目。')), 'tab_detached');

    let pollErrorKind: CloudTaskPollResult['pollErrorKind'] = 'human_controlled';
    let pollCalls = 0;

    const scheduler = createBranchWaveScheduler({
      repo,
      nowMs: () => clock,
      stalledWithStopButtonMs: 540_000,
      service: {
        async pollCloudTasks(_projectId, waveId) {
          pollCalls += 1;
          return {
            waveId,
            polledAt: new Date(clock).toISOString(),
            results: [
              {
                taskId: task.id,
                branchName: task.branchName,
                previousStatus: 'running',
                status: 'running',
                settled: false,
                settledDurationMs: 0,
                pendingApproval: null,
                message: pollErrorKind === 'human_controlled' ? '浏览器由用户控制' : 'ok',
                pollErrorKind,
              },
            ],
            detail: { wave, tasks: [repo.tasks.get(task.id)!], conflicts: [] },
          };
        },
      },
    });

    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).pausedByHuman, true);
    assert.equal(scheduler.getRuntimeMeta(task.id).lastError, null);
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, false);

    // Even after 15 minutes while human-controlled, must NOT mark stalled
    clock += 900_000;
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).stalled, false);
    assert.equal(scheduler.getActionableEvents(wave.projectId).length, 0);

    // Now tab closed -> tabDetached stops further polls
    pollErrorKind = 'tab_detached';
    await scheduler.runOnce();
    assert.equal(scheduler.getRuntimeMeta(task.id).tabDetached, true);
    const countAfterDetach = pollCalls;
    await scheduler.runOnce();
    assert.equal(pollCalls, countAfterDetach, 'tabDetached task must not be polled again');

    // User rebinds new tabId -> self-heals
    repo.tasks.set(task.id, {
      ...task,
      cloudBinding: { ...task.cloudBinding!, tabId: 'tab-2' },
    });
    scheduler.notifyActivity(wave.projectId, wave.id);
    assert.equal(scheduler.getRuntimeMeta(task.id).tabDetached, false);
    pollErrorKind = undefined;
    await scheduler.runOnce();
    assert.equal(pollCalls, countAfterDetach + 1);
    await scheduler.stop();
  });

  test('UT-10: ActionableEvent gate suppresses running progress and deduplicates 4 event classes by fingerprint', async () => {
    const wave = makeWave();
    const task = makeTask({ status: 'running' });
    const repo = makeMemoryRepo([wave], [task]);

    let nextResult: CloudTaskPollResult = {
      taskId: task.id,
      branchName: task.branchName,
      previousStatus: 'running',
      status: 'running',
      settled: false,
      settledDurationMs: 0,
      pendingApproval: null,
      message: 'streaming',
      digest: 'd1',
      stopButtonPresent: true,
    };

    const scheduler = createBranchWaveScheduler({
      repo,
      service: {
        async pollCloudTasks(_projectId, waveId) {
          repo.tasks.set(task.id, { ...repo.tasks.get(task.id)!, status: nextResult.status });
          return {
            waveId,
            polledAt: new Date().toISOString(),
            results: [nextResult],
            detail: { wave, tasks: [repo.tasks.get(task.id)!], conflicts: [] },
          };
        },
      },
    });

    // Running progress -> 0 events
    await scheduler.runOnce();
    assert.equal(scheduler.getActionableEvents(wave.projectId).length, 0);

    // 1. needs_approval -> 1 event even across repeated polls with same approval.id
    nextResult = {
      ...nextResult,
      status: 'needs_approval',
      pendingApproval: {
        id: 'appr-1',
        summary: 'Run npm test',
        riskLevel: 'low',
        actions: [{ role: 'button', name: 'Approve', kind: 'approve' }],
        detectedAt: new Date().toISOString(),
      },
    };
    await scheduler.runOnce();
    await scheduler.runOnce();
    assert.equal(
      scheduler.getActionableEvents(wave.projectId).filter((e) => e.kind === 'needs_approval')
        .length,
      1,
    );

    // A second request with identical controls must notify again after resuming.
    const previousCard = nextResult;
    nextResult = {
      ...nextResult,
      previousStatus: 'needs_approval',
      status: 'running',
      pendingApproval: null,
    };
    await scheduler.runOnce();
    nextResult = previousCard;
    await scheduler.runOnce();
    await scheduler.runOnce();
    assert.equal(
      scheduler.getActionableEvents(wave.projectId).filter((e) => e.kind === 'needs_approval')
        .length,
      2,
    );

    // 2. needs_human_auth -> deduped by authHost
    nextResult = {
      ...nextResult,
      previousStatus: 'needs_approval',
      status: 'needs_human_auth',
      pendingApproval: null,
      authHost: 'accounts.google.com',
    };
    await scheduler.runOnce();
    await scheduler.runOnce();
    assert.equal(
      scheduler.getActionableEvents(wave.projectId).filter((e) => e.kind === 'needs_human_auth')
        .length,
      1,
    );

    // 3. ready_for_verify -> deduped by commitSha
    nextResult = {
      ...nextResult,
      previousStatus: 'needs_human_auth',
      status: 'ready_for_verify',
      newCommit: 'deadbeef1234',
    };
    await scheduler.runOnce();
    assert.equal(
      scheduler.getActionableEvents(wave.projectId).filter((e) => e.kind === 'ready_for_verify')
        .length,
      1,
    );

    // pollNow respects cooldown when requested
    const first = await scheduler.pollNow(wave.projectId, wave.id, { respectCooldown: true });
    assert.equal(first.refreshed, true);
    const second = await scheduler.pollNow(wave.projectId, wave.id, { respectCooldown: true });
    assert.equal(second.refreshed, false);
    assert.ok(second.cooldownRemainingSec > 0);
    await scheduler.stop();
  });

  test('emergency kill switch enabled:false keeps timer completely silent while pollNow works', async () => {
    const wave = makeWave();
    const task = makeTask({ status: 'running' });
    const repo = makeMemoryRepo([wave], [task]);
    let polls = 0;

    const scheduler = createBranchWaveScheduler({
      repo,
      enabled: false,
      service: {
        async pollCloudTasks(_projectId, waveId) {
          polls += 1;
          return {
            waveId,
            polledAt: new Date().toISOString(),
            results: [],
            detail: { wave, tasks: [task], conflicts: [] },
          };
        },
      },
    });
    scheduler.start();
    assert.equal(scheduler.isRunning(), false);
    const manual = await scheduler.pollNow(wave.projectId, wave.id);
    assert.equal(manual.refreshed, true);
    assert.equal(polls, 1);
    await scheduler.stop();
  });
});

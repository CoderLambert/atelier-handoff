/**
 * @file 覆盖脚本定时任务执行器、变更检测、回调触发与 SQLite v26 调度的单元测试。
 * @implementation 使用临时项目目录与真实 SQLite 迁移验证子进程执行、工作目录防越界、超时终止、64KB 截断、on_change 哈希比对及链式回调。
 * @updated 2026-12-02T07:35:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  computeScriptOutputHash,
  resolveScriptCwd,
  runScheduledScript,
} from '../server/modules/schedules/script-runner.js';
import {
  shouldNotifyScheduledRun,
  shouldTriggerScriptCallback,
} from '../server/modules/schedules/scheduler.js';
import { createSchedulesRuntime } from '../server/modules/schedules/index.js';
import { Store } from '../server/store.js';

function createTempDir(prefix: string) {
  return mkdtempSync(join(tmpdir(), prefix));
}

test('resolveScriptCwd allows project root and subdirectories, rejects traversal and absolute paths', () => {
  const root = createTempDir('atelier-script-cwd-');
  try {
    mkdirSync(join(root, 'scripts'));
    assert.equal(resolveScriptCwd(root, null), root);
    assert.equal(resolveScriptCwd(root, ''), root);
    assert.equal(resolveScriptCwd(root, 'scripts'), join(root, 'scripts'));
    assert.throws(() => resolveScriptCwd(root, '../outside'), /不能越界/);
    assert.throws(() => resolveScriptCwd(root, '/etc'), /相对项目根目录/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('runScheduledScript captures stdout/stderr, truncates over limit, and enforces timeout', async () => {
  const root = createTempDir('atelier-script-run-');
  try {
    const ok = await runScheduledScript({
      script: 'printf "issue-1\\nissue-2\\n"; echo "warn" >&2',
      projectRoot: root,
    });
    assert.equal(ok.exitCode, 0);
    assert.equal(ok.timedOut, false);
    assert.equal(ok.error, null);
    assert.equal(ok.stdout.trim(), 'issue-1\nissue-2');
    assert.equal(ok.stderr.trim(), 'warn');
    assert.equal(ok.outputTruncated, false);

    const truncated = await runScheduledScript({
      script: 'head -c 256 /dev/zero | tr "\\0" "a"',
      projectRoot: root,
      maxOutputBytes: 64,
    });
    assert.equal(truncated.exitCode, 0);
    assert.equal(truncated.outputTruncated, true);
    assert.equal(Buffer.byteLength(truncated.stdout, 'utf8'), 64);

    const timedOut = await runScheduledScript({
      script: 'sleep 5',
      projectRoot: root,
      timeoutMs: 200,
    });
    assert.equal(timedOut.timedOut, true);
    assert.ok(timedOut.error?.includes('超时'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('on_change notification and script callback predicates behave deterministically', () => {
  assert.equal(computeScriptOutputHash('a\r\nb\n'), computeScriptOutputHash('a\nb'));
  assert.equal(shouldNotifyScheduledRun('on_change', true, 'same', false), false);
  assert.equal(shouldNotifyScheduledRun('on_change', true, 'diff', true), true);
  assert.equal(shouldNotifyScheduledRun('on_change', false, '', null), true);

  assert.equal(shouldTriggerScriptCallback('on_error', true, 'ok', true), false);
  assert.equal(shouldTriggerScriptCallback('on_error', false, 'err', null), true);
  assert.equal(shouldTriggerScriptCallback('on_change', true, 'same', false), false);
  assert.equal(shouldTriggerScriptCallback('on_change', true, 'new', true), true);
  assert.equal(shouldTriggerScriptCallback('on_attention', true, 'ATTENTION: new issue', false), true);
  assert.equal(shouldTriggerScriptCallback('always', true, 'ok', false), true);
});

test('scheduler runs script tasks without creating sessions, tracks outputChanged, and chains callbacks', async () => {
  const dataDir = createTempDir('atelier-sched-db-');
  const projectDir = createTempDir('atelier-sched-proj-');
  const store = new Store(dataDir);
  let sessionCreatedCount = 0;
  let telegramNotifications = 0;
  const chainedInputs: string[] = [];

  try {
    const nowIso = new Date().toISOString();
    const project = store.put('projects', {
      id: 'proj-script-test',
      name: 'Demo Repo',
      path: projectDir,
      branch: 'main',
      available: true,
      createdAt: nowIso,
    });
    const runtime = createSchedulesRuntime({
      store,
      agents: { requireReady: () => { throw new Error('unused'); } },
      nativeExecution: true,
      sameSessionRunning: () => false,
      isShuttingDown: () => false,
    });

    const aiTask = runtime.service.create({
      projectId: project.id,
      executorKind: 'agent',
      slug: 'triage-ai',
      title: 'AI Triage',
      prompt: 'Analyze incoming script error',
      timing: { kind: 'manual' },
    });

    const scriptTask = runtime.service.create({
      projectId: project.id,
      executorKind: 'script',
      slug: 'sync-issues',
      title: 'Sync GitHub Issues',
      prompt: 'echo "open: #101"',
      timing: { kind: 'manual' },
      notifyPolicy: 'on_change',
      callbackCondition: 'on_error',
      callbackTaskId: aiTask.id,
      notifyTelegram: true,
    });

    assert.equal(runtime.service.list({ projectId: project.id, executorKind: 'script' }).length, 1);
    assert.equal(runtime.service.list({ projectId: project.id, executorKind: 'agent' }).length, 1);

    const scheduler = runtime.attach({
      createSession: async ({ projectId, title }) => {
        sessionCreatedCount += 1;
        const created = store.put('sessions', {
          id: `sess-${sessionCreatedCount}`,
          projectId,
          title: title ?? 'Schedule Session',
          origin: 'schedule',
          status: 'active',
          sdkSessionId: null,
          draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        store.projectSessionRefs.attach(projectId, created.id, nowIso);
        return created;
      },
      createRun: async (_sessionId, raw: unknown) => {
        chainedInputs.push((raw as { text: string }).text);
        return { run: null, queued: null } as never;
      },
      onTelegramNotify: () => {
        telegramNotifications += 1;
      },
    });

    // First run: outputChanged === true -> notifies Telegram, does NOT chain on_error callback
    await scheduler.runNow(scriptTask.id);
    await scheduler.drainScripts();
    const runs1 = runtime.service.listRuns(scriptTask.id);
    assert.equal(runs1.length, 1);
    assert.equal(runs1[0]?.status, 'completed');
    assert.equal(runs1[0]?.exitCode, 0);
    assert.equal(runs1[0]?.outputChanged, true);
    assert.equal(sessionCreatedCount, 0);
    assert.equal(telegramNotifications, 1);
    assert.equal(chainedInputs.length, 0);

    // Second run with identical output: outputChanged === false -> silent
    await scheduler.runNow(scriptTask.id);
    await scheduler.drainScripts();
    const runs2 = runtime.service.listRuns(scriptTask.id);
    assert.equal(runs2.length, 2);
    assert.equal(runs2[0]?.outputChanged, false);
    assert.equal(telegramNotifications, 1);

    // Update script to fail -> triggers Telegram alert AND chains AI task callback
    const updated = runtime.service.update(scriptTask.id, {
      expectedUpdatedAt: runtime.service.get(scriptTask.id).updatedAt,
      prompt: 'echo "gh auth expired" >&2; exit 2',
    });
    await scheduler.runNow(updated.id);
    await scheduler.drainScripts();
    const runs3 = runtime.service.listRuns(scriptTask.id);
    assert.equal(runs3[0]?.status, 'failed');
    assert.equal(runs3[0]?.exitCode, 2);
    assert.equal(telegramNotifications, 2);
    assert.equal(chainedInputs.length, 1);
    assert.ok(chainedInputs[0]?.includes('gh auth expired'));

    await scheduler.stop();
  } finally {
    store.close();
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(projectDir, { recursive: true, force: true });
  }
});

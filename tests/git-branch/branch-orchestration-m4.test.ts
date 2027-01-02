/**
 * @file 验证 M4 CloudSessionWatcher 低频判停、语义审批指纹冒泡、追问回灌与缩略图采集。
 * @implementation 使用可控时钟、模拟 CDP 驱动与临时真实 Git 仓库覆盖静默判停、串行依赖门禁、单任务故障隔离发射、审批提取与服务层闭环。
 * @updated 2027-01-02T12:15:00+08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import type { BranchTaskCard, OrchestrationWave } from '#shared/branch-orchestration/index.js';
import type { BranchOrchestrationRepository } from '#server/db/repositories/branch-orchestration.js';
import { createCloudSessionWatcher } from '#server/modules/branch-orchestration/cloud/watcher.js';
import {
  remoteApproveLowRiskCloudAction,
  sendCloudFollowUpPrompt,
} from '#server/modules/branch-orchestration/cloud/remote-actions.js';
import {
  extractApprovalRequestFromSnapshot,
  normalizeSnapshotForDigest,
} from '#server/modules/branch-orchestration/cloud/watcher-snapshot.js';
import { createBranchOrchestrationService } from '#server/modules/branch-orchestration/service.js';
import { geminiWebProvider } from '#server/modules/cloud-sessions/providers.js';
import type {
  CloudSessionBrowserDriver,
  CloudSessionDriverCall,
} from '#server/modules/cloud-sessions/index.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

async function setupRemoteGitFixture() {
  const root = mkdtempSync(join(tmpdir(), 'atelier-m4-'));
  const bareDir = join(root, 'origin.git');
  const repoDir = join(root, 'repo');
  const worktreeRoot = join(root, 'managed-worktrees');
  mkdirSync(bareDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  mkdirSync(worktreeRoot, { recursive: true });

  await git(bareDir, ['init', '--bare', '--initial-branch=main']);
  await git(repoDir, ['init', '--initial-branch=main']);
  await git(repoDir, ['config', 'user.name', 'Atelier Test']);
  await git(repoDir, ['config', 'user.email', 'test@atelier.local']);
  await git(repoDir, ['remote', 'add', 'origin', bareDir]);

  writeFileSync(join(repoDir, 'README.md'), '# M4 Repo\n');
  await git(repoDir, ['add', '.']);
  await git(repoDir, ['commit', '-m', 'chore: initial']);
  await git(repoDir, ['push', '-u', 'origin', 'main']);
  const baseCommit = await git(repoDir, ['rev-parse', 'HEAD']);

  return {
    root,
    repoDir,
    worktreeRoot,
    baseCommit,
    async pushRemoteBranchCommit(branchName: string, filePath: string, content: string) {
      const workDir = join(
        root,
        `remote-pusher-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      );
      await git(root, ['clone', bareDir, workDir]);
      await git(workDir, ['config', 'user.name', 'Cloud Agent']);
      await git(workDir, ['config', 'user.email', 'cloud@atelier.local']);
      await git(workDir, ['checkout', '-B', branchName, 'origin/main']);
      const fullPath = join(workDir, filePath);
      mkdirSync(join(fullPath, '..'), { recursive: true });
      writeFileSync(fullPath, content);
      await git(workDir, ['add', '.']);
      await git(workDir, ['commit', '-m', `feat: ${branchName}`]);
      await git(workDir, ['push', '-u', 'origin', branchName]);
      const sha = await git(workDir, ['rev-parse', 'HEAD']);
      rmSync(workDir, { recursive: true, force: true });
      return sha;
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

function createMemoryRepo(): BranchOrchestrationRepository {
  const waves = new Map<string, OrchestrationWave>();
  const tasks = new Map<string, BranchTaskCard>();
  return {
    createWave(wave) {
      waves.set(wave.id, { ...wave });
      return { ...wave };
    },
    createWaveWithTasks(wave, initialTasks) {
      waves.set(wave.id, { ...wave });
      const created: BranchTaskCard[] = [];
      for (const task of initialTasks) {
        tasks.set(task.id, { ...task });
        created.push({ ...task });
      }
      return { wave: { ...wave }, tasks: created };
    },
    getWave(projectId, waveId) {
      const w = waves.get(waveId);
      return w && w.projectId === projectId ? { ...w } : undefined;
    },
    listActiveWaves() {
      return [...waves.values()].filter((w) => w.status !== 'archived');
    },
    listWavesByProject(projectId) {
      return [...waves.values()].filter((w) => w.projectId === projectId);
    },
    updateWaveBaseCommit(projectId, waveId, baseCommit, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave || wave.projectId !== projectId) return false;
      waves.set(waveId, { ...wave, baseCommit, updatedAt });
      return true;
    },
    updateWaveStatus(projectId, waveId, status, updatedAt, checkpointCommit) {
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.set(waveId, {
        ...w,
        status,
        updatedAt,
        checkpointCommit: checkpointCommit !== undefined ? checkpointCommit : w.checkpointCommit,
      });
      return true;
    },
    deleteWave(projectId, waveId) {
      const w = waves.get(waveId);
      if (!w || w.projectId !== projectId) return false;
      waves.delete(waveId);
      for (const [id, t] of tasks.entries()) {
        if (t.waveId === waveId) tasks.delete(id);
      }
      return true;
    },
    upsertTask(task) {
      tasks.set(task.id, { ...task });
      return { ...task };
    },
    getTask(waveId, taskId) {
      const t = tasks.get(taskId);
      return t && t.waveId === waveId ? { ...t } : undefined;
    },
    listTasksByWave(waveId) {
      return [...tasks.values()].filter((t) => t.waveId === waveId);
    },
    updateTaskStatus(waveId, taskId, status, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, status, updatedAt });
      return true;
    },
    bindTaskTicket(waveId, taskId, ticketId, updatedAt) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.set(taskId, { ...t, ticketId, updatedAt });
      return true;
    },
    updateWaveCoordinatorSession(waveId, coordinatorSessionId, updatedAt) {
      const wave = waves.get(waveId);
      if (!wave) return false;
      waves.set(waveId, { ...wave, coordinatorSessionId, updatedAt });
      return true;
    },
    appendEvent(input) {
      return {
        id: 1,
        waveId: input.waveId,
        taskId: input.taskId ?? null,
        category: input.category,
        kind: input.kind,
        actor: input.actor,
        title: input.title,
        summary: input.summary ?? null,
        commitSha: input.commitSha ?? null,
        logStreamId: input.logStreamId ?? null,
        sessionId: input.sessionId ?? null,
        payload: input.payload,
        createdAt: input.createdAt,
      };
    },
    listEventsByWave() {
      return { events: [], hasMore: false, nextBeforeId: null };
    },
    deleteTask(waveId, taskId) {
      const t = tasks.get(taskId);
      if (!t || t.waveId !== waveId) return false;
      tasks.delete(taskId);
      return true;
    },
  };
}

describe('M4 CloudSessionWatcher (3-signal >=10s settling, approval bubbling, follow-up)', () => {
  test('normalizeSnapshotForDigest strips transient refs while keeping content stable', () => {
    const a = 'url: https://gemini.google.com/app/abc1\n- paragraph [ref=r1-2] "Done implementing"';
    const b =
      'url: https://gemini.google.com/app/abc1\n- paragraph [ref=r9-42] "Done implementing"';
    assert.equal(normalizeSnapshotForDigest(a), normalizeSnapshotForDigest(b));
  });

  test('extractApprovalRequestFromSnapshot builds semantic fingerprint without transient refs and classifies risk', () => {
    const highRiskSnap = [
      'url: https://gemini.google.com/app/abc1',
      '- heading "Confirm git push --force to origin"',
      '- button "Approve" [ref=r3-12]',
      '- button "Reject" [ref=r3-13]',
    ].join('\n');

    const req = extractApprovalRequestFromSnapshot(highRiskSnap, '2026-12-23T02:30:00.000Z');
    assert.ok(req);
    assert.equal(req.riskLevel, 'high');
    assert.equal(req.actions.length, 2);
    assert.equal(req.actions[0]?.kind, 'approve');
    assert.equal(req.actions[1]?.kind, 'reject');
    assert.equal('ref' in (req.actions[0] as Record<string, unknown>), false);

    const lowRiskSnap = [
      'url: https://gemini.google.com/app/abc1',
      '- text "Run unit tests in sandbox?"',
      '- button "允许" [ref=r4-1]',
      '- button "取消" [ref=r4-2]',
    ].join('\n');
    const lowReq = extractApprovalRequestFromSnapshot(lowRiskSnap, '2026-12-23T02:30:00.000Z');
    assert.ok(lowReq);
    assert.equal(lowReq.riskLevel, 'low');
    assert.equal(lowReq.actions[0]?.kind, 'approve');
  });

  test('Gemini sensitive approval keeps merge commands out of remote approval and hides command text', async () => {
    const card = [
      'url: https://gemini.google.com/app/demo',
      '- text "npm test gh pr merge $PR_URL --merge"',
      '- text "Cwd: /working_dir/private-path"',
      '- text "请审核你认为可能敏感的操作和信息。"',
      '- link "了解相关风险"',
      '- button "不允许" [ref=r1-3]',
      '- button "允许" [ref=r1-4]',
      '- text "正在等待你输入"',
      '- textbox "接着提问" [editable]',
    ].join('\n');
    const request = extractApprovalRequestFromSnapshot(card, 'now');
    assert.ok(request);
    assert.equal(request.riskLevel, 'high');
    assert.match(request.summary, /gh pr merge/);
    assert.doesNotMatch(request.summary, /private-path|PR_URL/);
    assert.deepEqual(
      request.actions.map((a) => a.kind),
      ['reject', 'approve'],
    );
    const parse = (text: string) => extractApprovalRequestFromSnapshot(text, 'now');
    assert.equal(
      parse('- text "npm test gh pr merge --merge"\n- button "Allow"')?.riskLevel,
      'high',
    );
    assert.equal(parse(card.replace('gh pr merge', 'lint'))?.riskLevel, 'high');
    assert.equal(
      parse(
        card.replace('gh pr merge', 'lint').replace('请审核你认为可能敏感的操作和信息。', 'test'),
      )?.riskLevel,
      'high',
    );
    assert.equal(parse(card.replace('[ref=r1-4]', '[disabled]')), null);
    assert.equal(parse('- text "正在等待你输入"\n- textbox "接着提问" [editable]'), null);
    assert.equal(
      parse('- text "npm test"\n- button "Cancel"\n- text "gh pr merge"\n- button "Allow"')
        ?.riskLevel,
      'high',
    );
    assert.equal(
      parse('- text "gh pr merge"\n' + '- text "npm test"\n'.repeat(7) + '- button "Allow"')
        ?.riskLevel,
      'high',
    );
    assert.equal(
      parse('- text "npm test"\n- button "Don’t allow"\n- button "Allow"')?.riskLevel,
      'high',
    );
    const old = parse('- text "npm test"\n- button "允许"');
    assert.ok(old);
    const calls: string[] = [];
    for (const pendingApproval of [request, old]) {
      await assert.rejects(
        remoteApproveLowRiskCloudAction({
          pendingApproval,
          provider: geminiWebProvider,
          tabId: 'tab',
          driver: {
            async invoke(call) {
              calls.push(call.name);
              return { text: card };
            },
          },
        }),
        (e: unknown) =>
          e instanceof AppError &&
          e.code ===
            (pendingApproval === old ? 'APPROVAL_DRIFT_DETECTED' : 'APPROVAL_RISK_TOO_HIGH'),
      );
    }
    assert.deepEqual(calls, ['browser_snapshot']);
  });

  test('enforces conservative 3-signal >=10s settle window and transitions to ready_for_verify on new remote commit', async () => {
    const fixture = await setupRemoteGitFixture();
    let currentTime = 1_000_000;
    let isGenerating = true;
    const samplePngBase64 = Buffer.from('fake-png-bytes').toString('base64');

    const driver: CloudSessionBrowserDriver = {
      async invoke(call: CloudSessionDriverCall) {
        if (call.name === 'browser_take_screenshot') {
          return { png: samplePngBase64 };
        }
        if (call.name === 'browser_snapshot') {
          const find = call.args.find as Record<string, unknown> | undefined;
          if (find?.editable) {
            return {
              text: isGenerating
                ? 'url: https://gemini.google.com/app/s1234\n(no matching elements)'
                : 'url: https://gemini.google.com/app/s1234\n- textbox "Ask Gemini" [editable] [ref=r2-1]',
            };
          }
          if (find?.name === '停止生成' || find?.name === 'Stop') {
            return {
              text: isGenerating
                ? 'url: https://gemini.google.com/app/s1234\n- button "Stop" [ref=r1-9]'
                : 'url: https://gemini.google.com/app/s1234\n(no matching elements)',
            };
          }
          if (find) {
            return { text: 'url: https://gemini.google.com/app/s1234\n(no matching elements)' };
          }
          return {
            text: isGenerating
              ? 'url: https://gemini.google.com/app/s1234\n- paragraph [ref=r1-1] "Working..."'
              : 'url: https://gemini.google.com/app/s1234\n- paragraph [ref=r2-5] "All changes pushed to feat/m4-a"',
          };
        }
        return { text: '' };
      },
    };

    try {
      const watcher = createCloudSessionWatcher({ nowMs: () => currentTime });
      const baseTask: BranchTaskCard = {
        id: 'task-1',
        waveId: 'wave-1',
        title: 'Cloud Task A',
        branchName: 'feat/m4-a',
        baseCommit: fixture.baseCommit,
        executor: 'cloud-web',
        status: 'running',
        exclusivePaths: ['src/a/**'],
        sharedAppendPaths: [],
        verificationCommands: [],
        promptText: 'implement feature a',
        dependsOnTaskIds: [],
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          remoteBranchName: 'feat/m4-a',
          tabId: '11111111-1111-4111-8111-111111111111',
          sessionUrl: 'https://gemini.google.com/app/s1234',
          turnCount: 1,
          maxTurns: 3,
        },
        createdAt: '2026-12-23T02:00:00.000Z',
        updatedAt: '2026-12-23T02:00:00.000Z',
      };

      // Poll 1: still generating (Stop button present) -> stays running
      const poll1 = await watcher.pollTask({
        task: baseTask,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
        captureThumbnail: true,
      });
      assert.equal(poll1.status, 'running');
      assert.equal(poll1.settled, false);
      assert.equal(poll1.thumbnailDataUrl, `data:image/png;base64,${samplePngBase64}`);

      // Cloud finishes generating and pushes a commit to origin/feat/m4-a
      isGenerating = false;
      const newSha = await fixture.pushRemoteBranchCommit(
        'feat/m4-a',
        'src/a/done.ts',
        'export const ok = true;\n',
      );

      // Poll 2 (t = +3s): first quiet sample -> settledDurationMs = 0 (< 10s), stays running
      currentTime += 3_000;
      const poll2 = await watcher.pollTask({
        task: baseTask,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
      });
      assert.equal(poll2.status, 'running');
      assert.equal(poll2.settled, false);
      assert.equal(poll2.settledDurationMs, 0);

      // Poll 3 (t = +11s after poll2): >= 10s quiet -> settled + fetches remote commit -> ready_for_verify
      currentTime += 11_000;
      const poll3 = await watcher.pollTask({
        task: baseTask,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
      });
      assert.equal(poll3.settled, true);
      assert.equal(poll3.status, 'ready_for_verify');
      assert.equal(poll3.newCommit, newSha);
    } finally {
      fixture.cleanup();
    }
  });

  test('detects auth wall and approval controls before settling', async () => {
    const watcher = createCloudSessionWatcher({ nowMs: () => 50_000 });
    const tabId = '22222222-2222-4222-8222-222222222222';
    const task: BranchTaskCard = {
      id: 'task-auth',
      waveId: 'wave-1',
      title: 'Auth & Approval Task',
      branchName: 'feat/m4-b',
      baseCommit: '1234567',
      executor: 'cloud-web',
      status: 'running',
      exclusivePaths: ['src/b/**'],
      sharedAppendPaths: [],
      verificationCommands: [],
      promptText: 'implement b',
      dependsOnTaskIds: [],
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
      createdAt: '2026-12-23T02:00:00.000Z',
      updatedAt: '2026-12-23T02:00:00.000Z',
    };

    const authDriver: CloudSessionBrowserDriver = {
      async invoke() {
        return { text: 'url: https://accounts.google.com/v3/signin\n- heading "Sign in"' };
      },
    };
    const authRes = await watcher.pollTask({
      task,
      provider: geminiWebProvider,
      driver: authDriver,
    });
    assert.equal(authRes.status, 'needs_human_auth');

    const approvalDriver: CloudSessionBrowserDriver = {
      async invoke(call) {
        if (call.args.find) {
          return { text: 'url: https://gemini.google.com/app/s999\n(no matching elements)' };
        }
        return {
          text: [
            'url: https://gemini.google.com/app/s999',
            '- text "Allow running npm test?"',
            '- button "Approve" [ref=r7-1]',
            '- button "Deny" [ref=r7-2]',
          ].join('\n'),
        };
      },
    };
    const approvalRes = await watcher.pollTask({
      task,
      provider: geminiWebProvider,
      driver: approvalDriver,
    });
    assert.equal(approvalRes.status, 'needs_approval');
    assert.ok(approvalRes.pendingApproval);
    assert.equal(approvalRes.pendingApproval.actions[0]?.kind, 'approve');

    // Long Gemini threads hide the latest card past the desktop snapshot limit.
    const url = 'url: https://gemini.google.com/app/s999\n';
    const truncated =
      url +
      '- text "npm test"\n(truncated: showing 250 of 319 nodes; use find to locate a control or rootRef to inspect a subtree)';
    let visible = true;
    let revision = 0;
    const longThread: CloudSessionBrowserDriver = {
      async invoke(call) {
        assert.equal(call.name, 'browser_snapshot');
        assert.equal(call.tabId, tabId);
        if (!call.args.find) return { text: truncated };
        if (visible && JSON.stringify(call.args.find).includes('允许')) {
          revision++;
          return {
            text:
              url +
              'matches: 2\n- button "不允许" [ref=r' +
              revision +
              '-1]\n- button "允许" [ref=r' +
              revision +
              '-2]',
          };
        }
        return { text: url + '(no matching elements)' };
      },
    };
    const sample = () =>
      watcher.pollTask({ task, provider: geminiWebProvider, driver: longThread });
    const first = await sample();
    assert.equal(first.status, 'needs_approval');
    assert.equal(first.settled, false);
    assert.ok(first.pendingApproval);
    assert.notEqual(first.pendingApproval.riskLevel, 'low');
    assert.equal((await sample()).pendingApproval?.id, first.pendingApproval.id);
    visible = false;
    assert.equal((await sample()).status, 'running');
    const partial = extractApprovalRequestFromSnapshot(
      truncated.replace('(truncated:', '- button "Allow"\n(truncated:'),
      'now',
    );
    assert.notEqual(partial?.riskLevel, 'low');
  });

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
    let clock = 5_000_000;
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
      const task = created.tasks[0]!;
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
      const taskA = created.tasks.find((t) => t.branchName === 'feat/iso-a')!;
      const taskB = created.tasks.find((t) => t.branchName === 'feat/iso-b')!;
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
    let unblockFirst!: () => void;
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

    unblockFirst();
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
    let unblockFollowUp!: () => void;
    const followUpGate = new Promise<void>((resolve) => {
      unblockFollowUp = resolve;
    });
    let followUpEntered!: () => void;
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
              followUpEntered();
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

    unblockFollowUp();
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
        const t = created.tasks.find((item) => item.branchName === branchName)!;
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
      await fixture.cleanup();
    }
  });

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
      await fixture.cleanup();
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
      const task = created.tasks[0]!;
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
      const afterRelaunch = service.getWaveDetail('proj-relaunch', created.wave.id).tasks[0]!;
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
      await fixture.cleanup();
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
      await fixture.cleanup();
    }
  });

  test('ignores non-generation stop buttons (e.g. 停止计算机 / Stop computer) and settles when latestCommit already ahead of baseCommit', async () => {
    const fixture = await setupRemoteGitFixture();
    try {
      // Push a branch commit on origin so remoteHead differs from baseCommit
      const branchName = 'fix/t05-finished';
      const pushedSha = await fixture.pushRemoteBranchCommit(branchName, 'done.txt', 'finished\n');

      let now = 1_000_000;
      const watcher = createCloudSessionWatcher({ nowMs: () => now });
      const driver: CloudSessionBrowserDriver = {
        async invoke(call) {
          if (call.name === 'browser_snapshot') {
            const find = call.args.find as { role?: string; name?: string } | undefined;
            if (find?.name === '停止') {
              return {
                text: 'url: https://gemini.google.com/app/51329511\ntitle: Gemini\nmatches: 1\n- button "停止计算机" [ref=r2-1]',
              };
            }
            if (find?.name === 'Stop') {
              return {
                text: 'url: https://gemini.google.com/app/51329511\ntitle: Gemini\nmatches: 1\n- button "Stop computer" [ref=r2-2]',
              };
            }
            return {
              text: [
                'url: https://gemini.google.com/app/51329511',
                'title: Gemini',
                '- button "停止计算机" [ref=r1-1]',
                '- button "好回复" [ref=r1-2]',
                '- textbox "接着提问" [ref=r1-3] [editable]',
              ].join('\n'),
            };
          }
          throw new Error(`Unexpected call: ${call.name}`);
        },
      };

      // Simulate service.ts having already synced gitState.latestCommit = pushedSha while running
      const task: BranchTaskCard = {
        id: 'task-t05',
        waveId: 'wave-1',
        title: 'T05 finished task',
        branchName,
        promptText: 'Finish T05',
        baseCommit: fixture.baseCommit,
        executor: 'cloud-web',
        exclusivePaths: ['done.txt'],
        sharedAppendPaths: [],
        dependsOnTaskIds: [],
        verificationCommands: [],
        status: 'running',
        gitState: {
          remoteBranchExists: true,
          aheadOfParent: 1,
          behindParent: 0,
          latestCommit: pushedSha,
        },
        cloudBinding: {
          providerId: 'gemini-web',
          entryUrl: geminiWebProvider.entryUrl,
          sessionKind: 'task',
          launchMode: 'auto-send',
          repoConnected: true,
          tabId: 'tab-t05',
          sessionUrl: 'https://gemini.google.com/app/51329511',
          turnCount: 1,
          maxTurns: 3,
        },
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      };

      const first = await watcher.pollTask({
        task,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
        settleMs: 10_000,
      });
      assert.equal(first.stopButtonPresent, undefined);
      assert.equal(first.settled, false);
      assert.match(first.message, /静默/);

      now += 11_000;
      const second = await watcher.pollTask({
        task,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
        settleMs: 10_000,
      });
      assert.equal(second.settled, true);
      assert.equal(second.status, 'ready_for_verify');
      assert.equal(second.newCommit, pushedSha);
      assert.match(second.message, /检测到远端新提交/);

      // Turn 2: push a second commit onto the same remote branch and pre-sync latestCommit before settle
      await git(fixture.repoDir, ['fetch', 'origin', branchName]);
      await git(fixture.repoDir, ['checkout', '-B', branchName, `origin/${branchName}`]);
      writeFileSync(join(fixture.repoDir, 'done2.txt'), 'turn2\n');
      await git(fixture.repoDir, ['add', 'done2.txt']);
      await git(fixture.repoDir, ['commit', '-m', 'feat: turn 2']);
      const pushedSha2 = await git(fixture.repoDir, ['rev-parse', 'HEAD']);
      await git(fixture.repoDir, ['push', 'origin', branchName]);
      await git(fixture.repoDir, ['checkout', 'main']);
      const baseBinding = task.cloudBinding;
      assert.ok(baseBinding);
      const taskTurn2: BranchTaskCard = {
        ...task,
        gitState: {
          remoteBranchExists: true,
          aheadOfParent: 2,
          behindParent: 0,
          latestCommit: pushedSha2,
        },
        cloudBinding: {
          ...baseBinding,
          turnCount: 2,
        },
      };
      now += 1_000;
      await watcher.pollTask({
        task: taskTurn2,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
        settleMs: 10_000,
      });
      now += 11_000;
      const turn2Settled = await watcher.pollTask({
        task: taskTurn2,
        provider: geminiWebProvider,
        driver,
        repoPath: fixture.repoDir,
        settleMs: 10_000,
      });
      assert.equal(turn2Settled.settled, true);
      assert.equal(turn2Settled.status, 'ready_for_verify');
      assert.equal(turn2Settled.newCommit, pushedSha2);
    } finally {
      await fixture.cleanup();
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
      const t01 = created.tasks[0]!;
      const t02 = created.tasks[1]!;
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
      repo.upsertTask({
        ...repo.listTasksByWave(created.wave.id).find((t) => t.id === t01.id)!,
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
      await fixture.cleanup();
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
      await fixture.cleanup();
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

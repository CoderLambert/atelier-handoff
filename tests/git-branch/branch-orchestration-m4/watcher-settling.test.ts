/**
 * @file 验证 M4 CloudSessionWatcher 快照归一化、审批指纹提取、敏感操作拦截与三信号判停窗口。
 * @implementation 使用可控时钟、模拟浏览器快照驱动与临时远端 Git 仓库覆盖摘要稳定化、风险分级、登录墙/长对话审批检测与非生成停止按钮过滤。
 * @updated 2027-01-01T22:55:00-08:00
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type { BranchTaskCard } from '#shared/branch-orchestration/index.js';
import { createCloudSessionWatcher } from '#server/modules/branch-orchestration/cloud/watcher.js';
import { remoteApproveLowRiskCloudAction } from '#server/modules/branch-orchestration/cloud/remote-actions.js';
import {
  extractApprovalRequestFromSnapshot,
  normalizeSnapshotForDigest,
} from '#server/modules/branch-orchestration/cloud/watcher-snapshot.js';
import { geminiWebProvider } from '#server/modules/cloud-sessions/providers.js';
import type {
  CloudSessionBrowserDriver,
  CloudSessionDriverCall,
} from '#server/modules/cloud-sessions/index.js';
import { git, setupRemoteGitFixture } from './helpers.js';

describe('M4 CloudSessionWatcher (3-signal >=10s settling, approval bubbling)', () => {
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
      fixture.cleanup();
    }
  });
});

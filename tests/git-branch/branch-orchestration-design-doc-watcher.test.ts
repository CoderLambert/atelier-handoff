/**
 * @file 验证 M6 设计文档防抖监听器（只发漂移信号、按 diffExcerpt 去重、防路径穿越、绝不自动派发）。
 * @implementation 在真实临时 Git 仓库中写入设计文档变更，验证防抖合并、重复保存去重、再次编辑重新触发与非法路径拦截。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type { BranchTaskCard, DesignDocWatchEvent } from '#shared/branch-orchestration/index.js';
import { createDesignDocWatcher } from '#server/modules/branch-orchestration/index.js';

function createTempDocRepo(): {
  repoDir: string;
  baseCommit: string;
  docAbsPath: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), 'atelier-m6-docwatch-'));
  const repoDir = join(root, 'repo');
  const docsDir = join(repoDir, 'docs');
  mkdirSync(docsDir, { recursive: true });
  const docAbsPath = join(docsDir, 'ADR-001.md');
  writeFileSync(docAbsPath, '# ADR-001\n\nInitial design for src/auth/ module.\n', 'utf8');

  const git = (args: string[]) =>
    execFileSync('git', args, {
      cwd: repoDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
    }).trim();

  git(['init', '-b', 'main']);
  git(['add', 'docs/ADR-001.md']);
  git(['commit', '-m', 'init adr']);
  const baseCommit = git(['rev-parse', 'HEAD']);

  return {
    repoDir,
    baseCommit,
    docAbsPath,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

function makeTask(id: string, branchName: string, exclusivePaths: string[]): BranchTaskCard {
  const now = '2026-12-26T18:15:00-08:00';
  return {
    id,
    waveId: 'wave-doc',
    title: `Task ${id}`,
    branchName,
    baseCommit: 'abcdef1',
    executor: 'cloud-web',
    status: 'running',
    exclusivePaths,
    sharedAppendPaths: [],
    verificationCommands: [],
    promptText: 'do work',
    dependsOnTaskIds: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe('design-doc-watcher', () => {
  test('emits deduplicated drift events on changes and never auto-dispatches', async () => {
    const env = createTempDocRepo();
    const events: DesignDocWatchEvent[] = [];
    const watcher = createDesignDocWatcher({
      debounceMs: 60,
      onDriftDetected: (event) => events.push(event),
    });

    try {
      const tasks = [
        makeTask('t-auth', 'feat/auth-tokens', ['src/auth/**']),
        makeTask('t-ui', 'feat/ui-polish', ['frontend/src/styles/**']),
      ];

      const initialState = watcher.watchWave({
        waveId: 'wave-doc',
        repoPath: env.repoDir,
        baseCommit: env.baseCommit,
        designDocPath: 'docs/ADR-001.md',
        getTasks: () => tasks,
      });
      assert.equal(initialState.watching, true);
      assert.equal(initialState.designDocPath, 'docs/ADR-001.md');

      // No diff yet -> checkNow returns null and emits nothing
      const noChange = await watcher.checkNow('wave-doc');
      assert.equal(noChange, null);
      assert.equal(events.length, 0);

      // Edit design doc to touch src/auth/ -> emits once
      writeFileSync(
        env.docAbsPath,
        '# ADR-001\n\nUpdated src/auth/ token rotation requirement.\n',
        'utf8',
      );
      const first = await watcher.checkNow('wave-doc');
      assert.ok(first);
      assert.equal(first.waveId, 'wave-doc');
      assert.equal(first.hasChanges, true);
      assert.deepEqual(first.affectedTaskIds, ['t-auth']);
      assert.equal(events.length, 1);

      // Identical diff -> deduplicated, no second emission
      const duplicate = await watcher.checkNow('wave-doc');
      assert.equal(duplicate, null);
      assert.equal(events.length, 1);

      // Second real edit -> emits second event
      writeFileSync(
        env.docAbsPath,
        '# ADR-001\n\nUpdated src/auth/ token rotation and frontend/src/styles/ tokens.\n',
        'utf8',
      );
      const second = await watcher.checkNow('wave-doc');
      assert.ok(second);
      assert.deepEqual(second.affectedTaskIds.sort(), ['t-auth', 't-ui']);
      assert.equal(events.length, 2);

      const state = watcher.getState('wave-doc');
      assert.equal(state?.watching, true);
      assert.equal(state?.lastEvent?.affectedTaskIds.length, 2);
      assert.equal(watcher.unwatchWave('wave-doc'), true);
      assert.equal(watcher.getState('wave-doc'), null);
    } finally {
      watcher.close();
      env.cleanup();
    }
  });

  test('debounces real chokidar file writes and atomic rename saves without manual checkNow', async () => {
    const env = createTempDocRepo();
    const events: DesignDocWatchEvent[] = [];
    const watcher = createDesignDocWatcher({
      debounceMs: 80,
      onDriftDetected: (event) => events.push(event),
    });

    try {
      const tasks = [makeTask('t-auth', 'feat/auth-tokens', ['src/auth/**'])];
      watcher.watchWave({
        waveId: 'wave-fs',
        repoPath: env.repoDir,
        baseCommit: env.baseCommit,
        designDocPath: 'docs/ADR-001.md',
        getTasks: () => tasks,
      });

      // Allow chokidar to settle its initial watcher registration
      await new Promise((r) => setTimeout(r, 120));

      // Perform a rapid write followed by an atomic temp-file rename save
      writeFileSync(env.docAbsPath, '# ADR-001\n\nDraft 1 for src/auth/\n', 'utf8');
      const tmpPath = join(env.repoDir, 'docs', '.ADR-001.md.tmp');
      writeFileSync(tmpPath, '# ADR-001\n\nFinal atomic save for src/auth/ rotation\n', 'utf8');
      renameSync(tmpPath, env.docAbsPath);

      // Wait for debounce window + git diff execution
      const deadline = Date.now() + 2_000;
      while (events.length === 0 && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 40));
      }

      assert.equal(events.length, 1);
      assert.deepEqual(events[0]?.affectedTaskIds, ['t-auth']);
      assert.equal(events[0]?.hasChanges, true);
    } finally {
      watcher.close();
      env.cleanup();
    }
  });

  test('rejects path traversal outside repository root', () => {
    const env = createTempDocRepo();
    const watcher = createDesignDocWatcher();
    try {
      assert.throws(
        () =>
          watcher.watchWave({
            waveId: 'wave-bad',
            repoPath: env.repoDir,
            baseCommit: env.baseCommit,
            designDocPath: '../../etc/passwd',
            getTasks: () => [],
          }),
        (err: unknown) => err instanceof AppError && err.code === 'DESIGN_DOC_PATH_INVALID',
      );
    } finally {
      watcher.close();
      env.cleanup();
    }
  });
});

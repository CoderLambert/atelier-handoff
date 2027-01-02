/**
 * @file 验证受管工作树存储目录配置（策略 B）的校验守卫、动态生效与活跃工作树拦截。
 * @implementation 使用真实 SQLite Store 与临时目录验证自定义目录读写、项目重叠拦截、系统根/主目录拦截、活跃 linked worktree 锁定及恢复默认行为。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { Store } from '../../server/store.js';
import { DevelopmentWorktrees } from '../../server/modules/git/development-worktrees.js';
import {
  readWorktreeRootSettings,
  updateWorktreeRootSettings,
} from '../../server/modules/git/worktree/managed-root.js';
import type { Project } from '../../shared/types.js';

function createFixture() {
  const base = mkdtempSync(join(tmpdir(), 'atelier-wt-root-'));
  const projectDir = join(base, 'repo');
  const dataDir = join(projectDir, '.data');
  const externalRoot = join(base, 'custom-worktrees');
  const store = new Store(dataDir);
  const projectId = randomUUID();
  const project: Project = {
    id: projectId,
    name: 'Demo',
    path: projectDir,
    branch: 'main',
    available: true,
    createdAt: '2026-12-07T00:00:00Z',
  };
  store.put('projects', project);

  const worktrees = new DevelopmentWorktrees(store, dataDir, {
    inUse: () => false,
    closeDirectory: async () => {},
    released: () => {},
  });

  return {
    base,
    projectId,
    projectDir,
    dataDir,
    externalRoot,
    store,
    worktrees,
    cleanup() {
      store.close();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

test('worktree root settings supports custom external root, dynamic managed getter, and reset to default', async () => {
  const ctx = createFixture();
  try {
    const initial = readWorktreeRootSettings(ctx.store);
    assert.equal(initial.customRoot, null);
    assert.equal(initial.defaultRoot, join(ctx.dataDir, 'worktrees'));
    assert.equal(initial.effectiveRoot, join(ctx.dataDir, 'worktrees'));
    assert.equal(initial.canModify, true);
    assert.equal(ctx.worktrees.managed, join(ctx.dataDir, 'worktrees'));

    const updated = await updateWorktreeRootSettings(ctx.store, {
      customRoot: ctx.externalRoot,
    });
    const canonicalExternal = realpathSync(ctx.externalRoot);
    assert.equal(updated.customRoot, canonicalExternal);
    assert.equal(updated.effectiveRoot, canonicalExternal);
    assert.equal(ctx.worktrees.managed, canonicalExternal);

    const reset = await updateWorktreeRootSettings(ctx.store, { customRoot: null });
    assert.equal(reset.customRoot, null);
    assert.equal(reset.effectiveRoot, join(ctx.dataDir, 'worktrees'));
    assert.equal(ctx.worktrees.managed, join(ctx.dataDir, 'worktrees'));
  } finally {
    ctx.cleanup();
  }
});

test('worktree root settings rejects relative paths, root/home, and bidirectional project overlaps', async () => {
  const ctx = createFixture();
  try {
    await assert.rejects(
      () => updateWorktreeRootSettings(ctx.store, { customRoot: 'relative/worktrees' }),
      /绝对路径/u,
    );
    await assert.rejects(
      () => updateWorktreeRootSettings(ctx.store, { customRoot: '/' }),
      /根目录|主目录/u,
    );
    await assert.rejects(
      () => updateWorktreeRootSettings(ctx.store, { customRoot: homedir() }),
      /根目录|主目录/u,
    );
    await assert.rejects(
      () =>
        updateWorktreeRootSettings(ctx.store, { customRoot: join(ctx.projectDir, 'nested-wt') }),
      /重叠/u,
    );
    await assert.rejects(
      () => updateWorktreeRootSettings(ctx.store, { customRoot: dirname(ctx.projectDir) }),
      /重叠/u,
    );
  } finally {
    ctx.cleanup();
  }
});

test('worktree root settings blocks modification while an active linked worktree exists and unlocks after reclaim', async () => {
  const ctx = createFixture();
  try {
    const worktreeId = randomUUID();
    ctx.store.gitWorktrees.saveWorktree({
      id: worktreeId,
      projectId: ctx.projectId,
      repositoryId: 'repo-1',
      mode: 'linked',
      branch: 'ticket/t-001',
      directoryName: 'demo-t-001-1234',
      directoryIdentity: 'dev:1:ino:2',
      adminIdentity: 'dev:1:ino:3',
      snapshotId: null,
      snapshotDigest: null,
      retained: null,
      rebuildable: [],
    });

    const locked = readWorktreeRootSettings(ctx.store);
    assert.equal(locked.activeLinkedCount, 1);
    assert.equal(locked.canModify, false);

    await assert.rejects(
      () => updateWorktreeRootSettings(ctx.store, { customRoot: ctx.externalRoot }),
      /未回收的独立工作树/u,
    );

    // Mark reclaimed (directoryIdentity=null, retained=null)
    ctx.store.gitWorktrees.saveWorktree({
      id: worktreeId,
      projectId: ctx.projectId,
      repositoryId: 'repo-1',
      mode: 'linked',
      branch: 'ticket/t-001',
      directoryName: 'demo-t-001-1234',
      directoryIdentity: null,
      adminIdentity: null,
      snapshotId: randomUUID(),
      snapshotDigest: 'a'.repeat(64),
      retained: null,
      rebuildable: [],
    });

    const unlocked = readWorktreeRootSettings(ctx.store);
    assert.equal(unlocked.activeLinkedCount, 0);
    assert.equal(unlocked.canModify, true);

    const updated = await updateWorktreeRootSettings(ctx.store, { customRoot: ctx.externalRoot });
    assert.equal(updated.customRoot, realpathSync(ctx.externalRoot));
  } finally {
    ctx.cleanup();
  }
});

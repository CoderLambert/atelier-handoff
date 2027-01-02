/**
 * @file 验证 Git 变更 SSE 流的连接边界、背压释放与仓库路径越界过滤。
 * @implementation 覆盖提前断开、信号中止、背压销毁与越界路径忽略等安全与资源防泄漏场景。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import { ResourceScope } from '#server/infra/lifecycle/resource-scope.js';
import { streamGitChanges } from '#server/http/git/changes.js';
import {
  isIgnoredWorktreePath,
  type GitChangesWatchHandlers,
} from '#server/modules/git/git-changes-watcher.js';
import type { LocalGit } from '#server/modules/git/index.js';

class FakeSseResponse extends EventEmitter {
  destroyed = false;
  writableEnded = false;
  writableNeedDrain = false;
  headCalled = false;
  chunks: string[] = [];

  writeHead() {
    this.headCalled = true;
    return this;
  }

  write(chunk: string) {
    this.chunks.push(chunk);
    return true;
  }

  end() {
    this.writableEnded = true;
    return this;
  }

  destroy() {
    this.destroyed = true;
    this.emit('close');
    return this;
  }
}

const dummyGit = {
  root: '/tmp/repo',
  admin: '/tmp/repo/.git',
  common: '/tmp/repo/.git',
} as unknown as LocalGit;

test('streamGitChanges disposes ResourceScope immediately when response closes before watcher resolves', async () => {
  const res = new FakeSseResponse();
  const streams = new Set<ServerResponse>();
  const ac = new AbortController();
  let disposed = 0;

  await streamGitChanges(
    dummyGit,
    res as unknown as ServerResponse,
    streams,
    ac.signal,
    async () => {
      res.destroyed = true;
      const scope = new ResourceScope();
      scope.add(() => {
        disposed += 1;
      });
      return scope;
    },
  );

  assert.equal(disposed, 1);
  assert.equal(res.headCalled, false);
  assert.equal(streams.size, 0);
});

test('streamGitChanges disposes ResourceScope and removes stream on AbortSignal and backpressure', async () => {
  const res = new FakeSseResponse();
  const streams = new Set<ServerResponse>();
  const ac = new AbortController();
  let disposed = 0;
  let capturedHandlers: GitChangesWatchHandlers | undefined;

  await streamGitChanges(
    dummyGit,
    res as unknown as ServerResponse,
    streams,
    ac.signal,
    async (_git, handlers) => {
      capturedHandlers = handlers;
      const scope = new ResourceScope();
      scope.add(() => {
        disposed += 1;
      });
      return scope;
    },
  );

  assert.equal(res.headCalled, true);
  assert.equal(streams.size, 1);
  res.writableNeedDrain = true;
  capturedHandlers?.onChange();
  assert.equal(disposed, 1);
  assert.equal(res.destroyed, true);
  assert.equal(streams.size, 0);
});

test('streamGitChanges disposes ResourceScope on signal abort even without response close event', async () => {
  const res = new FakeSseResponse();
  const streams = new Set<ServerResponse>();
  const ac = new AbortController();
  let disposed = 0;

  await streamGitChanges(
    dummyGit,
    res as unknown as ServerResponse,
    streams,
    ac.signal,
    async () => {
      const scope = new ResourceScope();
      scope.add(() => {
        disposed += 1;
      });
      return scope;
    },
  );

  assert.equal(streams.size, 1);
  ac.abort();
  assert.equal(disposed, 1);
  assert.equal(streams.size, 0);
});

test('isIgnoredWorktreePath rejects paths outside repo root, .git internals, and ignored directories', () => {
  const root = join('/tmp', 'atelier-git-boundary');
  const ignored = new Set(['node_modules', join('dist', 'client')]);

  assert.equal(isIgnoredWorktreePath(root, join(root, '..', 'outside.txt'), ignored), true);
  assert.equal(isIgnoredWorktreePath(root, join('/etc', 'passwd'), ignored), true);
  assert.equal(isIgnoredWorktreePath(root, join(root, '.git', 'HEAD'), ignored), true);
  assert.equal(isIgnoredWorktreePath(root, join(root, 'node_modules'), ignored), true);
  assert.equal(isIgnoredWorktreePath(root, join(root, 'dist', 'client'), ignored), true);
  assert.equal(isIgnoredWorktreePath(root, join(root, 'src', 'index.ts'), ignored), false);
});

/**
 * @file 验证分屏时间线快照的归属和撤权边界。
 * @implementation 模拟交替读取和迟到结果，分别检查会话、项目及缓存错误。
 * @updated 2027-01-01T16:49:39+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '@/api/client';
import type { Snapshot } from '@/api/types';
import { scopedGridSnapshot } from '../snapshot-scope';

function snapshot(projectId: string, sessionId: string): Snapshot {
  return {
    project: {
      id: projectId,
      name: projectId,
      path: '/tmp/project',
      branch: 'main',
      available: true,
      createdAt: '',
    },
    session: {
      id: sessionId,
      projectId,
      title: sessionId,
      status: 'active',
      sdkSessionId: null,
      createdAt: '',
      updatedAt: '',
      draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'readonly' },
    },
    messages: [],
    runs: [],
    tools: [],
    permissions: [],
    artifacts: [],
    attachments: [],
    events: [],
    cursor: 0,
  };
}

test('a grid pane renders only the snapshot matching both its session and project', () => {
  const first = snapshot('project', 'first');
  const second = snapshot('project', 'second');
  const otherProject = snapshot('other', 'first');
  for (let index = 0; index < 100; index++) {
    const [focused, stale] = index % 2 ? [first, second] : [second, first];
    const sessionId = focused.session.id;
    assert.equal(scopedGridSnapshot(stale, undefined, 'project', sessionId), undefined);
    assert.equal(scopedGridSnapshot(focused, undefined, 'project', sessionId), focused);
  }
  assert.equal(scopedGridSnapshot(otherProject, undefined, 'project', 'first'), undefined);
  assert.equal(
    scopedGridSnapshot({ ...first, project: otherProject.project }, undefined, 'project', 'first'),
    undefined,
  );
});

test('revocation and invalid scope discard cached data while a transient disconnect preserves it', () => {
  const current = snapshot('project', 'first');
  for (const status of [401, 403, 404, 409, 410]) {
    const error = new ApiError('scope unavailable', status);
    assert.equal(scopedGridSnapshot(current, error, 'project', 'first'), undefined);
  }
  const disconnect = new ApiError('unavailable', 503);
  assert.equal(scopedGridSnapshot(current, disconnect, 'project', 'first'), current);
});

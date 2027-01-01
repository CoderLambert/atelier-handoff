/**
 * @file 验证对话点击项目文件链接经工作台文件预览桥打开与失败原因映射。
 * @implementation 使用 workbenchPluginBridge 替身覆盖成功跳转行号、无项目提示、非法路径提示与模块禁用回退。
 * @updated 2027-01-01T18:28:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { OpenFilePreviewRequest } from '@shared/plugins/host-sdk';
import {
  workbenchPluginBridge,
  type WorkbenchPluginBridgeProvider,
} from '@/app/plugins/host-sdk/workbench-bridge';
import { openChatWorkspaceFile } from '../open-workspace-file';

function createMockProvider(
  openFilePreview: NonNullable<WorkbenchPluginBridgeProvider['openFilePreview']>,
): WorkbenchPluginBridgeProvider {
  return {
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal: async () => ({ ok: false, reason: 'module-unavailable' }),
    openFilePreview,
  };
}

test('openChatWorkspaceFile forwards path and line to workbenchPluginBridge.openFilePreview', async () => {
  const calls: OpenFilePreviewRequest[] = [];
  const errors: string[] = [];
  const unregister = workbenchPluginBridge.register(
    createMockProvider(async (request) => {
      calls.push(request);
      return { ok: true, data: undefined };
    }),
  );
  try {
    const ok = await openChatWorkspaceFile({
      path: '.claude/agents/plane-task-sync.md',
      location: { line: 1 },
      hasProject: true,
      onError: (msg) => errors.push(msg),
      translate: (key) => key,
    });
    assert.equal(ok, true);
    assert.deepEqual(errors, []);
    assert.deepEqual(calls, [{ path: '.claude/agents/plane-task-sync.md', line: 1 }]);
  } finally {
    unregister();
  }
});

test('openChatWorkspaceFile reports localized error when project or file preview is unavailable', async () => {
  const errors: string[] = [];
  const noProject = await openChatWorkspaceFile({
    path: '.claude/agents/plane-task-sync.md',
    hasProject: false,
    onError: (msg) => errors.push(msg),
    translate: (key) => key,
  });
  assert.equal(noProject, false);
  assert.deepEqual(errors, ['link.fileUnavailable']);

  const unregister = workbenchPluginBridge.register(
    createMockProvider(async () => ({ ok: false, reason: 'module-disabled' })),
  );
  try {
    const disabled = await openChatWorkspaceFile({
      path: 'docs/task-routing-and-plane.md',
      hasProject: true,
      onError: (msg) => errors.push(msg),
      translate: (key) => key,
    });
    assert.equal(disabled, false);
    assert.deepEqual(errors, ['link.fileUnavailable', 'link.fileUnavailable']);
  } finally {
    unregister();
  }
});

/**
 * @file 验证 SDK 权限回调按执行模式隔离。
 * @implementation 直接核对本机信任保留输入、受控拒绝及提案权限优先级。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { buildRunSdkToolOptions } from '../../server/modules/runs/sdk/tool-options.js';

function options(native: boolean, proposalPermission?: CanUseTool) {
  return buildRunSdkToolOptions({
    native,
    read: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
    proposalPermission,
  });
}

for (const native of [true, false]) {
  test(`SDK host permission fallback: native=${native}`, async () => {
    const config = options(native);
    assert.equal(config.permissionMode, 'default');
    assert.notEqual(config.allowDangerouslySkipPermissions, true);
    assert.ok(config.canUseTool);
    const input = { file_path: '/fixture/.git/info/exclude', old_string: 'old', new_string: 'new' };
    const result = await config.canUseTool('Edit', input, {
      signal: new AbortController().signal,
      toolUseID: 'fixture-edit',
      requestId: 'fixture-permission',
    });
    assert.ok(result);
    if (native) {
      assert.equal(result.behavior, 'allow');
      if (result.behavior === 'allow') assert.strictEqual(result.updatedInput, input);
    } else {
      assert.deepEqual(result, { behavior: 'deny', message: '请使用工作台提供的受控工具。' });
    }
  });
}

test('proposal permission overrides native fallback', () => {
  const permission: CanUseTool = async () => ({ behavior: 'deny', message: 'proposal only' });
  for (const native of [true, false]) {
    const config = options(native, permission);
    assert.strictEqual(config.canUseTool, permission);
    assert.equal(config.permissionMode, 'plan');
    assert.ok(Array.isArray(config.tools));
    assert.ok(!config.tools.includes('Bash'));
  }
});

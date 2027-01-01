/**
 * @file 验证桌面引擎装配、专用配置与插件只读投影。
 * @implementation 以真实插件目录和内存安装记录核对项目、授权、来源、升级、禁用及传输配置，不连接真实账号。
 * @updated 2027-01-01T03:18:22+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInteropRuntime } from '#server/runtime/interop/service.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import {
  authorizedPluginRead,
  isPluginRead,
} from '#server/modules/runs/capabilities/stdio/plugins.js';
import {
  pluginInventory,
  readExampleManifests,
} from '../../scripts/checks/agent-interop/plugin-snapshot.mjs';

const manifests = readExampleManifests('examples/plugins');

test('only previously registered project reads survive live package and permission checks', () => {
  const { host, installed } = pluginInventory(manifests, 'edit');
  const { tools } = buildRunToolCatalog(host);
  const get = tools.get('api_get_endpoint')?.descriptor;
  const send = tools.get('api_send_request')?.descriptor;
  const storage = [...tools.values()].find(
    ({ descriptor: d }) => d.source.sourceKind === 'plugin-storage' && d.access === 'read',
  )?.descriptor;
  assert.ok(get && send && storage);
  for (const tool of [get, storage]) {
    const owner = installed.find((m) => m.id === tool.source.ownerId);
    assert.ok(owner);
    assert.equal(isPluginRead(tool), true);
    assert.equal(authorizedPluginRead(host, tool), true);
    assert.equal(authorizedPluginRead({ ...host, projectId: 'other' }, tool), false);
    assert.equal(authorizedPluginRead(host, { ...tool, revision: '' }), false);
    const digest = owner.packageDigest;
    owner.packageDigest = '1'.repeat(64);
    assert.equal(authorizedPluginRead(host, tool), false);
    owner.packageDigest = digest;
    owner.grantedPermissions = owner.grantedPermissions.filter((perm) => perm !== 'mcp-tools');
    assert.equal(authorizedPluginRead(host, tool), false);
  }
  assert.equal(isPluginRead(send), false);
  assert.equal(isPluginRead({ ...get, source: { ...get.source, sourceKind: 'builtin' } }), false);
});

test('desktop pairing, absolute paths and a dedicated profile are required to mount ACP', async (t) => {
  const originals = { ...process.env };
  t.after(() => {
    process.env = originals;
  });
  delete process.env.ATELIER_CODEX_BIN;
  process.env.ATELIER_ACP_BIN = '/nonexistent/atelier-copilot';
  process.env.ATELIER_ACP_HOME = '/nonexistent/home';
  const disabled = createInteropRuntime(false);
  assert.equal(disabled.factories.acp, undefined);
  await disabled.close();
  const first = createInteropRuntime(true);
  assert.ok(first.factories.acp && first.acpProfileId);
  assert.equal(first.factories.codex, undefined);
  const signal = new AbortController().signal;
  assert.equal((await first.inspectAcp(signal, false)).reason, 'unsupported_scope');
  const missing = await first.inspectAcp(signal, true);
  assert.equal(missing.reason, 'missing_cli');
  assert.ok(!Object.hasOwn(missing, 'profileId'));
  await first.close();
  process.env.ATELIER_ACP_HOME += '/different';
  const second = createInteropRuntime(true);
  assert.notEqual(second.acpProfileId, first.acpProfileId);
  await second.close();
  process.env.ATELIER_ACP_BIN = 'relative';
  const invalid = createInteropRuntime(true);
  assert.equal(invalid.factories.acp, undefined);
  await invalid.close();
});

/**
 * @file Verifies the capability declarations against both frame routes and installable manifests.
 * @implementation Exercises every advertised host method and blocks unknown plugins, cross-capability calls and scope overrides.
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { createDispatcher } from '../host-rpc.js';
import { hostMethodsFor } from '../sdk/policy.js';
import { manifest } from '../catalog.mjs';

const unexpected = () => {
  throw new Error('Unexpected SDK call');
};
const expected = {
  draw: {
    permissions: [
      'backend-worker',
      'mcp-tools',
      'workspace-fs:read',
      'workspace-fs:write',
      'storage',
    ],
    methods: ['storage.get', 'storage.set'],
  },
  scripts: {
    permissions: [
      'backend-worker',
      'mcp-tools',
      'workspace-events',
      'workspace-fs:read',
      'terminal',
    ],
    methods: ['settings.get', 'workspace.readContext'],
  },
  git: {
    permissions: ['backend-worker', 'mcp-tools', 'git:read', 'workspace-events'],
    methods: ['settings.get', 'workspace.readContext'],
  },
};
test('installed permissions and every advertised host method agree with scoped dispatch', async () => {
  for (const sample of orcaPackages) {
    const pluginId = sample.id,
      projectId = 'test-project',
      stored = new Map<string, unknown>();
    const panel = createDispatcher(
      {
        pluginId,
        context: { getActiveProjectId: () => projectId },
        storage: {
          async get(key, scope) {
            assert.equal(scope, 'project:test-project');
            return stored.has(key)
              ? {
                  pluginId,
                  key,
                  value: stored.get(key),
                  scope: 'project:test-project',
                  updatedAt: 'now',
                }
              : null;
          },
          async put(key, value, scope) {
            assert.equal(scope, 'project:test-project');
            stored.set(key, value);
            return { pluginId, key, value, scope: 'project:test-project', updatedAt: 'now' };
          },
        },
        worker: {
          async call(method, input, options) {
            assert.equal(options?.projectId, projectId);
            assert.equal(method, 'workspace.readContext');
            assert.deepEqual(input, {});
            return { workspaceId: projectId, displayName: 'Example', branch: '', terminals: [] };
          },
        },
      },
      projectId,
      unexpected,
    );
    const host = (method: string, input: unknown = {}) =>
      panel.dispatch('host.call', { method, input });
    assert.deepEqual(
      [...manifest(sample).permissions].sort(),
      [...expected[sample.directory].permissions].sort(),
    );
    assert.deepEqual([...hostMethodsFor(pluginId)].sort(), expected[sample.directory].methods);
    if (sample.directory === 'draw') {
      stored.set('drawing', 'existing scene');
      assert.deepEqual(await host('storage.get', { key: 'drawing' }), { value: null });
      assert.deepEqual(await host('storage.set', { key: 'drawing', value: ['blue'] }), {
        ok: true,
      });
      assert.deepEqual(await host('storage.get', { key: 'drawing' }), { value: ['blue'] });
      assert.equal(stored.get('drawing'), 'existing scene');
      await assert.rejects(host('storage.set', { key: 'x', value: 1, scope: 'global' }));
      await assert.rejects(host('workspace.readContext'), /Unavailable/);
    } else {
      assert.deepEqual(await host('settings.get'), { settings: sample.settings });
      assert.deepEqual(await host('workspace.readContext'), {
        workspaceId: projectId,
        displayName: 'Example',
        branch: '',
        terminals: [],
      });
      await assert.rejects(host('workspace.readContext', { workspaceId: 'another' }));
      await assert.rejects(host('storage.set', { key: 'other', value: 1 }), /Unavailable/);
      await assert.rejects(panel.dispatch('drawing.save', {}), /Unavailable/);
    }
    await assert.rejects(host('terminal.create'), /Unavailable/);
    await assert.rejects(host('settings.set'), /Unavailable/);
    await assert.rejects(panel.dispatch('workspace.readContext', {}), /Unavailable/);
    panel.dispose();
    await assert.rejects(host('settings.get'), /Surface closed/);
  }
  const unknown = createDispatcher(
    {
      pluginId: 'other',
      context: { getActiveProjectId: () => 'p' },
      storage: { get: unexpected, put: unexpected },
      worker: { call: unexpected },
    },
    'p',
    unexpected,
  );
  assert.deepEqual(hostMethodsFor('other'), []);
  await assert.rejects(unknown.dispatch('host.call', { method: 'settings.get' }), /Unavailable/);
});

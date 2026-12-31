/**
 * @file 在内存中采集示例插件工具的实际注册结果。
 * @implementation 读取示例清单、模拟授权与项目开关，使用真实生命周期和注册器，禁止执行插件代码和访问用户存储。
 * @updated 2027-01-01T02:00:46+08:00
 */
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  externalPluginManifestSchema,
  type ExternalPluginManifestFile,
  type InstalledExternalPlugin,
} from '#shared/plugins/index.js';
import {
  createPluginLifecycleService,
  registerExternalPluginStorageTools,
  registerExternalPluginWorkerTools,
  type ExternalWorkerToolRegistrar,
} from '#server/modules/plugins/index.js';

export function readExampleManifests(root: string): ExternalPluginManifestFile[] {
  const paths = globSync('*/atelier-plugin.json', { cwd: root }).sort();
  if (!paths.length) throw new Error('No plugin manifests found in ' + root);
  return paths.map((path) =>
    externalPluginManifestSchema.parse(JSON.parse(readFileSync(join(root, path), 'utf8'))),
  );
}

function unexpected(): never {
  throw new Error('Registration must not execute a tool or mutate state');
}

export const registrationModes = [
  'edit',
  'readonly',
  'disabled',
  'revoked',
  'missingBackendPermission',
  'uninstalled',
  'otherProject',
] as const;

export function observePluginTools(
  manifests: readonly ExternalPluginManifestFile[],
  mode: (typeof registrationModes)[number],
) {
  const digest = '0'.repeat(64);
  const installed = (mode === 'uninstalled' ? [] : manifests).map(
    (manifest): InstalledExternalPlugin => ({
      id: manifest.id,
      manifest,
      grantedPermissions: manifest.permissions.filter((permission) => {
        if (mode === 'revoked') return permission !== 'mcp-tools';
        if (mode === 'missingBackendPermission')
          return permission !== 'backend-worker' && permission !== 'storage';
        return true;
      }),
      source: { kind: 'local', path: manifest.id },
      trustLevel: manifest.trustLevel,
      packageDigest: digest,
      trustedApprovedDigest: digest,
      installedAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
    }),
  );
  const global = Object.fromEntries(installed.map(({ id }) => [id, mode !== 'disabled']));
  const pluginLifecycle = createPluginLifecycleService({
    repo: {
      listInstalled: () => installed,
      getInstalled: (id) => installed.find((item) => item.id === id),
      readPreferences: () => ({
        version: 1,
        global,
        byProject: { other: Object.fromEntries(installed.map(({ id }) => [id, false])) },
        allowTrustedHostPlugins: true,
      }),
      savePreferences: unexpected,
    },
    transaction: unexpected,
    emitEvent: unexpected,
  });
  const host = {
    projectId: mode === 'otherProject' ? 'other' : 'inventory',
    run: { mode: mode === 'readonly' ? ('readonly' as const) : ('edit' as const) },
    pluginLifecycle,
    pluginWorkerHost: { call: unexpected },
    pluginStorage: { get: unexpected, list: unexpected, put: unexpected, remove: unexpected },
    verifyCurrent: unexpected,
    verifyDispatch: unexpected,
    event: unexpected,
    approve: unexpected,
    toolSignal: unexpected,
  };
  const tools: {
    name: string;
    kind: 'worker' | 'storage';
    description: string;
    hasHandler: boolean;
  }[] = [];
  function registrar(kind: 'worker' | 'storage'): ExternalWorkerToolRegistrar {
    return {
      mcpTools: tools,
      custom: (name, description, _schema, handler) => ({
        name,
        kind,
        description,
        hasHandler: typeof handler === 'function',
      }),
    };
  }
  registerExternalPluginStorageTools(host, registrar('storage'));
  registerExternalPluginWorkerTools(host, registrar('worker'));
  return tools;
}

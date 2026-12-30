/**
 * @file 验证本地插件扫描目录持久化与批量预览汇总纯逻辑。
 * @implementation 覆盖 local-plugin-batch 纯逻辑单测，浏览器交互用例已迁移至 local-plugin-batch.browser.test.ts。
 * @updated 2026-12-30T23:59:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExternalPluginPreviewResponse, ScannedLocalPlugin } from '@shared/plugins';
import {
  buildInstallRequestFromPreview,
  classifyScannedPluginStatus,
  LAST_LOCAL_SCAN_DIR_STORAGE_KEY,
  readLastLocalScanDir,
  summarizeBatchPreview,
  writeLastLocalScanDir,
  type BatchPluginEntry,
} from '../local-plugin-batch';
function makeScannedPlugin(overrides: Partial<ScannedLocalPlugin> = {}): ScannedLocalPlugin {
  return {
    id: 'community.demo',
    name: 'Demo Plugin',
    description: 'Demo description',
    version: '1.0.0',
    trustLevel: 'sandboxed',
    path: '/plugins/demo',
    source: 'local:/plugins/demo',
    permissions: ['storage'],
    ...overrides,
  };
}

function makePreview(
  plugin: ScannedLocalPlugin,
  overrides: Partial<ExternalPluginPreviewResponse> = {},
): ExternalPluginPreviewResponse {
  return {
    manifest: {
      id: plugin.id,
      name: plugin.name,
      description: plugin.description,
      version: plugin.version,
      apiVersion: 1,
      trustLevel: plugin.trustLevel,
      icon: 'box',
      defaultEnabled: true,
      uiEntry: 'index.html',
      permissions: plugin.permissions,
      contributes: {},
    },
    source: {
      kind: 'local',
      path: plugin.path,
    },
    files: ['atelier-plugin.json', 'index.js'],
    totalBytes: 2048,
    packageDigest: `sha256:${plugin.id.replace(/[^a-z0-9]/g, '')}0000000000000000`,
    trustLevel: plugin.trustLevel,
    trustEscalation: false,
    requiresTrustedHostApproval: plugin.trustLevel === 'trusted-host',
    existingVersion: plugin.installedVersion,
    addedPermissions: [],
    ...overrides,
  };
}

test('local scan directory storage helpers trim, persist, and tolerate storage errors', () => {
  const map = new Map<string, string>();
  const memoryStorage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };

  assert.equal(readLastLocalScanDir(memoryStorage), undefined);
  writeLastLocalScanDir('   ', memoryStorage);
  assert.equal(readLastLocalScanDir(memoryStorage), undefined);

  writeLastLocalScanDir('  F:\\工作\\atelier-handoff\\examples\\plugins  ', memoryStorage);
  assert.equal(
    map.get(LAST_LOCAL_SCAN_DIR_STORAGE_KEY),
    'F:\\工作\\atelier-handoff\\examples\\plugins',
  );
  assert.equal(readLastLocalScanDir(memoryStorage), 'F:\\工作\\atelier-handoff\\examples\\plugins');

  const brokenStorage = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(readLastLocalScanDir(brokenStorage), undefined);
  assert.doesNotThrow(() => writeLastLocalScanDir('/tmp/plugins', brokenStorage));
});

test('classifyScannedPluginStatus distinguishes not-installed, installed, and updatable', () => {
  assert.equal(classifyScannedPluginStatus({ version: '1.0.0' }), 'not-installed');
  assert.equal(
    classifyScannedPluginStatus({ version: '1.0.0', installedVersion: '1.0.0' }),
    'installed',
  );
  assert.equal(
    classifyScannedPluginStatus({ version: '2.1.0', installedVersion: '2.0.0' }),
    'updatable',
  );
});

test('summarizeBatchPreview aggregates permissions, Tier 2 trust, policy blocks, and devReload', () => {
  const tier1 = makeScannedPlugin({
    id: 'community.kanban',
    name: 'Todo Kanban',
    permissions: ['storage', 'mcp-tools'],
  });
  const tier2New = makeScannedPlugin({
    id: 'community.explorer',
    name: 'Code Explorer',
    trustLevel: 'trusted-host',
    permissions: ['storage', 'workspace-fs:read'],
    version: '2.0.0',
    installedVersion: '1.0.0',
  });
  const tier2Dev = makeScannedPlugin({
    id: 'community.runner',
    name: 'Task Runner',
    trustLevel: 'trusted-host',
    permissions: ['terminal'],
    version: '2.1.0',
    installedVersion: '2.1.0',
  });
  const broken = makeScannedPlugin({ id: 'community.broken', name: 'Broken' });

  const tier2NewPreview = makePreview(tier2New, {
    addedPermissions: ['workspace-fs:read'],
    requiresTrustedHostApproval: true,
  });
  const tier2DevPreview = makePreview(tier2Dev, {
    requiresTrustedHostApproval: false,
    trustEscalation: false,
  });

  const entries: BatchPluginEntry[] = [
    { plugin: tier1, status: 'ready', preview: makePreview(tier1) },
    { plugin: tier2New, status: 'ready', preview: tier2NewPreview },
    { plugin: tier2Dev, status: 'ready', preview: tier2DevPreview },
    { plugin: broken, status: 'preview-failed', error: 'Invalid manifest' },
  ];

  const blocked = summarizeBatchPreview(entries, false);
  assert.equal(blocked.readyEntries.length, 3);
  assert.equal(blocked.previewFailedEntries.length, 1);
  assert.equal(blocked.policyBlockedEntries.length, 2);
  assert.equal(blocked.canStartInstall, false);

  const allowed = summarizeBatchPreview(entries, true);
  assert.equal(allowed.policyBlockedEntries.length, 0);
  assert.equal(allowed.trustedHostNeedsConfirmEntries.length, 1);
  assert.equal(allowed.trustedHostNeedsConfirmEntries[0]?.plugin.id, 'community.explorer');
  assert.equal(allowed.trustedHostDevReloadEntries.length, 1);
  assert.equal(allowed.trustedHostDevReloadEntries[0]?.plugin.id, 'community.runner');
  assert.equal(allowed.canStartInstall, true);

  const storagePerm = allowed.aggregatedPermissions.find((p) => p.permission === 'storage');
  assert.deepEqual(storagePerm, { permission: 'storage', count: 2, isAddedInAny: false });
  const fsPerm = allowed.aggregatedPermissions.find((p) => p.permission === 'workspace-fs:read');
  assert.deepEqual(fsPerm, { permission: 'workspace-fs:read', count: 1, isAddedInAny: true });

  const reqNew = buildInstallRequestFromPreview(tier2New.source, tier2NewPreview);
  assert.equal(reqNew.confirmTrustedHost, true);
  assert.equal(reqNew.devReload, undefined);

  const reqDev = buildInstallRequestFromPreview(tier2Dev.source, tier2DevPreview);
  assert.equal(reqDev.confirmTrustedHost, undefined);
  assert.equal(reqDev.devReload, true);
});

/**
 * @file 验证共享工作台插件清单、偏好优先级裁决、外部清单转换与禁用路由回退规则。
 * @implementation 覆盖 !toggleable > byProject > global > defaultEnabled 优先级、双表面归属（atelier.schedules）与外部命名空间防护。
 * @updated 2026-12-29T05:55:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  allBuiltinPluginManifests,
  applyPluginPreferencePatch,
  builtinPluginManifestById,
  defaultPluginPreferences,
  externalPluginManifestSchema,
  isPluginEnabled,
  pluginIdForActionTarget,
  pluginIdForPanel,
  pluginIdForPathname,
  pluginPreferencePatchSchema,
  resolveEnabledWorkspaceFallbackPath,
  resolvePluginAvailability,
  toRuntimePluginManifest,
} from '#shared/plugins/index.js';
import { isWorkspaceLocation } from '#shared/workspace/workspace-location.js';

test('isPluginEnabled enforces !toggleable > byProject > global > defaultEnabled precedence', () => {
  const chat = builtinPluginManifestById['atelier.chat'];
  const git = builtinPluginManifestById['atelier.git'];

  // Core plugin cannot be turned off even if preferences record false
  assert.equal(
    isPluginEnabled(
      chat,
      {
        version: 1,
        global: { 'atelier.chat': false },
        byProject: { p1: { 'atelier.chat': false } },
      },
      'p1',
    ),
    true,
  );

  // Default enabled
  assert.equal(isPluginEnabled(git, defaultPluginPreferences, 'p1'), true);

  // Global disabled
  const globalOff = applyPluginPreferencePatch(defaultPluginPreferences, {
    pluginId: 'atelier.git',
    enabled: false,
  });
  assert.equal(isPluginEnabled(git, globalOff, 'p1'), false);
  assert.equal(isPluginEnabled(git, globalOff, 'p2'), false);

  // Project override wins over global
  const p1On = applyPluginPreferencePatch(globalOff, {
    pluginId: 'atelier.git',
    projectId: 'p1',
    enabled: true,
  });
  assert.equal(isPluginEnabled(git, p1On, 'p1'), true);
  assert.equal(isPluginEnabled(git, p1On, 'p2'), false);

  // Clearing project override (enabled: null) falls back to global
  const p1Cleared = applyPluginPreferencePatch(p1On, {
    pluginId: 'atelier.git',
    projectId: 'p1',
    enabled: null,
  });
  assert.equal(isPluginEnabled(git, p1Cleared, 'p1'), false);
  assert.equal(p1Cleared.byProject.p1, undefined);
});

test('pluginPreferencePatchSchema rejects null enabled without projectId', () => {
  assert.equal(
    pluginPreferencePatchSchema.safeParse({ pluginId: 'atelier.git', enabled: null }).success,
    false,
  );
  assert.equal(
    pluginPreferencePatchSchema.safeParse({
      pluginId: 'atelier.git',
      projectId: 'proj-1',
      enabled: null,
    }).success,
    true,
  );
});

test('dual-surface and dynamic routes resolve to owning plugin and fallback cleanly', () => {
  const sessionUuid = '11111111-2222-4333-8444-555555555555';
  assert.equal(pluginIdForPanel('atelier.schedule'), 'atelier.schedules');
  assert.equal(pluginIdForPathname('/schedules'), 'atelier.schedules');
  assert.equal(pluginIdForPathname('/tickets'), 'atelier.tickets');
  assert.equal(pluginIdForPathname(`/sessions/${sessionUuid}/terminal`), 'atelier.terminal');
  assert.equal(pluginIdForPathname(`/sessions/${sessionUuid}/browser`), 'atelier.browser');
  assert.equal(
    pluginIdForActionTarget({ kind: 'panel', panelId: 'atelier.schedule' }),
    'atelier.schedules',
  );

  const disabledSet = new Set(['atelier.terminal', 'atelier.tickets', 'community.todo-kanban']);
  const isEnabled = (id: string) => !disabledSet.has(id);

  assert.equal(
    resolveEnabledWorkspaceFallbackPath(`/sessions/${sessionUuid}/terminal`, isEnabled),
    `/sessions/${sessionUuid}`,
  );
  assert.equal(
    resolveEnabledWorkspaceFallbackPath(`/sessions/${sessionUuid}/browser`, isEnabled),
    undefined,
  );
  assert.equal(resolveEnabledWorkspaceFallbackPath('/tickets', isEnabled), '/sessions');
  assert.equal(
    resolveEnabledWorkspaceFallbackPath('/plugins/community.todo-kanban', isEnabled),
    '/sessions',
  );

  assert.equal(isWorkspaceLocation('/settings/plugins'), true);
  assert.equal(isWorkspaceLocation('/plugins/community.todo-kanban'), true);
});

test('externalPluginManifestSchema blocks atelier.* namespace and converts to runtime manifest', () => {
  assert.equal(
    externalPluginManifestSchema.safeParse({
      id: 'atelier.hijack',
      name: 'Hijack',
      description: 'Should fail',
      version: '1.0.0',
      apiVersion: 1,
    }).success,
    false,
  );

  const parsed = externalPluginManifestSchema.parse({
    id: 'community.todo-kanban',
    name: 'Todo Kanban',
    description: 'Project Kanban board with AI sync',
    version: '0.1.0',
    apiVersion: 1,
    icon: 'kanban-square',
    permissions: ['storage', 'mcp-tools'],
    contributes: {
      rail: { group: 'workspace', order: 50, label: 'Todos' },
      storageTools: [
        {
          name: 'todo_upsert',
          description: 'Create or update a todo card in the current project board.',
          collection: 'cards',
          operations: ['list', 'upsert', 'delete'],
        },
      ],
    },
  });

  const runtime = toRuntimePluginManifest({
    id: parsed.id,
    manifest: parsed,
    source: {
      kind: 'github',
      owner: 'demo',
      repo: 'atelier-todo',
      ref: 'main',
      subdir: '',
      commitSha: '0123456789abcdef0123456789abcdef01234567',
    },
    grantedPermissions: ['storage', 'mcp-tools'],
    packageDigest: '',
    trustLevel: 'sandboxed',
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
  });

  assert.equal(runtime.tier, 'external');
  assert.deepEqual(runtime.contributes.views, [
    { id: 'community.todo-kanban', path: '/plugins/community.todo-kanban' },
  ]);
  assert.equal(allBuiltinPluginManifests.length, 10);
});

test('resolvePluginAvailability distinguishes available, degraded, and unavailable', () => {
  const browser = builtinPluginManifestById['atelier.browser'];
  const terminal = builtinPluginManifestById['atelier.terminal'];
  const webEnv = {
    isDesktopHost: false,
    supportsNativeBrowser: false,
    supportsPtyTerminal: false,
    supportsLocalGit: true,
    supportsSideChat: true,
  };
  assert.deepEqual(resolvePluginAvailability(browser, webEnv), {
    availability: 'degraded',
    missingCapability: 'native-browser',
  });
  assert.deepEqual(resolvePluginAvailability(terminal, webEnv), {
    availability: 'unavailable',
    missingCapability: 'pty-terminal',
  });
});

test('rail quickKey is normalized to lowercase single alphanumeric char and builtin rail keys are unique', () => {
  const builtinKeys = allBuiltinPluginManifests
    .map((m) => ('rail' in m.contributes ? m.contributes.rail?.quickKey : undefined))
    .filter((k) => k !== undefined);
  assert.equal(builtinKeys.length, 8);
  assert.equal(new Set(builtinKeys).size, builtinKeys.length);

  const parsed = externalPluginManifestSchema.parse({
    id: 'community.quick-notes',
    name: 'Quick Notes',
    description: 'Notes plugin with custom rail quickKey',
    version: '1.0.0',
    apiVersion: 1,
    contributes: {
      rail: { group: 'tools', order: 60, quickKey: ' Q ' },
    },
  });
  assert.equal(parsed.contributes.rail?.quickKey, 'q');

  const runtime = toRuntimePluginManifest({
    id: parsed.id,
    manifest: parsed,
    source: {
      kind: 'github',
      owner: 'demo',
      repo: 'quick-notes',
      ref: 'main',
      subdir: '',
      commitSha: '0123456789abcdef0123456789abcdef01234567',
    },
    grantedPermissions: [],
    packageDigest: '',
    trustLevel: 'sandboxed',
    installedAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  });
  assert.equal(runtime.contributes.rail?.quickKey, 'q');

  for (const invalidKey of ['', 'ab', '/', '!', ' ']) {
    const res = externalPluginManifestSchema.safeParse({
      id: 'community.bad-key',
      name: 'Bad Key',
      description: 'Invalid rail quickKey',
      version: '1.0.0',
      apiVersion: 1,
      contributes: {
        rail: { group: 'tools', order: 60, quickKey: invalidKey },
      },
    });
    assert.equal(res.success, false, `Expected "${invalidKey}" to be rejected`);
  }
});

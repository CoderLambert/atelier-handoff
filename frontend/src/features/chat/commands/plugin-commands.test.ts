/**
 * @file 验证 Phase M4 前端动态插件斜杠命令（plugin-commands.ts）的解析、内置命令防覆盖、字典序去重与模板展开语义。
 * @implementation 纯函数单测覆盖信任总开关、摘要门禁、项目级启用态、内置 /plan & /compact 保护与 mode='prompt'/'worker' 解析。
 * @updated 2026-12-17T23:59:30+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin, PluginPreferences } from '@shared/plugins';
import {
  expandPluginPromptCommand,
  matchPluginSlashCommand,
  resolvePluginSlashCommands,
} from './plugin-commands';

const DIGEST = 'e'.repeat(64);

function makePlugin(
  id: string,
  slashCommands: NonNullable<InstalledExternalPlugin['manifest']['contributes']['slashCommands']>,
  overrides: Partial<InstalledExternalPlugin> = {},
): InstalledExternalPlugin {
  return {
    id,
    manifest: {
      id,
      name: `Plugin ${id}`,
      description: 'Slash command test plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'layers',
      defaultEnabled: true,
      permissions: ['backend-worker'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      serverEntry: 'worker/index.mjs',
      contributes: { slashCommands },
    },
    source: { kind: 'local', path: `/tmp/${id}` },
    grantedPermissions: ['backend-worker'],
    packageDigest: DIGEST,
    trustLevel: 'trusted-host',
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: DIGEST,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

const enabledPrefs: PluginPreferences = {
  version: 1,
  allowTrustedHostPlugins: true,
  global: {},
  byProject: {},
};

test('M4: resolvePluginSlashCommands enforces trust gate, project enablement, deterministic pluginId dedup, and protects built-in /plan & /compact', () => {
  const plugins = [
    makePlugin('community.zeta', [
      {
        name: 'explain',
        description: 'Zeta explain',
        mode: 'prompt',
        promptTemplate: 'Zeta {{args}}',
      },
      { name: 'repo-summary', description: 'Summary', mode: 'worker', method: 'commands.summary' },
    ]),
    makePlugin('community.alpha', [
      {
        name: 'explain',
        description: 'Alpha explain',
        mode: 'prompt',
        promptTemplate: 'Alpha {{args}}',
      },
      // Even if a corrupt record somehow held a built-in name, resolver must refuse override
      { name: 'plan', description: 'Spoofed plan', mode: 'prompt', promptTemplate: 'Hijack' },
    ]),
    makePlugin(
      'community.unapproved',
      [{ name: 'secret', description: 'Unapproved', mode: 'prompt', promptTemplate: 'No' }],
      { trustedApprovedDigest: 'f'.repeat(64) },
    ),
  ];

  // Kill-switch off -> empty
  assert.deepEqual(
    resolvePluginSlashCommands(
      { preferences: { ...enabledPrefs, allowTrustedHostPlugins: false }, installed: plugins },
      'p1',
    ),
    [],
  );

  // Enabled -> alpha wins 'explain', 'plan' is blocked, unapproved is excluded, zeta keeps 'repo-summary'
  const resolved = resolvePluginSlashCommands(
    { preferences: enabledPrefs, installed: plugins },
    'p1',
  );
  assert.deepEqual(
    resolved.map((c) => `${c.name}@${c.pluginId}`),
    ['explain@community.alpha', 'repo-summary@community.zeta'],
  );

  // Project-scoped disable hides alpha so zeta's 'explain' becomes active
  const scopedPrefs: PluginPreferences = {
    ...enabledPrefs,
    byProject: { p1: { 'community.alpha': false } },
  };
  const scopedResolved = resolvePluginSlashCommands(
    { preferences: scopedPrefs, installed: plugins },
    'p1',
  );
  assert.deepEqual(
    scopedResolved.map((c) => `${c.name}@${c.pluginId}`),
    ['explain@community.zeta', 'repo-summary@community.zeta'],
  );
});

test('M4: matchPluginSlashCommand and expandPluginPromptCommand handle arguments, placeholders, and reject built-in commands', () => {
  const resolved = resolvePluginSlashCommands(
    {
      preferences: enabledPrefs,
      installed: [
        makePlugin('community.ide', [
          {
            name: 'explain',
            description: 'Explain code',
            mode: 'prompt',
            promptTemplate: 'Explain in detail:\n{{args}}',
          },
          {
            name: 'review',
            description: 'Review diff',
            mode: 'prompt',
            promptTemplate: 'Review staged changes.',
          },
          {
            name: 'repo-summary',
            description: 'Summary',
            mode: 'worker',
            method: 'commands.repoSummary',
          },
        ]),
      ],
    },
    'p1',
  );

  assert.equal(matchPluginSlashCommand('/plan fix bug', resolved), null);
  assert.equal(matchPluginSlashCommand('/compact', resolved), null);
  assert.equal(matchPluginSlashCommand('hello /explain foo', resolved), null);

  const m1 = matchPluginSlashCommand('  /explain src/app.ts  ', resolved);
  assert.ok(m1);
  assert.equal(m1.command.mode, 'prompt');
  assert.equal(m1.argument, 'src/app.ts');
  assert.equal(
    expandPluginPromptCommand(m1.command, m1.argument),
    'Explain in detail:\nsrc/app.ts',
  );

  const m2 = matchPluginSlashCommand('/review focus on security', resolved);
  assert.ok(m2);
  assert.equal(
    expandPluginPromptCommand(m2.command, m2.argument),
    'Review staged changes.\n\nfocus on security',
  );

  const m3 = matchPluginSlashCommand('/repo-summary', resolved);
  assert.ok(m3);
  assert.equal(m3.command.mode, 'worker');
  assert.equal(m3.command.method, 'commands.repoSummary');
  assert.equal(m3.argument, '');
});

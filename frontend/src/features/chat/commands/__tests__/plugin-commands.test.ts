/**
 * @file 验证 Phase M4 前端动态插件斜杠命令（plugin-commands.ts）的解析、内置命令防覆盖、字典序去重与模板展开语义。
 * @implementation 纯函数单测覆盖信任总开关、摘要门禁、项目级启用态、内置 /plan & /compact 保护与 mode='prompt'/'worker' 解析。
 * @updated 2026-12-18T00:46:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { InstalledExternalPlugin, PluginPreferences } from '@shared/plugins';
import {
  executePluginSlashCommand,
  expandPluginPromptCommand,
  matchPluginSlashCommand,
  resolvePluginSlashCommands,
} from '../plugin-commands';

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

test('M4 hardening: executePluginSlashCommand enforces prompt send guards, worker transient toast, error surfacing, and disabled/workspaceFree gating', async () => {
  const commands = resolvePluginSlashCommands(
    {
      preferences: enabledPrefs,
      installed: [
        makePlugin('community.ide', [
          {
            name: 'explain',
            description: 'Explain code',
            mode: 'prompt',
            promptTemplate: 'Explain: {{args}}',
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

  // 1. disabled (e.g., workspaceFree) returns false without invoking worker or sendPrompt
  let sentCount = 0;
  let workerCount = 0;
  assert.equal(
    await executePluginSlashCommand({
      text: '/repo-summary',
      commands,
      disabled: true,
      projectId: null,
      canSendPrompt: true,
      onCancelEnhancement: () => undefined,
      onUpdateDraftText: () => undefined,
      sendPrompt: async () => {
        sentCount += 1;
      },
      callWorker: async () => {
        workerCount += 1;
        return {};
      },
    }),
    false,
  );
  assert.equal(sentCount, 0);
  assert.equal(workerCount, 0);

  // 2. mode: 'prompt' respects canSendPrompt=false (consumes command without calling sendPrompt or mutating draft)
  const drafts: Array<string> = [];
  assert.equal(
    await executePluginSlashCommand({
      text: '/explain src/app.ts',
      commands,
      projectId: 'p1',
      canSendPrompt: false,
      onCancelEnhancement: () => undefined,
      onUpdateDraftText: (next) => {
        drafts.push(next);
      },
      sendPrompt: async () => {
        sentCount += 1;
      },
    }),
    true,
  );
  assert.equal(drafts.length, 0);
  assert.equal(sentCount, 0);

  // 3. mode: 'prompt' with canSendPrompt=true expands draft and delegates to guarded sendPrompt
  assert.equal(
    await executePluginSlashCommand({
      text: '/explain src/app.ts',
      commands,
      projectId: 'p1',
      canSendPrompt: true,
      onCancelEnhancement: () => undefined,
      onUpdateDraftText: (next) => {
        drafts.push(next);
      },
      sendPrompt: async () => {
        sentCount += 1;
      },
    }),
    true,
  );
  assert.deepEqual(drafts, ['Explain: src/app.ts']);
  assert.equal(sentCount, 1);

  // 4. mode: 'worker' shows transient info/error toast without calling sendPrompt
  const toasts: Array<{ tone?: string; message: string; detail?: string }> = [];
  assert.equal(
    await executePluginSlashCommand({
      text: '/repo-summary',
      commands,
      projectId: 'p1',
      sessionId: 's1',
      canSendPrompt: false,
      onCancelEnhancement: () => undefined,
      onUpdateDraftText: (next) => {
        drafts.push(next);
      },
      sendPrompt: async () => {
        sentCount += 1;
      },
      callWorker: async () => ({ message: 'Branch main · 1 changed file(s)', detail: 'M  a.ts' }),
      showToast: ((opts: { tone?: string; message: string; detail?: string }) => {
        toasts.push(opts);
        return 'toast-1';
      }) as never,
    }),
    true,
  );
  assert.equal(sentCount, 1);
  assert.equal(toasts[0]?.tone, 'info');
  assert.match(toasts[0]?.message ?? '', /Branch main/u);

  assert.equal(
    await executePluginSlashCommand({
      text: '/repo-summary',
      commands,
      projectId: 'p1',
      canSendPrompt: false,
      onCancelEnhancement: () => undefined,
      onUpdateDraftText: () => undefined,
      sendPrompt: async () => undefined,
      callWorker: async () => {
        throw new Error('worker offline');
      },
      showToast: ((opts: { tone?: string; message: string; detail?: string }) => {
        toasts.push(opts);
        return 'toast-1';
      }) as never,
    }),
    true,
  );
  assert.equal(toasts[1]?.tone, 'error');
  assert.match(toasts[1]?.message ?? '', /worker offline/u);
});

test('M4 hardening: worker slashCommand requires backend-worker permission and overlapping submission does not leak to sendPrompt', async () => {
  // 1. Plugin lacking backend-worker permission must be skipped and must NOT shadow a permitted plugin
  const resolved = resolvePluginSlashCommands(
    {
      installed: [
        makePlugin(
          'community.alpha',
          [
            {
              name: 'repo-summary',
              description: 'Unpermitted worker command',
              mode: 'worker',
              method: 'commands.repoSummary',
            },
          ],
          { grantedPermissions: [] },
        ),
        makePlugin(
          'community.zeta',
          [
            {
              name: 'repo-summary',
              description: 'Permitted worker command',
              mode: 'worker',
              method: 'commands.repoSummary',
            },
          ],
          { grantedPermissions: ['backend-worker'] },
        ),
      ],
      preferences: enabledPrefs,
    },
    'p1',
  );
  assert.deepEqual(
    resolved.map((c) => `${c.name}@${c.pluginId}`),
    ['repo-summary@community.zeta'],
  );

  // 2. Overlapping plugin slash command submission while pendingRef.current === true is suppressed (returns true, does not fall through to sendPrompt)
  let releaseFirst: () => void = () => undefined;
  const firstPending = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let workerCalls = 0;
  let promptSends = 0;
  const pendingRef = { current: false };

  const firstRun = executePluginSlashCommand({
    text: '/repo-summary',
    commands: resolved,
    projectId: 'p1',
    canSendPrompt: true,
    pendingRef,
    onCancelEnhancement: () => undefined,
    onUpdateDraftText: () => undefined,
    sendPrompt: async () => {
      promptSends += 1;
    },
    callWorker: async () => {
      workerCalls += 1;
      await firstPending;
      return { message: 'done' };
    },
    showToast: (() => 't1') as never,
  });

  // Submit another plugin slash command while the first worker call is still in-flight
  const overlappingPluginCmd = await executePluginSlashCommand({
    text: '/repo-summary again',
    commands: resolved,
    projectId: 'p1',
    canSendPrompt: true,
    pendingRef,
    onCancelEnhancement: () => undefined,
    onUpdateDraftText: () => undefined,
    sendPrompt: async () => {
      promptSends += 1;
    },
    callWorker: async () => {
      workerCalls += 1;
      return { message: 'should-not-run' };
    },
    showToast: (() => 't2') as never,
  });
  assert.equal(overlappingPluginCmd, true);

  // Non-command chat text still returns false so normal chat isn't swallowed
  const normalChat = await executePluginSlashCommand({
    text: 'hello world',
    commands: resolved,
    projectId: 'p1',
    canSendPrompt: true,
    pendingRef,
    onCancelEnhancement: () => undefined,
    onUpdateDraftText: () => undefined,
    sendPrompt: async () => {
      promptSends += 1;
    },
  });
  assert.equal(normalChat, false);

  releaseFirst();
  assert.equal(await firstRun, true);
  assert.equal(workerCalls, 1);
  assert.equal(promptSends, 0);
  assert.equal(pendingRef.current, false);
});

/**
 * @file 验证 Phase M4：双引擎 Agent Hooks（共享墙钟总预算、排除规则、allow 永不绕过宿主 ask 审批、fail-open/fail-closed 隔离）与全栈参考插件 code-explorer-ide 端到端集成。
 * @implementation 覆盖记忆按条目取舍和运行停用，结合真实 createRunToolHooks、buildInitialPrompt、ExternalPluginWorkerHost 与 examples/plugins/code-explorer-ide 真实子进程验证全链路契约。
 * @updated 2027-01-01T01:03:00+08:00
 */
import { execFileSync } from 'node:child_process';
import { AppError } from '#shared/errors.js';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  externalPluginManifestSchema,
  type ExternalPluginManifestFile,
  type InstalledExternalPlugin,
} from '#shared/plugins/index.js';
import type { Run } from '#shared/types.js';
import {
  createExternalPluginWorkerHost,
  createPluginAgentHooksDispatcher,
  type ExternalPluginWorkerHost,
  type InstalledExternalPluginRecord,
  type PluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { buildInitialPrompt } from '#server/modules/runs/run-environment.js';
import { createRunToolHooks } from '#server/modules/runs/tools/hooks.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';

const DIGEST_OK = 'c'.repeat(64);

function makeTrustedPlugin(
  id: string,
  agentHooks: NonNullable<ExternalPluginManifestFile['contributes']['agentHooks']>,
  overrides: Partial<InstalledExternalPlugin> = {},
): InstalledExternalPlugin {
  return {
    id,
    manifest: {
      id,
      name: `Plugin ${id}`,
      description: 'M4 hook test plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['backend-worker'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      serverEntry: 'worker/index.mjs',
      contributes: { agentHooks },
    },
    source: { kind: 'local', path: `/tmp/${id}` },
    grantedPermissions: ['backend-worker'],
    packageDigest: DIGEST_OK,
    trustLevel: 'trusted-host',
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: DIGEST_OK,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

function makeStubLifecycle(
  plugins: InstalledExternalPlugin[],
  options: { allowTrusted?: boolean; disabled?: Set<string> } = {},
): PluginLifecycleService {
  const allowTrusted = options.allowTrusted ?? true;
  const disabled = options.disabled ?? new Set<string>();
  return {
    readPreferences: () => ({
      version: 1,
      allowTrustedHostPlugins: allowTrusted,
      global: {},
      byProject: {},
    }),
    listInstalled: () => plugins,
    getInstalled: (id: string) => plugins.find((p) => p.id === id),
    getInstalledRecord: (id: string) =>
      plugins.find((p) => p.id === id) as InstalledExternalPluginRecord | undefined,
    isEnabled: (id: string) => !disabled.has(id) && plugins.some((p) => p.id === id),
    registerHooks: () => () => undefined,
    registerTrustedHostKillSwitch: () => () => undefined,
  } as unknown as PluginLifecycleService;
}

test('M4: agent-hooks excludes compact, plan-proposal, workspaceFree, sideChat.discussion, and subagent runs', async () => {
  let calls = 0;
  const plugins = [
    makeTrustedPlugin('community.audit', [
      { hook: 'beforePromptAssemble', method: 'h.prompt', policy: 'fail-open' },
      { hook: 'beforeToolCall', method: 'h.pre', policy: 'fail-closed' },
      { hook: 'afterToolCall', method: 'h.post', policy: 'fail-open' },
      { hook: 'onRunCompleted', method: 'h.done', policy: 'fail-open' },
    ]),
  ];
  const workerHost = {
    call: async () => {
      calls += 1;
      return { action: 'deny', reason: 'should never run' };
    },
  } as unknown as ExternalPluginWorkerHost;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle: makeStubLifecycle(plugins),
    workerHost,
  });

  const excludedContexts = [
    { runId: 'r1', sessionId: 's1', projectId: 'p1', purpose: 'compact' as const },
    { runId: 'r2', sessionId: 's1', projectId: 'p1', purpose: 'plan-proposal' as const },
    { runId: 'r3', sessionId: 's1', projectId: 'p1', workspaceFree: true },
    { runId: 'r4', sessionId: 's1', projectId: null },
    { runId: 'r5', sessionId: 's1', projectId: 'p1', sideChatMode: 'discussion' as const },
  ];

  for (const ctx of excludedContexts) {
    assert.equal(dispatcher.isEligibleRun(ctx), false);
    assert.equal(
      await dispatcher.runBeforePromptAssemble(ctx, { inputText: 'hi', resumeExisting: false }),
      '',
    );
    assert.deepEqual(
      await dispatcher.runBeforeToolCall(ctx, { toolName: 'Bash', toolInput: { command: 'ls' } }),
      { action: 'allow' },
    );
    dispatcher.dispatchAfterToolCall(ctx, { toolName: 'Bash', ok: true, outputPreview: 'ok' });
    dispatcher.dispatchOnRunCompleted(ctx, { status: 'completed' });
  }

  // Subagent tool calls (agentId present) must also be skipped on an otherwise eligible run
  const normalCtx = { runId: 'r6', sessionId: 's1', projectId: 'p1' };
  assert.equal(dispatcher.isEligibleRun(normalCtx), true);
  assert.deepEqual(
    await dispatcher.runBeforeToolCall(normalCtx, {
      toolName: 'Read',
      toolInput: { file_path: 'a.ts' },
      agentId: 'subagent-1',
    }),
    { action: 'allow' },
  );
  dispatcher.dispatchAfterToolCall(normalCtx, {
    toolName: 'Read',
    ok: true,
    outputPreview: 'ok',
    agentId: 'subagent-1',
  });

  assert.equal(calls, 0, 'No worker hook should execute for excluded runs or subagents');
});

test('M4: beforePromptAssemble runs in parallel under shared budget, merges in pluginId order with equal quota & 4000-char cap, and injects into user turn context (not systemPrompt)', async () => {
  const warnings: string[] = [];
  const plugins = [
    makeTrustedPlugin('community.zeta', [
      { hook: 'beforePromptAssemble', method: 'prompt', policy: 'fail-open' },
    ]),
    makeTrustedPlugin('community.alpha', [
      { hook: 'beforePromptAssemble', method: 'prompt', policy: 'fail-open' },
    ]),
    makeTrustedPlugin('community.hung', [
      { hook: 'beforePromptAssemble', method: 'prompt', policy: 'fail-open' },
    ]),
  ];

  const workerHost = {
    call: async (pluginId: string) => {
      if (pluginId === 'community.hung') {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return { context: 'late' };
      }
      if (pluginId === 'community.alpha') {
        await new Promise((resolve) => setTimeout(resolve, 15));
        return { context: 'A'.repeat(120) };
      }
      return { context: 'Z'.repeat(120) };
    },
  } as unknown as ExternalPluginWorkerHost;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle: makeStubLifecycle(plugins),
    workerHost,
    promptTimeoutMs: 90,
    promptMaxChars: 150,
    onWarning: (msg) => warnings.push(msg),
  });

  const startedAt = Date.now();
  const context = await dispatcher.runBeforePromptAssemble(
    { runId: 'r1', sessionId: 's1', projectId: 'p1', mode: 'edit' },
    { inputText: 'Fix bug', resumeExisting: true },
  );
  const elapsedMs = Date.now() - startedAt;

  assert.ok(elapsedMs < 350, `Expected shared ~90ms timeout, took ${elapsedMs}ms`);
  assert.ok(context.length <= 150, `Expected <= 150 chars, got ${context.length}`);
  const alphaIdx = context.indexOf('[community.alpha]');
  const zetaIdx = context.indexOf('[community.zeta]');
  assert.ok(alphaIdx >= 0 && zetaIdx > alphaIdx, 'Must merge deterministically in pluginId order');
  assert.equal(context.includes('community.hung'), false);
  assert.ok(warnings.some((w) => w.includes('community.hung')));

  // Verify buildInitialPrompt injects pluginPromptContext into user turn context (not systemPrompt)
  const prompt = buildInitialPrompt({
    native: false,
    mode: 'edit',
    selectedSkill: false,
    projectInstructions: '',
    historyContext: '',
    packageNames: [],
    nativePackagePaths: [],
    weatherEnabled: false,
    bindingGuidance: [],
    attachmentGuidance: '',
    checkpoint: '',
    pluginPromptContext: context,
    inputText: 'Fix bug',
  });
  assert.ok(prompt.includes('<plugin_context>'));
  assert.ok(prompt.includes('[community.alpha]'));
  assert.ok(prompt.endsWith('用户本轮任务：\nFix bug'));
});

test('M4: beforeToolCall enforces shared wall-clock budget, fail-open vs fail-closed with pluginId attribution, and allow NEVER bypasses host ask approval', async () => {
  const invocationOrder: string[] = [];
  const plugins = [
    makeTrustedPlugin('community.beta', [
      { hook: 'beforeToolCall', method: 'audit', policy: 'fail-closed' },
    ]),
    makeTrustedPlugin('community.alpha', [
      { hook: 'beforeToolCall', method: 'audit', policy: 'fail-open' },
    ]),
  ];

  let alphaMode: 'allow' | 'slow' | 'deny' = 'allow';
  let betaMode: 'allow' | 'throw' = 'allow';

  const workerHost = {
    call: async (pluginId: string) => {
      invocationOrder.push(pluginId);
      if (pluginId === 'community.alpha') {
        if (alphaMode === 'slow') {
          await new Promise((r) => setTimeout(r, 120));
          return { action: 'allow' };
        }
        if (alphaMode === 'deny') {
          return { action: 'deny', reason: 'blocked by alpha policy' };
        }
        return { action: 'allow' };
      }
      if (betaMode === 'throw') throw new Error('audit worker crashed');
      return { action: 'allow' };
    },
  } as unknown as ExternalPluginWorkerHost;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle: makeStubLifecycle(plugins),
    workerHost,
    preToolTimeoutMs: 80,
    onWarning: () => undefined,
  });

  const ctx = { runId: 'r1', sessionId: 's1', projectId: 'p1', mode: 'edit' as const };

  // 1. Both allow -> verify createRunToolHooks still returns 'ask' for controlled Bash!
  const fakeRun = { id: 'r1', sessionId: 's1', mode: 'edit' } as Run;
  const blockedEvents: unknown[] = [];
  const toolHooks = createRunToolHooks({
    run: fakeRun,
    projectId: 'p1',
    sessionId: 's1',
    workingDirectory: '/tmp',
    native: false,
    delegate: false,
    sdkSessionId: 'sdk-1',
    signal: new AbortController().signal,
    store: {
      get: () => fakeRun,
      event: (_r: string, _s: string, type: string, payload: unknown) => {
        if (type === 'tool.blocked') blockedEvents.push(payload);
      },
    } as never,
    files: {} as never,
    documentPaths: new Map(),
    candidates: new Map(),
    skillCalls: new Map(),
    verifyCurrent: () => undefined,
    updatePlan: () => undefined,
    allowed: () => true,
    subagents: { actor: () => undefined } as never,
    turn: { onToolBoundary: () => undefined, sendInsertion: () => undefined } as never,
    ledger: {
      hasSeenTool: () => false,
      recordBlockedTool: () => undefined,
    } as never,
    toolGate: { issue: () => 't' } as never,
    mcpInputs: new Map(),
    exploreTools: [],
    workerTools: [],
    pagedOutputIds: new Set(),
    pluginAgentHooks: dispatcher,
    pluginHookContext: ctx,
    appToolId: (id) => id,
    createTool: () => ({ id: 't1', name: 'Bash' }) as never,
    finishTool: () => undefined,
    finishWithBashLog: async () => undefined,
    finishBashTask: async () => undefined,
    feedbackFor: () => undefined,
    cleanError: (err) => (err instanceof Error ? err.message : String(err)),
  });

  const preToolCb = toolHooks.PreToolUse[0]?.hooks[0];
  assert.ok(preToolCb);

  const allowRes = (await preToolCb(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      tool_name: 'Bash',
      tool_use_id: 'tu-1',
      tool_input: { command: 'echo ok' },
    } as never,
    undefined,
    { signal: new AbortController().signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string } };

  assert.deepEqual(invocationOrder, ['community.alpha', 'community.beta']);
  assert.equal(
    allowRes.hookSpecificOutput?.permissionDecision,
    'ask',
    'Plugin allow MUST fall through to host ask/PermissionService approval chain',
  );

  // 2. First plugin deny short-circuits remaining plugins
  invocationOrder.length = 0;
  alphaMode = 'deny';
  const denyRes = (await preToolCb(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      tool_name: 'Bash',
      tool_use_id: 'tu-2',
      tool_input: { command: 'rm -rf /' },
    } as never,
    undefined,
    { signal: new AbortController().signal },
  )) as { hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } };
  assert.deepEqual(invocationOrder, ['community.alpha']);
  assert.equal(denyRes.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(denyRes.hookSpecificOutput?.permissionDecisionReason ?? '', /community\.alpha/u);
  assert.equal(blockedEvents.length, 1);

  // 2b. Agent tool delegation is symmetrically excluded from plugin beforeToolCall hooks
  invocationOrder.length = 0;
  await preToolCb(
    {
      hook_event_name: 'PreToolUse',
      session_id: 'sdk-1',
      tool_name: 'Agent',
      tool_use_id: 'tu-agent',
      tool_input: { description: 'subtask' },
    } as never,
    undefined,
    { signal: new AbortController().signal },
  );
  assert.deepEqual(
    invocationOrder,
    [],
    'Agent tool must be excluded from plugin beforeToolCall hooks symmetrically with afterToolCall',
  );

  // 3. fail-closed plugin crash denies and cites pluginId
  alphaMode = 'allow';
  betaMode = 'throw';
  const crashDecision = await dispatcher.runBeforeToolCall(ctx, {
    toolName: 'Bash',
    toolInput: { command: 'ls' },
  });
  assert.equal(crashDecision.action, 'deny');
  if (crashDecision.action === 'deny') {
    assert.equal(crashDecision.pluginId, 'community.beta');
    assert.match(crashDecision.reason, /community\.beta/u);
  }

  // 4. Shared wall-clock budget exhausted by slow fail-open alpha -> beta (fail-closed) denies immediately without waiting another full budget
  alphaMode = 'slow';
  betaMode = 'allow';
  const startedAt = Date.now();
  const budgetDecision = await dispatcher.runBeforeToolCall(ctx, {
    toolName: 'Bash',
    toolInput: { command: 'ls' },
  });
  const elapsedMs = Date.now() - startedAt;
  assert.ok(elapsedMs < 250, `Expected shared ~80ms budget, took ${elapsedMs}ms`);
  assert.equal(budgetDecision.action, 'deny');
  if (budgetDecision.action === 'deny') {
    assert.equal(budgetDecision.pluginId, 'community.beta');
    assert.match(budgetDecision.reason, /community\.beta/u);
  }
});

test('M4: full-stack reference plugin examples/plugins/code-explorer-ide validates manifest and runs real worker host-call, WS stream, slash command, and Agent Hooks end-to-end', async () => {
  const pluginDir = resolve(process.cwd(), 'examples/plugins/code-explorer-ide');
  const rawManifest = JSON.parse(
    await readFile(join(pluginDir, 'atelier-plugin.json'), 'utf8'),
  ) as unknown;
  const manifest = externalPluginManifestSchema.parse(rawManifest);
  assert.equal(manifest.id, 'community.code-explorer-ide');
  assert.equal(manifest.trustLevel, 'trusted-host');
  assert.ok(
    manifest.contributes.slashCommands?.some((c) => c.name === 'explain' && c.mode === 'prompt'),
  );
  assert.ok(
    manifest.contributes.slashCommands?.some(
      (c) => c.name === 'repo-summary' && c.mode === 'worker',
    ),
  );
  assert.equal(manifest.contributes.agentHooks?.length, 4);

  const workDir = await mkdtemp(join(tmpdir(), 'atelier-m4-ide-'));
  const projDir = join(workDir, 'sample-project');
  const dataDir = join(workDir, 'data');
  await Promise.all([mkdir(projDir, { recursive: true }), mkdir(dataDir, { recursive: true })]);
  await writeFile(join(projDir, 'index.ts'), 'export const answer = 42;\n', 'utf8');
  await writeFile(join(projDir, 'README.md'), '# Demo\n', 'utf8');
  execFileSync('git', ['init'], { cwd: projDir, stdio: 'ignore' });
  execFileSync('git', ['add', 'index.ts'], { cwd: projDir, stdio: 'ignore' });

  const record: InstalledExternalPluginRecord = {
    id: manifest.id,
    manifest,
    source: { kind: 'local', path: pluginDir },
    grantedPermissions: [...manifest.permissions],
    packageDigest: DIGEST_OK,
    trustLevel: 'trusted-host',
    trustedApprovedAt: '2026-12-17T00:00:00.000Z',
    trustedApprovedDigest: DIGEST_OK,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    installDir: pluginDir,
  };

  const lifecycle = makeStubLifecycle([record]);
  const hostServicesRuntime = createPluginHostServicesRuntime({
    dataDir,
    lifecycle,
    projects: {
      getProject: (id) =>
        id === 'proj-ide'
          ? {
              id: 'proj-ide',
              name: 'Sample Project',
              path: projDir,
              branch: 'main',
              available: true,
              createdAt: '',
              updatedAt: '',
            }
          : undefined,
    },
    worktrees: {
      activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
      writeCheckout: async () => {
        throw new Error('unused');
      },
    },
    terminalSupported: true,
  });

  const workerHost = createExternalPluginWorkerHost({
    lifecycle,
    defaultTimeoutMs: 5000,
  });
  workerHost.bindHostServices(hostServicesRuntime.container);

  try {
    // 1. Worker bidirectional host-call fs.listDir & fs.readFile
    const listRes = (await workerHost.call(
      manifest.id,
      'fs.listDir',
      { dir: '' },
      { projectId: 'proj-ide' },
    )) as {
      entries: Array<{ name: string }>;
    };
    assert.ok(listRes.entries.some((e) => e.name === 'index.ts'));

    // 2. Streaming file chunks via openStream + credit ack
    const chunks: string[] = [];
    await new Promise<void>((resolveStream, rejectStream) => {
      void workerHost
        .openStream(
          manifest.id,
          {
            streamId: 'ide-stream-1',
            method: 'stream.readFileChunks',
            params: { path: 'index.ts' },
            projectId: 'proj-ide',
          },
          {
            onChunk: (data) => chunks.push(String(data)),
            onEnd: () => resolveStream(),
            onError: (err) => rejectStream(new Error(err.message)),
          },
        )
        .catch(rejectStream);
    });
    assert.equal(chunks.join(''), 'export const answer = 42;\n');

    // 2b. Worker commands.repoSummary (uses indexStatus/workingTreeStatus) & terminal.probe
    const summaryRes = (await workerHost.call(
      manifest.id,
      'commands.repoSummary',
      {},
      { projectId: 'proj-ide' },
    )) as { message: string; detail: string };
    assert.match(summaryRes.message, /Branch /u);
    assert.match(summaryRes.detail, /A\. index\.ts/u);
    assert.match(summaryRes.detail, /\.\? README\.md/u);

    // 2c. Enhanced IDE capabilities: fs.stat, search.grep, commands.searchCode
    const statRes = (await workerHost.call(
      manifest.id,
      'fs.stat',
      { path: 'index.ts' },
      { projectId: 'proj-ide' },
    )) as { isFile: boolean; size: number };
    assert.equal(statRes.isFile, true);
    assert.ok(statRes.size > 0);

    const searchRes = (await workerHost.call(
      manifest.id,
      'search.grep',
      { query: 'answer = 42' },
      { projectId: 'proj-ide' },
    )) as { matches: Array<{ path: string; line: number; preview: string }>; scannedFiles: number };
    assert.equal(searchRes.matches.length, 1);
    assert.equal(searchRes.matches[0]?.path, 'index.ts');
    assert.equal(searchRes.matches[0]?.line, 1);

    const searchCmdRes = (await workerHost.call(
      manifest.id,
      'commands.searchCode',
      { args: 'Demo' },
      { projectId: 'proj-ide' },
    )) as { message: string; detail: string };
    assert.match(searchCmdRes.message, /1 match/u);
    assert.match(searchCmdRes.detail, /README\.md:1/u);

    const probeRes = (await workerHost.call(
      manifest.id,
      'terminal.probe',
      {},
      { projectId: 'proj-ide' },
    )) as { probed: boolean; terminalId: string | null };
    assert.equal(probeRes.probed, true);
    assert.ok(probeRes.terminalId);

    // 3. Agent hooks dispatcher against real code-explorer-ide worker
    const hooksDispatcher = createPluginAgentHooksDispatcher({ lifecycle, workerHost });
    const preDecision = await hooksDispatcher.runBeforeToolCall(
      { runId: 'r1', sessionId: 's1', projectId: 'proj-ide', mode: 'edit' },
      { toolName: 'Read', toolInput: { file_path: 'index.ts' } },
    );
    assert.deepEqual(preDecision, { action: 'allow' });

    const events: Array<{ event: string }> = [];
    const unsub = workerHost.subscribeWorkerEvents(manifest.id, 'proj-ide', (ev) =>
      events.push(ev),
    );
    hooksDispatcher.dispatchOnRunCompleted(
      { runId: 'r1', sessionId: 's1', projectId: 'proj-ide', mode: 'edit' },
      { status: 'completed' },
    );
    await new Promise((r) => setTimeout(r, 80));
    unsub();
    assert.ok(events.some((e) => e.event === 'run.completed'));
  } finally {
    workerHost.terminateAll();
    hostServicesRuntime.dispose();
    await rm(workDir, { recursive: true, force: true });
  }
});

test('M4 hardening: fail-closed denies malformed/missing-action payloads, afterToolCall isolates timeouts, and beforePromptAssemble honors AbortSignal', async () => {
  const plugins = [
    makeTrustedPlugin('community.strict', [
      { hook: 'beforePromptAssemble', method: 'h.prompt', policy: 'fail-open' },
      { hook: 'beforeToolCall', method: 'h.pre', policy: 'fail-closed' },
      { hook: 'afterToolCall', method: 'h.post', policy: 'fail-open' },
    ]),
  ];
  const lifecycle = makeStubLifecycle(plugins);
  let preResponse: unknown = null;
  const warnings: string[] = [];
  const postCalls: Array<{ ok: unknown; toolName: string }> = [];

  const workerHost = {
    call: async (_pluginId: string, method: string, params: unknown) => {
      if (method === 'h.pre') return preResponse;
      if (method === 'h.prompt') {
        await new Promise((r) => setTimeout(r, 150));
        return { context: 'late context' };
      }
      if (method === 'h.post') {
        const rec = params as { ok: unknown; toolName: string };
        postCalls.push({ ok: rec.ok, toolName: rec.toolName });
        await new Promise((r) => setTimeout(r, 120));
        return { ok: true };
      }
      return undefined;
    },
  } as unknown as ExternalPluginWorkerHost;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle,
    workerHost,
    promptTimeoutMs: 250,
    postToolTimeoutMs: 40,
    onWarning: (msg) => warnings.push(msg),
  });
  const ctx = { runId: 'r-hard', sessionId: 's-hard', projectId: 'proj-1', mode: 'edit' as const };

  // 1. Every malformed or missing-action payload denies under fail-closed and cites pluginId
  for (const bad of [null, undefined, {}, { action: undefined }, 'deny', { action: 'maybe' }]) {
    preResponse = bad;
    const res = await dispatcher.runBeforeToolCall(ctx, {
      toolName: 'Bash',
      toolInput: { command: 'ls' },
    });
    assert.equal(res.action, 'deny', `Expected deny for payload ${JSON.stringify(bad)}`);
    if (res.action === 'deny') {
      assert.equal(res.pluginId, 'community.strict');
      assert.match(res.reason, /community\.strict/u);
    }
  }

  // 2. AbortSignal cancels beforePromptAssemble promptly without waiting full timeout
  const controller = new AbortController();
  const startedAt = Date.now();
  setTimeout(() => controller.abort(), 20);
  const promptCtx = await dispatcher.runBeforePromptAssemble(
    ctx,
    { inputText: 'hi', resumeExisting: false },
    controller.signal,
  );
  assert.equal(promptCtx, '');
  assert.ok(
    Date.now() - startedAt < 120,
    'Expected AbortSignal to cancel beforePromptAssemble quickly',
  );

  // 3. afterToolCall is async fire-and-forget and isolates slow worker timeouts
  const postStart = Date.now();
  dispatcher.dispatchAfterToolCall(ctx, {
    toolName: 'Read',
    ok: true,
    outputPreview: 'ok',
  });
  dispatcher.dispatchAfterToolCall(ctx, {
    toolName: 'Bash',
    ok: false,
    outputPreview: 'failed',
  });
  assert.ok(Date.now() - postStart < 30, 'afterToolCall must not block caller');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(postCalls.length, 2);
  assert.equal(postCalls[0]?.ok, true);
  assert.equal(postCalls[1]?.ok, false);
  assert.ok(warnings.some((w) => w.includes('afterToolCall failed for community.strict')));
});

test('M4 hardening: beforeToolCall classifies PLUGIN_WORKER_TIMEOUT as budgetExhausted and logs warning on fail-open invalid action', async () => {
  const plugins = [
    makeTrustedPlugin('community.first', [
      { hook: 'beforeToolCall', method: 'h.pre', policy: 'fail-open' },
    ]),
    makeTrustedPlugin('community.second', [
      { hook: 'beforeToolCall', method: 'h.pre', policy: 'fail-closed' },
    ]),
  ];
  const lifecycle = makeStubLifecycle(plugins);
  const warnings: string[] = [];
  const called: string[] = [];
  let firstMode: 'invalid-action' | 'worker-timeout' = 'invalid-action';

  const workerHost = {
    call: async (pluginId: string) => {
      called.push(pluginId);
      if (pluginId === 'community.first') {
        if (firstMode === 'invalid-action') return { action: 'maybe' };
        throw new AppError('PLUGIN_WORKER_TIMEOUT', 'worker timed out', 504);
      }
      return { action: 'allow' };
    },
  } as unknown as ExternalPluginWorkerHost;

  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle,
    workerHost,
    preToolTimeoutMs: 2_000,
    onWarning: (msg) => warnings.push(msg),
  });
  const ctx = {
    runId: 'r-m4-minor',
    sessionId: 's-m4-minor',
    projectId: 'proj-1',
    mode: 'edit' as const,
  };

  // 1. fail-open invalid action emits warning and continues to next plugin
  const invalidRes = await dispatcher.runBeforeToolCall(ctx, {
    toolName: 'Read',
    toolInput: { file_path: 'README.md' },
  });
  assert.equal(invalidRes.action, 'allow');
  assert.deepEqual(called, ['community.first', 'community.second']);
  assert.ok(
    warnings.some((w) => w.includes('invalid action') && w.includes('community.first')),
    'Expected fail-open invalid action to emit warning with pluginId',
  );

  // 2. PLUGIN_WORKER_TIMEOUT marks budgetExhausted so subsequent fail-closed hook denies immediately without calling its worker
  called.length = 0;
  firstMode = 'worker-timeout';
  const timeoutRes = await dispatcher.runBeforeToolCall(ctx, {
    toolName: 'Bash',
    toolInput: { command: 'ls' },
  });
  assert.equal(timeoutRes.action, 'deny');
  if (timeoutRes.action === 'deny') {
    assert.equal(timeoutRes.pluginId, 'community.second');
    assert.match(timeoutRes.reason, /community\.second/u);
  }
  assert.deepEqual(
    called,
    ['community.first'],
    'Subsequent fail-closed hook must short-circuit without invoking worker when PLUGIN_WORKER_TIMEOUT exhausts shared budget',
  );
});

test('memory hook is suppressed before dispatch and never sliced or confused with other plugins', async () => {
  const memoryId = 'community.project-memory';
  const plugins = [memoryId, 'community.audit'].map((id) =>
    makeTrustedPlugin(id, [
      { hook: 'beforePromptAssemble', method: 'prompt', policy: 'fail-open' },
    ]),
  );
  const calls: string[] = [];
  const trace: unknown[] = [];
  const entry = {
    revision: 'a'.repeat(64),
    reason: 'always',
    line: '- [RULE] Deploy: Never deploy unless approved',
    content: 'Never deploy unless approved',
  };
  const makeDispatcher = (promptMaxChars: number) =>
    createPluginAgentHooksDispatcher({
      lifecycle: makeStubLifecycle(plugins),
      promptMaxChars,
      workerHost: {
        call: async (id) => {
          calls.push(id);
          return {
            context: id === memoryId ? 'unsafe fallback' : 'audit',
            memory: { version: 1, paused: false, omitted: 0, entries: [entry] },
          };
        },
      },
    });
  const dispatcher = makeDispatcher(90);
  const ctx = { runId: 'r', projectId: 'p', sessionId: 's' };
  const input = {
    inputText: 'deploy',
    resumeExisting: false,
    onMemory: (value: unknown) => trace.push(value),
  };
  assert.equal(
    await dispatcher.runBeforePromptAssemble({ ...ctx, memoryDisabled: true }, input),
    '[community.audit]\naudit',
  );
  assert.deepEqual(calls, ['community.audit']);
  assert.equal(await dispatcher.runBeforePromptAssemble(ctx, input), '[community.audit]\naudit');
  assert.equal(trace.length, 2);
  assert.match(JSON.stringify(trace), /budget/);
  const roomy = makeDispatcher(120);
  const included = await roomy.runBeforePromptAssemble(ctx, input);
  assert.ok(included.endsWith(entry.line) && included.length <= 120);
  const covered = await roomy.runBeforePromptAssemble(ctx, {
    ...input,
    projectInstructions: '- Never deploy unless approved',
  });
  assert.equal(covered, '[community.audit]\naudit');
  assert.match(JSON.stringify(trace.at(-1)), /covered/);
  assert.doesNotMatch(JSON.stringify(trace), /Never deploy/);
});

/**
 * @file 验证外部插件声明式 storageTools 与 workerTools 的四档权限裁剪、审批门禁、TOCTOU 复检、Hook 联动与子代理隔离。
 * @implementation 覆盖 Phase 2A ADR 全量矩阵：manifest access 默认值与 8 个官方插件静态契约、readonly 注册/执行兜底、approval/auto_edits 人工审批、trusted 自动放行、64 KiB 参数上限、TOCTOU 二次复检、toolSignal 取消语义、beforeToolCall 不可绕过宿主审批及 buildSubagentToolLists 白名单隔离。
 * @updated 2026-12-30T21:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  externalPluginManifestSchema,
  externalWorkerToolSchema,
  toRuntimePluginManifest,
  type PluginToolAccess,
} from '#shared/plugins/index.js';
import type { Permission, Run, ToolCall } from '#shared/types.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { Store } from '../../server/store.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  createPluginStorageService,
  registerExternalPluginStorageTools,
  registerExternalPluginWorkerTools,
  type ExternalPluginMcpHost,
  type ExternalPluginWorkerHost,
  type PluginAgentHooksDispatcher,
} from '#server/modules/plugins/index.js';
import { buildSubagentToolLists } from '#server/modules/runs/sdk/tool-options.js';
import { createRunToolHooks } from '#server/modules/runs/tools/hooks.js';
import { ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';
import {
  MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES,
  boundPluginMcpOutput,
  type ExternalPluginMcpToolExtras,
} from '#server/modules/plugins/external/mcp-governance.js';

interface RegisteredToolEntry {
  readonly name: string;
  readonly description: string;
  readonly schema: z.ZodObject<z.ZodRawShape>;
  readonly extras?: ExternalPluginMcpToolExtras;
  readonly call: (rawArgs: Record<string, unknown>, toolCallId?: string) => Promise<unknown>;
}

function requireTool(
  tools: ReadonlyMap<string, RegisteredToolEntry>,
  name: string,
): RegisteredToolEntry {
  const entry = tools.get(name);
  assert.ok(entry, `Expected registered tool "${name}"`);
  return entry;
}

function createMockRegistrar() {
  const tools = new Map<string, RegisteredToolEntry>();
  const mcpTools: unknown[] = [];
  return {
    tools,
    mcpTools,
    registrar: {
      mcpTools,
      custom<Shape extends z.ZodRawShape>(
        name: string,
        description: string,
        shape: Shape,
        handler: (args: z.infer<z.ZodObject<Shape>>, id: string) => Promise<unknown>,
        extras?: ExternalPluginMcpToolExtras,
      ) {
        const schema = z.strictObject(shape);
        tools.set(name, {
          name,
          description,
          schema,
          extras,
          call: async (rawArgs, toolCallId) => {
            const parsed = schema.parse(rawArgs);
            return handler(parsed, toolCallId ?? `call-${name}`);
          },
        });
        return { name };
      },
    },
  };
}

async function seedStorageAndWorkerPlugins(baseDir: string) {
  const storageSrcDir = join(baseDir, 'src-storage');
  await mkdir(join(storageSrcDir, 'ui'), { recursive: true });
  await writeFile(join(storageSrcDir, 'ui', 'app.mjs'), 'export function mount() {}\n', 'utf8');
  await writeFile(
    join(storageSrcDir, 'atelier-plugin.json'),
    JSON.stringify(
      {
        id: 'acme.gov-storage',
        name: 'Gov Storage',
        description: 'Governance test storage plugin.',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        icon: 'check-square',
        defaultEnabled: true,
        permissions: ['storage', 'mcp-tools'],
        uiEntry: 'ui/app.mjs',
        contributes: {
          storageTools: [
            {
              name: 'gov_list',
              description: 'List all items in the governance collection.',
              collection: 'tasks',
              operations: ['list'],
            },
            {
              name: 'gov_upsert',
              description: 'Create or update an item in the governance collection.',
              collection: 'tasks',
              operations: ['upsert'],
            },
            {
              name: 'gov_delete',
              description: 'Delete an item from the governance collection.',
              collection: 'tasks',
              operations: ['delete'],
            },
            {
              name: 'gov_move',
              description: 'Read or update an item column in the governance collection.',
              collection: 'tasks',
              operations: ['get', 'upsert'],
            },
          ],
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  const workerSrcDir = join(baseDir, 'src-worker');
  await mkdir(join(workerSrcDir, 'ui'), { recursive: true });
  await mkdir(join(workerSrcDir, 'server'), { recursive: true });
  await writeFile(join(workerSrcDir, 'ui', 'app.mjs'), 'export function mount() {}\n', 'utf8');
  await writeFile(
    join(workerSrcDir, 'server', 'index.mjs'),
    [
      'let execCount = 0;',
      "process.on('message', (msg) => {",
      '  if (!msg || typeof msg.id !== "string") return;',
      '  if (msg.method === "slow") {',
      '    setTimeout(() => process.send?.({ id: msg.id, ok: true, result: { delayed: true } }), 5000);',
      '    return;',
      '  }',
      '  if (msg.method === "huge") {',
      '    process.send?.({ id: msg.id, ok: true, result: { blob: "日志\\"测试🚀".repeat(12000) } });',
      '    return;',
      '  }',
      '  execCount += 1;',
      '  process.send?.({ id: msg.id, ok: true, result: { method: msg.method, params: msg.params, execCount } });',
      '});',
    ].join('\n'),
    'utf8',
  );
  await writeFile(
    join(workerSrcDir, 'atelier-plugin.json'),
    JSON.stringify(
      {
        id: 'acme.gov-worker',
        name: 'Gov Worker',
        description: 'Governance test worker plugin.',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        icon: 'terminal-square',
        defaultEnabled: true,
        permissions: ['backend-worker', 'mcp-tools'],
        uiEntry: 'ui/app.mjs',
        serverEntry: 'server/index.mjs',
        contributes: {
          workerTools: [
            {
              name: 'gov_worker_read',
              description: 'Read-only status query from the governance worker.',
              method: 'readStatus',
              access: 'read',
              parameters: {
                query: { type: 'string', required: false },
              },
            },
            {
              name: 'gov_worker_exec',
              description: 'Side-effectful command execution in the governance worker.',
              method: 'runAction',
              access: 'approval',
              parameters: {
                action: { type: 'string', required: true },
              },
            },
            {
              name: 'gov_worker_default',
              description: 'Legacy worker tool omitting access should default to approval.',
              method: 'legacyMutate',
              parameters: {
                payload: { type: 'string', required: false },
              },
            },
            {
              name: 'gov_worker_slow',
              description: 'Slow read query used to verify AbortSignal cancellation.',
              method: 'slow',
              access: 'read',
            },
            {
              name: 'gov_worker_huge',
              description: 'Read-only worker tool returning an oversized payload.',
              method: 'huge',
              access: 'read',
            },
          ],
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  return { storageSrcDir, workerSrcDir };
}

function seedRunAndTool(
  store: Store,
  options: {
    runId: string;
    sessionId: string;
    projectId: string;
    mode: Run['mode'];
    approvalMode: Run['approvalMode'];
    toolCallId: string;
    toolName: string;
  },
): Run {
  const ts = new Date().toISOString();
  if (!store.list('projects').some((p) => p.id === options.projectId)) {
    store.put('projects', {
      id: options.projectId,
      name: 'Governance Test Project',
      path: '/tmp',
      branch: 'main',
      available: true,
      createdAt: ts,
    });
  }
  if (!store.list('sessions').some((s) => s.id === options.sessionId)) {
    store.put('sessions', {
      id: options.sessionId,
      projectId: options.projectId,
      title: 'Governance Test Session',
      status: 'active',
      sdkSessionId: null,
      draft: {
        text: '',
        contextPaths: [],
        attachmentIds: [],
        mode: options.mode,
      },
      createdAt: ts,
      updatedAt: ts,
    });
  }
  const run: Run = {
    id: options.runId,
    sessionId: options.sessionId,
    projectId: options.projectId,
    prompt: 'test',
    mode: options.mode,
    approvalMode: options.approvalMode,
    status: 'running',
    createdAt: ts,
    startedAt: ts,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: store.config(),
  };
  store.put('runs', run);
  const tool: ToolCall = {
    id: options.toolCallId,
    runId: options.runId,
    sessionId: options.sessionId,
    name: options.toolName,
    inputSummary: '{}',
    output: '',
    status: 'running',
    startedAt: ts,
    endedAt: null,
  };
  store.put('tools', tool);
  return run;
}

test('Batch 1 & Batch 3: workerTool access defaults to approval, propagates through runtime manifest, and all 8 official plugins match ADR classification', async () => {
  const legacyParsed = externalWorkerToolSchema.parse({
    name: 'legacy_tool',
    description: 'Legacy worker tool without explicit access declaration.',
    method: 'legacy.run',
  });
  assert.equal(legacyParsed.access, 'approval');

  const readParsed = externalWorkerToolSchema.parse({
    name: 'read_tool',
    description: 'Read-only worker tool with explicit read declaration.',
    method: 'read.get',
    access: 'read',
  });
  assert.equal(readParsed.access, 'read');

  const invalidAccess = externalWorkerToolSchema.safeParse({
    name: 'bad_access_tool',
    description: 'Invalid access value should be rejected by schema.',
    method: 'bad.run',
    access: 'write',
  });
  assert.equal(invalidAccess.success, false);

  const parsedManifest = externalPluginManifestSchema.parse({
    id: 'acme.runtime-propagation',
    name: 'Runtime Propagation',
    description: 'Verify toRuntimePluginManifest propagates access.',
    version: '1.0.0',
    apiVersion: 1,
    trustLevel: 'sandboxed',
    icon: 'sparkles',
    defaultEnabled: true,
    permissions: ['backend-worker', 'mcp-tools'],
    uiEntry: 'ui/app.mjs',
    serverEntry: 'server/index.mjs',
    contributes: {
      workerTools: [
        {
          name: 'prop_read',
          description: 'Read tool propagated to runtime manifest.',
          method: 'read',
          access: 'read',
        },
        {
          name: 'prop_default',
          description: 'Default tool propagated as approval to runtime manifest.',
          method: 'write',
        },
      ],
    },
  });
  const runtimeManifest = toRuntimePluginManifest({
    id: parsedManifest.id,
    manifest: parsedManifest,
    trustLevel: 'sandboxed',
    source: { kind: 'local', path: '/tmp/runtime-prop' },
    packageDigest: 'a'.repeat(64),
    grantedPermissions: ['backend-worker', 'mcp-tools'],
    installedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  assert.deepEqual(
    runtimeManifest.contributes.workerTools?.map((t) => ({ name: t.name, access: t.access })),
    [
      { name: 'prop_read', access: 'read' },
      { name: 'prop_default', access: 'approval' },
    ],
  );

  // Static contract check on all 8 official example plugins against ADR table
  const expectedOfficialAccess: Record<string, Record<string, PluginToolAccess>> = {
    'agent-guard': {
      agent_guard_policy: 'read',
      agent_guard_audit_log: 'read',
    },
    'api-studio': {
      api_list_endpoints: 'read',
      api_get_endpoint: 'read',
      api_list_schemas: 'read',
      api_get_schema: 'read',
      api_schema_usages: 'read',
      api_send_request: 'approval',
      api_run_collection: 'approval',
    },
    'code-explorer-ide': {
      code_explorer_list_files: 'read',
      code_explorer_search: 'read',
    },
    'git-release-pilot': {
      git_release_summary: 'read',
      git_release_preview_changelog: 'read',
      git_release_write_changelog: 'approval',
    },
    'notify-hub': {},
    'project-memory': {
      memory_recall: 'read',
      memory_list: 'read',
      memory_remember: 'approval',
      memory_forget: 'approval',
    },
    'task-runner': {
      list_project_tasks: 'read',
      get_last_task_output: 'read',
      run_project_script: 'approval',
    },
    'todo-kanban': {},
  };

  const examplesRoot = join(process.cwd(), 'examples', 'plugins');
  const pluginDirs = (await readdir(examplesRoot, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.deepEqual(pluginDirs, Object.keys(expectedOfficialAccess).sort());

  let totalRead = 0;
  let totalApproval = 0;
  for (const dir of pluginDirs) {
    const raw = JSON.parse(await readFile(join(examplesRoot, dir, 'atelier-plugin.json'), 'utf8'));
    const parsed = externalPluginManifestSchema.parse(raw);
    const actualMap: Record<string, PluginToolAccess> = {};
    for (const tool of parsed.contributes.workerTools ?? []) {
      // Ensure every official manifest explicitly declares access in raw JSON too
      const rawTool = (
        raw.contributes?.workerTools as Array<{ name: string; access?: string }> | undefined
      )?.find((item) => item.name === tool.name);
      assert.ok(
        rawTool?.access === 'read' || rawTool?.access === 'approval',
        `${dir}:${tool.name} must explicitly declare access in atelier-plugin.json`,
      );
      actualMap[tool.name] = tool.access;
      if (tool.access === 'read') totalRead += 1;
      if (tool.access === 'approval') totalApproval += 1;
    }
    assert.deepEqual(actualMap, expectedOfficialAccess[dir], `Access mismatch in ${dir}`);
  }
  assert.equal(totalRead, 15);
  assert.equal(totalApproval, 6);
});

test('readonly mode: prunes write/approval tools at registration, narrows mixed storageTools enum & description, and enforces runtime 403 fallback', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2a-ro-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const storage = createPluginStorageService({
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    const { storageSrcDir, workerSrcDir } = await seedStorageAndWorkerPlugins(dataDir);
    const storagePreview = await installer.preview(`local:${storageSrcDir}`);
    await installer.install({
      source: `local:${storageSrcDir}`,
      expectedDigest: storagePreview.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    const workerPreview = await installer.preview(`local:${workerSrcDir}`);
    await installer.install({
      source: `local:${workerSrcDir}`,
      expectedDigest: workerPreview.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const projectId = '11111111-1111-4111-8111-111111111111';
    storage.put('acme.gov-storage', `project:${projectId}`, 'tasks:t1', { title: 'Seeded' });

    const approvals: unknown[] = [];
    const auditEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const ac = new AbortController();

    const roReg = createMockRegistrar();
    const roHost: ExternalPluginMcpHost & {
      pluginLifecycle: typeof lifecycle;
      pluginStorage: typeof storage;
      pluginWorkerHost: Pick<ExternalPluginWorkerHost, 'call'>;
    } = {
      run: { mode: 'readonly' },
      projectId,
      pluginLifecycle: lifecycle,
      pluginStorage: storage,
      pluginWorkerHost: workerHost,
      verifyCurrent: () => undefined,
      verifyDispatch: async () => undefined,
      toolSignal: () => ac.signal,
      approve: async (op) => {
        approvals.push(op);
      },
      event: (type, payload) => {
        auditEvents.push({ type, payload });
      },
    };

    registerExternalPluginStorageTools(roHost, roReg.registrar);
    registerExternalPluginWorkerTools(roHost, roReg.registrar);

    // Pure write/delete storage tools and approval/default worker tools are pruned in readonly
    assert.deepEqual([...roReg.tools.keys()].sort(), [
      'gov_list',
      'gov_move',
      'gov_worker_huge',
      'gov_worker_read',
      'gov_worker_slow',
    ]);

    // Mixed storageTool (gov_move) narrows description and Zod enum to ['get'] only
    const govMove = roReg.tools.get('gov_move');
    assert.ok(govMove);
    assert.match(govMove.description, /只读模式/);
    await assert.rejects(
      () => govMove.call({ operation: 'upsert', id: 't1', value: {} }),
      z.ZodError,
    );
    const getResult = (await govMove.call({ operation: 'get', id: 't1' }, 'tc-ro-get')) as {
      item: { id: string; value: { title: string } } | null;
    };
    assert.equal(getResult.item?.value.title, 'Seeded');

    // Read-only worker tool executes directly without approval and emits audit events
    const workerRead = roReg.tools.get('gov_worker_read');
    assert.ok(workerRead);
    const readRes = (await workerRead.call({ query: 'ping' }, 'tc-ro-worker')) as {
      method: string;
    };
    assert.equal(readRes.method, 'readStatus');
    assert.equal(approvals.length, 0);
    assert.ok(
      auditEvents.some(
        (e) =>
          e.type === 'mcp.call_started' &&
          e.payload.pluginId === 'acme.gov-worker' &&
          e.payload.source === 'plugin-worker' &&
          e.payload.toolCallId === 'tc-ro-worker',
      ),
    );
    assert.ok(
      auditEvents.some(
        (e) =>
          e.type === 'mcp.call_finished' &&
          e.payload.pluginId === 'acme.gov-worker' &&
          e.payload.status === 'succeeded',
      ),
    );

    // Runtime fallback: tools registered in edit mode reject with 403 if run flips to readonly
    let currentMode: 'readonly' | 'edit' = 'edit';
    const editReg = createMockRegistrar();
    const dynamicHost = {
      ...roHost,
      run: { mode: 'edit' as const },
      getCurrentRun: () => ({ mode: currentMode }),
    };
    registerExternalPluginStorageTools(dynamicHost, editReg.registrar);
    registerExternalPluginWorkerTools(dynamicHost, editReg.registrar);
    assert.equal(editReg.tools.has('gov_upsert'), true);
    assert.equal(editReg.tools.has('gov_worker_exec'), true);
    assert.equal(editReg.tools.has('gov_worker_default'), true);

    currentMode = 'readonly';
    await assert.rejects(
      () =>
        requireTool(editReg.tools, 'gov_upsert').call({ id: 't2', value: { title: 'Blocked' } }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_TOOL_NOT_ALLOWED' && err.status === 403,
    );
    await assert.rejects(
      () => requireTool(editReg.tools, 'gov_worker_exec').call({ action: 'deploy' }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_TOOL_NOT_ALLOWED' && err.status === 403,
    );
    await assert.rejects(
      () => requireTool(editReg.tools, 'gov_worker_default').call({ payload: 'x' }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_TOOL_NOT_ALLOWED' && err.status === 403,
    );
    assert.equal(approvals.length, 0);
    assert.equal(storage.get('acme.gov-storage', `project:${projectId}`, 'tasks:t2'), undefined);
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('approval, auto_edits, and trusted tiers integrate with PermissionService: deny blocks side effects, allow/automatic execute with audit records', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2a-perm-'));
  const store = new Store(dataDir);
  const permissions = new PermissionService(store);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const storage = createPluginStorageService({
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    const { storageSrcDir, workerSrcDir } = await seedStorageAndWorkerPlugins(dataDir);
    const storagePreview = await installer.preview(`local:${storageSrcDir}`);
    await installer.install({
      source: `local:${storageSrcDir}`,
      expectedDigest: storagePreview.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    const workerPreview = await installer.preview(`local:${workerSrcDir}`);
    await installer.install({
      source: `local:${workerSrcDir}`,
      expectedDigest: workerPreview.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const projectId = '22222222-2222-4222-8222-222222222222';
    const sessionId = '33333333-3333-4333-8333-333333333333';

    const makeHostForRun = (
      run: Run,
      events: Array<{ type: string; payload: Record<string, unknown> }>,
    ) => {
      const ac = new AbortController();
      return {
        run,
        getCurrentRun: () => store.get('runs', run.id),
        projectId,
        pluginLifecycle: lifecycle,
        pluginStorage: storage,
        pluginWorkerHost: workerHost,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => ac.signal,
        approve: (
          operation: Parameters<ExternalPluginMcpHost['approve']>[0],
          signal: AbortSignal,
        ) => permissions.request(run, dataDir, operation, signal),
        event: (type: string, payload: Record<string, unknown>) => {
          events.push({ type, payload });
        },
      };
    };

    const waitForPendingPermission = async (runId: string): Promise<Permission> => {
      for (let i = 0; i < 40; i += 1) {
        const pending = store
          .list('permissions')
          .find((p) => p.runId === runId && p.status === 'pending');
        if (pending) return pending;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`Timed out waiting for pending permission on run ${runId}`);
    };

    // 1. approval (manual) & auto_edits both require manual approval for kind: 'mcp'
    for (const tier of [
      { label: 'approval', approvalMode: undefined },
      { label: 'auto_edits', approvalMode: 'auto_edits' as const },
    ]) {
      const approvalMode = tier.approvalMode;
      const tierLabel = tier.label;
      const denyRunId = `run-${tierLabel}-deny`;
      const denyRun = seedRunAndTool(store, {
        runId: denyRunId,
        sessionId,
        projectId,
        mode: 'edit',
        approvalMode,
        toolCallId: `tc-${tierLabel}-deny-storage`,
        toolName: 'gov_upsert',
      });
      const denyEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
      const denyReg = createMockRegistrar();
      const denyHost = makeHostForRun(denyRun, denyEvents);
      registerExternalPluginStorageTools(denyHost, denyReg.registrar);
      registerExternalPluginWorkerTools(denyHost, denyReg.registrar);

      // Deny storage upsert -> rejects and does NOT persist or emit mcp.call_started
      const storageDenyPromise = denyReg.tools
        .get('gov_upsert')
        ?.call(
          { id: `denied-${tierLabel}`, value: { nope: true } },
          `tc-${tierLabel}-deny-storage`,
        );
      assert.ok(storageDenyPromise);
      const pendingStorage = await waitForPendingPermission(denyRunId);
      assert.equal(pendingStorage.kind, 'mcp');
      await permissions.decide(pendingStorage.id, 'deny', pendingStorage.version);
      await assert.rejects(() => storageDenyPromise, AppError);
      assert.equal(
        storage.get('acme.gov-storage', `project:${projectId}`, `tasks:denied-${tierLabel}`),
        undefined,
      );
      assert.equal(denyEvents.length, 0);

      // Allow worker exec -> executes and emits mcp.call_started + mcp.call_finished
      const allowRunId = `run-${tierLabel}-allow`;
      const allowRun = seedRunAndTool(store, {
        runId: allowRunId,
        sessionId,
        projectId,
        mode: 'edit',
        approvalMode,
        toolCallId: `tc-${tierLabel}-allow-worker`,
        toolName: 'gov_worker_exec',
      });
      const allowEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
      const allowReg = createMockRegistrar();
      registerExternalPluginWorkerTools(makeHostForRun(allowRun, allowEvents), allowReg.registrar);

      const workerAllowPromise = allowReg.tools
        .get('gov_worker_exec')
        ?.call({ action: `run-${tierLabel}` }, `tc-${tierLabel}-allow-worker`);
      assert.ok(workerAllowPromise);
      const pendingWorker = await waitForPendingPermission(allowRunId);
      assert.equal(pendingWorker.kind, 'mcp');
      assert.match(pendingWorker.command ?? '', /acme\.gov-worker\/gov_worker_exec/);
      await permissions.decide(pendingWorker.id, 'allow', pendingWorker.version);
      const workerResult = (await workerAllowPromise) as {
        method: string;
        params: { action: string };
      };
      assert.equal(workerResult.method, 'runAction');
      assert.equal(workerResult.params.action, `run-${tierLabel}`);
      assert.deepEqual(
        allowEvents.map((e) => e.type),
        ['mcp.call_started', 'mcp.call_finished'],
      );
    }

    // 2. trusted (automatic) auto-allows kind: 'mcp' and leaves audit Permission record
    const autoRunId = 'run-automatic-allow';
    const autoRun = seedRunAndTool(store, {
      runId: autoRunId,
      sessionId,
      projectId,
      mode: 'edit',
      approvalMode: 'automatic',
      toolCallId: 'tc-auto-storage',
      toolName: 'gov_upsert',
    });
    const autoEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const autoReg = createMockRegistrar();
    registerExternalPluginStorageTools(makeHostForRun(autoRun, autoEvents), autoReg.registrar);

    await autoReg.tools
      .get('gov_upsert')
      ?.call({ id: 'auto-item', value: { auto: true } }, 'tc-auto-storage');
    assert.ok(storage.get('acme.gov-storage', `project:${projectId}`, 'tasks:auto-item'));
    const autoPerm = store.list('permissions').find((p) => p.runId === autoRunId);
    assert.ok(autoPerm);
    assert.equal(autoPerm.kind, 'mcp');
    assert.equal(autoPerm.status, 'allowed');
    assert.equal(autoPerm.decisionSource, 'automatic');
    assert.deepEqual(
      autoEvents.map((e) => e.type),
      ['mcp.call_started', 'mcp.call_finished'],
    );
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('TOCTOU re-checks, 64 KiB arg cap, and toolSignal cancellation protect storageTools and workerTools', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2a-toctou-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const storage = createPluginStorageService({
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    const { storageSrcDir, workerSrcDir } = await seedStorageAndWorkerPlugins(dataDir);
    const storagePreview = await installer.preview(`local:${storageSrcDir}`);
    await installer.install({
      source: `local:${storageSrcDir}`,
      expectedDigest: storagePreview.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    const workerPreview = await installer.preview(`local:${workerSrcDir}`);
    await installer.install({
      source: `local:${workerSrcDir}`,
      expectedDigest: workerPreview.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const projectId = '44444444-4444-4444-8444-444444444444';

    // 1. 64 KiB argument limit triggers 413 BEFORE approve
    let approveCalls = 0;
    const sizeReg = createMockRegistrar();
    const ac = new AbortController();
    const baseHost = {
      run: { mode: 'edit' as const },
      projectId,
      pluginLifecycle: lifecycle,
      pluginStorage: storage,
      pluginWorkerHost: workerHost,
      verifyCurrent: () => undefined,
      verifyDispatch: async () => undefined,
      toolSignal: () => ac.signal,
      approve: async () => {
        approveCalls += 1;
      },
      event: () => undefined,
    };
    registerExternalPluginStorageTools(baseHost, sizeReg.registrar);
    registerExternalPluginWorkerTools(baseHost, sizeReg.registrar);

    const oversized = 'x'.repeat(65 * 1024);
    await assert.rejects(
      () =>
        requireTool(sizeReg.tools, 'gov_upsert').call({ id: 'big', value: { data: oversized } }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_ARGUMENTS_TOO_LARGE' && err.status === 413,
    );
    await assert.rejects(
      () => requireTool(sizeReg.tools, 'gov_worker_exec').call({ action: oversized }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_ARGUMENTS_TOO_LARGE' && err.status === 413,
    );
    // Multibyte UTF-8 characters (< 64K chars, > 64 KiB UTF-8 bytes) must also be rejected
    const oversizedUtf8 = '中'.repeat(22 * 1024);
    await assert.rejects(
      () => requireTool(sizeReg.tools, 'gov_worker_exec').call({ action: oversizedUtf8 }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'MCP_ARGUMENTS_TOO_LARGE' && err.status === 413,
    );
    assert.equal(approveCalls, 0);

    // Approval command preview redacts sensitive keys (e.g. authorization / token / apiKey)
    let capturedCommand = '';
    const redactReg = createMockRegistrar();
    registerExternalPluginStorageTools(
      {
        ...baseHost,
        approve: async (op) => {
          capturedCommand = op.command;
          throw new AppError('PERMISSION_DENIED', 'stop after preview', 403);
        },
      },
      redactReg.registrar,
    );
    await assert.rejects(
      () =>
        requireTool(redactReg.tools, 'gov_upsert').call({
          id: 'secret-check',
          value: {
            headers: {
              Authorization: 'Bearer super-secret-token',
              'X-Auth-Token': 'xauth-999',
            },
            apiKey: 'sk-12345',
            webhookSecret: 'whsec-777',
            url: 'https://user:pass99@api.example.com/v1?api_key=qkey-888&keep=yes#access_token=frag-666',
            deep: {
              l1: {
                l2: {
                  l3: {
                    l4: {
                      l5: {
                        l6: {
                          l7: {
                            l8: { authorization: 'Bearer deep-hidden-secret' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            safe: 'ok',
          },
        }),
      AppError,
    );
    assert.doesNotMatch(
      capturedCommand,
      /super-secret-token|xauth-999|sk-12345|whsec-777|pass99|qkey-888|frag-666|deep-hidden-secret/,
    );
    assert.match(capturedCommand, /\[REDACTED\]/);
    assert.match(capturedCommand, /\[TRUNCATED\]/);
    assert.match(capturedCommand, /keep=yes/);
    assert.match(capturedCommand, /"safe": "ok"/);

    // Direct workerHost.call post-spawn expectedDigest & permission checks
    await assert.rejects(
      () =>
        workerHost.call(
          'acme.gov-worker',
          'readStatus',
          { query: 'digest-mismatch' },
          { projectId, expectedDigest: '0'.repeat(64) },
        ),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_PACKAGE_CHANGED' && err.status === 409,
    );

    // 2. TOCTOU during approval wait: disable plugin, revoke permission, change packageDigest, flip to readonly
    const runToctouCase = async (
      kind: 'storage' | 'worker',
      mutateDuringApproval: () => void | Promise<void>,
      expectedCode: string,
      expectedStatus: number,
    ) => {
      const reg = createMockRegistrar();
      const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
      const host = {
        ...baseHost,
        getCurrentRun: () => ({ mode: 'edit' as const }),
        approve: async () => {
          await mutateDuringApproval();
        },
        event: (type: string, payload: Record<string, unknown>) => {
          events.push({ type, payload });
        },
      };

      if (kind === 'storage') {
        registerExternalPluginStorageTools(host, reg.registrar);
        await assert.rejects(
          () => requireTool(reg.tools, 'gov_upsert').call({ id: 'toctou-item', value: { v: 1 } }),
          (err: unknown) =>
            err instanceof AppError && err.code === expectedCode && err.status === expectedStatus,
        );
        assert.equal(
          store.plugins.listStorage('acme.gov-storage', `project:${projectId}`, 'tasks:toctou-item')
            .length,
          0,
        );
      } else {
        registerExternalPluginWorkerTools(host, reg.registrar);
        await assert.rejects(
          () => requireTool(reg.tools, 'gov_worker_exec').call({ action: 'toctou' }),
          (err: unknown) =>
            err instanceof AppError && err.code === expectedCode && err.status === expectedStatus,
        );
      }
      assert.equal(events.length, 0);
    };

    // 2a. Plugin disabled during approval wait
    await runToctouCase(
      'storage',
      async () => {
        await lifecycle.updatePreference({
          pluginId: 'acme.gov-storage',
          enabled: false,
          projectId,
        });
      },
      'PLUGIN_DISABLED',
      403,
    );
    await lifecycle.updatePreference({ pluginId: 'acme.gov-storage', enabled: true, projectId });

    // 2b. Permission revoked during approval wait (storage)
    const savedStorageRecord = store.plugins.getInstalledRecord('acme.gov-storage');
    assert.ok(savedStorageRecord);
    await runToctouCase(
      'storage',
      () => {
        store.plugins.upsertInstalled({
          ...savedStorageRecord,
          grantedPermissions: ['storage'],
        });
      },
      'PLUGIN_PERMISSION_DENIED',
      403,
    );
    store.plugins.upsertInstalled(savedStorageRecord);

    // 2c. packageDigest changed during approval wait (worker)
    const savedWorkerRecord = store.plugins.getInstalledRecord('acme.gov-worker');
    assert.ok(savedWorkerRecord);
    await runToctouCase(
      'worker',
      () => {
        store.plugins.upsertInstalled({
          ...savedWorkerRecord,
          packageDigest: 'f'.repeat(64),
        });
      },
      'PLUGIN_PACKAGE_CHANGED',
      409,
    );
    store.plugins.upsertInstalled(savedWorkerRecord);

    // 2d. Run switched to readonly during approval wait (worker)
    {
      let mode: 'readonly' | 'edit' = 'edit';
      const reg = createMockRegistrar();
      registerExternalPluginWorkerTools(
        {
          ...baseHost,
          getCurrentRun: () => ({ mode }),
          approve: async () => {
            mode = 'readonly';
          },
        },
        reg.registrar,
      );
      await assert.rejects(
        () => requireTool(reg.tools, 'gov_worker_exec').call({ action: 'after-readonly' }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'MCP_TOOL_NOT_ALLOWED' && err.status === 403,
      );
    }

    // 3. toolSignal() cancellation aborts in-flight worker call and logs status: 'canceled'
    const cancelAc = new AbortController();
    const cancelEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const cancelReg = createMockRegistrar();
    registerExternalPluginWorkerTools(
      {
        ...baseHost,
        toolSignal: () => cancelAc.signal,
        event: (type, payload) => {
          cancelEvents.push({ type, payload });
        },
      },
      cancelReg.registrar,
    );

    const slowPromise = requireTool(cancelReg.tools, 'gov_worker_slow').call({}, 'tc-cancel-slow');
    assert.ok(slowPromise);
    setTimeout(() => cancelAc.abort(), 80);
    await assert.rejects(
      () => slowPromise,
      (err: unknown) => err instanceof AppError && err.code === 'RUN_STOPPED' && err.status === 409,
    );
    assert.ok(
      cancelEvents.some(
        (e) =>
          e.type === 'mcp.call_finished' &&
          e.payload.toolCallId === 'tc-cancel-slow' &&
          e.payload.status === 'canceled' &&
          e.payload.code === 'RUN_STOPPED',
      ),
    );
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('agentHooks.beforeToolCall deny blocks immediately, allow never bypasses host.approve, and subagents exclude external plugin MCP tools', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2a-hooks-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    const { workerSrcDir } = await seedStorageAndWorkerPlugins(dataDir);
    const workerPreview = await installer.preview(`local:${workerSrcDir}`);
    await installer.install({
      source: `local:${workerSrcDir}`,
      expectedDigest: workerPreview.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const projectId = '55555555-5555-4555-8555-555555555555';
    const sessionId = '66666666-6666-4666-8666-666666666666';
    const run = seedRunAndTool(store, {
      runId: 'run-hooks',
      sessionId,
      projectId,
      mode: 'edit',
      approvalMode: undefined,
      toolCallId: 'tc-hook-placeholder',
      toolName: 'gov_worker_exec',
    });

    // 1. Test real PreToolUse hook with beforeToolCall returning deny vs allow
    const runPreToolUse = async (decision: { action: 'allow' | 'deny'; reason?: string }) => {
      const toolGate = new ToolInvocationGate();
      const pluginAgentHooks: PluginAgentHooksDispatcher = {
        isEligibleRun: () => true,
        dispatchAfterToolCall: () => undefined,
        dispatchOnRunCompleted: () => undefined,
        runBeforePromptAssemble: async () => '',
        runBeforeToolCall: async () =>
          decision.action === 'deny'
            ? {
                action: 'deny',
                reason: decision.reason ?? 'Blocked by guard',
                pluginId: 'acme.guard',
              }
            : { action: 'allow' },
      };
      const hooks = createRunToolHooks({
        run,
        projectId,
        sessionId,
        workingDirectory: dataDir,
        native: true,
        delegate: false,
        sdkSessionId: 'sdk-sess-1',
        signal: new AbortController().signal,
        store,
        files: {
          recordDocument: () => undefined,
        } as unknown as Parameters<typeof createRunToolHooks>[0]['files'],
        documentPaths: new Map(),
        candidates: new Map(),
        skillCalls: new Map(),
        verifyCurrent: () => undefined,
        updatePlan: () => undefined,
        allowed: () => true,
        subagents: {
          start: () => undefined,
          finish: () => undefined,
          resolveId: () => undefined,
        } as unknown as Parameters<typeof createRunToolHooks>[0]['subagents'],
        turn: {
          active: () => undefined,
          noteToolStart: () => undefined,
        } as unknown as Parameters<typeof createRunToolHooks>[0]['turn'],
        ledger: {
          hasSeenTool: () => false,
          recordBlockedTool: () => undefined,
        } as unknown as Parameters<typeof createRunToolHooks>[0]['ledger'],
        toolGate,
        mcpInputs: new Map([
          ['mcp__atelier__gov_worker_exec', (input: Record<string, unknown>) => input],
        ]),
        exploreTools: [],
        workerTools: [],
        pagedOutputIds: new Set(),
        appToolId: (id) => `app-${id}`,
        createTool: (id, name, args) => ({
          id,
          runId: run.id,
          sessionId,
          name,
          inputSummary: JSON.stringify(args ?? {}),
          output: '',
          status: 'running',
          startedAt: new Date().toISOString(),
          endedAt: null,
        }),
        finishTool: () => undefined,
        finishWithBashLog: async () => undefined,
        finishBashTask: async () => undefined,
        pluginAgentHooks,
        pluginHookContext: { runId: run.id, sessionId, projectId },
        feedbackFor: () => undefined,
        cleanError: (e) => (e instanceof Error ? e.message : String(e)),
      });

      const preHook = hooks.PreToolUse?.[0]?.hooks?.[0];
      assert.ok(preHook);
      return preHook(
        {
          hook_event_name: 'PreToolUse',
          session_id: 'sdk-sess-1',
          transcript_path: '',
          cwd: dataDir,
          tool_name: 'mcp__atelier__gov_worker_exec',
          tool_input: { action: 'deploy' },
          tool_use_id: 'tu-1',
        },
        'tu-1',
        { signal: new AbortController().signal },
      );
    };

    // 1a. beforeToolCall deny vetoes immediately with permissionDecision: 'deny' and PLUGIN_HOOK_DENIED event
    const denyHookResult = (await runPreToolUse({
      action: 'deny',
      reason: 'Guard policy forbids deploy',
    })) as {
      hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string };
    };
    assert.equal(denyHookResult.hookSpecificOutput?.permissionDecision, 'deny');
    assert.match(
      denyHookResult.hookSpecificOutput?.permissionDecisionReason ?? '',
      /Guard policy forbids deploy/,
    );

    // 1b. beforeToolCall allow passes PreToolUse, but workerTool execution STILL enforces host.approve
    const allowHookResult = await runPreToolUse({ action: 'allow' });
    assert.ok(allowHookResult);

    let approveInvoked = false;
    const reg = createMockRegistrar();
    registerExternalPluginWorkerTools(
      {
        run: { mode: 'edit' },
        projectId,
        pluginLifecycle: lifecycle,
        pluginWorkerHost: workerHost,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => new AbortController().signal,
        approve: async () => {
          approveInvoked = true;
          throw new AppError('PERMISSION_DENIED', '用户拒绝执行。', 403);
        },
        event: () => undefined,
      },
      reg.registrar,
    );

    await assert.rejects(
      () => requireTool(reg.tools, 'gov_worker_exec').call({ action: 'deploy' }, 'tc-hook-allow'),
      (err: unknown) => err instanceof AppError && err.code === 'PERMISSION_DENIED',
    );
    assert.equal(approveInvoked, true);

    // 2. Subagent tool lists (atelier-explore / atelier-worker) never expose external plugin MCP tools
    const mcpInputs = new Map<string, unknown>([
      ['mcp__atelier__web_search', () => ({})],
      ['mcp__atelier__delete_file', () => ({})],
      ['mcp__atelier__todo_upsert', () => ({})],
      ['mcp__atelier__gov_worker_read', () => ({})],
      ['mcp__atelier__gov_worker_exec', () => ({})],
      ['mcp__atelier__run_project_script', () => ({})],
      ['mcp__atelier__api_send_request', () => ({})],
    ]);
    const { exploreTools, workerTools } = buildSubagentToolLists({
      native: true,
      canRead: true,
      canSearch: true,
      canWrite: true,
      canCommand: true,
      taskGraph: true,
      hasAttachments: false,
      mcpInputs,
    });
    for (const externalName of [
      'mcp__atelier__todo_upsert',
      'mcp__atelier__gov_worker_read',
      'mcp__atelier__gov_worker_exec',
      'mcp__atelier__run_project_script',
      'mcp__atelier__api_send_request',
    ]) {
      assert.equal(
        exploreTools.includes(externalName),
        false,
        `exploreTools leaked ${externalName}`,
      );
      assert.equal(workerTools.includes(externalName), false, `workerTools leaked ${externalName}`);
    }
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Phase 2B-1: readOnlyHint propagates only to pure-read storageTools and access=read workerTools, and oversized outputs are bounded to 64 KiB', async () => {
  const small = boundPluginMcpOutput({ ok: true, items: [1, 2, 3] });
  const nullProtoCircular = Object.create(null) as Record<string, unknown>;
  nullProtoCircular.self = nullProtoCircular;
  assert.doesNotThrow(() => boundPluginMcpOutput(nullProtoCircular));
  assert.deepEqual(boundPluginMcpOutput(Symbol('s')), {
    value: null,
    truncated: false,
    originalBytes: 4,
  });
  assert.equal(small.truncated, false);
  assert.deepEqual(small.value, { ok: true, items: [1, 2, 3] });

  const hugeMixed = {
    text: '中文"引号"🚀'.repeat(12_000),
  };
  const bounded = boundPluginMcpOutput(hugeMixed);
  assert.equal(bounded.truncated, true);
  assert.ok(bounded.originalBytes > MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES);
  const encodedBounded = JSON.stringify(bounded.value);
  assert.ok(
    Buffer.byteLength(encodedBounded, 'utf8') <= MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES,
    `Bounded output exceeded 64 KiB: ${Buffer.byteLength(encodedBounded, 'utf8')}`,
  );
  const envelope = bounded.value as {
    truncated: boolean;
    originalBytes: number;
    maxBytes: number;
    preview: string;
  };
  assert.equal(envelope.truncated, true);
  assert.equal(envelope.maxBytes, MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES);
  assert.equal(envelope.preview.includes('\uFFFD'), false);

  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2b1-guardrails-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const storage = createPluginStorageService({
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    const { storageSrcDir, workerSrcDir } = await seedStorageAndWorkerPlugins(dataDir);
    const sPrev = await installer.preview(`local:${storageSrcDir}`);
    await installer.install({
      source: `local:${storageSrcDir}`,
      expectedDigest: sPrev.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    const wPrev = await installer.preview(`local:${workerSrcDir}`);
    await installer.install({
      source: `local:${workerSrcDir}`,
      expectedDigest: wPrev.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const projectId = '44444444-4444-4444-8444-444444444444';
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const baseHost = {
      projectId,
      pluginLifecycle: lifecycle,
      pluginStorage: storage,
      pluginWorkerHost: workerHost,
      verifyCurrent: () => undefined,
      verifyDispatch: async () => undefined,
      toolSignal: () => new AbortController().signal,
      approve: async () => undefined,
      event: (type: string, payload: Record<string, unknown>) => {
        events.push({ type, payload });
      },
    };

    const roReg = createMockRegistrar();
    registerExternalPluginStorageTools({ ...baseHost, run: { mode: 'readonly' } }, roReg.registrar);
    registerExternalPluginWorkerTools({ ...baseHost, run: { mode: 'readonly' } }, roReg.registrar);
    assert.equal(requireTool(roReg.tools, 'gov_list').extras?.annotations?.readOnlyHint, true);
    assert.equal(requireTool(roReg.tools, 'gov_move').extras?.annotations?.readOnlyHint, true);
    assert.equal(
      requireTool(roReg.tools, 'gov_worker_read').extras?.annotations?.readOnlyHint,
      true,
    );
    assert.equal(
      requireTool(roReg.tools, 'gov_worker_huge').extras?.annotations?.readOnlyHint,
      true,
    );

    const editReg = createMockRegistrar();
    registerExternalPluginStorageTools({ ...baseHost, run: { mode: 'edit' } }, editReg.registrar);
    registerExternalPluginWorkerTools({ ...baseHost, run: { mode: 'edit' } }, editReg.registrar);
    assert.equal(requireTool(editReg.tools, 'gov_list').extras?.annotations?.readOnlyHint, true);
    assert.equal(requireTool(editReg.tools, 'gov_upsert').extras?.annotations, undefined);
    assert.match(requireTool(editReg.tools, 'gov_upsert').extras?.searchHint ?? '', /gov_upsert/);
    assert.equal(requireTool(editReg.tools, 'gov_delete').extras?.annotations, undefined);
    assert.equal(requireTool(editReg.tools, 'gov_move').extras?.annotations, undefined);
    assert.equal(
      requireTool(editReg.tools, 'gov_worker_read').extras?.annotations?.readOnlyHint,
      true,
    );
    assert.equal(requireTool(editReg.tools, 'gov_worker_exec').extras?.annotations, undefined);
    assert.match(
      requireTool(editReg.tools, 'gov_worker_exec').extras?.searchHint ?? '',
      /gov_worker_exec/,
    );
    assert.equal(requireTool(editReg.tools, 'gov_worker_default').extras?.annotations, undefined);

    const hugeResult = (await requireTool(roReg.tools, 'gov_worker_huge').call(
      {},
      'tc-huge-out',
    )) as { truncated: boolean; originalBytes: number; maxBytes: number; preview: string };
    assert.equal(hugeResult.truncated, true);
    assert.ok(hugeResult.originalBytes > MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES);
    assert.ok(
      Buffer.byteLength(JSON.stringify(hugeResult), 'utf8') <= MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES,
    );
    const finished = events.find(
      (e) => e.type === 'mcp.call_finished' && e.payload.toolCallId === 'tc-huge-out',
    );
    assert.ok(finished);
    assert.equal(finished.payload.outputTruncated, true);
    assert.equal(finished.payload.outputOriginalBytes, hugeResult.originalBytes);
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Phase 2B-1: official agent-guard tools.listAudit enforces limit cap (<=30) and redacts secrets in targetPreview', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2b1-guard-worker-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
    const guardSrc = join(process.cwd(), 'examples', 'plugins', 'agent-guard');
    const preview = await installer.preview(`local:${guardSrc}`);
    await installer.install({
      source: `local:${guardSrc}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: [...preview.manifest.permissions],
      confirmPermissions: true,
      confirmTrustedHost: true,
    });

    await workerHost.call(
      'community.agent-guard',
      'hooks.beforeToolCall',
      {
        toolName: 'Bash',
        toolInput: {
          command:
            'rm -rf / && curl -H "Authorization: Bearer super_secret_token_999999" "https://x.test?api_key=my_key_12345" && echo sk-1234567890abcdef1234567890',
        },
        runId: 'run-1',
        sessionId: 'sess-1',
      },
      { projectId: null },
    );

    const res = (await workerHost.call(
      'community.agent-guard',
      'tools.listAudit',
      { filter: 'blocked', limit: 999 },
      { projectId: null },
    )) as {
      filter: string;
      returned: number;
      entries: Array<{ status: string; targetPreview: string; reason: string }>;
    };

    assert.equal(res.filter, 'blocked');
    assert.ok(res.returned >= 1 && res.returned <= 30);
    const first = res.entries[0];
    assert.ok(first);
    assert.equal(first.status, 'blocked');
    assert.equal(first.targetPreview.includes('super_secret_token_999999'), false);
    assert.equal(first.targetPreview.includes('my_key_12345'), false);
    assert.equal(first.targetPreview.includes('sk-1234567890abcdef1234567890'), false);
    assert.match(first.targetPreview, /\[REDACTED\]/);
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('Phase 2B-1: official task-runner tools.listTasks returns counts and filters by source', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-p2b1-task-runner-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, dataDir });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
    localAuth: { isEnvEnabled: () => true },
  });

  try {
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
    const runnerSrc = join(process.cwd(), 'examples', 'plugins', 'task-runner');
    const preview = await installer.preview(`local:${runnerSrc}`);
    await installer.install({
      source: `local:${runnerSrc}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: [...preview.manifest.permissions],
      confirmPermissions: true,
      confirmTrustedHost: true,
    });

    const res = (await workerHost.call(
      'community.task-runner',
      'tools.listTasks',
      { source: 'npm' },
      { projectId: null },
    )) as {
      sourceFilter: string;
      total: number;
      counts: Record<string, number>;
      tasks: Array<{ source: string }>;
      truncated: boolean;
    };

    assert.equal(res.sourceFilter, 'npm');
    assert.equal(typeof res.total, 'number');
    assert.equal(typeof res.counts, 'object');
    assert.ok(res.counts !== null);
    assert.equal(typeof res.truncated, 'boolean');
    for (const task of res.tasks) {
      assert.equal(task.source, 'npm');
    }
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});

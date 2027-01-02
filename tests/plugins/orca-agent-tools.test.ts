/**
 * @file Exercises installed Orca agent tools through the production common catalog.
 * @implementation Invokes read and approved scene creation on a real packaged Worker, including denial, revocation, symlink and competing create-only writes.
 * @updated 2027-01-01T03:08:55+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPackages } from '../../scripts/orca/build.mjs';
import { installOrcaFixture } from '../interop/orca-fixture.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import type { ToolExecutionContext } from '#server/modules/runs/capabilities/contract/types.js';
import { orcaAgentTools } from '#shared/plugins/orca-tools.js';
import { orcaPackages } from '#shared/plugins/orca-catalog.js';
import { framePolicy } from '../../scripts/orca/sdk/policy.js';
const pinned =
  process.env.ATELIER_ORCA_TEST_INPUTS ?? join(homedir(), 'Downloads/atelier-orca-compat-124/pkgs');
test('the eight declared tools keep approval methods outside all frame routes', () => {
  const tools = Object.values(orcaAgentTools).flat();
  assert.equal(new Set(tools.map((t) => t.name)).size, 8);
  for (const pkg of orcaPackages) {
    const p = framePolicy(pkg.id);
    for (const t of orcaAgentTools[pkg.directory]) {
      assert.ok(!p.bridge.has(t.method));
      assert.ok(!p.host.has(t.method));
    }
  }
  assert.deepEqual(
    tools
      .filter((t) => t.access === 'approval')
      .map((t) => t.name)
      .sort(),
    ['orca_scene_create', 'orca_script_run', 'orca_script_stop'],
  );
});
test(
  'installed scene tools route through live approvals, scopes and create-only publication',
  { skip: !existsSync(pinned) && !process.env.ATELIER_TEST_ORCA_PACKAGES, timeout: 30000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-'));
    try {
      const packages = process.env.ATELIER_TEST_ORCA_PACKAGES ?? join(root, 'packages');
      if (!process.env.ATELIER_TEST_ORCA_PACKAGES) await buildPackages(pinned, packages);
      const f = await installOrcaFixture(t, root, packages),
        run = createInventoryHost(true, f.projectId);
      await f.install('scripts');
      await writeFile(
        join(f.path, 'package.json'),
        JSON.stringify({ scripts: { check: 'echo reviewed command' } }),
      );
      Object.assign(run, f);
      run.run.mode = 'edit';
      run.allowed = () => true;
      run.event = () => {};
      run.verifyCurrent = () => {};
      run.verifyDispatch = async () => {};
      const ac = new AbortController();
      const local = new AsyncLocalStorage<AbortSignal>();
      run.toolContext = local;
      run.toolSignal = () => local.getStore() ?? ac.signal;
      run.signal = ac.signal;
      let allowed = false;
      let disable = false;
      const previews: string[] = [];
      const approve = async (operation: { command?: string }) => {
        previews.push(operation.command ?? '');
        if (!allowed) throw Error('denied');
        if (disable)
          await f.pluginLifecycle.updatePreference({
            pluginId: 'orca.excalidraw',
            projectId: f.projectId,
            enabled: false,
          });
      };
      const build = () => buildRunToolCatalog({ ...run, approve });
      const { tools } = build();
      const ctx: ToolExecutionContext = {
        actor: { kind: 'main' },
        generation: 1,
        runId: 'inventory',
        sessionId: 'inventory',
        scope: { kind: 'workspace', projectId: f.projectId },
        signal: ac.signal,
        toolCallId: 'fixture',
      };
      const invoke = (name: string, args: Record<string, unknown>) => {
        const tool = tools.get(name);
        assert.ok(tool);
        return tool.handler(tool.parseArguments(args), ctx);
      };
      assert.match(
        JSON.stringify(await invoke('orca_scene_read', { path: 'fixture.excalidraw' })),
        /Orca scene from disk/,
      );
      const script = { script: 'check', expectedCommand: 'echo reviewed command' };
      assert.match(JSON.stringify(await invoke('orca_scripts_list', {})), /echo reviewed command/);
      await assert.rejects(invoke('orca_script_run', script), /denied/);
      assert.ok(previews.at(-1)?.includes(script.expectedCommand));
      allowed = true;
      await assert.rejects(
        invoke('orca_script_run', { ...script, expectedCommand: 'previous command' }),
        /Script changed/,
      );
      allowed = false;
      for (const [id, method, args] of [
        [
          'orca.excalidraw',
          'agent.scene.create',
          { path: 'direct.excalidraw', origin: 'mcp-worker-tool' },
        ],
        ['orca.workspace-scripts', 'agent.scripts.run', { ...script, origin: 'mcp-worker-tool' }],
      ] as const) {
        await assert.rejects(
          f.pluginWorkerHost.call(id, method, args, { projectId: f.projectId }),
          { code: 'PLUGIN_MCP_ONLY' },
        );
        await assert.rejects(
          f.pluginWorkerHost.openStream(
            id,
            { method, params: args, projectId: f.projectId },
            { onChunk() {} },
          ),
          { code: 'PLUGIN_MCP_ONLY' },
        );
      }
      assert.ok(!existsSync(join(f.path, 'direct.excalidraw')));
      const args = {
        path: 'new.excalidraw',
        elements: [{ type: 'rectangle', x: 1, y: 2, width: 50, height: 30 }],
      };
      await assert.rejects(invoke('orca_scene_create', args), /denied/);
      assert.ok(!existsSync(join(f.path, args.path)));
      allowed = true;
      const concurrent = await Promise.allSettled([
        invoke('orca_scene_create', args),
        invoke('orca_scene_create', args),
      ]);
      assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
      const original = await readFile(join(f.path, args.path), 'utf8');
      assert.equal(JSON.parse(original).elements.length, 1);
      await assert.rejects(invoke('orca_scene_create', { path: args.path }));
      assert.equal(await readFile(join(f.path, args.path), 'utf8'), original);
      await assert.rejects(invoke('orca_scene_create', { path: 'unrelated.json' }));
      await assert.rejects(invoke('orca_scene_read', { path: '../outside.excalidraw' }));
      const outside = join(root, 'other.excalidraw');
      await writeFile(outside, 'unchanged');
      await symlink(outside, join(f.path, 'link.excalidraw'));
      await assert.rejects(invoke('orca_scene_create', { path: 'link.excalidraw' }));
      assert.equal(await readFile(outside, 'utf8'), 'unchanged');
      disable = true;
      await assert.rejects(invoke('orca_scene_create', { path: 'disabled.excalidraw' }), {
        code: 'PLUGIN_DISABLED',
      });
      assert.ok(!existsSync(join(f.path, 'disabled.excalidraw')));
      assert.ok(!build().tools.has('orca_scene_read'));
    } finally {
      t.after(() => rm(root, { force: true, recursive: true }));
    }
  },
);

test(
  'compiled Git agent tools observe the supplied isolated repository through scoped Git services',
  {
    skip: !process.env.ATELIER_ORCA_TEST_GIT_PROJECT || !process.env.ATELIER_TEST_ORCA_PACKAGES,
    timeout: 20000,
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'orca-agent-git-'));
    try {
      const packages = process.env.ATELIER_TEST_ORCA_PACKAGES;
      assert.ok(packages);
      const f = await installOrcaFixture(t, root, packages);
      await f.install('git');
      const id = 'git-fixture',
        run = createInventoryHost(true, id),
        local = new AsyncLocalStorage<AbortSignal>();
      run.pluginLifecycle = f.pluginLifecycle;
      run.pluginWorkerHost = f.pluginWorkerHost;
      const signal = new AbortController().signal;
      run.toolContext = local;
      run.toolSignal = () => local.getStore() ?? signal;
      run.signal = signal;
      run.verifyCurrent = () => {};
      run.verifyDispatch = async () => {};
      run.event = () => {};
      run.allowed = () => true;
      const { tools } = buildRunToolCatalog({
        ...run,
        approve: async () => {
          throw Error('Read tool asked for approval');
        },
      });
      const ctx: ToolExecutionContext = {
        actor: { kind: 'main' },
        generation: 1,
        runId: 'inventory',
        sessionId: 'inventory',
        scope: { kind: 'workspace', projectId: id },
        signal,
        toolCallId: 'git-fixture',
      };
      const invoke = async (name: string, args: Record<string, unknown>) => {
        const tool = tools.get(name);
        assert.ok(tool);
        return JSON.stringify(await tool.handler(tool.parseArguments(args), ctx));
      };
      const file = process.env.ATELIER_ORCA_TEST_GIT_FILE ?? 'demo.ts';
      assert.ok((await invoke('orca_git_status', {})).includes(file));
      assert.ok((await invoke('orca_git_diff', { path: file })).includes('changed by fixture'));
      assert.ok((await invoke('orca_git_history', { limit: 1 })).includes('Orca seed commit'));
    } finally {
      t.after(() => rm(root, { force: true, recursive: true }));
    }
  },
);

test(
  'worker startup and post-await dispatch stay bound to the installed version',
  {
    skip: !process.env.ATELIER_TEST_ORCA_PACKAGES,
    timeout: 20000,
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'orca-worker-version-'));
    try {
      const packages = process.env.ATELIER_TEST_ORCA_PACKAGES;
      assert.ok(packages);
      const f = await installOrcaFixture(t, root, packages);
      await f.install('scripts');
      const id = 'orca.workspace-scripts',
        scope = { projectId: f.projectId };
      const original = f.pluginLifecycle.getInstalledRecord(id);
      assert.ok(original);
      const dir = join(root, 'replacement');
      await mkdir(join(dir, 'worker'), { recursive: true });
      await writeFile(
        join(dir, 'worker', 'index.mjs'),
        "process.on('message',m=>{if(m.id&&m.method)process.send?.({id:m.id,ok:true,result:'replacement worker'});});",
      );
      const digest = 'b'.repeat(64);
      const replacement = {
        ...original,
        installDir: dir,
        packageDigest: digest,
        trustedApprovedDigest: digest,
      };
      const call = () => f.pluginWorkerHost.call(id, 'workspace.readContext', {}, scope);
      const first = call();
      f.records.upsertInstalled(replacement);
      const second = call();
      const [old, fresh] = await Promise.allSettled([first, second]);
      assert.equal(old.status, 'rejected');
      assert.deepEqual(fresh, { status: 'fulfilled', value: 'replacement worker' });
      const rpc = call();
      const stream = f.pluginWorkerHost.openStream(
        id,
        { ...scope, method: 'workspace.readContext' },
        { onChunk() {} },
      );
      f.records.upsertInstalled(original);
      await Promise.all([
        assert.rejects(rpc, { code: 'PLUGIN_PACKAGE_CHANGED' }),
        assert.rejects(stream, { code: 'PLUGIN_PACKAGE_CHANGED' }),
      ]);
      // The old install directory alone cannot authorize a process with a changed digest.
      const nextRecord = {
        ...replacement,
        packageDigest: 'c'.repeat(64),
        trustedApprovedDigest: 'c'.repeat(64),
      };
      f.records.upsertInstalled(nextRecord);
      assert.equal(await call(), 'replacement worker');
      const revoked = call(),
        revokedStream = f.pluginWorkerHost.openStream(
          id,
          { ...scope, method: 'workspace.readContext' },
          { onChunk() {} },
        );
      f.records.upsertInstalled({ ...nextRecord, grantedPermissions: [] });
      await Promise.all([
        assert.rejects(revoked, { code: 'PLUGIN_PERMISSION_DENIED' }),
        assert.rejects(revokedStream, { code: 'PLUGIN_PERMISSION_DENIED' }),
      ]);
    } finally {
      t.after(() => rm(root, { force: true, recursive: true }));
    }
  },
);

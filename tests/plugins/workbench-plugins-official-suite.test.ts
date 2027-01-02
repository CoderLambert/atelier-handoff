/**
 * @file 验证 5 个官方生态插件（agent-guard、project-memory、task-runner、git-release-pilot、notify-hub）的扫描安装、Worker 宿主服务、Agent Hooks 与前端激活渲染端到端闭环。
 * @implementation 通过真实临时 Git 仓库、SQLite Store、HostServiceContainer 与 ExtensionHost 子进程，逐项验证安全护栏拦截、项目记忆自动注入与 Markdown 导出、脚本发现、Git 变更日志生成、AES-256-GCM 凭据隔离脱敏以及 React 槽位/面板渲染。
 * @updated 2026-12-27T12:03:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadLocalPluginPackage } from '#server/modules/plugins/external/local-loader.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginAgentHooksDispatcher,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';
import { Store } from '#server/store.js';

const REPO_ROOT = resolve(import.meta.dirname, '../..');

test('Official plugin suite: scan, install, execute workers & hooks, and activate all 5 new Tier 2 plugins', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-official-suite-'));
  const dataDir = join(workDir, 'data');
  const repoDir = join(workDir, 'repo');
  await mkdir(dataDir, { recursive: true });
  await mkdir(repoDir, { recursive: true });

  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.email', 'test@atelier.dev'], { cwd: repoDir });
  execFileSync('git', ['config', 'user.name', 'Atelier Test'], { cwd: repoDir });
  await writeFile(
    join(repoDir, 'package.json'),
    JSON.stringify({ name: 'demo', scripts: { test: 'echo ok', lint: 'echo lint' } }, null, 2),
    'utf8',
  );
  await writeFile(join(repoDir, 'README.md'), '# Demo\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: repoDir });
  execFileSync('git', ['commit', '-m', 'feat(core): initial repo setup'], { cwd: repoDir });

  const store = new Store(dataDir);
  const project = { id: 'proj-official-suite', name: 'Demo Repo', path: repoDir };
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
  });
  await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

  const hostRuntime = createPluginHostServicesRuntime({
    dataDir,
    lifecycle,
    projects: {
      getProject: (id) =>
        id === project.id
          ? {
              id: project.id,
              name: project.name,
              path: project.path,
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

  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    localAuth: { isEnvEnabled: () => false },
  });

  const workerHost = createExternalPluginWorkerHost({
    lifecycle,
    defaultTimeoutMs: 5000,
  });
  workerHost.bindHostServices(hostRuntime.container);

  try {
    // 1. Pre-authorize repository root, scan and install all 5 new official plugins without env flag
    installer.authorizeLocalPath(REPO_ROOT);
    const scanned = await installer.scanLocal(REPO_ROOT);
    assert.equal(scanned.skippedInvalid, 0);
    const targetIds = [
      'community.agent-guard',
      'community.project-memory',
      'community.task-runner',
      'community.git-release-pilot',
      'community.notify-hub',
    ] as const;

    for (const id of targetIds) {
      const candidate = scanned.plugins.find((item) => item.id === id);
      assert.ok(candidate, `Expected local scanner to discover ${id}`);
      const preview = await installer.preview(candidate.source);
      await installer.install({
        source: candidate.source,
        expectedDigest: preview.packageDigest,
        grantedPermissions: preview.manifest.permissions,
        confirmPermissions: true,
        confirmTrustedHost: true,
      });
    }

    const hooksDispatcher = createPluginAgentHooksDispatcher({ lifecycle, workerHost });

    // 2. agent-guard: fail-closed beforeToolCall blocks dangerous git force push & .env writes, allows safe Read
    const blockedForcePush = await hooksDispatcher.runBeforeToolCall(
      { runId: 'r1', sessionId: 's1', projectId: project.id, mode: 'edit' },
      { toolName: 'Bash', toolInput: { command: 'git push --force origin main' } },
    );
    assert.equal(blockedForcePush.action, 'deny');
    if (blockedForcePush.action === 'deny') {
      assert.equal(blockedForcePush.pluginId, 'community.agent-guard');
    }

    const blockedSecretWrite = await hooksDispatcher.runBeforeToolCall(
      { runId: 'r1', sessionId: 's1', projectId: project.id, mode: 'edit' },
      { toolName: 'Write', toolInput: { file_path: '.env', content: 'SECRET=1' } },
    );
    assert.equal(blockedSecretWrite.action, 'deny');

    const safeRead = await hooksDispatcher.runBeforeToolCall(
      { runId: 'r1', sessionId: 's1', projectId: project.id, mode: 'edit' },
      { toolName: 'Read', toolInput: { file_path: 'README.md' } },
    );
    assert.equal(safeRead.action, 'allow');

    // 3. project-memory: remember rule, verify beforePromptAssemble injection, and export Markdown
    await workerHost.call(
      'community.project-memory',
      'tools.remember',
      {
        title: 'Never push to main',
        content: 'Always push changes to feat/workbench-plugin-system only.',
        category: 'rule',
        pinned: true,
        tags: 'git,safety',
      },
      { projectId: project.id },
    );
    const promptCtx = await hooksDispatcher.runBeforePromptAssemble(
      { runId: 'r1', sessionId: 's1', projectId: project.id, mode: 'edit' },
      { inputText: 'push changes', resumeExisting: false },
    );
    assert.ok(promptCtx.includes('Never push to main'));

    const exportRes = await workerHost.call(
      'community.project-memory',
      'memory.exportMarkdown',
      {},
      { projectId: project.id },
    );
    assert.deepEqual((exportRes as { error?: string }).error, undefined);
    const exportedMd = await readFile(join(repoDir, 'docs/PROJECT_MEMORY.md'), 'utf8');
    assert.ok(exportedMd.includes('Never push to main'));

    // 4. task-runner: auto-discovers package.json scripts
    const discovered = (await workerHost.call(
      'community.task-runner',
      'tasks.discover',
      {},
      { projectId: project.id },
    )) as { tasks?: Array<{ name: string }> } | Array<{ name: string }>;
    const taskList = Array.isArray(discovered) ? discovered : (discovered.tasks ?? []);
    assert.ok(taskList.some((item) => String(item.name).includes('test')));

    // 5. git-release-pilot: reads Git overview and generates Conventional Changelog preview
    const overview = (await workerHost.call(
      'community.git-release-pilot',
      'git.overview',
      {},
      { projectId: project.id },
    )) as { branch: string };
    assert.equal(overview.branch, 'main');
    const changelog = (await workerHost.call(
      'community.git-release-pilot',
      'release.previewChangelog',
      { version: 'v1.0.0', limit: 10 },
      { projectId: project.id },
    )) as { markdown?: string } | string;
    const changelogText = typeof changelog === 'string' ? changelog : (changelog.markdown ?? '');
    assert.ok(changelogText.includes('initial repo setup'));

    // 6. notify-hub: stores encrypted webhook URL in host credentials and never leaks raw token
    const rawSecret = 'https://hooks.slack.com/services/T000/B000/SUPERSECRETTOKEN';
    const setRes = await workerHost.call(
      'community.notify-hub',
      'credentials.setChannel',
      {
        id: 'slack-main',
        provider: 'slack',
        label: 'Team Slack',
        webhookUrl: rawSecret,
      },
      { projectId: project.id },
    );
    assert.ok(!JSON.stringify(setRes).includes('SUPERSECRETTOKEN'));
    const cfgRes = await workerHost.call(
      'community.notify-hub',
      'config.get',
      {},
      { projectId: project.id },
    );
    assert.ok(!JSON.stringify(cfgRes).includes('SUPERSECRETTOKEN'));

    // 7. Activate and SSR-render every client/index.mjs surface & slot against frozen AtelierHostSDK
    const clientSpecs = [
      { dir: 'agent-guard', id: 'community.agent-guard', surfaceId: 'audit-console' },
      { dir: 'project-memory', id: 'community.project-memory', surfaceId: 'memory-studio' },
      { dir: 'task-runner', id: 'community.task-runner', surfaceId: 'task-console' },
      { dir: 'git-release-pilot', id: 'community.git-release-pilot', surfaceId: 'release-pilot' },
      { dir: 'notify-hub', id: 'community.notify-hub', surfaceId: 'notify-console' },
    ] as const;

    for (const spec of clientSpecs) {
      const modUrl = pathToFileURL(
        resolve(REPO_ROOT, 'examples/plugins', spec.dir, 'dist/client/index.mjs'),
      ).href;
      const mod = (await import(modUrl)) as {
        activate: (sdk: unknown) => Promise<unknown> | unknown;
      };
      assert.equal(typeof mod.activate, 'function');

      const registeredSurfaces = new Map<
        string,
        { title: string; render: React.ComponentType<Record<string, unknown>> }
      >();
      const registeredSlots: Array<{
        slot: string;
        id: string;
        render: React.ComponentType<Record<string, unknown>>;
      }> = [];
      const registeredCommands: Array<{ id: string }> = [];

      const fakeSdk = Object.freeze({
        sdkVersion: 1,
        pluginId: spec.id,
        pluginVersion: '1.0.0',
        context: Object.freeze({
          getActiveProjectId: () => project.id,
          onActiveProjectChange: () => () => undefined,
        }),
        storage: Object.freeze({
          get: async () => null,
          list: async () => [],
          put: async (key: string, value: unknown) => ({
            key,
            value,
            scope: 'global',
            updatedAt: new Date().toISOString(),
          }),
          delete: async () => ({ deleted: true }),
        }),
        worker: Object.freeze({
          call: async () => ({}),
          openStream: async () => ({ streamId: 's1', cancel: () => undefined }),
          onEvent: async () => () => undefined,
        }),
        ui: Object.freeze({
          registerSlot: (r: {
            slot: string;
            id: string;
            render: React.ComponentType<Record<string, unknown>>;
          }) => {
            registeredSlots.push(r);
            return () => undefined;
          },
          registerCommand: (r: { id: string }) => {
            registeredCommands.push(r);
            return () => undefined;
          },
          registerSurface: (r: {
            id: string;
            title: string;
            render: React.ComponentType<Record<string, unknown>>;
          }) => {
            registeredSurfaces.set(r.id, r);
            return () => undefined;
          },
          openSurface: () => 'tab-1',
          closeSurface: () => undefined,
          toast: () => () => undefined,
          components: Object.freeze({
            DiffBlock: (props: { diff?: string }) => React.createElement('pre', null, props.diff),
            CodeViewer: (props: { code?: string }) => React.createElement('pre', null, props.code),
            Button: (props: { children?: React.ReactNode; className?: string }) =>
              React.createElement('button', { className: props.className }, props.children),
            Badge: (props: { children?: React.ReactNode; className?: string }) =>
              React.createElement('span', { className: props.className }, props.children),
            Input: (props: { value?: string; placeholder?: string; className?: string }) =>
              React.createElement('input', {
                defaultValue: props.value,
                placeholder: props.placeholder,
                className: props.className,
              }),
            Switch: (props: { checked?: boolean; className?: string }) =>
              React.createElement('input', {
                type: 'checkbox',
                role: 'switch',
                defaultChecked: Boolean(props.checked),
                className: props.className,
              }),
          }),
        }),
      });

      const handle = await mod.activate(fakeSdk);
      assert.ok(registeredSlots.length >= 1, `${spec.id} should register at least 1 slot`);
      assert.ok(registeredCommands.length >= 1, `${spec.id} should register at least 1 command`);

      const surface = registeredSurfaces.get(spec.surfaceId);
      assert.ok(surface, `${spec.id} should register surface ${spec.surfaceId}`);
      const surfaceHtml = renderToStaticMarkup(
        React.createElement(surface.render, {
          pluginId: spec.id,
          surfaceId: spec.surfaceId,
          resourceKey: 'default',
          title: surface.title,
          params: {},
          projectId: project.id,
          refreshSeq: 0,
          close: () => undefined,
        }),
      );
      assert.ok(surfaceHtml.length > 50, `${spec.id} surface should render non-empty HTML`);

      for (const slot of registeredSlots) {
        const slotHtml = renderToStaticMarkup(
          React.createElement(slot.render, {
            pluginId: spec.id,
            slotId: slot.slot,
            contributionId: slot.id,
            projectId: project.id,
          }),
        );
        assert.ok(slotHtml.length > 10, `${spec.id} slot ${slot.slot}/${slot.id} should render`);
      }

      if (typeof handle === 'function') {
        (handle as () => void)();
      } else if (handle && typeof (handle as { dispose?: () => void }).dispose === 'function') {
        (handle as { dispose: () => void }).dispose();
      }
    }
  } finally {
    workerHost.terminateAll();
    hostRuntime.dispose();
    store.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

test('Local plugin loader accepts every bundled example plugin including api-studio and code-explorer-ide', async () => {
  const examplesRoot = join(REPO_ROOT, 'examples', 'plugins');
  const expectedPlugins = [
    'agent-guard',
    'api-studio',
    'code-explorer-ide',
    'git-release-pilot',
    'notify-hub',
    'project-memory',
    'task-runner',
    'todo-kanban',
  ];
  for (const dirName of expectedPlugins) {
    const pluginDir = join(examplesRoot, dirName);
    const loaded = await loadLocalPluginPackage(`local:${pluginDir}`, {
      isEnvEnabled: () => true,
    });
    assert.ok(loaded.files.length > 0, `${dirName} should load non-empty package files`);
    assert.ok(
      loaded.packageDigest.length === 64,
      `${dirName} should compute sha256 package digest`,
    );
  }
});

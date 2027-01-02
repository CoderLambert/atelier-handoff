/**
 * @file 验证 API Studio 插件的端到端集成闭环（安装校验、真实 Tier 2 Worker、加密凭据、HTTP 代理、流式批量回归、SSRF 拦截、本地 Mock 与前端 React 激活渲染）。
 * @implementation 使用真实临时项目目录（含 OpenAPI YAML 与 Bruno 配置）、本地测试 HTTP 服务、SQLite Store、HostServiceContainer 与 ExtensionHost 子进程完成全链路回归。
 * @updated 2026-12-26T12:32:00+08:00
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';
import { Store } from '#server/store.js';
import type {
  AtelierHostSDK,
  PluginSlotRegistration,
  PluginSurfaceRegistration,
} from '#shared/plugins/host-sdk-contract.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('API Studio end-to-end: install, scan, encrypted secrets, HTTP proxy, streaming runner, SSRF guard, Mock server, and UI activation', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-api-studio-e2e-'));
  const dataDir = join(workDir, 'data');
  const repoDir = join(workDir, 'repo');
  await mkdir(dataDir, { recursive: true });
  await mkdir(join(repoDir, 'bruno-tests'), { recursive: true });

  // 1. Start a real local HTTP server to test Worker HTTP proxy, auth headers, extraction, assertions, schema mismatch & 512KB cap
  let lastAuthHeader = '';
  const targetServer = http.createServer((req, res) => {
    lastAuthHeader = String(req.headers.authorization ?? '');
    if (req.url?.startsWith('/api/login')) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'sid=supersecret' });
      res.end(JSON.stringify({ code: 0, data: { token: 'extracted-jwt-999' } }));
      return;
    }
    if (req.url?.startsWith('/api/profile')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'wrong-type-should-be-int', name: 'Lambert' }));
      return;
    }
    if (req.url?.startsWith('/api/fail')) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'boom' }));
      return;
    }
    if (req.url?.startsWith('/api/huge')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('A'.repeat(600 * 1024));
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise<void>((resolveListen) => targetServer.listen(0, '127.0.0.1', resolveListen));
  const targetPort = (targetServer.address() as AddressInfo).port;
  const targetBaseUrl = `http://127.0.0.1:${targetPort}`;

  // Write workspace OpenAPI spec + Bruno config
  await writeFile(
    join(repoDir, 'openapi.yaml'),
    `openapi: 3.0.3
info:
  title: Local Service
  version: 1.0.0
servers:
  - url: ${targetBaseUrl}
paths:
  /api/login:
    post:
      operationId: login
      summary: Login
      tags: [Auth]
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                required: [code, data]
                properties:
                  code: { type: integer }
                  data:
                    type: object
                    required: [token]
                    properties:
                      token: { type: string }
  /api/fail:
    get:
      operationId: triggerFail
      summary: Failing Endpoint
      tags: [Auth]
      responses:
        '200':
          description: OK
  /api/profile:
    get:
      operationId: getProfile
      summary: Get Profile
      tags: [Auth]
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                required: [id, name]
                properties:
                  id: { type: integer }
                  name: { type: string }
`,
    'utf8',
  );
  await writeFile(
    join(repoDir, 'bruno-tests', 'bruno.json'),
    '{"version":"1","name":"demo"}',
    'utf8',
  );

  const store = new Store(dataDir);
  const projectId = 'proj-api-studio-e2e';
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
        id === projectId
          ? {
              id: projectId,
              name: 'API Studio Demo',
              path: repoDir,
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
    defaultTimeoutMs: 10_000,
  });
  workerHost.bindHostServices(hostRuntime.container);

  try {
    // 2. Scan & install community.api-studio (pre-authorize selected root directory)
    installer.authorizeLocalPath(REPO_ROOT);
    const scanned = await installer.scanLocal(REPO_ROOT);
    assert.equal(scanned.skippedInvalid, 0);
    const candidate = scanned.plugins.find((p) => p.id === 'community.api-studio');
    assert.ok(candidate, 'Expected community.api-studio to be discovered by local scanner');

    const preview = await installer.preview(candidate.source);
    assert.equal(preview.manifest.networkAllowlist, undefined);
    assert.equal(preview.manifest.trustLevel, 'trusted-host');
    await installer.install({
      source: candidate.source,
      expectedDigest: preview.packageDigest,
      grantedPermissions: preview.manifest.permissions,
      confirmPermissions: true,
      confirmTrustedHost: true,
    });

    // 3. Scan workspace via /api-scan & workspace.scan
    const scanCmd = (await workerHost.call(
      'community.api-studio',
      'commands.apiScan',
      { args: '' },
      { projectId },
    )) as { message: string; detail: string };
    assert.ok(scanCmd.message.includes('1 specs'));
    assert.ok(scanCmd.detail.includes('bruno'));

    // 4. Sync environment + set encrypted secret
    await workerHost.call(
      'community.api-studio',
      'state.sync',
      {
        environments: [
          {
            id: 'env-dev',
            name: 'Dev',
            baseUrl: targetBaseUrl,
            variables: [
              { id: 'v1', key: 'baseUrl', value: targetBaseUrl, secret: false, enabled: true },
              { id: 'v2', key: 'apiToken', value: '', secret: true, enabled: true },
            ],
            updatedAt: new Date().toISOString(),
          },
        ],
        activeEnvId: 'env-dev',
      },
      { projectId },
    );

    const afterSecret = (await workerHost.call(
      'community.api-studio',
      'env.setSecret',
      { envId: 'env-dev', key: 'apiToken', value: 'vault-secret-xyz' },
      { projectId },
    )) as {
      environments: Array<{
        variables: Array<{ key: string; value: string; hasSecret?: boolean }>;
      }>;
    };
    const secretVar = afterSecret.environments[0]?.variables.find((v) => v.key === 'apiToken');
    assert.equal(secretVar?.value, '');
    assert.equal(secretVar?.hasSecret, true);

    // 5. Execute http.send with secret bearer + JSONPath secret extraction + schema check
    const sendRes = (await workerHost.call(
      'community.api-studio',
      'http.send',
      {
        envId: 'env-dev',
        endpoint: {
          id: 'ep-login-test',
          name: 'Login Test',
          method: 'POST',
          url: '{{baseUrl}}/api/login',
          params: [],
          headers: [],
          auth: { type: 'bearer', token: '{{apiToken}}' },
          body: { mode: 'json', content: '{}' },
          extractions: [
            {
              id: 'ex1',
              enabled: true,
              source: 'jsonpath',
              expression: '$.data.token',
              targetVar: 'sessionJwt',
              secret: true,
            },
          ],
          assertions: [
            { id: 'a1', enabled: true, type: 'status', expected: '200' },
            {
              id: 'a2',
              enabled: true,
              type: 'jsonpath-equals',
              expression: '$.code',
              expected: '0',
            },
          ],
          updatedAt: new Date().toISOString(),
        },
      },
      { projectId },
    )) as {
      response: {
        status: number;
        assertions: Array<{ passed: boolean }>;
        extractions: Array<{ ok: boolean; valuePreview: string }>;
      };
      extractedSecrets: string[];
    };

    assert.equal(lastAuthHeader, 'Bearer vault-secret-xyz');
    assert.equal(sendRes.response.status, 200);
    assert.equal(
      sendRes.response.assertions.every((a) => a.passed),
      true,
    );
    assert.deepEqual(sendRes.extractedSecrets, ['sessionJwt']);
    assert.equal(sendRes.response.extractions[0]?.valuePreview, '***REDACTED***');

    // 6. Verify 512KB response truncation
    const hugeRes = (await workerHost.call(
      'community.api-studio',
      'http.send',
      {
        envId: 'env-dev',
        endpoint: {
          id: 'ep-huge',
          name: 'Huge',
          method: 'GET',
          url: '{{baseUrl}}/api/huge',
          params: [],
          headers: [],
          auth: { type: 'none' },
          body: { mode: 'none', content: '' },
          extractions: [],
          assertions: [],
          updatedAt: new Date().toISOString(),
        },
      },
      { projectId },
    )) as { response: { truncated: boolean; body: string } };
    assert.equal(hugeRes.response.truncated, true);
    assert.ok(Buffer.byteLength(hugeRes.response.body, 'utf8') <= 512 * 1024);

    // 7. Verify MCP tools: listEndpoints + SSRF blocking on sendRequest
    const listRes = (await workerHost.call(
      'community.api-studio',
      'tools.listEndpoints',
      {},
      { projectId },
    )) as { total: number; collections: Array<{ id: string }> };
    assert.equal(listRes.total, 3);

    const ssrfRes = (await workerHost.call(
      'community.api-studio',
      'tools.sendRequest',
      { method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' },
      { projectId },
    )) as { ok: boolean; error?: string };
    assert.equal(ssrfRes.ok, false);
    assert.ok(ssrfRes.error?.includes('Blocked SSRF target'));

    // 8. Verify Streaming Collection Runner (continues past failing endpoint & reports schema mismatch)
    const chunks: Array<{
      kind: string;
      item?: { endpointName: string; passed: boolean; schemaValid?: boolean };
    }> = [];
    const streamSummary = await new Promise<{ total: number; passed: number; failed: number }>(
      (resolveStream, rejectStream) => {
        void workerHost.openStream(
          'community.api-studio',
          {
            method: 'stream.runCollection',
            params: { collectionId: listRes.collections[0]?.id },
            projectId,
          },
          {
            onChunk(data) {
              chunks.push(data as { kind: string });
            },
            onEnd(result) {
              resolveStream(result as { total: number; passed: number; failed: number });
            },
            onError(err) {
              rejectStream(new Error(err.message));
            },
          },
        );
      },
    );
    assert.equal(streamSummary.total, 3);
    assert.equal(streamSummary.passed, 1); // login passes; /api/fail returns 500; /api/profile has schema mismatch
    assert.equal(streamSummary.failed, 2);
    assert.ok(chunks.some((c) => c.kind === 'start'));
    assert.equal(chunks.filter((c) => c.kind === 'item').length, 3);
    assert.ok(chunks.some((c) => c.kind === 'summary'));

    // 9. Verify Worker Built-in Mock Server start/request/stop
    const mockStarted = (await workerHost.call(
      'community.api-studio',
      'mock.start',
      { port: 0 },
      { projectId },
    )) as { running: boolean; baseUrl: string; routeCount: number };
    assert.equal(mockStarted.running, true);
    assert.equal(mockStarted.routeCount, 3);

    const mockHttp = await fetch(`${mockStarted.baseUrl}/api/profile`);
    assert.equal(mockHttp.status, 200);
    const mockJson = (await mockHttp.json()) as { id: number; name: string };
    assert.equal(typeof mockJson.id, 'number');

    const mockStopped = (await workerHost.call(
      'community.api-studio',
      'mock.stop',
      {},
      { projectId },
    )) as { running: boolean };
    assert.equal(mockStopped.running, false);

    // 10. Verify client bundle activation & React SSR rendering
    const clientUrl = pathToFileURL(
      join(REPO_ROOT, 'examples', 'plugins', 'api-studio', 'dist', 'client', 'index.mjs'),
    ).href;
    const mod = (await import(clientUrl)) as {
      activate: (sdk: AtelierHostSDK) => () => void;
    };

    const surfaces: PluginSurfaceRegistration[] = [];
    const slots: PluginSlotRegistration[] = [];
    const commands: string[] = [];

    const stubComponent = ({ children }: { children?: React.ReactNode }) =>
      React.createElement('div', null, children);

    const mockSdk: AtelierHostSDK = {
      sdkVersion: 1,
      pluginId: 'community.api-studio',
      pluginVersion: '1.0.0',
      context: {
        getActiveProjectId: () => projectId,
        onActiveProjectChange: () => () => {},
      },
      storage: {
        get: async () => null,
        list: async () => [],
        put: async (key, value, scope = 'global') => ({
          pluginId: 'community.api-studio',
          scope,
          key,
          value,
          updatedAt: new Date().toISOString(),
        }),
        delete: async () => ({ deleted: true }),
      },
      worker: {
        call: async () => ({}) as never,
        openStream: async () => ({ streamId: 's1', cancel: () => {} }),
        onEvent: async () => () => {},
      },
      ui: {
        registerSlot: (reg) => {
          slots.push(reg);
          return () => {};
        },
        registerCommand: (reg) => {
          commands.push(reg.id);
          return () => {};
        },
        registerSurface: (reg) => {
          surfaces.push(reg);
          return () => {};
        },
        openSurface: () => 'api-studio',
        closeSurface: () => {},
        toast: () => () => {},
        components: {
          Button: stubComponent as never,
          Badge: stubComponent as never,
          Input: ((p: { placeholder?: string }) =>
            React.createElement('input', { placeholder: p.placeholder })) as never,
          Switch: stubComponent as never,
          Checkbox: stubComponent as never,
          Textarea: stubComponent as never,
          Tooltip: ((p: { children?: React.ReactNode }) => p.children ?? null) as never,
          CodeViewer: ((p: { code: string }) => React.createElement('pre', null, p.code)) as never,
          CodeEditor: (p: { readonly value: string }) => React.createElement('pre', null, p.value),
          LogStreamViewer: (p: { readonly text: string }) =>
            React.createElement('pre', null, p.text),
          DiffBlock: stubComponent as never,
          SchemaViewer: stubComponent as never,
          FilePreview: stubComponent as never,
          SplitPane: stubComponent as never,
        },
      },
      commands: {
        execute: async () => ({ ok: false, reason: 'unavailable' }),
        isAvailable: () => false,
        listAvailable: () => [],
      },
      events: {
        emit: () => {},
        on: () => () => {},
      },
      workbench: {
        getModuleStatus: () => ({ enabled: true, availability: 'available' }),
        openPanel: async () => ({ ok: true, data: undefined }),
        terminal: {
          isAvailable: () => true,
          open: async () => ({ ok: true, data: undefined }),
          runInTab: async () => ({ ok: true, data: { terminalId: 't1', reused: false } }),
        },
        files: {
          openPreview: async () => ({ ok: true, data: undefined }),
          saveContent: async () => ({
            ok: true,
            data: { path: '', mtimeMs: 0, bytesWritten: 0 },
          }),
        },
        git: {
          isAvailable: () => true,
          openPanel: async () => ({ ok: true, data: undefined }),
          openDiff: async () => ({ ok: true, data: undefined }),
        },
        browser: {
          isAvailable: () => true,
          openUrl: async () => ({ ok: true, data: undefined }),
        },
        chat: {
          insertToComposer: async () => ({ ok: true, data: undefined }),
        },
        diagnostics: {
          getStatus: async () => ({
            ok: true,
            data: { projectId, servers: [], totalErrors: 0, totalWarnings: 0 },
          }),
          list: async () => ({
            ok: true,
            data: { projectId, total: 0, diagnostics: [], truncated: false },
          }),
          getDefinition: async () => ({ ok: true, data: [] }),
          getReferences: async () => ({ ok: true, data: [] }),
          getHover: async () => ({ ok: true, data: null }),
          syncDocument: async () => ({ ok: true, data: undefined }),
          closeDocument: async () => ({ ok: true, data: undefined }),
          onDidChange: () => () => {},
        },
      },
    };

    const disposePlugin = mod.activate(mockSdk);
    assert.equal(surfaces.length, 1);
    assert.equal(surfaces[0]?.id, 'api-studio');
    assert.equal(slots.length, 1);
    assert.equal(slots[0]?.slot, 'status-bar');
    assert.deepEqual(commands, ['open-studio']);

    const surfaceHtml = renderToStaticMarkup(
      React.createElement(
        surfaces[0]!.render as unknown as React.ComponentType<Record<string, unknown>>,
        {
          pluginId: 'community.api-studio',
          surfaceId: 'api-studio',
          resourceKey: 'api-studio',
          title: 'API Studio',
          projectId,
          refreshSeq: 0,
          close: () => {},
        },
      ),
    );
    assert.ok(surfaceHtml.includes('API Studio'));
    assert.ok(surfaceHtml.includes('as-topbar'));
    assert.ok(surfaceHtml.includes('as-sidebar'));
    assert.ok(surfaceHtml.includes('as-url-bar'));

    // Status bar slot should render minimal API Studio entry when Mock is idle
    const slotHtml = renderToStaticMarkup(
      React.createElement(
        slots[0]!.render as unknown as React.ComponentType<Record<string, unknown>>,
        {
          pluginId: 'community.api-studio',
          slotId: 'status-bar',
          contributionId: 'api-studio-mock-status',
          projectId,
        },
      ),
    );
    assert.ok(slotHtml.includes('API Studio'));
    assert.ok(slotHtml.includes('data-running="false"'));

    disposePlugin();
  } finally {
    workerHost.terminateAll();
    hostRuntime.dispose();
    store.close();
    targetServer.close();
    await rm(workDir, { recursive: true, force: true });
  }
});

/**
 * @file 紧凑布局验收的虚拟 Vite/HTTP 夹具服务与隔离 Electron 启动器。
 * @implementation 托管回环 API 路由、内存状态重置、虚拟入口模块及沙箱开启的 Electron 渲染器进程。
 * @updated 2026-12-29T21:14:00-06:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import { _electron, type ElectronApplication } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { z } from 'zod';
import {
  initialWorkspaceLayout,
  workspaceLayoutSchema,
} from '#shared/workspace/workspace-layout.js';
import {
  artifact,
  catalog,
  config,
  createFixtureSession,
  createSnapshot,
  failedRun,
  firstId,
  fixtureEntry,
  originalSessions,
  projects,
  run,
} from './fixtures.mjs';

export interface FixtureServer {
  vite: ViteDevServer;
  origin: string;
  requests: string[];
  unexpectedRequests: string[];
  serverErrors: string[];
  resetState: () => void;
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

function writeJson(response: ServerResponse, value: unknown) {
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(value));
}

export async function createFixtureServer(
  root: string,
  evidenceRoot: string,
): Promise<FixtureServer> {
  let sessions = structuredClone(originalSessions);
  let layout = structuredClone(initialWorkspaceLayout);
  const requests: string[] = [];
  const unexpectedRequests: string[] = [];
  const serverErrors: string[] = [];

  const resetState = () => {
    layout = structuredClone(initialWorkspaceLayout);
    sessions = structuredClone(originalSessions);
  };

  async function handleFixtureApi(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://fixture.invalid');
    const path = url.pathname;
    const method = request.method ?? 'GET';
    requests.push(`${method} ${path}`);
    if (path === '/api/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      response.write(': isolated compact-layout fixture\n\n');
      return;
    }
    if (path === '/api/bootstrap')
      return writeJson(response, {
        csrfToken: 'compact-layout-fixture',
        cursor: 0,
        projects,
        sessions,
        runs: [run, failedRun],
        artifacts: [artifact],
        config,
        capabilities: { commands: false },
        connection: { available: true, message: 'fixture' },
      });
    if (path === '/api/config')
      return writeJson(response, {
        config,
        capabilities: { commands: false },
        connection: { available: true, message: 'fixture' },
      });
    if (path === '/api/models') return writeJson(response, catalog);
    if (path === '/api/terminals/capabilities')
      return writeJson(response, {
        supported: false,
        reason: 'desktop-required',
        runtimeId: '44444444-4444-4444-8444-444444444444',
        shellName: null,
        protocolVersion: 1,
        limits: { perRuntime: 8, perSession: 4 },
      });
    if (path === '/api/settings/workspace-layout') {
      if (method === 'PATCH') layout = workspaceLayoutSchema.parse(await readBody(request));
      return writeJson(response, layout);
    }
    if (path === '/api/settings/workspace-location') {
      const location =
        method === 'PATCH' ? z.object({ path: z.string() }).parse(await readBody(request)) : {};
      return writeJson(response, location);
    }
    if (path === '/api/runs') {
      const status = url.searchParams.get('status');
      const sessionId = url.searchParams.get('sessionId');
      const items = [run, failedRun].filter(
        (item) =>
          (!status || item.status === status) && (!sessionId || item.sessionId === sessionId),
      );
      return writeJson(response, { items, total: items.length, nextOffset: null });
    }
    if (path === '/api/artifacts') {
      const sessionId = url.searchParams.get('sessionId');
      const items = !sessionId || sessionId === firstId ? [artifact] : [];
      return writeJson(response, { items, total: items.length, nextOffset: null });
    }
    if (path === `/api/runs/${run.id}/trace` || path === `/api/runs/${failedRun.id}/trace`)
      return writeJson(response, { events: [], eventCount: 0 });
    if (/^\/api\/projects\/[^/]+\/desktop-browser$/.test(path))
      return writeJson(response, { enabled: false, available: true, revision: null });
    if (/^\/api\/projects\/[^/]+\/extensions$/.test(path))
      return writeJson(response, { items: [] });
    if (path === '/api/sessions' && method === 'POST') {
      const { projectId } = z.object({ projectId: z.uuid() }).parse(await readBody(request));
      assert.ok(projects.some(({ id }) => id === projectId));
      const created = createFixtureSession(randomUUID(), projectId, 'New fixture project session');
      sessions.push(created);
      return writeJson(response, { session: created });
    }
    const match = /^\/api\/sessions\/([^/]+)$/.exec(path);
    const current = match ? sessions.find(({ id }) => id === match[1]) : undefined;
    if (current && method === 'GET') return writeJson(response, createSnapshot(current));
    unexpectedRequests.push(`${method} ${path}`);
    response.statusCode = 404;
    writeJson(response, {
      error: { message: `Unexpected compact-layout fixture request: ${method} ${path}` },
    });
  }

  const vite = await createServer({
    configFile: false,
    envFile: false,
    root: join(root, 'frontend'),
    cacheDir: join(evidenceRoot, 'vite-cache'),
    logLevel: 'error',
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'isolated-compact-layout-fixture',
        resolveId(id) {
          if (id === 'virtual:compact-layout') return '\0compact-layout.js';
        },
        load(id) {
          if (id === '\0compact-layout.js') return fixtureEntry;
        },
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            if (request.url?.startsWith('/api/')) {
              void handleFixtureApi(request, response).catch((error: unknown) => {
                const message = error instanceof Error ? error.message : String(error);
                serverErrors.push(message);
                response.statusCode = 500;
                writeJson(response, { error: { message } });
              });
              return;
            }
            if (request.url?.startsWith('/compact-layout')) {
              void server
                .transformIndexHtml(
                  '/compact-layout',
                  '<!doctype html><html><head><meta charset="utf-8"><title>Compact layout fixture</title></head><body><div id="root"></div><script type="module" src="/@id/virtual:compact-layout"></script></body></html>',
                )
                .then((html) => {
                  response.setHeader('Content-Type', 'text/html');
                  response.end(html);
                })
                .catch(next);
              return;
            }
            next();
          });
        },
      },
    ],
    resolve: { alias: { '@': join(root, 'frontend/src'), '@shared': join(root, 'shared') } },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [root] } },
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  return { vite, origin, requests, unexpectedRequests, serverErrors, resetState };
}

export async function launchFixtureElectron(
  root: string,
  evidence: string,
  origin: string,
): Promise<ElectronApplication> {
  const entryPath = join(evidence, 'electron-fixture.mjs');
  await build({
    stdin: {
      contents: `import { app, BrowserWindow, session } from 'electron';
      app.setPath('userData', ${JSON.stringify(join(evidence, 'profile'))});
      void app.whenReady().then(async () => {
        session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
          const url = new URL(details.url);
          callback({ cancel: !['data:', 'blob:', 'devtools:'].includes(url.protocol) && url.origin !== ${JSON.stringify(origin)} });
        });
        const window = new BrowserWindow({ width:1280, height:800, useContentSize:true, show:true, webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false} });
        await window.loadURL('about:blank');
      });
      app.on('window-all-closed',()=>app.quit());`,
      loader: 'ts',
      resolveDir: root,
    },
    platform: 'node',
    format: 'esm',
    bundle: true,
    external: ['electron'],
    outfile: entryPath,
  });
  return _electron.launch({
    executablePath: join(root, 'node_modules/electron/dist/electron'),
    // Ozone's default 1x1 virtual screen clamps visible windows and prevents useful captures.
    // https://chromium.googlesource.com/chromium/src/+/main/ui/ozone/platform/headless/headless_screen.cc
    args: [
      entryPath,
      '--ozone-platform=headless',
      '--ozone-override-screen-size=2560,1440',
      `--user-data-dir=${join(evidence, 'profile')}`,
    ],
    chromiumSandbox: true,
    env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' },
    timeout: 15_000,
  });
}

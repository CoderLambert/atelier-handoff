/**
 * @file 验证 LSP Quick Fix / Refactor 完整 HTTP 端到端链路（sync -> 冷启动 code-actions -> execute-command -> apply-workspace-edit 落盘与 CreateFile）。
 * @implementation 启动真实 Node HTTP Server + createLspRoutes + createLspManager，默认使用离线确定性 Mock stdio LSP 进程覆盖冷启动 push-only 诊断等待、edit 型 Quick Fix、command+workspace/applyEdit 重构、CreateFile 建档及越界 fail-closed 拦截；设置 ATELIER_LIVE_TSLS_E2E=1 时额外运行真实托管 typescript-language-server 联调。
 * @updated 2026-12-21T21:42:00-08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createLspRoutes } from '#server/http/lsp/routes.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import type { LspServerAdapter } from '#server/modules/lsp/types.js';
import { createLspRuntime } from '#server/runtime/lsp-runtime.js';

async function startLspHttpServer(handleLsp: ReturnType<typeof createLspRoutes>): Promise<{
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
  readonly postJson: <T>(path: string, payload: unknown) => Promise<{ status: number; body: T }>;
}> {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);
      const handled = await handleLsp({
        req,
        res,
        url,
        parts,
        method: req.method ?? 'GET',
      } as Parameters<typeof handleLsp>[0]);
      if (handled === false) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'NOT_FOUND' }));
      }
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
          ? err.status
          : 500;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    async postJson<T>(path: string, payload: unknown) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      return {
        status: res.status,
        body: (text ? JSON.parse(text) : {}) as T,
      };
    },
  };
}

test('HTTP E2E: cold-start push-only sync -> code-actions -> edit quickfix -> execute-command CreateFile refactor -> disk verification', async () => {
  const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-http-e2e-'));
  const projectRoot = join(workRoot, 'proj');
  const scriptPath = join(workRoot, 'mock-tsls.mjs');
  await mkdir(join(projectRoot, 'src'), { recursive: true });

  const initialSource = [
    'export interface Greeter {',
    '  greet(name: string): string;',
    '}',
    '',
    'export class MyGreeter implements Greeter {',
    '}',
    '',
    'export function typoTest() {',
    '  const myValue = 123;',
    '  return myValu;',
    '}',
    '',
  ].join('\n');
  await writeFile(join(projectRoot, 'src/demo.ts'), initialSource, 'utf8');

  const newFileUri = pathToFileURL(join(projectRoot, 'src/MyGreeter.ts')).href;
  const outsideFileUri = pathToFileURL(join(workRoot, 'escaped.ts')).href;

  await writeFile(
    scriptPath,
    `
let buf = Buffer.alloc(0);
let nextReqId = 100;
const pending = new Map();
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}
function sendRequest(method, params) {
  const id = nextReqId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    send({ jsonrpc: '2.0', id, method, params });
  });
}
process.stdin.on('data', async (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) return;
    const header = buf.slice(0, idx).toString('utf8');
    const match = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!match) return;
    const len = Number(match[1]);
    if (buf.length < idx + 4 + len) return;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);

    if (msg.id !== undefined && msg.method === undefined) {
      const resolve = pending.get(msg.id);
      if (resolve) {
        pending.delete(msg.id);
        resolve(msg.result);
      }
      continue;
    }

    if (msg.method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          capabilities: {
            textDocumentSync: 1,
            codeActionProvider: true,
            executeCommandProvider: {
              commands: ['_typescript.applyRefactoring', '_test.escapeRoot'],
            },
          },
        },
      });
    } else if (msg.method === 'textDocument/didOpen') {
      const uri = msg.params.textDocument.uri;
      // Simulate realistic push-only cold-start delay (80ms)
      setTimeout(() => {
        send({
          jsonrpc: '2.0',
          method: 'textDocument/publishDiagnostics',
          params: {
            uri,
            diagnostics: [
              {
                range: { start: { line: 4, character: 13 }, end: { line: 4, character: 22 } },
                severity: 1,
                code: 2420,
                source: 'typescript',
                message: "Class 'MyGreeter' incorrectly implements interface 'Greeter'.",
              },
              {
                range: { start: { line: 9, character: 9 }, end: { line: 9, character: 15 } },
                severity: 1,
                code: 2552,
                source: 'typescript',
                message: "Cannot find name 'myValu'. Did you mean 'myValue'?",
              },
            ],
          },
        });
      }, 80);
    } else if (msg.method === 'textDocument/codeAction') {
      const uri = msg.params.textDocument.uri;
      const diags = msg.params?.context?.diagnostics ?? [];
      const actions = [];
      if (diags.some((d) => String(d.code) === '2420')) {
        actions.push({
          title: "Implement interface 'Greeter'",
          kind: 'quickfix',
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [
                {
                  range: { start: { line: 5, character: 0 }, end: { line: 5, character: 0 } },
                  newText: '  greet(name: string): string { throw new Error("Not implemented"); }\\n',
                },
              ],
            },
          },
        });
        actions.push({
          title: 'Move to a new file',
          kind: 'refactor.move.newFile',
          command: {
            title: 'Move to a new file',
            command: '_typescript.applyRefactoring',
            arguments: [{ file: uri, action: 'Move to a new file' }],
          },
        });
      }
      if (diags.some((d) => String(d.code) === '2552')) {
        actions.push({
          title: "Change spelling to 'myValue'",
          kind: 'quickfix',
          isPreferred: true,
          edit: {
            changes: {
              [uri]: [
                {
                  range: { start: { line: 9, character: 9 }, end: { line: 9, character: 15 } },
                  newText: 'myValue',
                },
              ],
            },
          },
        });
      }
      send({ jsonrpc: '2.0', id: msg.id, result: actions });
    } else if (msg.method === 'workspace/executeCommand') {
      if (msg.params.command === '_typescript.applyRefactoring') {
        const sourceUri = msg.params.arguments?.[0]?.file;
        const applyRes = await sendRequest('workspace/applyEdit', {
          label: 'Move to a new file',
          edit: {
            documentChanges: [
              { kind: 'create', uri: ${JSON.stringify(newFileUri)} },
              {
                textDocument: { uri: ${JSON.stringify(newFileUri)}, version: null },
                edits: [
                  {
                    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                    newText: 'import { Greeter } from "./demo";\\n\\nexport class MyGreeter implements Greeter {\\n}\\n',
                  },
                ],
              },
              {
                textDocument: { uri: sourceUri, version: null },
                edits: [
                  {
                    range: { start: { line: 4, character: 0 }, end: { line: 6, character: 0 } },
                    newText: '',
                  },
                ],
              },
            ],
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: applyRes });
      } else if (msg.params.command === '_test.escapeRoot') {
        const applyRes = await sendRequest('workspace/applyEdit', {
          label: 'Escape attempt',
          edit: {
            documentChanges: [
              { kind: 'create', uri: ${JSON.stringify(outsideFileUri)} },
              {
                textDocument: { uri: ${JSON.stringify(outsideFileUri)}, version: null },
                edits: [
                  {
                    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                    newText: 'pwned\\n',
                  },
                ],
              },
            ],
          },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: applyRes });
      }
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    }
  }
});
`,
    'utf8',
  );

  const adapter: LspServerAdapter = {
    id: 'typescript',
    languageIds: ['typescript'],
    extensions: ['.ts'],
    resolveRoot: async () => projectRoot,
    resolveSpawn: async () => ({
      serverId: 'typescript',
      backend: 'stdio',
      languageIds: ['typescript'],
      root: projectRoot,
      command: process.execPath,
      args: [scriptPath],
    }),
  };

  const manager = createLspManager({
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    adapters: [adapter],
  });
  const handleLsp = createLspRoutes({
    lsp: manager,
    resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
    isShuttingDown: () => false,
  });
  const srv = await startLspHttpServer(handleLsp);

  try {
    // 1. Cold-start sync (ZERO manual sleep afterwards)
    const syncRes = await srv.postJson<{ ok: boolean }>('/api/projects/p1/lsp/sync', {
      path: 'src/demo.ts',
      content: initialSource,
    });
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.ok, true);

    // 2. Immediate cold-start code-actions must wait for push diagnostics & return all actions
    const [greeterRes, typoRes] = await Promise.all([
      srv.postJson<{
        actions: Array<{
          title: string;
          edit?: { changes: unknown[] };
          command?: { command: string; arguments?: unknown[] };
          serverId?: string;
        }>;
      }>('/api/projects/p1/lsp/code-actions', {
        path: 'src/demo.ts',
        range: { line: 5, column: 14, endLine: 5, endColumn: 23 },
      }),
      srv.postJson<{
        actions: Array<{ title: string; edit?: { changes: unknown[] } }>;
      }>('/api/projects/p1/lsp/code-actions', {
        path: 'src/demo.ts',
        range: { line: 10, column: 10, endLine: 10, endColumn: 16 },
      }),
    ]);

    assert.equal(greeterRes.status, 200);
    assert.equal(typoRes.status, 200);
    assert(
      greeterRes.body.actions.some((a) => a.title === "Implement interface 'Greeter'"),
      'Expected cold-start Implement interface quickfix',
    );
    const moveAction = greeterRes.body.actions.find((a) => a.title === 'Move to a new file');
    assert(moveAction?.command, 'Expected Move to a new file command-backed refactor');

    const typoAction = typoRes.body.actions.find((a) => a.title === "Change spelling to 'myValue'");
    assert(typoAction?.edit, 'Expected typo edit-backed quickfix');

    // 3. Apply edit-backed quickfix over HTTP
    const applyTypo = await srv.postJson<{ appliedPaths: string[]; skippedPaths: string[] }>(
      '/api/projects/p1/lsp/apply-workspace-edit',
      { changes: typoAction.edit.changes },
    );
    assert.equal(applyTypo.status, 200);
    assert.deepEqual(applyTypo.body.appliedPaths, ['src/demo.ts']);
    assert((await readFile(join(projectRoot, 'src/demo.ts'), 'utf8')).includes('return myValue;'));

    // 4. Execute command-backed CreateFile refactor over HTTP & apply returned WorkspaceEdit
    const execMove = await srv.postJson<{
      edit?: { changes: Array<{ path: string; createIfMissing?: boolean; edits: unknown[] }> };
    }>('/api/projects/p1/lsp/execute-command', {
      path: 'src/demo.ts',
      command: moveAction.command.command,
      arguments: moveAction.command.arguments,
      serverId: moveAction.serverId,
    });
    assert.equal(execMove.status, 200);
    assert(
      execMove.body.edit,
      `Expected WorkspaceEdit captured, got: ${JSON.stringify(execMove.body)}`,
    );
    const createdEntry = execMove.body.edit.changes.find((c) => c.path === 'src/MyGreeter.ts');
    assert.equal(createdEntry?.createIfMissing, true);

    const applyMove = await srv.postJson<{ appliedPaths: string[]; skippedPaths: string[] }>(
      '/api/projects/p1/lsp/apply-workspace-edit',
      { changes: execMove.body.edit.changes },
    );
    assert.equal(applyMove.status, 200);
    assert.deepEqual(applyMove.body.appliedPaths.sort(), ['src/MyGreeter.ts', 'src/demo.ts']);
    assert.equal(existsSync(join(projectRoot, 'src/MyGreeter.ts')), true);
    assert(
      (await readFile(join(projectRoot, 'src/MyGreeter.ts'), 'utf8')).includes(
        'export class MyGreeter implements Greeter',
      ),
    );
    assert(!(await readFile(join(projectRoot, 'src/demo.ts'), 'utf8')).includes('class MyGreeter'));

    // 5. Security: CreateFile escaping projectRoot via workspace/applyEdit must be rejected fail-closed
    const execEscape = await srv.postJson<{
      edit?: { changes: unknown[] };
      result?: { applied?: boolean };
    }>('/api/projects/p1/lsp/execute-command', {
      path: 'src/demo.ts',
      command: '_test.escapeRoot',
      serverId: 'typescript',
    });
    assert.equal(execEscape.status, 200);
    assert.equal(execEscape.body.result?.applied, false);
    assert.equal(execEscape.body.edit, undefined);
    assert.equal(existsSync(join(workRoot, 'escaped.ts')), false);
  } finally {
    await srv.close();
    await manager.disposeAll();
    await rm(workRoot, { recursive: true, force: true });
  }
});

test(
  'HTTP E2E (live managed typescript-language-server): install -> cold-start quickfix -> Move to a new file',
  { skip: process.env.ATELIER_LIVE_TSLS_E2E !== '1' },
  async () => {
    const workRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-live-e2e-'));
    const projectRoot = join(workRoot, 'proj');
    const dataDir = join(workRoot, 'data');
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    await mkdir(dataDir, { recursive: true });

    await writeFile(
      join(projectRoot, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'bundler',
          strict: true,
          noEmit: true,
        },
        include: ['src/**/*.ts'],
      }),
      'utf8',
    );
    const source = [
      'export interface Greeter {',
      '  greet(name: string): string;',
      '}',
      '',
      'export class MyGreeter implements Greeter {',
      '}',
      '',
    ].join('\n');
    await writeFile(join(projectRoot, 'src/demo.ts'), source, 'utf8');

    const fakeStore = {
      directory: dataDir,
      events: new EventEmitter(),
      get(collection: string, id: string) {
        if (collection === 'projects' && id === 'p1') return { id: 'p1', path: projectRoot };
        throw new Error('Not found');
      },
    };
    const runtime = createLspRuntime(fakeStore as Parameters<typeof createLspRuntime>[0], dataDir);
    const handleLsp = createLspRoutes({
      lsp: runtime,
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      isShuttingDown: () => false,
      editorExtensions: runtime.editorExtensions,
    });
    const srv = await startLspHttpServer(handleLsp);

    try {
      const installed = await runtime.editorExtensions.install({
        extensionId: 'lsp.typescript',
        projectId: 'p1',
      });
      assert.equal(installed.installState, 'installed');

      const syncRes = await srv.postJson<{ ok: boolean }>('/api/projects/p1/lsp/sync', {
        path: 'src/demo.ts',
        content: source,
      });
      assert.equal(syncRes.status, 200);

      const actRes = await srv.postJson<{
        actions: Array<{
          title: string;
          command?: { command: string; arguments?: unknown[] };
          serverId?: string;
        }>;
      }>('/api/projects/p1/lsp/code-actions', {
        path: 'src/demo.ts',
        range: { line: 5, column: 14, endLine: 5, endColumn: 23 },
      });
      assert.equal(actRes.status, 200);
      assert(actRes.body.actions.some((a) => a.title.includes("Implement interface 'Greeter'")));

      const moveAction = actRes.body.actions.find((a) => a.title.includes('Move to a new file'));
      assert(moveAction?.command);
      const execMove = await srv.postJson<{ edit?: { changes: unknown[] } }>(
        '/api/projects/p1/lsp/execute-command',
        {
          path: 'src/demo.ts',
          command: moveAction.command.command,
          arguments: moveAction.command.arguments,
          serverId: moveAction.serverId,
        },
      );
      assert.equal(execMove.status, 200);
      assert(execMove.body.edit);

      const applyMove = await srv.postJson<{ appliedPaths: string[] }>(
        '/api/projects/p1/lsp/apply-workspace-edit',
        { changes: execMove.body.edit.changes },
      );
      assert.equal(applyMove.status, 200);
      assert.equal(existsSync(join(projectRoot, 'src/MyGreeter.ts')), true);
    } finally {
      await srv.close();
      await runtime.disposeAll();
      await rm(workRoot, { recursive: true, force: true });
    }
  },
);

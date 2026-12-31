/**
 * @file 验证运行工具目录中的 LSP 只读查询及诊断版本。
 * @implementation 通过真实 TS7 临时项目核对文件刷新、缓存、未保存文档、工作树及工具边界。
 * @updated 2027-01-01T02:34:31+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  createLspManager,
  createTypeScriptServerAdapter,
  type LspManager,
} from '#server/modules/lsp/index.js';
import { buildRunToolCatalog } from '#server/modules/runs/capabilities/catalog/index.js';
import {
  lspDiagnosticsListResponseSchema,
  lspDocumentSymbolSchema,
  lspHoverResultSchema,
} from '#shared/lsp/index.js';
import { createInventoryHost } from '../../scripts/checks/agent-interop/workbench-audit.mjs';

const path = 'file.ts';
const position = { path, line: 2, column: 15 };
const broken =
  '/** ignored [link](command:do.not.execute) */\nexport const broken: number = "oops";\n';
const fixed = broken.replace('"oops"', '42');
const result = lspDiagnosticsListResponseSchema.extend({
  source: z.string(),
  freshness: z.string(),
  contentVersion: z.string().nullable(),
  servers: z.array(
    z.object({
      serverId: z.string(),
      freshness: z.string(),
      documentVersion: z.number().nullable(),
      diagnosticVersion: z.number().nullable(),
      clientVersion: z.number().nullable(),
      dirty: z.boolean(),
    }),
  ),
});

function tools(lsp: LspManager, workingDirectory: string) {
  const signal = new AbortController().signal;
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const { tools } = buildRunToolCatalog({
    ...createInventoryHost(true, 'inventory'),
    lsp,
    workingDirectory,
    signal,
    toolContext,
    toolSignal: () => toolContext.getStore() ?? signal,
    allowed: () => true,
    verifyDispatch: async () => {},
    verifyCurrent: () => {},
  });
  return async (name: string, input: unknown, callSignal = signal) => {
    const tool = tools.get(name);
    assert.ok(tool, name);
    assert.equal(tool.descriptor.access, 'read');
    assert.equal(tool.descriptor.source.ownerId, 'atelier.lsp');
    return tool.handler(tool.parseArguments(input), {
      sessionId: 'inventory',
      runId: 'inventory',
      generation: 1,
      scope: { kind: 'workspace', projectId: 'inventory' },
      actor: { kind: 'main' },
      toolCallId: 'test',
      signal: callSignal,
    });
  };
}
async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-ia11-'));
  await writeFile(join(root, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
  const file = join(root, path);
  await writeFile(file, broken);
  const lsp = createLspManager({
    adapters: [createTypeScriptServerAdapter()],
    resolveProjectRoot: (id) => (id === 'inventory' ? root : null),
  });
  t.after(async () => {
    try {
      await lsp.disposeAll();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  return { root, file, lsp, call: tools(lsp, root) };
}

test('TS7 reports TS2322 and a new verified version after a disk fix, distinct from cached or unavailable', async (t) => {
  const { call, file, root, lsp } = await project(t);
  const cached = result.parse(await call('lsp_diagnostics', {}));
  assert.equal(cached.freshness, 'cached');
  assert.equal(cached.source, 'active-server-cache');
  assert.equal(cached.contentVersion, null);
  assert.equal(cached.total, 0);
  const query = { path, waitMs: 8000 };
  const first = result.parse(await call('lsp_diagnostics', query));
  assert.equal(first.freshness, 'fresh', JSON.stringify(first));
  assert.equal(first.source, 'language-server');
  assert.equal(first.servers[0]?.serverId, 'typescript');
  assert.equal(first.servers[0]?.documentVersion, 1);
  assert.ok(first.diagnostics.some((d) => String(d.code) === '2322'));
  assert.ok(first.contentVersion);
  await writeFile(file, fixed);
  const previous = result.parse(await call('lsp_diagnostics', {}));
  assert.equal(previous.freshness, 'cached');
  assert.ok(previous.diagnostics.some((d) => String(d.code) === '2322'));
  const after = result.parse(await call('lsp_diagnostics', query));
  assert.equal(after.freshness, 'fresh', JSON.stringify(after));
  assert.equal(after.total, 0);
  assert.ok(after.contentVersion);
  assert.notEqual(after.contentVersion, first.contentVersion);
  assert.equal(after.servers[0]?.documentVersion, 2);
  const stale = result.parse(
    await call('lsp_diagnostics', { ...query, expectedContentVersion: first.contentVersion }),
  );
  assert.equal(stale.freshness, 'stale');
  await lsp.syncDocument('inventory', path, broken, 10);
  const unsaved = result.parse(await call('lsp_diagnostics', query));
  assert.equal(unsaved.servers[0]?.clientVersion, 10);
  assert.equal(unsaved.servers[0]?.dirty, true);
  assert.equal(unsaved.freshness, 'stale');
  await writeFile(join(root, 'unknown.xyz'), '');
  assert.equal(
    result.parse(await call('lsp_diagnostics', { path: 'unknown.xyz' })).freshness,
    'unavailable',
  );
});

test('hover and document symbols expose bounded untrusted data and use 1-based positions', async (t) => {
  const { call } = await project(t);
  const hover = z
    .object({ hover: lspHoverResultSchema, untrusted: z.literal(true) })
    .parse(await call('lsp_hover', position));
  assert.match(hover.hover.contents, /broken/);
  assert.match(hover.hover.contents, /do.not.execute/);
  const outline = z
    .object({ symbols: z.array(lspDocumentSymbolSchema) })
    .parse(await call('lsp_document_symbols', { path }));
  assert.ok(outline.symbols.some((s) => s.name === 'broken' && s.line === 2));
  await assert.rejects(call('lsp_hover', { ...position, line: 0 }), z.ZodError);
  await assert.rejects(call('lsp_document_symbols', { path, projectId: 'forged' }), z.ZodError);
});

test('all LSP tools reject other worktrees, traversal and cancellation', async (t) => {
  const { call, root, lsp } = await project(t);
  const wrong = tools(lsp, join(root, 'other'));
  for (const name of [
    'lsp_diagnostics',
    'lsp_hover',
    'lsp_document_symbols',
    'lsp_references',
    'lsp_definition',
  ]) {
    const input =
      name === 'lsp_diagnostics' || name === 'lsp_document_symbols' ? { path } : position;
    await assert.rejects(wrong(name, input), { code: 'LSP_WORKTREE_MISMATCH' });
    await assert.rejects(call(name, { ...input, path: '../outside.ts' }), { code: 'PATH_DENIED' });
    await assert.rejects(call(name, input, AbortSignal.abort()), { name: 'AbortError' });
  }
});

test('push diagnostics distinguish silent timeouts, stale versions and empty verified results', async (t) => {
  const { root } = await project(t);
  const push = createLspManager({
    resolveProjectRoot: () => root,
    adapters: [
      {
        ...createTypeScriptServerAdapter(),
        resolveSpawn: async () => ({
          backend: 'stdio',
          root,
          serverId: 'typescript',
          languageIds: ['typescript'],
          command: process.execPath,
          args: [fileURLToPath(new URL('./fixtures/lsp/push-server.ts', import.meta.url))],
        }),
      },
    ],
  });
  t.after(() => push.disposeAll());
  const call = tools(push, root);
  for (const [name, freshness, version] of [
    ['silent', 'timeout', null],
    ['older', 'stale', 0],
    ['unknown', 'stale', null],
    ['current', 'fresh', 1],
  ] as const) {
    const path = name + '.ts';
    await writeFile(join(root, path), fixed);
    const answer = result.parse(
      await call('lsp_diagnostics', { path, waitMs: name === 'silent' ? 100 : 2000 }),
    );
    assert.equal(answer.total, 0);
    assert.equal(answer.freshness, freshness, JSON.stringify(answer));
    assert.equal(answer.servers[0]?.diagnosticVersion, version);
  }
});

test('cancellation after dispatch discards late hover, large Markdown is bounded and inert', async (t) => {
  const { root, lsp } = await project(t);
  const long = tools(
    { ...lsp, getHover: async () => ({ contents: '[open](command:ignore)' + 'a'.repeat(10000) }) },
    root,
  );
  const response = z
    .object({ hover: lspHoverResultSchema, untrusted: z.literal(true), truncated: z.literal(true) })
    .parse(await long('lsp_hover', position));
  assert.equal(response.hover.contents.length, 8000);
  assert.ok(response.hover.contents.startsWith('[open](command:ignore)'));
  const controller = new AbortController();
  const late = tools(
    {
      ...lsp,
      getHover: async (_project, _path, _line, _column, signal) => {
        assert.ok(signal);
        controller.abort();
        assert.ok(signal.aborted);
        return { contents: 'late' };
      },
    },
    root,
  );
  await assert.rejects(late('lsp_hover', position, controller.signal), { name: 'AbortError' });
});

test('rebinding a project does not expose the previous worktree cache', async (t) => {
  const { root } = await project(t);
  let activeRoot = root;
  const lsp = createLspManager({
    resolveProjectRoot: () => activeRoot,
    adapters: [createTypeScriptServerAdapter()],
  });
  t.after(() => lsp.disposeAll());
  const cached = result.parse(await tools(lsp, root)('lsp_diagnostics', { path, waitMs: 8000 }));
  assert.ok(cached.total > 0);
  activeRoot = join(root, 'other');
  await assert.rejects(tools(lsp, activeRoot)('lsp_diagnostics', {}), {
    code: 'LSP_WORKTREE_MISMATCH',
  });
});

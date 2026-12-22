/**
 * @file 验证多 LSP 聚合路由、按 serverId 分桶合并诊断、双水位补全超时熔断、补全解析与签名提示。
 * @implementation 使用双 mock LspBackendClient 覆盖同文件多适配器并行调度、分桶互不清空、慢路 350ms 软超时取消与停用清理，零外部进程依赖。
 * @updated 2026-12-21T10:58:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type {
  LspCompletionItem,
  LspCompletionList,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspHoverResult,
  LspSignatureHelp,
} from '#shared/lsp/index.js';
import {
  createLspManager,
  type LspBackendClient,
  type LspServerAdapter,
} from '#server/modules/lsp/index.js';

interface MockClientHooks {
  readonly serverId: string;
  readonly completionDelayMs?: number;
  readonly completionItems?: readonly LspCompletionItem[];
  readonly resolvedAdditionalImport?: string;
  readonly hoverContents?: string;
  readonly signatureHelp?: LspSignatureHelp | null;
}

function createMockClient(
  hooks: MockClientHooks,
  projectId: string,
  projectRoot: string,
  onDiagnostics: (event: LspDiagnosticsEvent) => void,
): {
  readonly client: LspBackendClient;
  readonly syncedPaths: string[];
  abortedCompletion: boolean;
  disposed: boolean;
  pushDiagnostics: (relPath: string, items: readonly LspDiagnostic[]) => void;
} {
  const syncedPaths: string[] = [];
  const diagMap = new Map<string, readonly LspDiagnostic[]>();
  const state = { abortedCompletion: false, disposed: false };

  const pushDiagnostics = (relPath: string, items: readonly LspDiagnostic[]) => {
    diagMap.set(relPath, items);
    onDiagnostics({
      projectId,
      path: relPath,
      errorCount: items.filter((d) => d.severity === 'error').length,
      warningCount: items.filter((d) => d.severity === 'warning').length,
      diagnostics: [...items],
    });
  };

  const client: LspBackendClient = {
    serverId: hooks.serverId,
    backend: 'stdio',
    languageIds: ['typescriptreact'],
    root: projectRoot,
    projectRoot,
    state: 'ready',
    async syncDocument(relativePath) {
      syncedPaths.push(relativePath);
    },
    async notifySaved() {
      return;
    },
    async closeDocument() {
      return;
    },
    async ensureFileOpened() {
      return;
    },
    async waitForDiagnostics(relativePath) {
      return diagMap.get(relativePath) ?? [];
    },
    getDiagnostics(relativePath) {
      if (relativePath) return diagMap.get(relativePath) ?? [];
      return [...diagMap.values()].flat();
    },
    async getDefinition() {
      return [];
    },
    async getReferences() {
      return [];
    },
    async getHover(): Promise<LspHoverResult | null> {
      return hooks.hoverContents ? { contents: hooks.hoverContents } : null;
    },
    async getCompletion(_relPath, _line, _col, opts): Promise<LspCompletionList> {
      const delay = hooks.completionDelayMs ?? 0;
      if (delay > 0) {
        await new Promise<void>((resolveWait, rejectWait) => {
          const timer = setTimeout(resolveWait, delay);
          opts?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              state.abortedCompletion = true;
              rejectWait(new Error('aborted'));
            },
            { once: true },
          );
        });
      }
      return {
        isIncomplete: false,
        items: (hooks.completionItems ?? []).map((item) => ({
          ...item,
          serverId: hooks.serverId,
        })),
      };
    },
    async resolveCompletionItem(item) {
      if (!hooks.resolvedAdditionalImport) return item;
      return {
        ...item,
        documentation: `Resolved by ${hooks.serverId}`,
        additionalTextEdits: [
          {
            range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
            newText: hooks.resolvedAdditionalImport,
          },
        ],
      };
    },
    async getSignatureHelp() {
      return hooks.signatureHelp ?? null;
    },
    getStatus() {
      return {
        serverId: hooks.serverId,
        backend: 'stdio',
        languageIds: ['typescriptreact'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
      };
    },
    async dispose() {
      state.disposed = true;
    },
  };

  return {
    client,
    syncedPaths,
    get abortedCompletion() {
      return state.abortedCompletion;
    },
    set abortedCompletion(v: boolean) {
      state.abortedCompletion = v;
    },
    get disposed() {
      return state.disposed;
    },
    set disposed(v: boolean) {
      state.disposed = v;
    },
    pushDiagnostics,
  };
}

function makeAdapter(id: string, priority: number): LspServerAdapter {
  return {
    id,
    priority,
    languageIds: ['typescriptreact'],
    extensions: ['.tsx'],
    async resolveRoot(_abs, projectRoot) {
      return projectRoot;
    },
    async resolveSpawn(root) {
      return {
        serverId: id,
        backend: 'stdio',
        languageIds: ['typescriptreact'],
        root,
        command: 'mock',
      };
    },
  };
}

test('multi-LSP diagnostics bucketing isolates servers and preserves surviving buckets on clear/disable', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-agg-'));
  try {
    await writeFile(join(projectRoot, 'App.tsx'), 'export const App = () => <div />;\n', 'utf8');
    const emitted: LspDiagnosticsEvent[] = [];
    const created = new Map<string, ReturnType<typeof createMockClient>>();
    let enabledB = true;

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      emitDiagnostics: (ev) => emitted.push(ev),
      isServerEnabled: (_pid, sid) => (sid === 'style-lsp' ? enabledB : true),
      adapters: [makeAdapter('ts-lsp', 10), makeAdapter('style-lsp', 50)],
      createStdioClient: async ({ spec, projectId, onDiagnostics }) => {
        const mock = createMockClient(
          { serverId: spec.serverId },
          projectId,
          projectRoot,
          onDiagnostics,
        );
        created.set(spec.serverId, mock);
        return mock.client;
      },
    });

    await manager.syncDocument('p1', 'App.tsx', 'export const App = () => <div />;\n', 1);
    const tsMock = created.get('ts-lsp');
    const styleMock = created.get('style-lsp');
    assert.ok(tsMock && styleMock, 'both matching adapters should spawn and receive sync');
    assert.deepEqual(tsMock.syncedPaths, ['App.tsx']);
    assert.deepEqual(styleMock.syncedPaths, ['App.tsx']);

    tsMock.pushDiagnostics('App.tsx', [
      {
        path: 'App.tsx',
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 5,
        severity: 'error',
        message: 'TS type mismatch',
      },
    ]);
    styleMock.pushDiagnostics('App.tsx', [
      {
        path: 'App.tsx',
        line: 1,
        column: 25,
        endLine: 1,
        endColumn: 30,
        severity: 'warning',
        message: 'Unknown utility class',
      },
    ]);

    const latestAfterBoth = emitted.at(-1);
    assert.ok(latestAfterBoth);
    assert.equal(latestAfterBoth.diagnostics.length, 2);
    assert.equal(latestAfterBoth.errorCount, 1);
    assert.equal(latestAfterBoth.warningCount, 1);

    // Clearing ts-lsp diagnostics must NOT wipe style-lsp diagnostics
    tsMock.pushDiagnostics('App.tsx', []);
    const afterTsCleared = emitted.at(-1);
    assert.ok(afterTsCleared);
    assert.equal(afterTsCleared.diagnostics.length, 1);
    assert.equal(afterTsCleared.diagnostics[0]?.serverId, 'style-lsp');

    // Disabling style-lsp immediately disposes it and clears its bucket
    enabledB = false;
    await manager.syncServerEnabled('p1', 'style-lsp', false);
    assert.equal(styleMock.disposed, true);
    const afterStyleDisabled = emitted.at(-1);
    assert.ok(afterStyleDisabled);
    assert.equal(afterStyleDisabled.diagnostics.length, 0);

    await manager.disposeAll();
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('multi-LSP completion soft-timeout aborts slow server, resolves additionalTextEdits, and merges hover', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-comp-'));
  try {
    await writeFile(join(projectRoot, 'App.tsx'), 'export const App = () => <Button />;\n', 'utf8');
    const created = new Map<string, ReturnType<typeof createMockClient>>();

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [makeAdapter('fast-ts', 10), makeAdapter('slow-css', 50)],
      completionSoftTimeoutMs: 60,
      completionHardTimeoutMs: 1_500,
      createStdioClient: async ({ spec, projectId, onDiagnostics }) => {
        const hooks: MockClientHooks =
          spec.serverId === 'fast-ts'
            ? {
                serverId: 'fast-ts',
                completionDelayMs: 5,
                completionItems: [{ label: 'Button', kind: 7, insertText: 'Button' }],
                resolvedAdditionalImport: "import { Button } from './Button';\n",
                hoverContents: 'const Button: FC<ButtonProps>',
                signatureHelp: {
                  activeSignature: 0,
                  activeParameter: 0,
                  signatures: [
                    {
                      label: 'render(node: ReactNode): void',
                      parameters: [{ label: 'node: ReactNode' }],
                    },
                  ],
                },
              }
            : {
                serverId: 'slow-css',
                completionDelayMs: 2_000,
                completionItems: [{ label: 'flex', kind: 12 }],
                hoverContents: '.flex { display: flex; }',
              };
        const mock = createMockClient(hooks, projectId, projectRoot, onDiagnostics);
        created.set(spec.serverId, mock);
        return mock.client;
      },
    });

    const start = Date.now();
    const completion = await manager.getCompletion('p1', 'App.tsx', 1, 28, { triggerKind: 1 });
    const elapsed = Date.now() - start;

    assert.ok(elapsed < 600, `soft timeout should resolve quickly, took ${elapsed}ms`);
    assert.equal(completion.isIncomplete, true);
    assert.equal(completion.items.length, 1);
    assert.equal(completion.items[0]?.label, 'Button');
    assert.equal(created.get('slow-css')?.abortedCompletion, true);

    const resolved = await manager.resolveCompletionItem(
      'p1',
      'App.tsx',
      completion.items[0] as LspCompletionItem,
    );
    assert.equal(
      resolved.additionalTextEdits?.[0]?.newText,
      "import { Button } from './Button';\n",
    );

    const sig = await manager.getSignatureHelp('p1', 'App.tsx', 1, 20, { triggerCharacter: '(' });
    assert.equal(sig?.signatures[0]?.label, 'render(node: ReactNode): void');

    const hover = await manager.getHover('p1', 'App.tsx', 1, 28);
    assert.ok(hover?.contents.includes('const Button: FC<ButtonProps>'));
    assert.ok(hover?.contents.includes('---'));
    assert.ok(hover?.contents.includes('.flex { display: flex; }'));

    await manager.disposeAll();
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('LspManager reports starting state in getStatus and emits onServerStateChange transitions', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-state-'));
  try {
    await writeFile(join(projectRoot, 'App.tsx'), 'export const App = () => <div />;\n', 'utf8');
    const transitions: Array<{ projectId: string; serverId: string; state: string }> = [];
    let releaseSpawn!: () => void;
    let triggerBroken!: (reason: string) => void;
    const spawnGate = new Promise<void>((resolve) => {
      releaseSpawn = resolve;
    });

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      onServerStateChange: (ev) => transitions.push(ev),
      adapters: [
        makeAdapter('tailwindcss', 50),
        {
          id: 'uninstalled-lsp',
          priority: 60,
          languageIds: ['typescriptreact'],
          extensions: ['.tsx'],
          async resolveRoot(_abs, root) {
            return root;
          },
          async resolveSpawn() {
            return null;
          },
        },
      ],
      createStdioClient: async ({ spec, projectId, onDiagnostics, onBroken }) => {
        triggerBroken = onBroken;
        await spawnGate;
        return createMockClient({ serverId: spec.serverId }, projectId, projectRoot, onDiagnostics)
          .client;
      },
    });

    const syncPromise = manager.syncDocument(
      'p1',
      'App.tsx',
      'export const App = () => <div />;\n',
      1,
    );
    await new Promise((r) => setTimeout(r, 20));

    const duringSpawn = manager.getStatus('p1');
    assert.equal(duringSpawn.servers.length, 1);
    assert.equal(duringSpawn.servers[0]?.serverId, 'tailwindcss');
    assert.equal(duringSpawn.servers[0]?.state, 'starting');

    releaseSpawn();
    await syncPromise;

    const afterReady = manager.getStatus('p1');
    assert.equal(afterReady.servers.length, 1);
    assert.equal(afterReady.servers[0]?.state, 'ready');

    triggerBroken('process exited');
    const afterBroken = manager.getStatus('p1');
    assert.equal(afterBroken.servers.length, 1);
    assert.equal(afterBroken.servers[0]?.state, 'broken');

    assert.deepEqual(
      transitions.map((t) => `${t.serverId}:${t.state}`),
      ['tailwindcss:starting', 'tailwindcss:ready', 'tailwindcss:broken'],
    );
    await manager.disposeAll();
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('LspManager.getCompletion respects excludeServerIds without invoking excluded servers', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-lsp-excl-'));
  try {
    await writeFile(
      join(projectRoot, 'App.tsx'),
      'export const App = () => <div className="p-" />;\n',
      'utf8',
    );
    const completionCalls: string[] = [];

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [makeAdapter('typescript', 10), makeAdapter('tailwindcss', 50)],
      createStdioClient: async ({ spec, projectId, onDiagnostics }) => {
        const mock = createMockClient(
          {
            serverId: spec.serverId,
            completionItems: [{ label: `from-${spec.serverId}` }],
          },
          projectId,
          projectRoot,
          onDiagnostics,
        );
        const origGetCompletion = mock.client.getCompletion;
        mock.client.getCompletion = async (...args) => {
          completionCalls.push(spec.serverId);
          return origGetCompletion
            ? origGetCompletion(...args)
            : { isIncomplete: false, items: [] };
        };
        return mock.client;
      },
    });

    const excludedRes = await manager.getCompletion('p1', 'App.tsx', 1, 44, {
      excludeServerIds: ['tailwindcss'],
    });
    assert.deepEqual(
      excludedRes.items.map((i) => i.label),
      ['from-typescript'],
    );
    assert.deepEqual(completionCalls, ['typescript']);

    const singleRes = await manager.getCompletion('p1', 'App.tsx', 1, 44, {
      serverId: 'tailwindcss',
    });
    assert.deepEqual(
      singleRes.items.map((i) => i.label),
      ['from-tailwindcss'],
    );
    await manager.disposeAll();
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

/**
 * @file 验证 ast-grep 内置 LSP 钩子、多源诊断分桶、dry-run 虚拟路径过滤、客户端分桶合并与 AST 规则目录接口。
 * @implementation 覆盖 BUILTIN_LSP_EXTENSIONS 注册、astGrepLspHook 动态 -c 注入与 fail-open、LspManager 全项目分桶查询与 dryrun 过滤、mergeFileDiagnostics/buildMergedProjectDiagnostics 与 GET /api/projects/:id/ast-rules。
 * @updated 2026-12-28T03:20:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { astRulesCatalogResponseSchema } from '#shared/ast-rules/types.js';
import { BUILTIN_LSP_EXTENSIONS, lspHookIds } from '#shared/editor-extensions/index.js';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic, LspDiagnosticsEvent } from '#shared/lsp/index.js';
import { createAstRulesRoutes } from '#server/http/ast-rules/routes.js';
import { getLspAdapterHook } from '#server/modules/lsp/hooks/index.js';
import { createAstGrepLspHook } from '#server/modules/lsp/hooks/ast-grep.js';
import {
  createLspManager,
  type LspBackendClient,
  type LspServerAdapter,
} from '#server/modules/lsp/index.js';
import {
  buildMergedProjectDiagnostics,
  mergeFileDiagnostics,
} from '../../examples/plugins/code-explorer-ide/src/client/diagnostics-tree-counts.js';

function createMockClient(
  serverId: string,
  projectId: string,
  projectRoot: string,
  onDiagnostics: (event: LspDiagnosticsEvent) => void,
): {
  readonly client: LspBackendClient;
  pushDiagnostics: (relPath: string, items: readonly LspDiagnostic[]) => void;
} {
  const diagMap = new Map<string, readonly LspDiagnostic[]>();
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
    serverId,
    backend: 'stdio',
    languageIds: ['typescript'],
    root: projectRoot,
    projectRoot,
    state: 'ready',
    async syncDocument() {},
    async notifySaved() {},
    async closeDocument() {},
    async ensureFileOpened() {},
    async waitForDiagnostics(relativePath) {
      return diagMap.get(relativePath) ?? [];
    },
    getDiagnostics(relativePath) {
      if (relativePath) return diagMap.get(relativePath) ?? [];
      // Intentionally return duplicated entries to verify manager uses diagnosticBuckets instead of raw concat.
      const flat = [...diagMap.values()].flat();
      return [...flat, ...flat];
    },
    async getDefinition() {
      return [];
    },
    async getReferences() {
      return [];
    },
    async getHover() {
      return null;
    },
    async getCompletion() {
      return { isIncomplete: false, items: [] };
    },
    async resolveCompletionItem(item) {
      return item;
    },
    async getSignatureHelp() {
      return null;
    },
    async getDocumentSymbols() {
      return [];
    },
    async getTypeDefinition() {
      return [];
    },
    async getImplementation() {
      return [];
    },
    async getDocumentHighlights() {
      return [];
    },
    async getCodeActions() {
      return [];
    },
    async executeCommand() {
      return {};
    },
    async prepareRename() {
      return null;
    },
    async formatDocument() {
      return null;
    },
    async getDocumentColors() {
      return [];
    },
    getStatus() {
      return {
        serverId,
        backend: 'stdio',
        languageIds: ['typescript'],
        root: '.',
        state: 'ready',
        errorCount: 0,
        warningCount: 0,
      };
    },
    async dispose() {},
  };
  return { client, pushDiagnostics };
}

function createFakeAdapter(serverId: string): LspServerAdapter {
  return {
    id: serverId,
    languageIds: ['typescript'],
    extensions: ['.ts'],
    async resolveRoot(_abs, projectRoot) {
      return projectRoot;
    },
    async resolveSpawn(root) {
      return {
        serverId,
        backend: 'stdio',
        languageIds: ['typescript'],
        root,
        command: serverId,
        args: ['lsp'],
      };
    },
  };
}

function createMockResponse(): {
  readonly res: ServerResponse;
  statusCode: number;
  bodyText: string;
} {
  const state = { statusCode: 200, bodyText: '' };
  const res = {
    writeHead(status: number) {
      state.statusCode = status;
      return res;
    },
    end(chunk?: string | Buffer) {
      state.bodyText = typeof chunk === 'string' ? chunk : chunk ? chunk.toString('utf8') : '';
      return res;
    },
  } as unknown as ServerResponse;
  return {
    res,
    get statusCode() {
      return state.statusCode;
    },
    get bodyText() {
      return state.bodyText;
    },
  };
}

test('BUILTIN_LSP_EXTENSIONS registers managed lsp.ast-grep with ast-grep hook', () => {
  assert.ok(lspHookIds.includes('ast-grep'));
  const ext = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.ast-grep');
  assert.ok(ext?.launchSpec, 'lsp.ast-grep and launchSpec must exist in BUILTIN_LSP_EXTENSIONS');
  assert.equal(ext.lspServerId, 'ast-grep');
  assert.equal(ext.defaultEnabled, true);
  assert.equal(ext.installable, false);
  assert.equal(ext.launchSpec.hookId, 'ast-grep');
  assert.equal(ext.launchSpec.requireRootMarker, false);
  assert.ok(ext.launchSpec.rootMarkers.includes('sgconfig.yml'));
  assert.ok(ext.launchSpec.rootMarkers.includes('sgconfig.yaml'));
  assert.ok(ext.launchSpec.rootMarkers.includes('.atelier/ast-rules/sgconfig.yml'));

  const hook = getLspAdapterHook('ast-grep');
  assert.ok(hook, 'ast-grep hook must be registered in HOOKS_BY_ID');
  assert.equal(hook.replacesDefaultProbe, true);
});

test('astGrepLspHook injects -c for .atelier/ast-rules/sgconfig.yml and omits -c for root sgconfig.yml', async () => {
  const dirAtelier = await mkdtemp(join(tmpdir(), 'ast-grep-hook-atelier-'));
  const dirRoot = await mkdtemp(join(tmpdir(), 'ast-grep-hook-root-'));
  try {
    await mkdir(join(dirAtelier, '.atelier', 'ast-rules'), { recursive: true });
    await writeFile(
      join(dirAtelier, '.atelier', 'ast-rules', 'sgconfig.yml'),
      'ruleDirs: [rules]\n',
    );
    await writeFile(join(dirRoot, 'sgconfig.yml'), 'ruleDirs: [rules]\n');

    const manifest = BUILTIN_LSP_EXTENSIONS.find((item) => item.id === 'lsp.ast-grep');
    assert.ok(manifest?.launchSpec);

    const hook = createAstGrepLspHook({
      resolveBinary: () => '/mock/bin/ast-grep',
    });

    const specAtelier = await hook.prepareSpawn!({
      manifest,
      launchSpec: manifest.launchSpec,
      root: dirAtelier,
      projectRoot: dirAtelier,
      candidateSpec: null,
      runtime: {},
    });
    assert.ok(specAtelier);
    assert.equal(specAtelier.command, '/mock/bin/ast-grep');
    assert.deepEqual(specAtelier.args, ['lsp', '-c', '.atelier/ast-rules/sgconfig.yml']);

    const specRoot = await hook.prepareSpawn!({
      manifest,
      launchSpec: manifest.launchSpec,
      root: dirRoot,
      projectRoot: dirRoot,
      candidateSpec: null,
      runtime: {},
    });
    assert.ok(specRoot);
    assert.equal(specRoot.command, '/mock/bin/ast-grep');
    assert.deepEqual(specRoot.args, ['lsp']);

    const dirEmpty = await mkdtemp(join(tmpdir(), 'ast-grep-hook-empty-'));
    try {
      const specBuiltin = await hook.prepareSpawn!({
        manifest,
        launchSpec: manifest.launchSpec,
        root: dirEmpty,
        projectRoot: dirEmpty,
        candidateSpec: null,
        runtime: {},
      });
      assert.ok(
        specBuiltin,
        'astGrepLspHook should fall back to builtin sgconfig.yml when no project config exists',
      );
      assert.equal(specBuiltin.command, '/mock/bin/ast-grep');
      assert.ok(specBuiltin.args);
      assert.equal(specBuiltin.args[0], 'lsp');
      assert.equal(specBuiltin.args[1], '-c');
      assert.ok(specBuiltin.args[2]?.endsWith('server/assets/ast-rules/sgconfig.yml'));

      const noBuiltinHook = createAstGrepLspHook({
        resolveBinary: () => '/mock/bin/ast-grep',
        resolveBuiltinConfigPath: () => join(dirEmpty, 'missing-sgconfig.yml'),
      });
      const specMissing = await noBuiltinHook.prepareSpawn!({
        manifest,
        launchSpec: manifest.launchSpec,
        root: dirEmpty,
        projectRoot: dirEmpty,
        candidateSpec: null,
        runtime: {},
      });
      assert.equal(specMissing, null);
    } finally {
      await rm(dirEmpty, { recursive: true, force: true });
    }

    const missingBinaryHook = createAstGrepLspHook({
      resolveBinary: () => {
        throw new AppError('AST_RULES_BINARY_UNAVAILABLE', 'missing binary', 503);
      },
    });
    const specMissing = await missingBinaryHook.prepareSpawn!({
      manifest,
      launchSpec: manifest.launchSpec,
      root: dirAtelier,
      projectRoot: dirAtelier,
      candidateSpec: null,
      runtime: {},
    });
    assert.equal(specMissing, null);

    // Symlinked project sgconfig.yml must be ignored (never spawned as ['lsp']), falling back to trusted builtin config.
    const dirSymlink = await mkdtemp(join(tmpdir(), 'ast-grep-hook-symlink-'));
    try {
      await symlink(join(dirRoot, 'sgconfig.yml'), join(dirSymlink, 'sgconfig.yml'));
      const specSymlink = await hook.prepareSpawn!({
        manifest,
        launchSpec: manifest.launchSpec,
        root: dirSymlink,
        projectRoot: dirSymlink,
        candidateSpec: null,
        runtime: {},
      });
      assert.ok(specSymlink?.args);
      assert.equal(specSymlink.args[0], 'lsp');
      assert.equal(specSymlink.args[1], '-c');
      assert.ok(specSymlink.args[2]?.endsWith('server/assets/ast-rules/sgconfig.yml'));
    } finally {
      await rm(dirSymlink, { recursive: true, force: true });
    }
  } finally {
    await rm(dirAtelier, { recursive: true, force: true });
    await rm(dirRoot, { recursive: true, force: true });
  }
});

test('LspManager uses diagnosticBuckets for project-wide queries and ignores dry-run virtual paths', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'lsp-ast-bucket-'));
  try {
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    await writeFile(join(projectRoot, 'src', 'app.ts'), 'export const x = 1;\n');

    const emitted: LspDiagnosticsEvent[] = [];
    const controllers = new Map<string, ReturnType<typeof createMockClient>>();

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [createFakeAdapter('typescript'), createFakeAdapter('ast-grep')],
      emitDiagnostics: (ev) => emitted.push(ev),
      createStdioClient: async ({ spec, projectId, onDiagnostics }) => {
        const ctrl = createMockClient(spec.serverId, projectId, projectRoot, onDiagnostics);
        controllers.set(spec.serverId, ctrl);
        return ctrl.client;
      },
    });

    await manager.syncDocument('p1', 'src/app.ts', 'export const x = 1;\n', 1);
    const tsCtrl = controllers.get('typescript');
    const astCtrl = controllers.get('ast-grep');
    assert.ok(tsCtrl && astCtrl);

    const tsDiag: LspDiagnostic = {
      path: 'src/app.ts',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 6,
      severity: 'error',
      code: 'TS2322',
      source: 'typescript',
      message: 'Type mismatch',
    };
    const astDiag: LspDiagnostic = {
      path: 'src/app.ts',
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 6,
      severity: 'warning',
      code: 'no-native-select',
      source: 'ast-grep',
      message: 'Use DesignSystemSelect',
    };

    tsCtrl.pushDiagnostics('src/app.ts', [tsDiag]);
    astCtrl.pushDiagnostics('src/app.ts', [astDiag]);

    // Virtual dry-run path must be ignored completely.
    const emittedCountBeforeDryRun = emitted.length;
    astCtrl.pushDiagnostics('src/.__atelier_ast_dryrun_12345.ts', [
      {
        ...astDiag,
        path: 'src/.__atelier_ast_dryrun_12345.ts',
      },
    ]);
    assert.equal(emitted.length, emittedCountBeforeDryRun);
    await writeFile(
      join(projectRoot, 'src', '.__atelier_ast_dryrun_12345.ts'),
      'export const y = 2;\n',
    );
    const directDryRun = await manager.getDiagnostics('p1', {
      path: 'src/.__atelier_ast_dryrun_12345.ts',
    });
    assert.equal(directDryRun.total, 0);

    const projectAll = await manager.getDiagnostics('p1');
    assert.equal(projectAll.total, 2);
    assert.deepEqual(projectAll.diagnostics.map((d) => d.source).sort(), [
      'ast-grep',
      'typescript',
    ]);

    // Clearing ast-grep bucket on src/app.ts must preserve typescript bucket.
    astCtrl.pushDiagnostics('src/app.ts', []);
    const afterClear = await manager.getDiagnostics('p1');
    assert.equal(afterClear.total, 1);
    assert.equal(afterClear.diagnostics[0]?.source, 'typescript');

    await manager.disposeAll();
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('client mergeFileDiagnostics supports source bucketing and dedupe distinguishes source/code', () => {
  const tsDiag: LspDiagnostic = {
    path: 'src/a.ts',
    line: 4,
    column: 2,
    endLine: 4,
    endColumn: 10,
    severity: 'warning',
    code: 'TS6133',
    source: 'typescript',
    serverId: 'typescript',
    message: 'Unused symbol',
  };
  const astDiag1: LspDiagnostic = {
    path: 'src/a.ts',
    line: 4,
    column: 2,
    endLine: 4,
    endColumn: 10,
    severity: 'warning',
    code: 'no-raw-fetch',
    source: 'ast-grep',
    serverId: 'ast-grep',
    message: 'Unused symbol',
  };
  const otherFileDiag: LspDiagnostic = {
    path: 'src/b.ts',
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 5,
    severity: 'error',
    source: 'typescript',
    message: 'Other error',
  };

  // Source-scoped update replaces only ast-grep on src/a.ts.
  const nextAst: LspDiagnostic = { ...astDiag1, code: 'no-native-select', message: 'Use custom' };
  const merged = mergeFileDiagnostics(
    [tsDiag, astDiag1, otherFileDiag],
    'src/a.ts',
    [nextAst],
    'ast-grep',
  );
  assert.equal(merged.length, 3);
  assert.ok(merged.some((d) => d.source === 'typescript' && d.path === 'src/a.ts'));
  assert.ok(merged.some((d) => d.code === 'no-native-select' && d.path === 'src/a.ts'));
  assert.ok(!merged.some((d) => d.code === 'no-raw-fetch'));

  // Clearing ast-grep source leaves typescript intact.
  const clearedAst = mergeFileDiagnostics(merged, 'src/a.ts', [], 'ast-grep');
  assert.equal(clearedAst.length, 2);
  assert.ok(clearedAst.some((d) => d.source === 'typescript' && d.path === 'src/a.ts'));

  // Dedupe keeps diagnostics with identical position/severity/message when source or code differs.
  const editorMap = new Map<string, readonly LspDiagnostic[]>([['src/a.ts', [astDiag1]]]);
  const combined = buildMergedProjectDiagnostics([tsDiag], editorMap);
  assert.equal(combined.length, 2);
});

test('GET /api/projects/:id/ast-rules returns validated catalog or 404/503', async () => {
  const projectWithRules = await mkdtemp(join(tmpdir(), 'ast-rules-http-'));
  const projectEmpty = await mkdtemp(join(tmpdir(), 'ast-rules-empty-'));
  try {
    await mkdir(join(projectWithRules, '.atelier', 'ast-rules', 'rules'), { recursive: true });
    await writeFile(
      join(projectWithRules, '.atelier', 'ast-rules', 'sgconfig.yml'),
      'ruleDirs:\n  - rules\n',
    );
    await writeFile(
      join(projectWithRules, '.atelier', 'ast-rules', 'rules', 'sample.yml'),
      [
        'id: sample-rule',
        'language: typescript',
        'severity: warning',
        'message: Avoid foo()',
        'rule:',
        '  pattern: foo()',
        'fix: bar()',
        'metadata:',
        '  fixStrategy: deterministic',
        '  category: correctness',
        '',
      ].join('\n'),
    );

    let shuttingDown = false;
    const handler = createAstRulesRoutes({
      resolveProjectRoot: (id) => {
        if (id === 'p-rules') return projectWithRules;
        if (id === 'p-empty') return projectEmpty;
        return null;
      },
      isShuttingDown: () => shuttingDown,
    });

    const invoke = async (projectId: string) => {
      const mock = createMockResponse();
      const handled = await handler({
        req: {} as IncomingMessage,
        res: mock.res,
        url: new URL(`http://localhost/api/projects/${projectId}/ast-rules`),
        parts: ['api', 'projects', projectId, 'ast-rules'],
        method: 'GET',
      });
      return { handled, statusCode: mock.statusCode, bodyText: mock.bodyText };
    };

    const resRules = await invoke('p-rules');
    assert.equal(resRules.handled, true);
    assert.equal(resRules.statusCode, 200);
    const parsedRules = astRulesCatalogResponseSchema.parse(JSON.parse(resRules.bodyText));
    assert.equal(parsedRules.projectId, 'p-rules');
    assert.equal(parsedRules.configSource, 'atelier-dir');
    assert.equal(parsedRules.rules.length, 1);
    assert.equal(parsedRules.rules[0]?.id, 'sample-rule');
    assert.equal(parsedRules.rules[0]?.fixStrategy, 'deterministic');

    const resEmpty = await invoke('p-empty');
    assert.equal(resEmpty.handled, true);
    assert.equal(resEmpty.statusCode, 200);
    const parsedEmpty = astRulesCatalogResponseSchema.parse(JSON.parse(resEmpty.bodyText));
    assert.equal(parsedEmpty.configSource, 'builtin');
    assert.ok(parsedEmpty.rules.length >= 1);

    await assert.rejects(
      () => invoke('p-missing'),
      (err: unknown) => {
        return err instanceof AppError && err.status === 404;
      },
    );

    shuttingDown = true;
    await assert.rejects(
      () => invoke('p-rules'),
      (err: unknown) => {
        return err instanceof AppError && err.status === 503;
      },
    );
  } finally {
    await rm(projectWithRules, { recursive: true, force: true });
    await rm(projectEmpty, { recursive: true, force: true });
  }
});

test('GET /api/projects/:id/ast-rules rejects path-escaping ruleDirs with 400 and malformed YAML with 422', async () => {
  const projectTraversal = await mkdtemp(join(tmpdir(), 'ast-rules-traversal-'));
  const projectMalformed = await mkdtemp(join(tmpdir(), 'ast-rules-malformed-'));
  const outsideDir = await mkdtemp(join(tmpdir(), 'ast-rules-outside-'));
  try {
    await writeFile(join(projectTraversal, 'sgconfig.yml'), `ruleDirs:\n  - ${outsideDir}\n`);
    await writeFile(join(projectMalformed, 'sgconfig.yml'), 'ruleDirs:\n  - [unclosed\n');

    const handler = createAstRulesRoutes({
      resolveProjectRoot: (id) => {
        if (id === 'p-traversal') return projectTraversal;
        if (id === 'p-malformed') return projectMalformed;
        return null;
      },
      isShuttingDown: () => false,
    });

    const invoke = async (projectId: string) => {
      const mock = createMockResponse();
      await handler({
        req: {} as IncomingMessage,
        res: mock.res,
        url: new URL(`http://localhost/api/projects/${projectId}/ast-rules`),
        parts: ['api', 'projects', projectId, 'ast-rules'],
        method: 'GET',
      });
    };

    await assert.rejects(
      () => invoke('p-traversal'),
      (err: unknown) => {
        return (
          err instanceof AppError && err.status === 400 && err.code === 'AST_RULES_CONFIG_INVALID'
        );
      },
    );

    await assert.rejects(
      () => invoke('p-malformed'),
      (err: unknown) => {
        return (
          err instanceof AppError && err.status === 422 && err.code === 'AST_RULES_CONFIG_INVALID'
        );
      },
    );
  } finally {
    await rm(projectTraversal, { recursive: true, force: true });
    await rm(projectMalformed, { recursive: true, force: true });
    await rm(outsideDir, { recursive: true, force: true });
  }
});

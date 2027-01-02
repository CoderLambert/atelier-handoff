/**
 * @file 验证 M5 T5.2 无环单源语言描述符表、无后缀 filenames 路由、hostExtensions 条件激活与 LspLaunchSpec 契约。
 * @implementation 覆盖 shared/lsp/language-descriptors 单源派生、Dockerfile/Makefile/CMakeLists.txt 无后缀解析、LspManager.findAdaptersForPath 双匹配与伴生扩展 hostExtensions 门控、Catalog 拆分完整性及 import-boundaries 纯声明豁免。
 * @updated 2026-12-28T10:55:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  editorExtensionManifestSchema,
  lspLaunchSpecSchema,
} from '#shared/editor-extensions/index.js';
import * as sharedLsp from '#shared/lsp/index.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import type { LspBackendClient, LspServerAdapter } from '#server/modules/lsp/types.js';
import { DECLARATIVE_LINE_LIMIT_EXEMPTIONS } from '../../scripts/checks/import-boundaries.mjs';

function createStubClient(serverId: string, root: string, projectRoot: string): LspBackendClient {
  return {
    serverId,
    backend: 'stdio',
    languageIds: [serverId],
    root,
    projectRoot,
    state: 'ready',
    syncDocument: async () => undefined,
    notifySaved: async () => undefined,
    closeDocument: async () => undefined,
    ensureFileOpened: async () => undefined,
    waitForDiagnostics: async () => [],
    getDiagnostics: () => [],
    getDefinition: async () => [],
    getReferences: async () => [],
    getHover: async () => ({ contents: `hover:${serverId}` }),
    getStatus: () => ({
      serverId,
      backend: 'stdio',
      languageIds: [serverId],
      root,
      state: 'ready',
      diagnosticsCount: 0,
      errorCount: 0,
      warningCount: 0,
    }),
    dispose: async () => undefined,
  };
}

test('T5.2: shared/lsp exports LANGUAGE_DESCRIPTORS and derives Monaco IDs, triggers, and formattable languages', () => {
  const descriptors = (sharedLsp as Record<string, unknown>).LANGUAGE_DESCRIPTORS as
    | readonly {
        readonly lspLanguageId: string;
        readonly monacoLanguageId: string;
        readonly extensions: readonly string[];
        readonly filenames?: readonly string[];
        readonly triggerCharacters?: readonly string[];
        readonly formattable?: boolean;
      }[]
    | undefined;
  assert.ok(
    Array.isArray(descriptors) && descriptors.length >= 15,
    'LANGUAGE_DESCRIPTORS must be exported',
  );

  const resolveMonaco = (sharedLsp as Record<string, unknown>).resolveMonacoLanguageId as
    | ((filePath?: string, explicitLanguage?: string) => string)
    | undefined;
  assert.equal(typeof resolveMonaco, 'function', 'resolveMonacoLanguageId must be exported');

  assert.equal(resolveMonaco!('src/App.tsx'), 'typescript');
  assert.equal(resolveMonaco!('src/Main.java'), 'java');
  assert.equal(resolveMonaco!('deploy/Dockerfile'), 'dockerfile');
  assert.equal(resolveMonaco!('build/Makefile'), 'makefile');
  assert.equal(resolveMonaco!('C:\\repo\\CMakeLists.txt'), 'cmake');

  const getTriggers = (sharedLsp as Record<string, unknown>).getLanguageTriggerCharacters as
    | ((monacoLanguageId: string) => readonly string[])
    | undefined;
  assert.equal(typeof getTriggers, 'function', 'getLanguageTriggerCharacters must be exported');
  assert.ok(getTriggers!('rust').includes(':'));
  assert.ok(getTriggers!('typescript').includes('.'));

  const formattable = (sharedLsp as Record<string, unknown>).MONACO_FORMATTABLE_LANGUAGES as
    | readonly string[]
    | undefined;
  assert.ok(Array.isArray(formattable) && formattable.includes('typescript'));
  assert.ok(formattable!.includes('python'));
});

test('T5.2: resolveExtensionLanguageId and resolveLanguageDescriptor resolve extensionless filenames across POSIX and Windows paths', () => {
  assert.equal(sharedLsp.resolveExtensionLanguageId('Dockerfile'), 'dockerfile');
  assert.equal(sharedLsp.resolveExtensionLanguageId('infra/docker/Containerfile'), 'dockerfile');
  assert.equal(sharedLsp.resolveLanguageDescriptor('Dockerfile')?.lspLanguageId, 'dockerfile');
  assert.equal(sharedLsp.resolveExtensionLanguageId('services/api/Makefile'), 'makefile');
  assert.equal(sharedLsp.resolveExtensionLanguageId('C:\\work\\project\\CMakeLists.txt'), 'cmake');
  assert.equal(sharedLsp.resolveLspLanguageId('src/index.tsx'), 'typescriptreact');
});

test('T5.2: LspManager.findAdaptersForPath matches extensionless filenames such as Dockerfile', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-t52-filenames-'));
  try {
    await writeFile(join(projectRoot, 'Dockerfile'), 'FROM node:24-alpine\n', 'utf8');
    const spawned: string[] = [];

    const dockerAdapter: LspServerAdapter = {
      id: 'dockerfile',
      languageIds: ['dockerfile'],
      extensions: ['.dockerfile'],
      filenames: ['Dockerfile', 'Containerfile'],
      resolveRoot: async (_file, root) => root,
      resolveSpawn: async (root) => ({
        serverId: 'dockerfile',
        backend: 'stdio',
        languageIds: ['dockerfile'],
        root,
        command: 'docker-langserver',
        args: ['--stdio'],
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [dockerAdapter],
      createStdioClient: async ({ spec }) => {
        spawned.push(spec.serverId);
        return createStubClient(spec.serverId, spec.root, projectRoot);
      },
    });

    try {
      const hover = await manager.getHover('p1', 'Dockerfile', 1, 1);
      assert.equal(hover?.contents, 'hover:dockerfile');
      assert.deepEqual(spawned, ['dockerfile']);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('T5.2: LspManager activates hostExtensions for target adapter ONLY when companion extension is active', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-t52-hostext-'));
  try {
    await mkdir(join(projectRoot, 'src'), { recursive: true });
    await writeFile(join(projectRoot, 'src', 'App.vue'), '<template><div /></template>\n', 'utf8');

    let vueCompanionActive = false;
    const spawned: string[] = [];

    const tsAdapter: LspServerAdapter = {
      id: 'typescript',
      languageIds: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
      extensions: ['.ts', '.tsx', '.js', '.jsx'],
      resolveRoot: async (_file, root) => root,
      resolveSpawn: async (root) => ({
        serverId: 'typescript',
        backend: 'stdio',
        languageIds: ['typescript'],
        root,
        command: 'typescript-language-server',
        args: ['--stdio'],
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [tsAdapter],
      getHostExtensions: (_projectId, serverId) =>
        vueCompanionActive && serverId === 'typescript' ? ['.vue'] : [],
      createStdioClient: async ({ spec }) => {
        spawned.push(spec.serverId);
        return createStubClient(spec.serverId, spec.root, projectRoot);
      },
    });

    try {
      const before = await manager.getHover('p1', 'src/App.vue', 1, 1);
      assert.equal(before, null, 'TS adapter must NOT match .vue before companion is active');
      assert.deepEqual(spawned, []);

      vueCompanionActive = true;
      const after = await manager.getHover('p1', 'src/App.vue', 1, 1);
      assert.equal(after?.contents, 'hover:typescript');
      assert.deepEqual(spawned, ['typescript']);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('T5.2: LspLaunchSpec schema validates declarative launch metadata and catalog split preserves all manifests', () => {
  const parsed = lspLaunchSpecSchema.parse({
    binary: 'zls',
    args: ['--stdio'],
    rootMarkers: ['build.zig', 'build.zig.zon'],
    probeStrategy: 'system',
    initializeTimeoutMs: 30_000,
    hookId: 'rust',
    hostExtensions: { typescript: ['.vue'] },
  });
  assert.equal(parsed.binary, 'zls');
  assert.deepEqual(parsed.hostExtensions?.typescript, ['.vue']);

  const manifest = editorExtensionManifestSchema.parse({
    id: 'lsp.zig',
    kind: 'lsp-server',
    nameKey: 'ext.zig.name',
    descriptionKey: 'ext.zig.desc',
    languages: ['zig'],
    defaultEnabled: true,
    installable: true,
    lspServerId: 'zig',
    launchSpec: parsed,
  });
  assert.equal(manifest.launchSpec?.binary, 'zls');

  const ids = new Set(BUILTIN_EDITOR_EXTENSIONS.map((item) => item.id));
  assert.ok(ids.has('lsp.typescript'));
  assert.ok(ids.has('lsp.java'));
  assert.ok(ids.has('builtin.emmet'));
  assert.ok(ids.has('formatter.oxfmt'));
  assert.ok(ids.has('formatter.prettier'));
  assert.ok(ids.has('builtin.inline-git-blame'));
  assert.ok(BUILTIN_EDITOR_EXTENSIONS.length >= 26);
});

test('T5.2: import-boundaries DECLARATIVE_LINE_LIMIT_EXEMPTIONS exempts language-descriptors.ts and curated-tools-lock.ts', () => {
  assert.ok(
    DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((re) => re.test('shared/lsp/language-descriptors.ts')),
    'DECLARATIVE_LINE_LIMIT_EXEMPTIONS must exempt shared/lsp/language-descriptors.ts',
  );
  assert.ok(
    DECLARATIVE_LINE_LIMIT_EXEMPTIONS.some((re) =>
      re.test('server/modules/editor-extensions/curated-tools-lock.ts'),
    ),
    'DECLARATIVE_LINE_LIMIT_EXEMPTIONS must exempt server/modules/editor-extensions/curated-tools-lock.ts',
  );
});

test('T5.2 review regression: ini is not misclassified as toml, filenames match case-insensitively, and fallback is normalized', async () => {
  assert.equal(sharedLsp.resolveMonacoLanguageId('config.ini', 'ini'), 'ini');
  assert.equal(sharedLsp.resolveMonacoLanguageId('config.ini'), 'ini');
  assert.equal(sharedLsp.resolveMonacoLanguageId('deploy/dockerfile'), 'dockerfile');
  assert.equal(sharedLsp.resolveMonacoLanguageId('build/makefile'), 'makefile');
  assert.equal(sharedLsp.resolveMonacoLanguageId('C:\\repo\\cmakelists.txt'), 'cmake');
  assert.equal(sharedLsp.resolveExtensionLanguageId('foo.unknown', 'TypeScript'), 'typescript');

  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-t52-case-'));
  try {
    await writeFile(join(projectRoot, 'dockerfile'), 'FROM alpine\n', 'utf8');
    const dockerAdapter: LspServerAdapter = {
      id: 'dockerfile',
      languageIds: ['dockerfile'],
      extensions: ['.dockerfile'],
      filenames: ['Dockerfile', 'Containerfile'],
      resolveRoot: async (_file, root) => root,
      resolveSpawn: async (root) => ({
        serverId: 'dockerfile',
        backend: 'stdio',
        languageIds: ['dockerfile'],
        root,
        command: 'docker-langserver',
        args: ['--stdio'],
      }),
    };
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      adapters: [dockerAdapter],
      createStdioClient: async ({ spec }) =>
        createStubClient(spec.serverId, spec.root, projectRoot),
    });
    try {
      const hover = await manager.getHover('p1', 'dockerfile', 1, 1);
      assert.equal(hover?.contents, 'hover:dockerfile');
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

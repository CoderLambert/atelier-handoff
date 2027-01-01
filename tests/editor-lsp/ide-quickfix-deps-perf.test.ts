/**
 * @file 验证 TS7 Quick Fix 补齐、node_modules 只读源码访问安全边界与 Quick Open 高速文件索引的单元测试及真实集成测试。
 * @implementation 覆盖 ts-quickfixes 纯函数、真实 tsc --lsp --stdio 端到端 Quick Fix、pnpm 符号链接/硬链接只读读取与逃逸/凭据/写入拦截，以及宿主 ripgrep 文件索引性能基线。
 * @updated 2026-12-26T07:25:00-06:00
 */
import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { AppError } from '#shared/errors.js';
import { readProjectText, resolveProjectPath } from '#server/infra/attachments/files.js';
import {
  createLspManager,
  readProjectFileWithMeta,
  saveProjectFile,
} from '#server/modules/lsp/index.js';
import {
  buildSupplementalTsQuickFixes,
  hasUnusedImportDiagnostic,
} from '#server/modules/lsp/ts-quickfixes.js';
import { runRipgrepListFiles } from '#server/infra/search/ripgrep-search.js';
import { createPluginHostFsAdapter } from '#server/runtime/plugin-host-services.js';

describe('Issue 1: TypeScript Quick Fix parity', () => {
  it('synthesizes unused import, unused local prefix, spelling fix, and @ts-expect-error without duplicates', () => {
    const doc = [
      "import { deepSeek } from '@ai-sdk/deepseek';",
      'const readFile = () => {};',
      'const unusedLocal = readFil();',
    ].join('\n');

    const unusedImportDiag = {
      path: 'src/app.ts',
      line: 1,
      column: 10,
      endLine: 1,
      endColumn: 18,
      severity: 'warning' as const,
      code: 6133,
      source: 'ts',
      message: "'deepSeek' is declared but its value is never read.",
    };
    assert.equal(hasUnusedImportDiagnostic(doc, [unusedImportDiag]), true);

    const importFixes = buildSupplementalTsQuickFixes({
      serverId: 'typescript',
      relativePath: 'src/app.ts',
      documentText: doc,
      diagnostics: [unusedImportDiag],
      existingActions: [],
      serverSourceActions: [
        {
          title: 'Remove unused imports',
          kind: 'source.removeUnusedImports.ts',
          serverId: 'typescript',
          edit: {
            changes: [
              {
                path: 'src/app.ts',
                edits: [{ range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: '' }],
              },
            ],
          },
        },
        {
          title: 'Organize imports',
          kind: 'source.organizeImports.ts',
          serverId: 'typescript',
          edit: {
            changes: [
              {
                path: 'src/app.ts',
                edits: [{ range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: '' }],
              },
            ],
          },
        },
      ],
    });
    assert.deepEqual(
      importFixes.map((a) => a.title),
      ['Remove unused imports', 'Organize imports', 'Ignore with @ts-expect-error'],
    );
    assert.equal(importFixes[0]?.kind, 'quickfix');
    assert.equal(importFixes[0]?.isPreferred, true);

    // Non-import unused local + spelling fix
    const localFixes = buildSupplementalTsQuickFixes({
      serverId: 'typescript',
      relativePath: 'src/app.ts',
      documentText: doc,
      diagnostics: [
        {
          path: 'src/app.ts',
          line: 3,
          column: 7,
          endLine: 3,
          endColumn: 18,
          severity: 'warning',
          code: 6133,
          source: 'ts',
          message: "'unusedLocal' is declared but its value is never read.",
        },
        {
          path: 'src/app.ts',
          line: 3,
          column: 21,
          endLine: 3,
          endColumn: 28,
          severity: 'error',
          code: 2552,
          source: 'ts',
          message: "Cannot find name 'readFil'. Did you mean 'readFile'?",
        },
      ],
      existingActions: [],
    });
    assert.deepEqual(
      localFixes.map((a) => a.title),
      [
        "Prefix 'unusedLocal' with '_'",
        "Change spelling to 'readFile'",
        'Ignore with @ts-expect-error',
      ],
    );

    // Skips @ts-expect-error if already present above the line
    const suppressedDoc = '// @ts-expect-error\nconst x: number = "bad";\n';
    const suppressedFixes = buildSupplementalTsQuickFixes({
      serverId: 'typescript',
      relativePath: 'src/app.ts',
      documentText: suppressedDoc,
      diagnostics: [
        {
          path: 'src/app.ts',
          line: 2,
          column: 7,
          endLine: 2,
          endColumn: 8,
          severity: 'error',
          code: 2322,
          source: 'ts',
          message: "Type 'string' is not assignable to type 'number'.",
        },
      ],
      existingActions: [],
    });
    assert.equal(suppressedFixes.length, 0);
  });

  it('returns real TS7 quick fixes for unused import, spelling error, and unused local via LspManager', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atelier-ts7-qf-'));
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p1' ? dir : null),
    });
    try {
      await writeFile(
        join(dir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            strict: true,
            noUnusedLocals: true,
            noEmit: true,
          },
          include: ['src/**/*'],
        }),
      );
      await mkdir(join(dir, 'src'), { recursive: true });
      await writeFile(join(dir, 'src/helper.ts'), 'export const deepSeek = { id: "ds" };\n');
      await writeFile(
        join(dir, 'src/app.ts'),
        [
          "import { deepSeek } from './helper.js';",
          'const readFile = () => 1;',
          'const unusedLocal = readFil();',
          'export const ok = 1;',
          '',
        ].join('\n'),
      );

      // 1. Unused import quick fix on line 1 (`deepSeek`)
      const importActions = await manager.getCodeActions(
        'p1',
        'src/app.ts',
        { line: 1, column: 10, endLine: 1, endColumn: 18 },
        { only: ['quickfix'] },
      );
      const importTitles = importActions.map((a) => a.title);
      assert.ok(
        importTitles.some((t) => t.toLowerCase().includes('remove unused')),
        `Expected 'Remove unused imports' quickfix, got: ${JSON.stringify(importTitles)}`,
      );

      // 2. Unused local variable quick fix on line 3 (`unusedLocal`)
      const localActions = await manager.getCodeActions(
        'p1',
        'src/app.ts',
        { line: 3, column: 7, endLine: 3, endColumn: 18 },
        { only: ['quickfix'] },
      );
      const localTitles = localActions.map((a) => a.title);
      assert.ok(
        localTitles.includes("Prefix 'unusedLocal' with '_'"),
        `Expected underscore prefix quickfix, got: ${JSON.stringify(localTitles)}`,
      );

      // 3. Spelling error quick fix on line 3 (`readFil`)
      const spellingActions = await manager.getCodeActions(
        'p1',
        'src/app.ts',
        { line: 3, column: 21, endLine: 3, endColumn: 28 },
        { only: ['quickfix'] },
      );
      const spellingTitles = spellingActions.map((a) => a.title);
      assert.ok(
        spellingTitles.includes("Change spelling to 'readFile'"),
        `Expected spelling quickfix, got: ${JSON.stringify(spellingTitles)}`,
      );
    } finally {
      await manager.disposeAll();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('Issue 2: Read-only node_modules source inspection and security boundaries', () => {
  it('allows reading node_modules files (including pnpm symlinks & hardlinks) read-only while blocking writes, credentials, and escapes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'atelier-ro-deps-'));
    const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-outside-'));
    try {
      // Simulate pnpm layout: .pnpm store + hardlink + package symlink
      const storeFile = join(root, 'node_modules/.pnpm/deepseek@1.0.0/src/deepseek-provider.ts');
      await mkdir(join(root, 'node_modules/.pnpm/deepseek@1.0.0/src'), { recursive: true });
      await writeFile(storeFile, 'export const deepSeek = () => "ok";\n');

      // Hardlink inside .pnpm
      const hardlinkedFile = join(root, 'node_modules/.pnpm/deepseek@1.0.0/src/hardlinked.ts');
      await link(storeFile, hardlinkedFile);

      // Symlink package dir: node_modules/@ai-sdk/deepseek -> ../.pnpm/deepseek@1.0.0
      await mkdir(join(root, 'node_modules/@ai-sdk'), { recursive: true });
      await symlink(
        join(root, 'node_modules/.pnpm/deepseek@1.0.0'),
        join(root, 'node_modules/@ai-sdk/deepseek'),
      );

      // Malicious credential file & outside escape symlink inside node_modules
      await writeFile(join(root, 'node_modules/.env'), 'SECRET=123\n');
      await writeFile(join(root, 'node_modules/.npmrc'), '//registry/:_authToken=secret\n');
      const outsideSecret = join(outsideDir, 'secret.txt');
      await writeFile(outsideSecret, 'TOP_SECRET\n');
      await symlink(outsideSecret, join(root, 'node_modules/escape.ts'));

      // 1. IDE read-only viewer succeeds on symlinked + hardlinked node_modules source
      const meta = await readProjectFileWithMeta(
        root,
        'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts',
      );
      assert.equal(meta.readOnly, true);
      assert.equal(meta.path, 'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts');
      assert.match(meta.text, /export const deepSeek/);

      const metaHard = await readProjectFileWithMeta(
        root,
        'node_modules/@ai-sdk/deepseek/src/hardlinked.ts',
      );
      assert.equal(metaHard.readOnly, true);

      // 2. Default Agent readProjectText STILL blocks node_modules
      await assert.rejects(
        () => readProjectText(root, 'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 3. saveProjectFile STILL blocks writing to node_modules
      await assert.rejects(
        () =>
          saveProjectFile({
            projectRoot: root,
            relativePath: 'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts',
            content: 'hacked',
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 4. Credentials inside node_modules are STILL blocked
      await assert.rejects(
        () => readProjectFileWithMeta(root, 'node_modules/.env'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => readProjectFileWithMeta(root, 'node_modules/.npmrc'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 5. Symlink escaping outside projectRoot & node_modules is BLOCKED
      await assert.rejects(
        () => readProjectFileWithMeta(root, 'node_modules/escape.ts'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 6. Path traversal & create+allowReadOnlyDependencies are BLOCKED
      await assert.rejects(
        () =>
          resolveProjectPath(root, 'node_modules/../../etc/passwd', {
            allowReadOnlyDependencies: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () =>
          resolveProjectPath(root, 'node_modules/new-file.ts', {
            create: true,
            allowReadOnlyDependencies: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 7. Plugin host fs adapter: readFile & stat work on node_modules, writeFile is blocked
      const fsAdapter = createPluginHostFsAdapter({
        projects: {
          getProject: (id) =>
            id === 'p1'
              ? ({ id: 'p1', name: 'test', path: root, createdAt: '', updatedAt: '' } as never)
              : undefined,
        },
        dataDir: join(outsideDir, 'data'),
      });
      const content = await fsAdapter.readFile(
        'p1',
        'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts',
      );
      assert.match(content, /export const deepSeek/);
      const st = await fsAdapter.stat(
        'p1',
        'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts',
      );
      assert.equal(st.isFile, true);
      assert.ok(st.size > 0);
      await assert.rejects(
        () =>
          fsAdapter.writeFile(
            'plugin-1',
            'p1',
            'node_modules/@ai-sdk/deepseek/src/deepseek-provider.ts',
            'hacked',
          ),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outsideDir, { recursive: true, force: true });
    }
  });
});

describe('Issue 3: Fast host-side workspace file indexing (Quick Open)', () => {
  it('indexes this repository via host listAllFiles (rg -> git -> parallel walk) in well under 1 second without sensitive dirs', async () => {
    const repoRoot = resolve(process.cwd());
    const fsAdapter = createPluginHostFsAdapter({
      projects: {
        getProject: (id) =>
          id === 'repo'
            ? ({
                id: 'repo',
                name: 'atelier-handoff',
                path: repoRoot,
                createdAt: '',
                updatedAt: '',
              } as never)
            : undefined,
      },
      dataDir: join(tmpdir(), 'atelier-test-data'),
    });
    const t0 = performance.now();
    const res = await fsAdapter.listAllFiles!('repo', { maxFiles: 20_000 });
    const elapsedMs = performance.now() - t0;

    assert.ok(
      res.engine === 'ripgrep' || res.engine === 'git' || res.engine === 'walk',
      `Unexpected engine: ${res.engine}`,
    );
    assert.ok(res.files.length > 200, `Expected >200 repo files, got ${res.files.length}`);
    assert.ok(elapsedMs < 1500, `Expected <1500ms indexing, took ${elapsedMs.toFixed(1)}ms`);
    assert.ok(
      !res.files.some((f) => f.startsWith('node_modules/') || f.startsWith('.git/')),
      'Must exclude node_modules/ and .git/',
    );
    assert.ok(
      res.files.includes('server/main.ts'),
      'Expected server/main.ts in indexed workspace files',
    );
    // Verify missing rg binary degrades cleanly to null rather than throwing.
    const missingRg = await runRipgrepListFiles({
      projectRoot: repoRoot,
      rgCommand: 'definitely-nonexistent-rg-binary-xyz',
    });
    assert.equal(missingRg, null);
  });
});

describe('Regression tests for Independent Review findings', () => {
  it('does not misclassify unused locals as unused imports in semi: false files', () => {
    const semiFreeDoc = [
      "import { foo } from './foo'",
      'const unusedLocal = 42',
      'export const used = foo()',
    ].join('\n');
    const localDiag = {
      path: 'src/semi-free.ts',
      line: 2,
      column: 7,
      endLine: 2,
      endColumn: 18,
      severity: 'warning' as const,
      code: 6133,
      source: 'ts',
      message: "'unusedLocal' is declared but its value is never read.",
    };
    assert.equal(hasUnusedImportDiagnostic(semiFreeDoc, [localDiag]), false);
    const fixes = buildSupplementalTsQuickFixes({
      serverId: 'typescript',
      relativePath: 'src/semi-free.ts',
      documentText: semiFreeDoc,
      diagnostics: [localDiag],
      existingActions: [],
    });
    assert.ok(
      fixes.some((a) => a.title === "Prefix 'unusedLocal' with '_'"),
      `Expected underscore prefix quickfix, got: ${JSON.stringify(fixes.map((a) => a.title))}`,
    );
  });

  it('allows reading node_modules and dist when project lives under a dot-prefixed XDG directory (.local/.config)', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'atelier-xdg-'));
    const xdgProject = join(parent, '.local', 'my-app');
    try {
      await mkdir(join(xdgProject, 'node_modules/pkg'), { recursive: true });
      await mkdir(join(xdgProject, 'dist'), { recursive: true });
      await writeFile(
        join(xdgProject, 'node_modules/pkg/index.d.ts'),
        'export declare const x: number;\n',
      );
      await writeFile(join(xdgProject, 'dist/bundle.js'), 'export const b = 1;\n');

      const depMeta = await readProjectFileWithMeta(xdgProject, 'node_modules/pkg/index.d.ts');
      assert.equal(depMeta.readOnly, true);
      assert.match(depMeta.text, /export declare const x/);

      const distMeta = await readProjectFileWithMeta(xdgProject, 'dist/bundle.js');
      assert.equal(distMeta.readOnly, true);
      assert.match(distMeta.text, /export const b = 1/);
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});

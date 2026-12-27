/**
 * @file Phase 3 多插件工作台混排闭环与跨插件命令协作测试。
 * @implementation 验证 git-release-pilot（ide-sidebar + open-diff + ide-main hostGroup）与 task-runner（ide-bottom-panel）的 manifest 契约、多插件槽位排序、递归 AST 零插件间直接 import、跨项目 PendingDiffStore 隔离、以及全量 CSS 作用域与无 fixed 遮挡契约。
 * @updated 2026-12-27T05:03:00-06:00
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import {
  executeOpenDiffDelegation,
  GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND,
} from '../examples/plugins/code-explorer-ide/src/client/cross-plugin-diff.js';
import {
  createPendingDiffStore,
  parseOpenDiffArgs,
} from '../examples/plugins/git-release-pilot/src/client/diff-request-store.js';
import { externalPluginManifestSchema } from '../shared/plugins/external-manifest.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function extractStringSpecifiers(node: t.Node | null | undefined): string[] {
  if (!node) return [];
  if (t.isStringLiteral(node)) return [node.value];
  if (t.isTemplateLiteral(node)) {
    const joined = node.quasis.map((q) => q.value.cooked ?? q.value.raw).join('');
    return joined ? [joined] : [];
  }
  return [];
}

function collectModuleSpecifiers(sourceText: string, filename = 'module.tsx'): string[] {
  const tree = parse(sourceText, {
    sourceFilename: filename,
    sourceType: 'unambiguous',
    createImportExpressions: true,
    plugins: filename.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
  });
  const specifiers: string[] = [];
  t.traverseFast(tree, (node) => {
    let argument: t.Node | null | undefined;
    if (
      t.isImportDeclaration(node) ||
      t.isExportNamedDeclaration(node) ||
      t.isExportAllDeclaration(node) ||
      t.isImportExpression(node)
    ) {
      argument = node.source;
    } else if (t.isTSImportType(node)) {
      argument = node.argument;
    } else if (t.isTSExternalModuleReference(node)) {
      argument = node.expression;
    } else if (
      t.isCallExpression(node) &&
      (t.isIdentifier(node.callee, { name: 'require' }) ||
        (t.isMemberExpression(node.callee) &&
          t.isIdentifier(node.callee.object, { name: 'require' }) &&
          t.isIdentifier(node.callee.property, { name: 'resolve' })))
    ) {
      argument = node.arguments[0];
    }
    specifiers.push(...extractStringSpecifiers(argument));
  });
  return specifiers;
}

function collectFilesRecursively(dir: string, predicate: (relPath: string) => boolean): string[] {
  const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(entry.parentPath, entry.name);
    const relPath = path.relative(dir, fullPath).split(path.sep).join('/');
    if (predicate(relPath)) results.push(relPath);
  }
  return results.sort();
}

function loadManifest(pluginDir: string) {
  const filePath = path.join(REPO_ROOT, 'examples', 'plugins', pluginDir, 'atelier-plugin.json');
  const raw: unknown = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  const parsed = externalPluginManifestSchema.safeParse(raw);
  assert.equal(
    parsed.success,
    true,
    `${pluginDir} manifest must be valid: ${parsed.success ? '' : parsed.error.message}`,
  );
  return parsed.data;
}

test('AST module specifier collector handles comments, regex literals, template-literal dynamic imports, and strings', () => {
  const sample = `
    // import { fake } from '../../task-runner/src/client/index.js';
    const re = /https?:\\/\\//;
    export const msg = "hello from " + 'world';
    import { realA } from './local-a.js';
    export * from './local-b.js';
    const dyn = () => import(\`../sibling/mod-\${id}.js\`);
    const cjs = require('./local-c.js');
  `;
  const specs = collectModuleSpecifiers(sample, 'sample.ts');
  assert.deepEqual(specs, ['./local-a.js', './local-b.js', '../sibling/mod-.js', './local-c.js']);
});

test('Phase 3 manifests declare ide-sidebar, ide-bottom-panel, ide-main hostGroup, and open-diff command', () => {
  const codeExplorer = loadManifest('code-explorer-ide');
  const gitPilot = loadManifest('git-release-pilot');
  const taskRunner = loadManifest('task-runner');

  // git-release-pilot
  assert.ok(gitPilot.activationEvents?.includes('onSlot:ide-sidebar'));
  assert.ok(gitPilot.activationEvents?.includes('onCommand:open-diff'));

  const releaseSurface = gitPilot.contributes.surfaces?.find((s) => s.id === 'release-pilot');
  assert.ok(releaseSurface, 'release-pilot surface must exist');
  assert.equal(releaseSurface.hostGroup, 'ide-main');

  const gitSidebarSlot = gitPilot.contributes.slots?.find(
    (s) => s.slot === 'ide-sidebar' && s.id === 'git-changes',
  );
  assert.ok(gitSidebarSlot, 'git-changes ide-sidebar slot must exist');
  assert.equal(gitSidebarSlot.icon, 'git-branch');
  assert.equal(gitSidebarSlot.order, 30);
  assert.equal(gitSidebarSlot.keepAlive, true);
  assert.equal(gitSidebarSlot.projectScoped, true);

  const openDiffCmd = gitPilot.contributes.commands?.find((c) => c.id === 'open-diff');
  assert.ok(openDiffCmd, 'open-diff command must be declared');

  // task-runner
  assert.ok(taskRunner.activationEvents?.includes('onSlot:ide-bottom-panel'));
  const tasksPanelSlot = taskRunner.contributes.slots?.find(
    (s) => s.slot === 'ide-bottom-panel' && s.id === 'workbench-tasks',
  );
  assert.ok(tasksPanelSlot, 'workbench-tasks ide-bottom-panel slot must exist');
  assert.equal(tasksPanelSlot.icon, 'clipboard-list');
  assert.equal(tasksPanelSlot.order, 40);
  assert.equal(tasksPanelSlot.keepAlive, true);
  assert.equal(tasksPanelSlot.projectScoped, true);

  // Multi-plugin ordering across ide-sidebar (10 < 20 < 30)
  const fileTreeOrder =
    codeExplorer.contributes.slots?.find((s) => s.slot === 'ide-sidebar' && s.id === 'file-tree')
      ?.order ?? 999;
  const searchOrder =
    codeExplorer.contributes.slots?.find(
      (s) => s.slot === 'ide-sidebar' && s.id === 'workspace-search',
    )?.order ?? 999;
  assert.ok(fileTreeOrder < searchOrder && searchOrder < (gitSidebarSlot.order ?? 0));

  // Multi-plugin ordering across ide-bottom-panel (Problems 10 < Terminal 30 < Tasks 40)
  const problemsOrder =
    codeExplorer.contributes.slots?.find(
      (s) => s.slot === 'ide-bottom-panel' && s.id === 'problems',
    )?.order ?? 999;
  assert.ok(problemsOrder < 30 && 30 < (tasksPanelSlot.order ?? 0));
});

test('parseOpenDiffArgs and PendingDiffStore isolate requests by projectId, consume once, and clear deterministically', () => {
  assert.deepEqual(parseOpenDiffArgs({ path: '  src/app.ts  ', projectId: ' proj-a ' }), {
    path: 'src/app.ts',
    projectId: 'proj-a',
  });
  assert.deepEqual(parseOpenDiffArgs('src/main.ts'), { path: 'src/main.ts', projectId: null });
  assert.deepEqual(parseOpenDiffArgs({ path: 123 }), { path: '', projectId: null });
  assert.deepEqual(parseOpenDiffArgs(null), { path: '', projectId: null });

  const store = createPendingDiffStore();
  assert.equal(store.getLatest('proj-a'), null);

  const received: Array<{ path: string; projectId: string | null; seq: number }> = [];
  const unsub = store.subscribe((req) =>
    received.push({ path: req.path, projectId: req.projectId, seq: req.seq }),
  );

  // Publish scoped to proj-a -> must NOT leak to proj-b
  const r1 = store.publish(' src/a.ts ', 'proj-a');
  assert.deepEqual(r1, { path: 'src/a.ts', projectId: 'proj-a', seq: 1 });
  assert.deepEqual(store.getLatest('proj-a'), r1);
  assert.equal(store.getLatest('proj-b'), null);
  assert.deepEqual(received, [{ path: 'src/a.ts', projectId: 'proj-a', seq: 1 }]);

  // consume() returns the request once and removes it so subsequent reads return null
  assert.deepEqual(store.consume('proj-a'), r1);
  assert.equal(store.getLatest('proj-a'), null);

  unsub();
  store.publish('src/b.ts', 'proj-b');
  assert.equal(received.length, 1);

  store.clear();
  assert.equal(store.getLatest('proj-b'), null);
});

test('code-explorer-ide open-diff delegation routes target path to git-release-pilot and degrades cleanly when disabled', async () => {
  const openedSurfaces: Array<{ surfaceId: string; params?: Record<string, unknown> }> = [];
  const toasts: Array<{ message: string; tone?: string }> = [];
  const diffStore = createPendingDiffStore();
  let registered = true;

  const executeHostCommand = async (qualifiedId: string, args?: unknown) => {
    if (!registered || qualifiedId !== GIT_RELEASE_PILOT_OPEN_DIFF_COMMAND) {
      return { ok: false as const, reason: 'unavailable' as const };
    }
    const { path: targetPath, projectId } = parseOpenDiffArgs(args);
    diffStore.publish(targetPath, projectId);
    openedSurfaces.push({
      surfaceId: 'release-pilot',
      params: targetPath ? { path: targetPath, tab: 'composer' } : { tab: 'composer' },
    });
    return { ok: true as const, data: { opened: true, path: targetPath || null } };
  };

  // Active plugin: succeeds and routes target path
  const okOutcome = await executeOpenDiffDelegation(
    executeHostCommand,
    (opts) => toasts.push({ message: opts.message, tone: opts.tone }),
    'frontend/src/App.tsx',
  );
  assert.deepEqual(okOutcome, { ok: true });
  assert.equal(toasts.length, 0);
  assert.deepEqual(diffStore.getLatest(null), {
    path: 'frontend/src/App.tsx',
    projectId: null,
    seq: 1,
  });
  assert.deepEqual(openedSurfaces, [
    {
      surfaceId: 'release-pilot',
      params: { path: 'frontend/src/App.tsx', tab: 'composer' },
    },
  ]);

  // Disabled / unregistered plugin: degrades cleanly without throwing
  registered = false;
  const unavailableOutcome = await executeOpenDiffDelegation(
    executeHostCommand,
    (opts) => toasts.push({ message: opts.message, tone: opts.tone }),
    'frontend/src/App.tsx',
  );
  assert.deepEqual(unavailableOutcome, { ok: false, reason: 'unavailable' });
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0]?.tone, 'info');
});

test('Phase 3 plugins enforce zero direct cross-plugin imports and scoped stylesheet build constraints', () => {
  const plugins = ['code-explorer-ide', 'git-release-pilot', 'task-runner'] as const;
  for (const plugin of plugins) {
    const srcDir = path.join(REPO_ROOT, 'examples', 'plugins', plugin, 'src', 'client');
    const files = collectFilesRecursively(
      srcDir,
      (rel) => rel.endsWith('.ts') || rel.endsWith('.tsx'),
    );
    assert.ok(files.length > 0, `${plugin} must have client TypeScript sources`);
    for (const file of files) {
      const content = fs.readFileSync(path.join(srcDir, file), 'utf-8');
      const specifiers = collectModuleSpecifiers(content, file);
      for (const spec of specifiers) {
        for (const other of plugins) {
          if (other === plugin) continue;
          assert.ok(
            !spec.includes(`/${other}/`),
            `${plugin}/${file} must not import directly from sibling plugin ${other} (found "${spec}")`,
          );
        }
      }
    }
  }

  // Static CSS build constraints across all split stylesheets under src/client/.
  const stripCssComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  const readAllPluginCss = (pluginDir: string) => {
    const clientDir = path.join(REPO_ROOT, 'examples', 'plugins', pluginDir, 'src', 'client');
    const cssFiles = collectFilesRecursively(clientDir, (rel) => rel.endsWith('.css'));
    assert.ok(cssFiles.length > 0, `${pluginDir} must have at least one CSS file`);
    return cssFiles
      .map((rel) => stripCssComments(fs.readFileSync(path.join(clientDir, rel), 'utf-8')))
      .join('\n');
  };

  const grpCss = readAllPluginCss('git-release-pilot');
  assert.ok(grpCss.includes("[data-plugin-id='community.git-release-pilot'].grp-sidebar-root"));
  assert.ok(grpCss.includes('font-variant-numeric: tabular-nums'));
  assert.ok(grpCss.includes('@media (prefers-reduced-motion: reduce)'));
  assert.equal(
    /position\s*:\s*fixed/i.test(grpCss),
    false,
    'git-release-pilot must not use position:fixed',
  );

  const trCss = readAllPluginCss('task-runner');
  assert.ok(trCss.includes("[data-plugin-id='community.task-runner'].tr-workbench-panel-root"));
  assert.ok(trCss.includes('font-variant-numeric: tabular-nums'));
  assert.ok(trCss.includes('@media (prefers-reduced-motion: reduce)'));
  assert.equal(
    /position\s*:\s*fixed/i.test(trCss),
    false,
    'task-runner must not use position:fixed',
  );
});

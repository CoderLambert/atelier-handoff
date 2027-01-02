/**
 * @file 验证 Code Explorer IDE Batch P0-1 的多标签路径迁移、文件树键盘导航、Worker CRUD 语义与静态护栏契约。
 * @implementation 覆盖 renameTabPath/closeTabsByPrefix/findDirtyTabsByPrefix、flattenVisibleTree/resolveTreeKeyAction/validateEntryName/remapPinnedPaths、真实 worker IPC CRUD 校验及 CSS/RPC/零原生弹窗静态契约。
 * @updated 2026-12-21T02:08:00-08:00
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  closeTabsByPrefix,
  editorTabsPersistenceKey,
  EMPTY_EDITOR_TABS_STATE,
  findDirtyTabsByPrefix,
  getEditorTab,
  hydrateEditorTabs,
  markTabLoaded,
  openOrActivateTab,
  parsePersistedEditorTabs,
  renameTabPath,
  serializeEditorTabs,
  updateTabDraft,
} from '../../examples/plugins/code-explorer-ide/src/client/editor-tabs-store.js';
import {
  flattenVisibleTree,
  getAncestorDirs,
  getParentDir,
  remapPinnedPaths,
  removePinnedByPrefix,
  resolveTreeKeyAction,
  validateEntryName,
} from '../../examples/plugins/code-explorer-ide/src/client/file-tree-navigation.js';

const PLUGIN_ROOT = resolve(process.cwd(), 'examples/plugins/code-explorer-ide');

test('editor-tabs-store renameTabPath migrates exact files and directory prefixes without touching sibling prefixes', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'src/a/one.ts');
  state = markTabLoaded(state, 'src/a/one.ts', 'const one = 1;\n');
  state = updateTabDraft(state, 'src/a/one.ts', 'const one = 2;\n');

  state = openOrActivateTab(state, 'src/a/nested/two.ts');
  state = markTabLoaded(state, 'src/a/nested/two.ts', 'const two = 2;\n');

  // Sibling prefix must NOT be touched when renaming src/a -> src/alpha
  state = openOrActivateTab(state, 'src/ab/keep.ts');
  state = markTabLoaded(state, 'src/ab/keep.ts', 'keep');

  state = openOrActivateTab(state, 'src/a/one.ts');
  assert.equal(state.activePath, 'src/a/one.ts');

  const dirtyUnderA = findDirtyTabsByPrefix(state, 'src/a');
  assert.deepEqual(
    dirtyUnderA.map((t) => t.path),
    ['src/a/one.ts'],
  );

  const renamed = renameTabPath(state, 'src/a', 'src/alpha');
  assert.equal(renamed.activePath, 'src/alpha/one.ts');
  assert.deepEqual(
    renamed.tabs.map((t) => t.path),
    ['src/alpha/one.ts', 'src/alpha/nested/two.ts', 'src/ab/keep.ts'],
  );
  const migratedDirty = getEditorTab(renamed, 'src/alpha/one.ts');
  assert.equal(migratedDirty?.isDirty, true);
  assert.equal(migratedDirty?.draftContent, 'const one = 2;\n');

  // closeTabsByPrefix removes src/alpha/* but keeps src/ab/keep.ts
  const afterDelete = closeTabsByPrefix(renamed, 'src/alpha');
  assert.deepEqual(
    afterDelete.tabs.map((t) => t.path),
    ['src/ab/keep.ts'],
  );
  assert.equal(afterDelete.activePath, 'src/ab/keep.ts');
});

test('file-tree-navigation flattens visible tree and resolves full keyboard navigation transitions', () => {
  const dirCache = {
    '': [
      { name: 'src', isDirectory: true },
      { name: 'README.md', isDirectory: false },
    ],
    src: [
      { name: 'app.ts', isDirectory: false },
      { name: 'utils', isDirectory: true },
    ],
    'src/utils': [{ name: 'math.ts', isDirectory: false }],
  };
  const expanded = new Set<string>(['', 'src']);
  const nodes = flattenVisibleTree(dirCache, expanded, '');

  assert.deepEqual(
    nodes.map((n) => `${n.depth}:${n.path}`),
    ['0:src', '1:src/app.ts', '1:src/utils', '0:README.md'],
  );

  // ArrowDown / ArrowUp / Home / End
  assert.deepEqual(resolveTreeKeyAction(nodes, null, 'ArrowDown'), {
    type: 'focus',
    path: 'src',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src', 'ArrowDown'), {
    type: 'focus',
    path: 'src/app.ts',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/app.ts', 'ArrowUp'), {
    type: 'focus',
    path: 'src',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/app.ts', 'End'), {
    type: 'focus',
    path: 'README.md',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'README.md', 'Home'), {
    type: 'focus',
    path: 'src',
  });

  // ArrowRight on expanded dir -> first child; on collapsed dir -> expand
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src', 'ArrowRight'), {
    type: 'focus',
    path: 'src/app.ts',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/utils', 'ArrowRight'), {
    type: 'expand',
    path: 'src/utils',
  });

  // ArrowLeft on expanded dir -> collapse; on child -> focus parent
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src', 'ArrowLeft'), {
    type: 'collapse',
    path: 'src',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/app.ts', 'ArrowLeft'), {
    type: 'focus',
    path: 'src',
  });

  // Enter / F2 / Delete
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/app.ts', 'Enter'), {
    type: 'open',
    path: 'src/app.ts',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src', 'Enter'), {
    type: 'toggle',
    path: 'src',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/app.ts', 'F2'), {
    type: 'rename',
    path: 'src/app.ts',
  });
  assert.deepEqual(resolveTreeKeyAction(nodes, 'src/utils', 'Delete'), {
    type: 'delete',
    path: 'src/utils',
  });

  // Ancestor & parent & entry name validation & pinned remap
  assert.deepEqual(getAncestorDirs('src/utils/math.ts'), ['', 'src', 'src/utils']);
  assert.equal(getParentDir('src/utils/math.ts'), 'src/utils');
  assert.equal(validateEntryName('hello.ts').ok, true);
  assert.equal(validateEntryName('').ok, false);
  assert.equal(validateEntryName('..').ok, false);
  assert.equal(validateEntryName('a/b.ts').ok, false);
  assert.equal(validateEntryName('a\\b.ts').ok, false);

  const remapped = remapPinnedPaths(['src/a/x.ts', 'src/ab/y.ts'], 'src/a', 'src/z');
  assert.deepEqual(remapped, ['src/z/x.ts', 'src/ab/y.ts']);
  assert.deepEqual(removePinnedByPrefix(remapped, 'src/z'), ['src/ab/y.ts']);
});

test('code-explorer-ide worker handles fs.createFile (anti-overwrite), fs.createDir, fs.rename, and fs.delete via IPC', async () => {
  const workerPath = join(PLUGIN_ROOT, 'worker/index.mjs');
  const child = fork(workerPath, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  type FsNode = { kind: 'file'; content: string } | { kind: 'dir' };
  const mockFs = new Map<string, FsNode>([
    ['existing.ts', { kind: 'file', content: 'original' }],
    ['folder', { kind: 'dir' }],
    ['folder/child.ts', { kind: 'file', content: 'child' }],
  ]);

  const pendingCalls = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();

  child.on('message', (raw: unknown) => {
    const msg = raw as Record<string, unknown>;
    if (msg.kind === 'host-call') {
      const id = String(msg.id);
      const method = String(msg.method);
      const params = (msg.params || {}) as Record<string, unknown>;
      const replyOk = (result: unknown) =>
        child.send({ kind: 'host-result', id, ok: true, result });
      const replyErr = (code: string, message: string) =>
        child.send({ kind: 'host-result', id, ok: false, error: { code, message } });

      if (method === 'stat') {
        const p = String(params.path || '');
        const entry = mockFs.get(p);
        if (!entry) return replyErr('FILE_UNAVAILABLE', 'Not found');
        return replyOk({
          path: p,
          isFile: entry.kind === 'file',
          isDirectory: entry.kind === 'dir',
          size: entry.kind === 'file' ? entry.content.length : 0,
        });
      }
      if (method === 'readdir') {
        const dir = String(params.path || '').replace(/^\/+|\/+$/gu, '');
        const prefix = dir ? `${dir}/` : '';
        const entries: { name: string; isDirectory: boolean }[] = [];
        for (const [k, node] of mockFs.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (!rest || rest.includes('/')) continue;
          entries.push({ name: rest, isDirectory: node.kind === 'dir' });
        }
        return replyOk(entries);
      }
      if (method === 'writeFile') {
        const p = String(params.path || '');
        const content = String(params.content ?? '');
        mockFs.set(p, { kind: 'file', content });
        return replyOk({ bytesWritten: content.length });
      }
      if (method === 'mkdir') {
        const p = String(params.path || '');
        mockFs.set(p, { kind: 'dir' });
        return replyOk({ ok: true });
      }
      if (method === 'rename') {
        const fromPath = String(params.fromPath || '');
        const toPath = String(params.toPath || '');
        const entry = mockFs.get(fromPath);
        if (!entry) return replyErr('FILE_UNAVAILABLE', 'Source missing');
        mockFs.delete(fromPath);
        mockFs.set(toPath, entry);
        return replyOk({ ok: true });
      }
      if (method === 'unlink') {
        const p = String(params.path || '');
        mockFs.delete(p);
        return replyOk({ ok: true });
      }
      if (method === 'rm') {
        const p = String(params.path || '');
        mockFs.delete(p);
        for (const k of [...mockFs.keys()]) {
          if (k.startsWith(`${p}/`)) mockFs.delete(k);
        }
        return replyOk({ ok: true });
      }
      return replyErr('UNSUPPORTED', `Unexpected mock method ${method}`);
    }

    if (typeof msg.id === 'string' && typeof msg.ok === 'boolean') {
      const entry = pendingCalls.get(msg.id);
      if (!entry) return;
      pendingCalls.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(String((msg.error as { message?: string })?.message || 'error')));
    }
  });

  let seq = 0;
  const callWorker = (method: string, params: Record<string, unknown>) =>
    new Promise<unknown>((resolvePromise, rejectPromise) => {
      const id = `req-${++seq}`;
      pendingCalls.set(id, { resolve: resolvePromise, reject: rejectPromise });
      child.send({ id, method, params });
    });

  try {
    // 1. fs.createFile rejects overwriting an existing file
    await assert.rejects(
      () => callWorker('fs.createFile', { path: 'existing.ts', content: 'overwrite' }),
      /already exists/i,
    );
    assert.equal((mockFs.get('existing.ts') as { content: string }).content, 'original');

    // 2. fs.createFile creates a brand new file
    const created = (await callWorker('fs.createFile', {
      path: 'new-file.ts',
      content: 'export const x = 1;',
    })) as { path: string; created: boolean };
    assert.equal(created.path, 'new-file.ts');
    assert.equal(created.created, true);
    assert.equal(mockFs.has('new-file.ts'), true);

    // 3. fs.createDir creates a directory and rejects existing path
    const createdDir = (await callWorker('fs.createDir', { path: 'new-dir' })) as {
      path: string;
      created: boolean;
    };
    assert.equal(createdDir.path, 'new-dir');
    assert.equal(createdDir.created, true);
    await assert.rejects(() => callWorker('fs.createDir', { path: 'new-dir' }), /already exists/i);

    // 4. fs.rename rejects overwriting existing target and succeeds for fresh target
    await assert.rejects(
      () => callWorker('fs.rename', { fromPath: 'new-file.ts', toPath: 'existing.ts' }),
      /already exists/i,
    );
    const renamed = (await callWorker('fs.rename', {
      fromPath: 'new-file.ts',
      toPath: 'renamed-file.ts',
    })) as { fromPath: string; toPath: string };
    assert.equal(renamed.toPath, 'renamed-file.ts');
    assert.equal(mockFs.has('new-file.ts'), false);
    assert.equal(mockFs.has('renamed-file.ts'), true);

    // 4b. fs.rename allows case-only rename (Foo.ts -> foo.ts) when no distinct exact-case entry exists
    const caseRenamed = (await callWorker('fs.rename', {
      fromPath: 'renamed-file.ts',
      toPath: 'Renamed-File.ts',
    })) as { fromPath: string; toPath: string };
    assert.equal(caseRenamed.toPath, 'Renamed-File.ts');
    await callWorker('fs.rename', { fromPath: 'Renamed-File.ts', toPath: 'renamed-file.ts' });

    // 4c. fs.rename rejects case-only rename when a distinct exact-case entry already exists (Linux case-sensitive FS)
    mockFs.set('Renamed-File.ts', { kind: 'file', content: 'distinct-case-file' });
    await assert.rejects(
      () => callWorker('fs.rename', { fromPath: 'renamed-file.ts', toPath: 'Renamed-File.ts' }),
      /already exists/i,
    );
    mockFs.delete('Renamed-File.ts');

    // 5. fs.delete deletes files via unlink and directories via rm
    const delFile = (await callWorker('fs.delete', { path: 'renamed-file.ts' })) as {
      kind: string;
      deleted: boolean;
    };
    assert.equal(delFile.kind, 'file');
    assert.equal(delFile.deleted, true);
    assert.equal(mockFs.has('renamed-file.ts'), false);

    const delDir = (await callWorker('fs.delete', { path: 'folder', recursive: true })) as {
      kind: string;
      deleted: boolean;
    };
    assert.equal(delDir.kind, 'directory');
    assert.equal(delDir.deleted, true);
    assert.equal(mockFs.has('folder'), false);
    assert.equal(mockFs.has('folder/child.ts'), false);
  } finally {
    child.kill('SIGTERM');
  }
});

test('Batch P0-1 static contracts: RPC coverage, CSS class coverage, zero native dialogs, and Phase 3 overlap cleanup', () => {
  const clientDir = join(PLUGIN_ROOT, 'src/client');
  const workerSrc = readFileSync(join(PLUGIN_ROOT, 'worker/index.mjs'), 'utf8');
  const cssSrc = readdirSync(join(clientDir, 'styles'))
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(clientDir, 'styles', f), 'utf8'))
    .join('\n');
  const sidebarSrc = readFileSync(join(clientDir, 'FileTreeSidebar.tsx'), 'utf8');
  const viewerSrc = readFileSync(join(clientDir, 'CodeViewerSurface.tsx'), 'utf8');

  // 1. Every sdk.worker.call('<method>') in client code must exist in worker/index.mjs
  const calledMethods = new Set<string>();
  for (const file of readdirSync(clientDir)) {
    if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
    const src = readFileSync(join(clientDir, file), 'utf8');
    for (const match of src.matchAll(/sdk\.worker\.call(?:<[^>]+>)?\(\s*['"]([^'"]+)['"]/gu)) {
      if (match[1]) calledMethods.add(match[1]);
    }
    // Zero native browser dialogs in client code
    assert.equal(
      /\b(?:window\.)?(?:prompt|confirm|alert)\s*\(/u.test(src),
      false,
      `${file} must not call native prompt/confirm/alert`,
    );
  }
  assert.ok(calledMethods.size >= 5, 'expected worker RPC methods to be discovered');
  for (const method of calledMethods) {
    assert.ok(
      workerSrc.includes(`'${method}'`) || workerSrc.includes(`"${method}"`),
      `Worker method "${method}" called by client is missing in worker/index.mjs`,
    );
  }

  // 2. Every static ce-* class referenced in className of FileTreeSidebar.tsx & CodeViewerSurface.tsx must exist in styles.css
  const domIds = new Set(['ce-confirm-title', 'ce-confirm-desc']);
  for (const [label, src] of [
    ['FileTreeSidebar.tsx', sidebarSrc],
    ['CodeViewerSurface.tsx', viewerSrc],
  ] as const) {
    const classes = new Set<string>();
    for (const match of src.matchAll(/\bce-[a-z0-9-]+/gu)) {
      const cls = match[0];
      if (!cls.endsWith('-') && !domIds.has(cls)) classes.add(cls);
    }
    for (const cls of classes) {
      assert.ok(
        new RegExp(`\\.${cls}(?![a-z0-9-])`).test(cssSrc),
        `CSS class .${cls} used in ${label} is missing in styles.css`,
      );
    }
  }

  // 3. Phase 3 overlap cleanup verified
  assert.equal(
    sidebarSrc.includes("tab === 'changes'"),
    false,
    'redundant changes tab must be removed',
  );
  assert.equal(
    /<ProblemsDrawer\b|from\s+['"]\.\/ProblemsDrawer['"]/u.test(viewerSrc),
    false,
    'duplicate inline ProblemsDrawer must be removed',
  );
  assert.ok(
    viewerSrc.includes("sdk.ui.focusSlot?.('ide-bottom-panel', 'problems')"),
    'CodeViewerSurface must focus host ide-bottom-panel via sdk.ui.focusSlot',
  );
});

test('editor-tabs-store serializes, parses, and race-safely hydrates persisted tabs', () => {
  let state = EMPTY_EDITOR_TABS_STATE;
  state = openOrActivateTab(state, 'shared/actions/browser.ts');
  state = openOrActivateTab(state, 'shared/actions/git.ts');
  state = markTabLoaded(state, 'shared/actions/git.ts', 'const a = 1;');

  const keyBeforeDraft = editorTabsPersistenceKey(state);
  const withDraft = updateTabDraft(state, 'shared/actions/git.ts', 'const a = 2;');
  assert.equal(editorTabsPersistenceKey(withDraft), keyBeforeDraft);

  const serialized = serializeEditorTabs(withDraft);
  assert.deepEqual(serialized, {
    paths: ['shared/actions/browser.ts', 'shared/actions/git.ts'],
    activePath: 'shared/actions/git.ts',
  });

  const parsed = parsePersistedEditorTabs({
    paths: [
      'shared/actions/browser.ts',
      '',
      42,
      'shared/actions/git.ts',
      'shared/actions/browser.ts',
    ],
    activePath: 'shared/actions/browser.ts',
  });
  assert.deepEqual(parsed, {
    paths: ['shared/actions/browser.ts', 'shared/actions/git.ts'],
    activePath: 'shared/actions/browser.ts',
  });
  assert.equal(parsePersistedEditorTabs(null), null);
  assert.equal(parsePersistedEditorTabs({ paths: 'not-array' }), null);

  // Clean cold restore: restores order and persisted activePath with loaded=false.
  const restored = hydrateEditorTabs(EMPTY_EDITOR_TABS_STATE, parsed!);
  assert.deepEqual(
    restored.tabs.map((t) => t.path),
    ['shared/actions/browser.ts', 'shared/actions/git.ts'],
  );
  assert.equal(restored.activePath, 'shared/actions/browser.ts');
  assert.equal(restored.tabs[0]?.loaded, false);

  // Race-safe hydration: user already opened a file with a dirty draft before storage resolved.
  let racing = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/new.ts');
  racing = markTabLoaded(racing, 'src/new.ts', 'v1');
  racing = updateTabDraft(racing, 'src/new.ts', 'v2');
  const merged = hydrateEditorTabs(racing, parsed!);
  assert.deepEqual(
    merged.tabs.map((t) => t.path),
    ['shared/actions/browser.ts', 'shared/actions/git.ts', 'src/new.ts'],
  );
  assert.equal(merged.activePath, 'src/new.ts');
  assert.equal(getEditorTab(merged, 'src/new.ts')?.draftContent, 'v2');
  assert.equal(getEditorTab(merged, 'src/new.ts')?.isDirty, true);
});

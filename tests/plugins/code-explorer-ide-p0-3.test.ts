/**
 * @file 验证 Code Explorer IDE P0-3 的 Quick Open 匹配、无障碍选中与行列跳转、文件索引 IPC 及编辑器查找替换契约。
 * @implementation 用 happy-dom 挂载 QuickOpenPalette，替身提供工作区文件并记录打开请求；另测匹配纯函数、真实 Worker IPC 与清单、样式、原生弹窗和 Monaco 静态契约。
 * @updated 2027-01-01T19:42:00+08:00
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';
import React, { act, createElement, type ComponentType } from 'react';
import {
  fuzzyMatchPath,
  parseQuickOpenQuery,
  rankQuickOpenCandidates,
  splitHighlightSegments,
} from '../../examples/plugins/code-explorer-ide/src/client/quick-open-utils.js';

const REPO_ROOT = process.cwd();
const PLUGIN_ROOT = resolve(REPO_ROOT, 'examples/plugins/code-explorer-ide');

test('parseQuickOpenQuery parses file query, :line, and :line:col suffixes cleanly', () => {
  assert.deepEqual(parseQuickOpenQuery(''), { fileQuery: '' });
  assert.deepEqual(parseQuickOpenQuery('  src/app.ts  '), { fileQuery: 'src/app.ts' });
  assert.deepEqual(parseQuickOpenQuery('code-editor:42'), { fileQuery: 'code-editor', line: 42 });
  assert.deepEqual(parseQuickOpenQuery('src/client/index.tsx:128:15'), {
    fileQuery: 'src/client/index.tsx',
    line: 128,
    column: 15,
  });
  assert.deepEqual(parseQuickOpenQuery(':88'), { fileQuery: '', line: 88 });
  assert.deepEqual(parseQuickOpenQuery(':88:4'), { fileQuery: '', line: 88, column: 4 });
  assert.deepEqual(parseQuickOpenQuery('file.ts:0'), { fileQuery: 'file.ts' });
});

test('fuzzyMatchPath rewards basename, boundary, and consecutive matches and returns highlight indices', () => {
  const exactBase = fuzzyMatchPath('qop', 'src/components/QuickOpenPalette.tsx');
  const scattered = fuzzyMatchPath('qop', 'src/query/other/path.ts');
  assert.ok(exactBase, 'should match QuickOpenPalette via CamelCase initials');
  assert.ok(scattered, 'should match scattered path');
  assert.ok(
    exactBase.score > scattered.score,
    `basename CamelCase match (${exactBase.score}) should outrank scattered (${scattered.score})`,
  );

  assert.equal(fuzzyMatchPath('zzz', 'src/index.ts'), null);

  const segs = splitHighlightSegments('QuickOpen.tsx', [0, 5, 6]);
  assert.deepEqual(segs, [
    { text: 'Q', hit: true },
    { text: 'uick', hit: false },
    { text: 'Op', hit: true },
    { text: 'en.tsx', hit: false },
  ]);
});

test('rankQuickOpenCandidates prioritizes Open -> Pinned -> Git modified -> remaining files on empty query and ranks fuzzy matches', () => {
  const rankedEmpty = rankQuickOpenCandidates({
    files: [
      'src/z-plain.ts',
      'src/a-plain.ts',
      'src/git-mod.ts',
      'src/pinned.ts',
      'src/open-tab.ts',
      'src/active-tab.ts',
    ],
    openPaths: ['src/open-tab.ts', 'src/active-tab.ts'],
    activePath: 'src/active-tab.ts',
    dirtyPaths: new Set(['src/open-tab.ts']),
    pinnedPaths: ['src/pinned.ts'],
    gitStatusByPath: new Map([['src/git-mod.ts', 'M']]),
    query: '',
  });

  assert.deepEqual(
    rankedEmpty.map((i) => i.path),
    [
      'src/active-tab.ts',
      'src/open-tab.ts',
      'src/pinned.ts',
      'src/git-mod.ts',
      'src/a-plain.ts',
      'src/z-plain.ts',
    ],
  );
  assert.equal(rankedEmpty[1]?.isDirty, true);
  assert.equal(rankedEmpty[2]?.isPinned, true);
  assert.equal(rankedEmpty[3]?.gitStatus, 'M');

  const rankedQuery = rankQuickOpenCandidates({
    files: [
      'docs/quick-notes.md',
      'src/client/QuickOpenPalette.tsx',
      'src/client/quick-open-utils.ts',
    ],
    openPaths: [],
    activePath: null,
    dirtyPaths: new Set(),
    pinnedPaths: [],
    gitStatusByPath: new Map(),
    query: 'qopal:35',
  });
  assert.equal(rankedQuery[0]?.path, 'src/client/QuickOpenPalette.tsx');
});

test('worker fs.listAllFiles skips IGNORED_DIRS and respects maxFiles truncation', async () => {
  const workerPath = join(PLUGIN_ROOT, 'worker/index.mjs');
  const child = fork(workerPath, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  const mockFs = new Map<string, 'file' | 'dir'>([
    ['README.md', 'file'],
    ['src', 'dir'],
    ['src/index.ts', 'file'],
    ['src/components', 'dir'],
    ['src/components/App.tsx', 'file'],
    ['node_modules', 'dir'],
    ['node_modules/pkg', 'dir'],
    ['node_modules/pkg/index.js', 'file'],
    ['.git', 'dir'],
    ['.git/objects', 'dir'],
    ['.git/objects/abc', 'file'],
    ['dist', 'dir'],
    ['dist/bundle.js', 'file'],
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

      if (method === 'readdir') {
        const dir = String(params.path || '').replace(/^\/+|\/+$/gu, '');
        const prefix = dir ? `${dir}/` : '';
        const entries: { name: string; isDirectory: boolean }[] = [];
        for (const [k, kind] of mockFs.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (!rest || rest.includes('/')) continue;
          entries.push({ name: rest, isDirectory: kind === 'dir' });
        }
        return replyOk(entries);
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
    new Promise<Record<string, unknown>>((resolvePromise, rejectPromise) => {
      const id = `req-${++seq}`;
      pendingCalls.set(id, {
        resolve: (v) => resolvePromise((v ?? {}) as Record<string, unknown>),
        reject: rejectPromise,
      });
      child.send({ id, method, params });
    });

  try {
    const full = await callWorker('fs.listAllFiles', { maxFiles: 100 });
    assert.equal(full.truncated, false);
    assert.deepEqual(full.files, ['README.md', 'src/index.ts', 'src/components/App.tsx']);

    const capped = await callWorker('fs.listAllFiles', { maxFiles: 2 });
    assert.equal(capped.truncated, true);
    assert.equal(Array.isArray(capped.files) ? capped.files.length : 0, 2);
  } finally {
    child.kill();
  }
});

test('worker fs.listAllFiles propagates root readdir failure instead of returning empty list', async () => {
  const workerPath = join(PLUGIN_ROOT, 'worker/index.mjs');
  const child = fork(workerPath, [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  child.on('message', (raw: unknown) => {
    const msg = raw as Record<string, unknown>;
    if (msg.kind === 'host-call') {
      child.send({
        kind: 'host-result',
        id: String(msg.id),
        ok: false,
        error: { code: 'EACCES', message: 'Workspace root unreadable' },
      });
      return;
    }
    if (typeof msg.id === 'string' && typeof msg.ok === 'boolean') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(String((msg.error as { message?: string })?.message || 'error')));
    }
  });

  try {
    await assert.rejects(
      new Promise((res, rej) => {
        pending.set('req-root-err', { resolve: res, reject: rej });
        child.send({ id: 'req-root-err', method: 'fs.listAllFiles', params: {} });
      }),
      /Workspace root unreadable/,
    );
  } finally {
    child.kill();
  }
});

test('Quick Open links the combobox to its listbox and opens the keyboard-selected file at :line:col', async (t) => {
  const dom = new Window();
  const bindings = {
    React, // Node 下 tsx 可能使用经典 JSX 转换。
    window: dom,
    document: dom.document,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = Object.keys(bindings).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  t.after(() => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    dom.close();
  });
  Object.assign(globalThis, bindings);

  // React DOM 初始化时检测浏览器环境；插件 TSX 由 tsx 加载，沿用插件自身的模块解析。
  const { createRoot } = await import('react-dom/client');
  const paletteUrl = pathToFileURL(join(PLUGIN_ROOT, 'src/client/QuickOpenPalette.tsx')).href;
  const projectId = 'quick-open-test';
  const openFileSurface = t.mock.fn();
  const props = {
    pluginId: 'community.code-explorer-ide',
    slotId: 'ide-header-actions',
    contributionId: 'quick-open',
    projectId,
    sdk: {
      worker: {
        call: async (method: string) => {
          if (method === 'git.status') return { files: [] };
          assert.equal(method, 'fs.listAllFiles');
          return { files: ['src/AppB.ts', 'README.md', 'src/AppA.ts'], truncated: false };
        },
      },
    },
    actions: {
      useEditorTabs: () => ({ state: { tabs: [], activePath: null } }),
      usePinnedFiles: () => [[], () => {}],
      subscribeQuickOpen: () => () => {},
      openFileSurface,
    },
  };
  const { QuickOpenPalette } = (await import(paletteUrl)) as {
    QuickOpenPalette: ComponentType<typeof props>;
  };
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  try {
    await act(async () => root.render(createElement(QuickOpenPalette, props)));
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
    assert.ok(trigger);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    await act(async () => trigger.click());
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');
    const dialog = document.body.querySelector('[role="dialog"][aria-modal="true"]');
    assert.ok(dialog);
    const input = dialog.querySelector<HTMLInputElement>('input[role="combobox"]');
    const list = dialog.querySelector('[role="listbox"]');
    assert.ok(input && list);
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    assert.ok(list.id);
    assert.equal(input.getAttribute('aria-controls'), list.id);
    assert.equal(list.querySelectorAll('[role="option"]').length, 3);

    // 通过原型 setter 模拟用户输入，避免同步更新 React 内部的 value tracker。
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
    assert.ok(setValue);
    await act(async () => {
      setValue.call(input, 'app:42:7');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const assertSelection = (index: number) => {
      const options = Array.from(list.querySelectorAll('[role="option"]'));
      assert.equal(options.length, 2);
      assert.match(options[0]?.textContent ?? '', /AppA\.ts/);
      assert.match(options[1]?.textContent ?? '', /AppB\.ts/);
      for (const [i, option] of options.entries()) {
        assert.equal(option.getAttribute('aria-selected'), String(i === index));
      }
      const active = input.getAttribute('aria-activedescendant');
      assert.ok(active);
      assert.ok(
        document.getElementById(active) === options[index],
        'active descendant must be the selected option',
      );
    };
    const press = (key: string) =>
      act(async () => {
        input.dispatchEvent(
          new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      });
    assertSelection(0);
    await press('ArrowDown');
    assertSelection(1);
    await press('Enter');
    assert.deepEqual(
      openFileSurface.mock.calls.map((call) => call.arguments),
      [['src/AppB.ts', 42, 7, projectId]],
    );
    assert.equal(document.body.querySelector('[role="dialog"]'), null);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  } finally {
    await act(async () => root.unmount());
  }
});

test('P0-3 static contract: manifest, CSS tokens, zero native dialogs, and Monaco editorActionRequest wiring', () => {
  const manifest = JSON.parse(readFileSync(join(PLUGIN_ROOT, 'atelier-plugin.json'), 'utf-8')) as {
    activationEvents: string[];
    contributes: {
      slots: Array<{ slot: string; id: string }>;
      commands: Array<{ id: string }>;
    };
  };
  assert.ok(manifest.activationEvents.includes('onSlot:ide-header-actions'));
  assert.ok(manifest.activationEvents.includes('onCommand:quick-open'));
  assert.ok(
    manifest.contributes.slots.some(
      (s) => s.slot === 'ide-header-actions' && s.id === 'quick-open',
    ),
  );
  assert.ok(manifest.contributes.commands.some((c) => c.id === 'quick-open'));

  const quickOpenDir = join(PLUGIN_ROOT, 'src/client/quick-open');
  const quickOpenSrc = [
    readFileSync(join(PLUGIN_ROOT, 'src/client/QuickOpenPalette.tsx'), 'utf-8'),
    ...readdirSync(quickOpenDir)
      .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
      .sort()
      .map((f) => readFileSync(join(quickOpenDir, f), 'utf-8')),
  ].join('\n');
  assert.equal(/\bwindow\.(prompt|confirm|alert)\b/.test(quickOpenSrc), false);

  const codeViewerDir = join(PLUGIN_ROOT, 'src/client/code-viewer');
  const codeViewerSrc = [
    readFileSync(join(PLUGIN_ROOT, 'src/client/CodeViewerSurface.tsx'), 'utf-8'),
    ...readdirSync(codeViewerDir)
      .filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'))
      .sort()
      .map((f) => readFileSync(join(codeViewerDir, f), 'utf-8')),
  ].join('\n');
  assert.ok(codeViewerSrc.includes("triggerEditorAction('find')"));
  assert.ok(codeViewerSrc.includes("triggerEditorAction('replace')"));
  assert.ok(codeViewerSrc.includes('editorActionRequest={editorActionRequest}'));

  const monacoSrc = readFileSync(
    resolve(REPO_ROOT, 'frontend/src/components/code/monaco/use-monaco-actions.ts'),
    'utf-8',
  );
  assert.ok(monacoSrc.includes("'actions.find'"));
  assert.ok(monacoSrc.includes("'editor.action.startFindReplaceAction'"));

  const css = readdirSync(join(PLUGIN_ROOT, 'src/client/styles'))
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(PLUGIN_ROOT, 'src/client/styles', f), 'utf-8'))
    .join('\n');
  const definedVars = new Set(Array.from(css.matchAll(/(--ce-[a-z0-9-]+)\s*:/gi), (m) => m[1]));
  const usedVars = new Set(Array.from(css.matchAll(/var\((--ce-[a-z0-9-]+)\)/gi), (m) => m[1]));
  for (const v of usedVars) {
    assert.ok(definedVars.has(v), `Undefined CSS token referenced in styles.css: ${v}`);
  }
});

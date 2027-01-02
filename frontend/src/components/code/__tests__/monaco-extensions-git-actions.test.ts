/**
 * @file 验证行内 Git Blame 扩展装饰、异步模型水合、非 Git 仓库缓存与 Hover 卡片动作。
 * @implementation 覆盖 inlineGitBlameExtension 装饰清理、404 黑名单与非 Git 缓存、异步内容水合重调度、复制 Hash/查看 Commit Diff 动作及 syncSnapshot 动态插件保留。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('M4: inlineGitBlameExtension formats blame concisely, renders cursor decoration, and cleans up on dispose', async () => {
  const { createInlineGitBlameExtension, formatInlineGitBlame } =
    await import('@components/code/extensions/inline-git-blame');
  const now = 1_700_000_000_000 + 3 * 86_400_000;
  assert.equal(
    formatInlineGitBlame(
      {
        oid: 'a'.repeat(40),
        shortOid: 'aaaaaaa',
        author: 'Alice',
        authorTimeMs: 1_700_000_000_000,
        summary: 'feat: add inline blame',
        uncommitted: false,
      },
      now,
    ),
    'Alice, 3d ago • feat: add inline blame',
  );
  assert.equal(
    formatInlineGitBlame(
      {
        oid: '0'.repeat(40),
        shortOid: '0000000',
        author: 'Not Committed Yet',
        authorTimeMs: now,
        summary: '',
        uncommitted: true,
      },
      now,
    ),
    'You, Uncommitted changes',
  );

  const rendered: string[][] = [];
  let mountCb:
    | ((
        editor: import('monaco-editor').editor.IStandaloneCodeEditor,
      ) => import('monaco-editor').IDisposable)
    | undefined;
  const ext = createInlineGitBlameExtension({
    debounceMs: 5,
    fetchBlame: async (_pid, _path, line) => ({
      oid: 'b'.repeat(40),
      shortOid: 'bbbbbbb',
      author: 'Bob',
      authorTimeMs: Date.now() - 120_000,
      summary: `line ${line} update`,
      uncommitted: false,
    }),
  });
  const extSub = ext.activate({
    monaco: {} as typeof import('monaco-editor'),
    getActiveModelContext: () => ({ projectId: 'p1', filePath: 'src/app.ts' }),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 20,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const fakeEditor = {
    getModel: () => fakeModel,
    getPosition: () => ({ lineNumber: 4, column: 1 }),
    createDecorationsCollection: () => ({
      set: (next: Array<{ options?: { after?: { content?: string } } }>) => {
        rendered.push(next.map((d) => d.options?.after?.content ?? ''));
      },
      clear: () => {
        rendered.push([]);
      },
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const editorSub = mountCb?.(fakeEditor);
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(rendered.some((items) => items.length === 1 && items[0]?.includes('Bob')));
  editorSub?.dispose();
  assert.deepEqual(rendered[rendered.length - 1], []);
  extSub.dispose();
});

test('M4 audit: syncSnapshot preserves dynamic plugin:* extensions and inlineGitBlame only blacklists GIT_NOT_REPOSITORY 404', async () => {
  const { validatePluginEditorExtensions } =
    await import('@shared/editor-extensions/contributions');
  const { MonacoExtensionHost } = await import('@/app/editor-extensions/monaco-extension-host');
  const { createInlineGitBlameExtension, formatInlineGitBlame } =
    await import('@components/code/extensions/inline-git-blame');

  // 1. syncSnapshot must NOT deactivate dynamically mounted plugin:* contributions
  const validated = validatePluginEditorExtensions('demo.keep', 'sandboxed', [
    {
      id: 'snips',
      kind: 'snippet-pack',
      name: 'Keep Snippets',
      languages: ['typescript'],
      snippets: [{ prefix: 'klog', body: 'console.log($1);' }],
    },
  ]);
  const mockMonaco = {
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => ({ dispose() {} }),
    },
  } as unknown as typeof import('monaco-editor');

  const host = new MonacoExtensionHost([]);
  const sub = host.registerContributedExtensions(mockMonaco, validated.accepted);
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), true);
  host.syncSnapshot(mockMonaco, {
    projectId: 'p1',
    items: [],
    updatedAt: new Date().toISOString(),
  });
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), true);
  sub.dispose();
  assert.equal(host.isExtensionActive('plugin:demo.keep:snips'), false);

  // 2. Chinese locale formatting
  assert.equal(
    formatInlineGitBlame(
      {
        oid: '0'.repeat(40),
        shortOid: '0000000',
        author: 'Not Committed Yet',
        authorTimeMs: Date.now(),
        summary: '',
        uncommitted: true,
      },
      Date.now(),
      'zh-CN',
    ),
    '你，未提交更改',
  );

  // 3. FILE_UNAVAILABLE 404 must NOT poison projectId; GIT_NOT_REPOSITORY 404 MUST stop further calls
  const calls: string[] = [];
  let mountCb:
    | ((
        editor: import('monaco-editor').editor.IStandaloneCodeEditor,
      ) => import('monaco-editor').IDisposable)
    | undefined;
  let currentFile = 'deleted.ts';
  const ext = createInlineGitBlameExtension({
    debounceMs: 5,
    fetchBlame: async (_pid, path) => {
      calls.push(path);
      if (path === 'deleted.ts') {
        throw Object.assign(new Error('missing'), { status: 404, code: 'FILE_UNAVAILABLE' });
      }
      if (path === 'nongit.ts') {
        throw Object.assign(new Error('not repo'), { status: 404, code: 'GIT_NOT_REPOSITORY' });
      }
      return null;
    },
  });
  const extSub = ext.activate({
    monaco: {} as typeof import('monaco-editor'),
    getActiveModelContext: () => ({ projectId: 'p-blame', filePath: currentFile }),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });
  let cursorHandler: (() => void) | undefined;
  const fakeEditor = {
    getModel: () => ({
      isDisposed: () => false,
      getVersionId: () => 1,
      getLineCount: () => 5,
      getLineMaxColumn: () => 10,
      onDidChangeContent: () => ({ dispose() {} }),
    }),
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    onDidChangeCursorPosition: (fn: () => void) => {
      cursorHandler = fn;
      return { dispose() {} };
    },
    createDecorationsCollection: () => ({ set: () => {}, clear: () => {} }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const edSub = mountCb?.(fakeEditor);
  await new Promise((r) => setTimeout(r, 25));
  currentFile = 'existing.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(calls, ['deleted.ts', 'existing.ts']);

  currentFile = 'nongit.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  currentFile = 'after-nongit.ts';
  cursorHandler?.();
  await new Promise((r) => setTimeout(r, 25));
  assert.deepEqual(calls, ['deleted.ts', 'existing.ts', 'nongit.ts']);

  edSub?.dispose();
  extSub.dispose();
});

test('inlineGitBlame reschedules after async model content hydration and getModelLspContext resolves non-LSP atelier URIs', async () => {
  const { createInlineGitBlameExtension } =
    await import('@components/code/extensions/inline-git-blame');
  const { getModelLspContext } = await import('@components/code/monaco-lsp-bridge');

  // 1. Non-LSP model (never passed to attachModelToBackendLsp) still resolves projectId & filePath via atelier:// URI
  const nonLspModel = {
    uri: {
      scheme: 'atelier',
      authority: encodeURIComponent('proj-docs'),
      path: '/docs/README.md',
    },
  } as unknown as import('monaco-editor').editor.ITextModel;
  assert.deepEqual(getModelLspContext(nonLspModel), {
    projectId: 'proj-docs',
    filePath: 'docs/README.md',
  });

  // 2. Async file load triggers onDidChangeContent right after mount; blame must reschedule and render
  const contentListeners: Array<() => void> = [];
  let versionId = 1;
  let rendered: unknown[] = [];
  let fetchCalls = 0;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-1', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => versionId,
    getLineCount: () => 20,
    getLineMaxColumn: () => 24,
    onDidChangeContent: (cb: () => void) => {
      contentListeners.push(cb);
      return { dispose() {} };
    },
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 12, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set(next: unknown[]) {
        rendered = next;
      },
      clear() {
        rendered = [];
      },
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 15,
    fetchBlame: async () => {
      fetchCalls += 1;
      return {
        oid: '1234567890abcdef1234567890abcdef12345678',
        shortOid: '1234567',
        author: 'Alice',
        authorTimeMs: Date.now() - 3600_000,
        summary: 'fix: hydrate blame',
        uncommitted: false,
      };
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: { TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 } },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    // Simulate async file content arriving 5ms after mount (canceling initial timer)
    await new Promise((r) => setTimeout(r, 5));
    versionId += 1;
    for (const fn of contentListeners) fn();

    // Wait for rescheduled debounced query to finish
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(fetchCalls, 1);
    assert.equal(rendered.length, 1);
    assert.equal(
      (rendered[0] as { options?: { showIfCollapsed?: boolean } }).options?.showIfCollapsed,
      true,
    );
  } finally {
    disposable.dispose();
  }
});

test('inlineGitBlame caches non-Git project on 200 { blame: null, isRepository: false } and skips further cursor requests', async () => {
  const { createInlineGitBlameExtension } =
    await import('@components/code/extensions/inline-git-blame');
  const { getModelLspContext } = await import('@components/code/monaco-lsp-bridge');

  const cursorListeners: Array<() => void> = [];
  let lineNumber = 1;
  let fetchCalls = 0;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-nongit', path: '/index.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 20,
    getLineMaxColumn: () => 24,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber, column: 1 }),
    onDidChangeCursorPosition: (cb: () => void) => {
      cursorListeners.push(cb);
      return { dispose() {} };
    },
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set() {},
      clear() {},
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => {
      fetchCalls += 1;
      return { blame: null, isRepository: false };
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: { TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 } },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(fetchCalls, 1);

    // Move cursor to another line; non-Git project must not trigger a second request
    lineNumber = 5;
    for (const fn of cursorListeners) fn();
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(fetchCalls, 1);
  } finally {
    disposable.dispose();
  }
});

test('inlineGitBlame provides hover commit card at end-of-line with copy-hash command and disposes cleanly', async () => {
  const mod = (await import('@components/code/extensions/inline-git-blame')) as Record<
    string,
    unknown
  >;
  const { createInlineGitBlameExtension } =
    await import('@components/code/extensions/inline-git-blame');
  const { getModelLspContext } = await import('@components/code/monaco-lsp-bridge');

  assert.equal(
    typeof mod.formatInlineGitBlameHoverMarkdown,
    'function',
    'formatInlineGitBlameHoverMarkdown should be exported',
  );
  const formatHover = mod.formatInlineGitBlameHoverMarkdown as (
    blame: {
      oid: string;
      shortOid: string;
      author: string;
      authorTimeMs: number;
      summary: string;
      uncommitted: boolean;
    },
    nowMs?: number,
    locale?: string,
    options?: { copyCommandId?: string },
  ) => string;

  const sampleBlame = {
    oid: 'abcdef1234567890abcdef1234567890abcdef12',
    shortOid: 'abcdef1',
    author: 'Alice [Core]',
    authorTimeMs: Date.UTC(2026, 11, 22, 10, 0, 0),
    summary: 'fix(ide): handle `non-git` [repo]',
    uncommitted: false,
  };
  const zhCard = formatHover(sampleBlame, Date.UTC(2026, 11, 22, 12, 0, 0), 'zh-CN', {
    copyCommandId: 'atelier.inlineGitBlame.copyOid',
  });
  assert.match(zhCard, /abcdef1/);
  assert.match(zhCard, /abcdef1234567890abcdef1234567890abcdef12/);
  assert.match(zhCard, /复制 Hash/);
  assert.match(zhCard, /command:atelier\.inlineGitBlame\.copyOid/);
  assert.ok(!zhCard.includes('[repo]'), 'brackets in summary should be escaped');

  const uncommittedZh = formatHover(
    { ...sampleBlame, uncommitted: true },
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
  );
  assert.match(uncommittedZh, /未提交更改/);

  let hoverDisposed = false;
  let cmdDisposed = false;
  let registeredProvider:
    | {
        provideHover: (
          m: unknown,
          pos: { lineNumber: number; column: number },
        ) => { contents: Array<{ value: string; isTrusted?: boolean }> } | null;
      }
    | undefined;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-hover', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 25,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 3, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({
      set() {},
      clear() {},
    }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => ({ blame: sampleBlame, isRepository: true }),
  });

  const disposable = ext.activate({
    monaco: {
      editor: {
        TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
        registerCommand: () => ({
          dispose() {
            cmdDisposed = true;
          },
        }),
      },
      languages: {
        registerHoverProvider: (_lang: string, provider: typeof registeredProvider) => {
          registeredProvider = provider;
          return {
            dispose() {
              hoverDisposed = true;
            },
          };
        },
      },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(registeredProvider, 'hover provider should be registered');
    // Hovering mid-line should not clutter normal symbol hovers
    assert.equal(registeredProvider.provideHover(model, { lineNumber: 3, column: 5 }), null);
    // Hovering on another line should return null
    assert.equal(registeredProvider.provideHover(model, { lineNumber: 4, column: 25 }), null);
    // Hovering at end of line (where inline blame hint sits) returns commit card
    const hover = registeredProvider.provideHover(model, { lineNumber: 3, column: 25 });
    assert.ok(hover && hover.contents.length === 1);
    const firstContent = hover.contents[0];
    assert.ok(firstContent);
    assert.equal(firstContent.isTrusted, true);
    assert.match(firstContent.value, /abcdef1/);
  } finally {
    disposable.dispose();
  }
  assert.equal(hoverDisposed, true);
  assert.equal(cmdDisposed, true);
});

test('inlineGitBlame hover card includes View Commit Diff command and invokes onOpenCommitDiff', async () => {
  const {
    createInlineGitBlameExtension,
    formatInlineGitBlameHoverMarkdown,
    OPEN_COMMIT_DIFF_COMMAND_ID,
  } = await import('@components/code/extensions/inline-git-blame');
  const { getModelLspContext } = await import('@components/code/monaco-lsp-bridge');

  const sampleBlame = {
    oid: 'abcdef1234567890abcdef1234567890abcdef12',
    shortOid: 'abcdef1',
    author: 'Alice',
    authorTimeMs: Date.UTC(2026, 11, 22, 10, 0, 0),
    summary: 'feat(ide): add commit diff link',
    uncommitted: false,
  };

  const zhCard = formatInlineGitBlameHoverMarkdown(
    sampleBlame,
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
    {
      copyCommandId: 'atelier.inlineGitBlame.copyOid',
      openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID,
    },
  );
  assert.match(zhCard, /查看提交 Diff/);
  assert.match(zhCard, /command:atelier\.inlineGitBlame\.openCommitDiff/);

  const enCard = formatInlineGitBlameHoverMarkdown(
    sampleBlame,
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'en-US',
    {
      copyCommandId: 'atelier.inlineGitBlame.copyOid',
      openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID,
    },
  );
  assert.match(enCard, /View Commit Diff/);

  const uncommittedCard = formatInlineGitBlameHoverMarkdown(
    { ...sampleBlame, uncommitted: true },
    Date.UTC(2026, 11, 22, 12, 0, 0),
    'zh-CN',
    { openDiffCommandId: OPEN_COMMIT_DIFF_COMMAND_ID },
  );
  assert.doesNotMatch(uncommittedCard, /查看提交 Diff/);

  const registeredCommands = new Map<string, (accessor: unknown, ...args: unknown[]) => void>();
  let openDiffDisposed = false;
  let openedOid: string | null = null;
  let registeredProvider:
    | {
        provideHover: (
          m: unknown,
          pos: { lineNumber: number; column: number },
        ) => { contents: Array<{ value: string; isTrusted?: boolean }> } | null;
      }
    | undefined;

  const model = {
    uri: { scheme: 'atelier', authority: 'proj-diff', path: '/src/app.ts' },
    isDisposed: () => false,
    getVersionId: () => 1,
    getLineCount: () => 10,
    getLineMaxColumn: () => 25,
    onDidChangeContent: () => ({ dispose() {} }),
  };
  const editor = {
    getModel: () => model,
    getPosition: () => ({ lineNumber: 2, column: 1 }),
    onDidChangeCursorPosition: () => ({ dispose() {} }),
    onDidChangeModel: () => ({ dispose() {} }),
    createDecorationsCollection: () => ({ set() {}, clear() {} }),
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const ext = createInlineGitBlameExtension({
    debounceMs: 10,
    fetchBlame: async () => ({ blame: sampleBlame, isRepository: true }),
    onOpenCommitDiff: (oid) => {
      openedOid = oid;
    },
  });

  const disposable = ext.activate({
    monaco: {
      editor: {
        TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 },
        registerCommand: (id: string, handler: (accessor: unknown, ...args: unknown[]) => void) => {
          registeredCommands.set(id, handler);
          return {
            dispose() {
              if (id === OPEN_COMMIT_DIFF_COMMAND_ID) openDiffDisposed = true;
            },
          };
        },
      },
      languages: {
        registerHoverProvider: (_lang: string, provider: typeof registeredProvider) => {
          registeredProvider = provider;
          return { dispose() {} };
        },
      },
    } as unknown as typeof import('monaco-editor'),
    getActiveModelContext: (m) => getModelLspContext(m),
    getSettings: () => ({}),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => cb(editor),
  });

  try {
    await new Promise((r) => setTimeout(r, 35));
    assert.ok(registeredProvider);
    const hover = registeredProvider.provideHover(model, { lineNumber: 2, column: 25 });
    assert.ok(hover && hover.contents[0]);
    assert.match(hover.contents[0].value, /atelier\.inlineGitBlame\.openCommitDiff/);

    const handler = registeredCommands.get(OPEN_COMMIT_DIFF_COMMAND_ID);
    assert.ok(handler, 'openCommitDiff command should be registered');
    handler(null, sampleBlame.oid);
    assert.equal(openedOid, sampleBlame.oid);
  } finally {
    disposable.dispose();
  }
  assert.equal(openDiffDisposed, true);
});

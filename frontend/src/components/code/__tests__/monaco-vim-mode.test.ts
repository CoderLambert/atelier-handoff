/**
 * @file Monaco Vim/Nvim 键位桥接与生命周期单元测试。
 * @implementation 通过依赖注入的 mock monaco-vim 模块验证 Nvim Ex 命令、LSP/诊断/历史导航与 Space Leader 映射、多实例隔离与异步挂载取消。
 * @updated 2026-12-23T04:00:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMonacoVimModule,
  mountMonacoVimMode,
  registerAtelierNvimBindings,
  scrollEditorCursorTo,
  type AtelierVimCallbacks,
  type MonacoVimAdapterLike,
  type MonacoVimApiLike,
  type MonacoVimEditorLike,
  type MonacoVimModuleLike,
} from '../monaco-vim-mode';
import {
  defaultResolvedVimExtensionOptions,
  resolveVimExtensionOptionsFromSnapshot,
} from '../monaco-vim-extensions';
import {
  buildActiveVimCheatsheet,
  filterVimCheatsheetEntries,
} from '../../../../../shared/editor-extensions/vim-cheatsheet';

interface RecordedMapping {
  readonly keys: string;
  readonly type: string;
  readonly name: string;
  readonly extra?: Record<string, unknown>;
}

function createFakeVimHarness() {
  const exHandlers = new Map<string, (cm: MonacoVimAdapterLike) => void>();
  const actions = new Map<string, (cm: MonacoVimAdapterLike) => void>();
  const mappings: RecordedMapping[] = [];
  const unmapped: Array<{ keys: string; ctx?: string }> = [];
  const adapters: Array<{
    editor: MonacoVimEditorLike;
    statusBarNode: HTMLElement | null;
    disposed: boolean;
  }> = [];

  const vimApi: MonacoVimApiLike = {
    unmap(lhs, ctx) {
      unmapped.push({ keys: lhs, ctx });
    },
    defineEx(name, _prefix, fn) {
      exHandlers.set(name, fn);
    },
    defineAction(name, fn) {
      actions.set(name, fn);
    },
    mapCommand(keys, type, name, _args, extra) {
      mappings.push({ keys, type, name, extra });
    },
  };

  const vimModule: MonacoVimModuleLike = {
    VimMode: { Vim: vimApi },
    initVimMode(editor, statusBarNode): MonacoVimAdapterLike {
      const record = { editor, statusBarNode: statusBarNode ?? null, disposed: false };
      adapters.push(record);
      return {
        editor,
        dispose() {
          record.disposed = true;
        },
      };
    },
  };

  const triggerKey = (keys: string, editor: MonacoVimEditorLike, ctx?: 'normal' | 'visual') => {
    const mapping = mappings.find(
      (item) => item.keys === keys && (!ctx || item.extra?.context === ctx),
    );
    assert.ok(mapping, `Expected mapping for ${keys}`);
    const action = actions.get(mapping.name);
    assert.ok(action, `Expected action ${mapping.name} for ${keys}`);
    action({ editor, dispose() {} });
  };

  const triggerEx = (name: string, editor: MonacoVimEditorLike) => {
    const handler = exHandlers.get(name);
    assert.ok(handler, `Expected Ex handler for :${name}`);
    handler({ editor, dispose() {} });
  };

  return {
    vimApi,
    vimModule,
    exHandlers,
    actions,
    mappings,
    unmapped,
    adapters,
    triggerKey,
    triggerEx,
  };
}

function createFakeEditor() {
  const executed: string[] = [];
  const availableActions = new Set([
    'editor.action.revealDefinition',
    'atelier.goToImplementation',
    'atelier.goToTypeDefinition',
    'editor.action.goToReferences',
    'editor.action.showHover',
    'atelier.prevDiagnostic',
    'atelier.nextDiagnostic',
  ]);
  const editor: MonacoVimEditorLike = {
    focus() {},
    getAction(id) {
      if (!availableActions.has(id)) return null;
      return {
        run() {
          executed.push(id);
          return Promise.resolve();
        },
      };
    },
    trigger(_source, handlerId) {
      executed.push(`trigger:${handlerId}`);
    },
  };
  return { editor, executed, availableActions };
}

test('registers Nvim LSP, diagnostic, history, leader, and Ex bindings idempotently', async () => {
  const harness = createFakeVimHarness();
  const { editor, executed } = createFakeEditor();
  const events: string[] = [];
  const callbacks: AtelierVimCallbacks = {
    onSave: () => {
      events.push('save');
    },
    onFindReferences: () => {
      events.push('find-refs');
    },
    onVimCommand: (cmd) => {
      events.push(`cmd:${cmd}`);
    },
  };

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => callbacks,
    loadModule: async () => harness.vimModule,
  });
  assert.equal(await handle.ready, true);

  // Calling registerAtelierNvimBindings again on the same Vim API is idempotent.
  const mappingCountBefore = harness.mappings.length;
  registerAtelierNvimBindings(harness.vimApi);
  assert.equal(harness.mappings.length, mappingCountBefore);

  // Unmaps default <Space> motion so <Space> acts as leader.
  assert.ok(harness.unmapped.some((entry) => entry.keys === '<Space>' && entry.ctx === undefined));

  // Normal-mode LSP & diagnostics
  harness.triggerKey('gd', editor);
  harness.triggerKey('gI', editor);
  harness.triggerKey('gy', editor);
  harness.triggerKey('gr', editor);
  harness.triggerKey('K', editor, 'normal');
  harness.triggerKey('[d', editor);
  harness.triggerKey(']d', editor);

  assert.deepEqual(executed, [
    'editor.action.revealDefinition',
    'atelier.goToImplementation',
    'atelier.goToTypeDefinition',
    'editor.action.goToReferences',
    'editor.action.showHover',
    'atelier.prevDiagnostic',
    'atelier.nextDiagnostic',
  ]);
  assert.deepEqual(events, []);

  // History navigation & <Space> leader workbench shortcuts
  harness.triggerKey('<C-o>', editor);
  harness.triggerKey('<C-i>', editor);
  harness.triggerKey('<Space>ff', editor);
  harness.triggerKey('<Space>fg', editor);
  harness.triggerKey('<Space>e', editor);

  // Ex commands
  harness.triggerEx('write', editor);
  harness.triggerEx('wall', editor);
  harness.triggerEx('quit', editor);

  assert.deepEqual(events, [
    'cmd:nav-back',
    'cmd:nav-forward',
    'cmd:quick-open',
    'cmd:workspace-search',
    'cmd:focus-explorer',
    'save',
    'cmd:save-all',
    'cmd:close-tab',
  ]);

  handle.dispose();
  assert.equal(harness.adapters[0]?.disposed, true);
});

test(':wq awaits onSave before issuing close-tab', async () => {
  const harness = createFakeVimHarness();
  const { editor } = createFakeEditor();
  const order: string[] = [];
  let resolveSave: () => void = () => {};

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: () =>
        new Promise<void>((resolve) => {
          order.push('save:start');
          resolveSave = () => {
            order.push('save:done');
            resolve();
          };
        }),
      onVimCommand: (cmd) => {
        order.push(`cmd:${cmd}`);
      },
    }),
    loadModule: async () => harness.vimModule,
  });
  await handle.ready;

  harness.triggerEx('wq', editor);
  assert.deepEqual(order, ['save:start']);
  resolveSave();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(order, ['save:start', 'save:done', 'cmd:close-tab']);

  handle.dispose();
});

test('routes callbacks per editor instance and ignores callbacks after dispose', async () => {
  const harness = createFakeVimHarness();
  const first = createFakeEditor();
  const second = createFakeEditor();
  const hits: string[] = [];

  const h1 = mountMonacoVimMode({
    editor: first.editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: () => {
        hits.push('first');
      },
    }),
    loadModule: async () => harness.vimModule,
  });
  const h2 = mountMonacoVimMode({
    editor: second.editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: () => {
        hits.push('second');
      },
    }),
    loadModule: async () => harness.vimModule,
  });
  await Promise.all([h1.ready, h2.ready]);

  harness.triggerEx('write', first.editor);
  harness.triggerEx('write', second.editor);
  assert.deepEqual(hits, ['first', 'second']);

  h1.dispose();
  harness.triggerEx('write', first.editor);
  harness.triggerEx('write', second.editor);
  assert.deepEqual(hits, ['first', 'second', 'second']);

  h2.dispose();
});

test('cancels in-flight lazy import cleanly when disposed before resolution', async () => {
  const harness = createFakeVimHarness();
  const { editor } = createFakeEditor();
  let resolveModule: (mod: MonacoVimModuleLike) => void = () => {};

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({}),
    loadModule: () =>
      new Promise<MonacoVimModuleLike>((resolve) => {
        resolveModule = resolve;
      }),
  });

  handle.dispose();
  resolveModule(harness.vimModule);
  assert.equal(await handle.ready, false);
  assert.equal(harness.adapters.length, 0);
});

test(':wq does not close tab when onSave returns false or rejects', async () => {
  const harness = createFakeVimHarness();
  const { editor } = createFakeEditor();
  const closedOnFalse: string[] = [];
  const closedOnReject: string[] = [];

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: async () => false,
      onVimCommand: (cmd) => {
        closedOnFalse.push(cmd);
      },
    }),
    loadModule: async () => harness.vimModule,
  });
  await handle.ready;

  harness.triggerEx('wq', editor);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(closedOnFalse, []);
  handle.dispose();

  const rejectHandle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: async () => {
        throw new Error('disk full');
      },
      onVimCommand: (cmd) => {
        closedOnReject.push(cmd);
      },
    }),
    loadModule: async () => harness.vimModule,
  });
  await rejectHandle.ready;

  harness.triggerEx('wq', editor);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(closedOnReject, []);
  rejectHandle.dispose();
});

test('extractMonacoVimModule preserves VimMode.Vim when VimMode is a class constructor function', () => {
  const harness = createFakeVimHarness();
  class FakeVimModeCtor {
    static Vim = harness.vimApi;
  }
  const extracted = extractMonacoVimModule({
    VimMode: FakeVimModeCtor,
    initVimMode: harness.vimModule.initVimMode,
  });
  assert.ok(extracted, 'Expected module to be extracted');
  assert.equal(
    extracted.VimMode?.Vim,
    harness.vimApi,
    'Expected static Vim API on VimMode constructor function to be extracted',
  );
});

test('Vim extensions respect live per-editor toggle options for gcc, gt/gT, Esc :noh, and clipboard registers', async () => {
  const registeredRegisters = new Map<
    string,
    { setText(text: string): void; toString(): string }
  >();
  const exExecuted: string[] = [];
  const harness = createFakeVimHarness();
  harness.vimApi.defineRegister = (name, reg) => {
    registeredRegisters.set(name, reg);
  };
  harness.vimApi.handleEx = (_cm, input) => {
    exExecuted.push(input);
  };
  const { editor, executed, availableActions } = createFakeEditor();
  availableActions.add('editor.action.commentLine');

  let liveOptions = {
    ...defaultResolvedVimExtensionOptions,
    relativeLineNumbers: true,
    commentOperator: true,
    systemClipboard: true,
    tabNavigation: true,
    escapeClearsSearch: true,
    insertEscapeSequence: 'off' as const,
  };
  const vimCommands: string[] = [];

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onVimCommand: (cmd) => vimCommands.push(cmd),
    }),
    getVimOptions: () => liveOptions,
    loadModule: async () => harness.vimModule,
  });
  await handle.ready;

  // Enabled state: gcc comments, gt/gT switch tabs, Esc clears search highlight
  harness.triggerKey('gcc', editor);
  assert.deepEqual(executed, ['editor.action.commentLine']);

  harness.triggerKey('gt', editor);
  harness.triggerKey('gT', editor);
  assert.deepEqual(vimCommands, ['next-tab', 'prev-tab']);

  harness.triggerKey('<Esc>', editor);
  assert.deepEqual(exExecuted, ['nohlsearch']);

  assert.ok(registeredRegisters.has('+'));
  assert.ok(registeredRegisters.has('*'));

  // Toggle options off dynamically without remounting -> handlers become no-ops
  liveOptions = {
    ...defaultResolvedVimExtensionOptions,
    relativeLineNumbers: false,
    commentOperator: false,
    systemClipboard: false,
    tabNavigation: false,
    escapeClearsSearch: false,
    insertEscapeSequence: 'off',
  };
  harness.triggerKey('gcc', editor);
  harness.triggerKey('gt', editor);
  harness.triggerKey('<Esc>', editor);
  assert.equal(executed.length, 1);
  assert.equal(vimCommands.length, 2);
  assert.equal(exExecuted.length, 1);

  handle.dispose();
});

test('zz / zt / zb call public Monaco scroll APIs instead of broken upstream moveCurrentLineTo', () => {
  const calls: string[] = [];
  const editor: MonacoVimEditorLike = {
    focus() {},
    getAction() {
      return null;
    },
    trigger() {},
    getPosition: () => ({ lineNumber: 42, column: 1 }),
    revealLineInCenter: (line) => calls.push(`center:${line}`),
    getTopForLineNumber: (line) => (line - 1) * 20,
    getLayoutInfo: () => ({ height: 400 }),
    setScrollTop: (top) => calls.push(`scrollTop:${top}`),
  };

  scrollEditorCursorTo(editor, 'center');
  scrollEditorCursorTo(editor, 'top');
  scrollEditorCursorTo(editor, 'bottom');

  assert.deepEqual(calls, ['center:42', 'scrollTop:820', 'scrollTop:460']);
});

test('folding, move/indent, diagnostic nav, and search centering respect live options', async () => {
  const harness = createFakeVimHarness();
  const { editor, executed, availableActions } = createFakeEditor();
  for (const id of [
    'editor.toggleFold',
    'editor.fold',
    'editor.unfold',
    'editor.foldRecursively',
    'editor.unfoldRecursively',
    'editor.foldAll',
    'editor.unfoldAll',
    'editor.action.moveLinesDownAction',
    'editor.action.moveLinesUpAction',
    'editor.action.indentLines',
    'editor.action.outdentLines',
    'editor.action.nextMatchFindAction',
    'editor.action.previousMatchFindAction',
  ]) {
    availableActions.add(id);
  }
  const centered: number[] = [];
  editor.getPosition = () => ({ lineNumber: 12, column: 1 });
  editor.revealLineInCenter = (line) => centered.push(line);

  let liveOptions = {
    ...defaultResolvedVimExtensionOptions,
    folding: true,
    moveAndIndent: true,
    diagnosticNav: true,
    centerOnSearch: true,
  };

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({}),
    getVimOptions: () => liveOptions,
    loadModule: async () => harness.vimModule,
  });
  await handle.ready;

  harness.triggerKey('za', editor);
  harness.triggerKey('zc', editor);
  harness.triggerKey('zo', editor);
  harness.triggerKey('zM', editor);
  harness.triggerKey('zR', editor);
  harness.triggerKey('J', editor, 'visual');
  harness.triggerKey('K', editor, 'visual');
  harness.triggerKey('>', editor, 'visual');
  harness.triggerKey('<', editor, 'visual');
  harness.triggerKey('n', editor);
  harness.triggerKey('N', editor);
  harness.triggerKey('[d', editor);
  harness.triggerKey(']d', editor);

  assert.deepEqual(executed, [
    'editor.toggleFold',
    'editor.fold',
    'editor.unfold',
    'editor.foldAll',
    'editor.unfoldAll',
    'editor.action.moveLinesDownAction',
    'editor.action.moveLinesUpAction',
    'editor.action.indentLines',
    'editor.action.outdentLines',
    'editor.action.nextMatchFindAction',
    'editor.action.previousMatchFindAction',
    'atelier.prevDiagnostic',
    'atelier.nextDiagnostic',
  ]);
  assert.deepEqual(centered, [12, 12]);

  liveOptions = {
    ...liveOptions,
    folding: false,
    moveAndIndent: false,
    diagnosticNav: false,
    centerOnSearch: false,
  };
  executed.length = 0;
  centered.length = 0;

  harness.triggerKey('za', editor);
  harness.triggerKey('J', editor, 'visual');
  harness.triggerKey('[d', editor);
  harness.triggerKey('n', editor);
  assert.deepEqual(executed, ['editor.action.nextMatchFindAction']);
  assert.deepEqual(centered, []);

  handle.dispose();
});

test('resolveVimExtensionOptionsFromSnapshot maps extension items and settings cleanly', () => {
  const opts = resolveVimExtensionOptionsFromSnapshot({
    projectId: null,
    items: [
      {
        manifest: { id: 'builtin.vim-folding', kind: 'vim-extension' },
        effectiveEnabled: false,
        effectiveSettings: {},
      },
      {
        manifest: { id: 'builtin.vim-clipboard', kind: 'vim-extension' },
        effectiveEnabled: true,
        effectiveSettings: { unnamedplus: true },
      },
      {
        manifest: { id: 'builtin.vim-insert-escape', kind: 'vim-extension' },
        effectiveEnabled: true,
        effectiveSettings: { sequence: 'jj' },
      },
      {
        manifest: { id: 'builtin.vim-center-on-search', kind: 'vim-extension' },
        effectiveEnabled: true,
        effectiveSettings: {},
      },
    ],
  } as Parameters<typeof resolveVimExtensionOptionsFromSnapshot>[0]);

  assert.equal(opts.folding, false);
  assert.equal(opts.systemClipboard, true);
  assert.equal(opts.unnamedplus, true);
  assert.equal(opts.insertEscapeSequence, 'jj');
  assert.equal(opts.centerOnSearch, true);
  assert.equal(opts.relativeLineNumbers, true);
});

test('g? and <Space>? trigger open-vim-cheatsheet only when cheatsheet option is enabled', async () => {
  const harness = createFakeVimHarness();
  const { editor } = createFakeEditor();
  const cmds: string[] = [];
  let liveOptions = { ...defaultResolvedVimExtensionOptions, cheatsheet: true };

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({ onVimCommand: (cmd) => cmds.push(cmd) }),
    getVimOptions: () => liveOptions,
    loadModule: async () => harness.vimModule,
  });
  await handle.ready;

  harness.triggerKey('g?', editor, 'normal');
  harness.triggerKey('<Space>?', editor, 'normal');
  assert.deepEqual(cmds, ['open-vim-cheatsheet', 'open-vim-cheatsheet']);

  liveOptions = { ...liveOptions, cheatsheet: false };
  harness.triggerKey('g?', editor, 'normal');
  harness.triggerKey('<Space>?', editor, 'normal');
  assert.equal(cmds.length, 2);

  handle.dispose();
});

test('buildActiveVimCheatsheet dynamically reflects active Vim extensions, settings, and search filtering', () => {
  const snapshot = {
    projectId: null,
    items: [
      {
        manifest: { id: 'builtin.vim-folding', kind: 'vim-extension' },
        effectiveEnabled: false,
        effectiveSettings: {},
      },
      {
        manifest: { id: 'builtin.vim-insert-escape', kind: 'vim-extension' },
        effectiveEnabled: true,
        effectiveSettings: { sequence: 'jj' },
      },
      {
        manifest: { id: 'builtin.vim-clipboard', kind: 'vim-extension' },
        effectiveEnabled: true,
        effectiveSettings: { unnamedplus: true },
      },
    ],
  } as Parameters<typeof buildActiveVimCheatsheet>[0];

  const activeOnly = buildActiveVimCheatsheet(snapshot);
  assert.equal(activeOnly.categories.length, 4);
  assert.equal(
    activeOnly.entries.some((e) => e.extensionId === 'builtin.vim-folding'),
    false,
  );

  const escEntry = activeOnly.entries.find((e) => e.extensionId === 'builtin.vim-insert-escape');
  assert.deepEqual(escEntry?.keys, ['jj']);

  const clipEntry = activeOnly.entries.find((e) => e.extensionId === 'builtin.vim-clipboard');
  assert.ok(clipEntry?.keys.includes('y / p'));

  const withDisabled = buildActiveVimCheatsheet(snapshot, { includeDisabled: true });
  const foldingEntry = withDisabled.entries.find((e) => e.id === 'ext.folding.toggle');
  assert.equal(foldingEntry?.enabled, false);

  const byKey = filterVimCheatsheetEntries(withDisabled.entries, { query: 'za' });
  assert.equal(byKey.length, 1);
  assert.equal(byKey[0]?.id, 'ext.folding.toggle');

  const byCategoryAndZh = filterVimCheatsheetEntries(activeOnly.entries, {
    category: 'navigation',
    query: '诊断',
  });
  assert.equal(byCategoryAndZh.length, 1);
  assert.equal(byCategoryAndZh[0]?.id, 'ext.diagnosticNav');
});

test('systemClipboard + unnamedplus enables bidirectional OS clipboard sync without write-back loops', async () => {
  const registeredRegisters = new Map<
    string,
    { setText(text: string, linewise?: boolean, blockwise?: boolean): void; toString(): string }
  >();
  let unnamedText = '';
  const unnamedRegister = {
    keyBuffer: [''],
    linewise: false,
    blockwise: false,
    setText(text: string, linewise = false, blockwise = false) {
      unnamedText = text;
      this.linewise = Boolean(linewise);
      this.blockwise = Boolean(blockwise);
      this.keyBuffer = [text];
    },
    pushText(text: string) {
      unnamedText += text;
      this.keyBuffer = [unnamedText];
    },
    toString() {
      return unnamedText;
    },
  };

  const harness = createFakeVimHarness();
  harness.vimApi.defineRegister = (name, reg) => {
    registeredRegisters.set(name, reg);
  };
  harness.vimApi.getRegisterController = () => ({ unnamedRegister });

  const writtenToOs: string[] = [];
  let osClipboardContent = '';
  const fakeClipboard = {
    writeText: async (text: string) => {
      writtenToOs.push(text);
      osClipboardContent = text;
    },
    readText: async () => osClipboardContent,
  };

  const focusRef: { current: (() => void) | null } = { current: null };
  const { editor } = createFakeEditor();
  editor.onDidFocusEditorText = (listener) => {
    focusRef.current = listener;
    return {
      dispose() {
        focusRef.current = null;
      },
    };
  };

  let liveOptions = {
    ...defaultResolvedVimExtensionOptions,
    systemClipboard: true,
    unnamedplus: true,
  };

  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({}),
    getVimOptions: () => liveOptions,
    loadModule: async () => harness.vimModule,
    getClipboard: () => fakeClipboard,
  });
  await handle.ready;

  // 1. unnamedplus ON: standard yank (unnamedRegister.setText) syncs to OS clipboard + "+
  unnamedRegister.setText('const x = 1;\n', true, false);
  assert.deepEqual(writtenToOs, ['const x = 1;\n']);
  assert.equal(registeredRegisters.get('+')?.toString(), 'const x = 1;\n');

  // 2. External copy into OS clipboard -> editor focus hydrates both "+ and unnamedRegister without writing back
  osClipboardContent = 'copied-from-browser';
  focusRef.current?.();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(registeredRegisters.get('+')?.toString(), 'copied-from-browser');
  assert.equal(unnamedRegister.toString(), 'copied-from-browser');
  assert.equal(writtenToOs.length, 1, 'hydrating from OS must not trigger write-back');

  // 3. unnamedplus OFF: standard yank stays internal; "+y still writes to OS
  liveOptions = { ...liveOptions, unnamedplus: false };
  unnamedRegister.setText('internal-only', false, false);
  assert.equal(writtenToOs.length, 1);
  registeredRegisters.get('+')?.setText('explicit-plus', false, false);
  assert.deepEqual(writtenToOs, ['const x = 1;\n', 'explicit-plus']);

  // External focus with unnamedplus OFF updates "+ only, leaving unnamedRegister intact
  osClipboardContent = 'external-plus-only';
  focusRef.current?.();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(registeredRegisters.get('+')?.toString(), 'external-plus-only');
  assert.equal(unnamedRegister.toString(), 'internal-only');

  handle.dispose();
});

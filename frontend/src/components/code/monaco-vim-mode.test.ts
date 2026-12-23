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
  type AtelierVimCallbacks,
  type MonacoVimAdapterLike,
  type MonacoVimApiLike,
  type MonacoVimEditorLike,
  type MonacoVimModuleLike,
} from './monaco-vim-mode';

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

  const triggerKey = (keys: string, editor: MonacoVimEditorLike) => {
    const mapping = mappings.find((item) => item.keys === keys);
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

  return { vimApi, vimModule, exHandlers, actions, mappings, unmapped, adapters, triggerKey, triggerEx };
}

function createFakeEditor() {
  const executed: string[] = [];
  const availableActions = new Set([
    'editor.action.revealDefinition',
    'atelier.goToImplementation',
    'atelier.goToTypeDefinition',
    'atelier.findReferences',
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
  harness.triggerKey('K', editor);
  harness.triggerKey('[d', editor);
  harness.triggerKey(']d', editor);

  assert.deepEqual(executed, [
    'editor.action.revealDefinition',
    'atelier.goToImplementation',
    'atelier.goToTypeDefinition',
    'editor.action.showHover',
    'atelier.prevDiagnostic',
    'atelier.nextDiagnostic',
  ]);
  assert.deepEqual(events, ['find-refs']);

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
    'find-refs',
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
    getCallbacks: () => ({ onSave: () => { hits.push('first'); } }),
    loadModule: async () => harness.vimModule,
  });
  const h2 = mountMonacoVimMode({
    editor: second.editor,
    statusBarNode: null,
    getCallbacks: () => ({ onSave: () => { hits.push('second'); } }),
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
  const registeredRegisters = new Map<string, { setText(text: string): void; toString(): string }>();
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

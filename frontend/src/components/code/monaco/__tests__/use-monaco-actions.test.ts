/**
 * @file 验证 Monaco 工具栏动作的就绪时机、重复挂载与实例隔离。
 * @implementation 使用 React StrictMode、受控 LSP 回执和可替换模型，验证已确认挂载、跨模型保存锁、旧写入失败的同步隔离及 Vim 关闭回执。
 * @updated 2027-01-01T21:51:31+08:00
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, StrictMode, useEffect, useState } from 'react';
import { BUILTIN_EDITOR_EXTENSIONS } from '@shared/editor-extensions';
import { runSavePipeline } from '@components/code/monaco-mode-coordinator';
import { mountMonacoVimMode, type MonacoVimAdapterLike } from '@components/code/monaco-vim-mode';
import { publishEditorExtensionsSnapshot } from '@/app/editor-extensions/store';
import { createRoot } from 'react-dom/client';
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco-runtime';
import { useMonacoActions, type UseMonacoActionsParams } from '../use-monaco-actions';

type Request = NonNullable<UseMonacoActionsParams['editorActionRequest']>;

function Editor({ params }: { params: UseMonacoActionsParams }) {
  useMonacoActions(params);
  return null;
}

function mount(t: TestContext) {
  const win = new Window();
  const globals = { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  t.after(async () => {
    await act(async () => root.unmount());
    await win.happyDOM.close();
    for (const key of Object.keys(globals)) {
      const original = previous[key];
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  return root;
}

function paramsFor(
  editor: Monaco.editor.IStandaloneCodeEditor | null,
  request?: Request,
): UseMonacoActionsParams {
  return {
    editorMounted: Boolean(editor),
    monacoInstance: {} as PrunedMonaco,
    editorRef: { current: editor },
    monacoRef: { current: null },
    projectIdRef: { current: null },
    filePathRef: { current: 'a.ts' },
    lspHandleRef: { current: null },
    resolvedLanguageRef: { current: 'typescript' },
    readOnlyRef: { current: false },
    onSaveRef: { current: undefined },
    editorActionRequest: request,
  };
}

function textModel(value: string) {
  const model: Partial<Monaco.editor.ITextModel> = {
    isDisposed: () => false,
    getVersionId: () => 1,
    getValue: () => value,
    getLineCount: () => 1,
    getLineMaxColumn: () => value.length + 1,
    uri: { toString: () => value } as Monaco.Uri,
  };
  return model as Monaco.editor.ITextModel;
}

function gate() {
  let resolve: () => void = () => assert.fail('uninitialized gate');
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

test('auto-fix awaiting a response must not format a replacement model with the old path', async () => {
  let model = textModel('original');
  const requests: string[] = [];
  const started = gate();
  const reply = gate();
  const saving = runSavePipeline({
    editor: {
      getModel: () => model,
      getValue: () => model.getValue(),
      pushUndoStop: () => true,
      executeEdits: () => true,
    },
    projectId: 'switch',
    filePath: 'a.ts',
    monacoLanguage: 'typescript',
    snapshot: {
      projectId: 'switch',
      updatedAt: '2026-12-31T00:00:00Z',
      items: BUILTIN_EDITOR_EXTENSIONS.filter(
        (m) => m.id === 'lsp.typescript' || m.id === 'formatter.prettier',
      ).map((manifest) => ({
        manifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'installed',
        effectiveSettings: { fixOnSave: true, formatOnSave: true },
      })),
    },
    autoFixDeps: {
      flushSyncNow: async () => {},
      getModelMarkers: () => [],
      getCodeActions: async () => {
        started.resolve();
        await reply.promise;
        return [];
      },
      applyClosedEdits: async () => {},
      executeCommand: async () => {},
    },
    formatRequest: async (_, req) => {
      requests.push(`${req.path}:${req.content}`);
      return { formatted: false, edits: [] };
    },
  });
  await started.promise;
  model = textModel('replacement');
  reply.resolve();
  const result = await saving;
  assert.deepEqual(requests, []);
  assert.equal(result, null);
});

test('a pending write to A does not swallow B or resync A into B when A fails', async (t) => {
  const root = mount(t);
  let model = textModel('A');
  const editor = {
    getModel: () => model,
    getValue: () => model.getValue(),
  } as Monaco.editor.IStandaloneCodeEditor;
  const params = paramsFor(editor);
  params.projectIdRef.current = 'lock-test';
  publishEditorExtensionsSnapshot('lock-test', {
    projectId: 'lock-test',
    updatedAt: '2026-12-31T00:00:00Z',
    items: [],
  });
  const saveA = gate();
  const writes: string[] = [];
  const syncs: string[] = [];
  params.onSaveRef.current = async (value) => {
    writes.push(value);
    if (value === 'A') {
      await saveA.promise;
      throw new Error('old write failed');
    }
  };
  const save = (seq: number) =>
    act(async () =>
      root.render(
        createElement(Editor, {
          params: { ...params, editorActionRequest: { action: 'save', seq } },
        }),
      ),
    );
  await save(1);
  await save(2);
  assert.deepEqual(writes, ['A']);
  model = textModel('B');
  params.filePathRef.current = 'b.ts';
  params.lspHandleRef.current = {
    cancelSync: () => {},
    scheduleSync: (value: string) => syncs.push(value),
    flushSyncNow: async () => {},
    applyDiagnostics: () => {},
    dispose: () => {},
  };
  await save(3);
  await act(async () => saveA.resolve());
  assert.deepEqual({ writes, syncs }, { writes: ['A', 'B'], syncs: [] });
});

test('reopening A can save while the disposed editor is still waiting for LSP', async (t) => {
  const root = mount(t);
  const projectId = 'reopen-test';
  const snapshot = { projectId, updatedAt: '2026-12-31T00:00:00Z' };
  const manifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'lsp.typescript');
  assert.ok(manifest);
  publishEditorExtensionsSnapshot(projectId, {
    ...snapshot,
    items: [
      {
        manifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'installed',
        effectiveSettings: { fixOnSave: true },
      },
    ],
  });
  const writes: string[] = [];
  const save = (name: string) => {
    const model = textModel(name);
    const editor = {
      getModel: () => model,
      getValue: () => name,
    } as Monaco.editor.IStandaloneCodeEditor;
    const params = paramsFor(editor, { action: 'save', seq: 1 });
    params.projectIdRef.current = projectId;
    params.onSaveRef.current = (value) => {
      writes.push(value);
    };
    return params;
  };
  const old = save('old');
  const started = gate();
  const release = gate();
  old.lspHandleRef.current = {
    cancelSync: () => {},
    scheduleSync: () => {},
    applyDiagnostics: () => {},
    dispose: () => {},
    flushSyncNow: () => {
      started.resolve();
      return release.promise;
    },
  };
  await act(async () => root.render(createElement(Editor, { key: 'before', params: old })));
  await started.promise;
  const oldEditor = old.editorRef.current;
  assert.ok(oldEditor);
  oldEditor.getModel = () => null;
  publishEditorExtensionsSnapshot(projectId, { ...snapshot, items: [] });
  await act(async () =>
    root.render(createElement(Editor, { key: 'after', params: save('reopened') })),
  );
  await act(async () => release.resolve());
  assert.deepEqual(writes, ['reopened']);
});

test('StrictMode delivers find to the surviving editor, not the disposed first mount', async (t) => {
  const root = mount(t);
  const params = paramsFor(null, { action: 'find', seq: 1 });
  const calls: number[] = [];
  let mounts = 0;
  function Session({ onMount }: { onMount: (ready: boolean) => void }) {
    useEffect(() => {
      const id = ++mounts;
      const model = textModel('A');
      let disposed = false;
      const stub: Partial<Monaco.editor.IStandaloneCodeEditor> = {
        getModel: () => (disposed ? null : model),
        focus: () => {},
        getAction: () => null,
        trigger: () => calls.push(id),
      };
      params.editorRef.current = stub as Monaco.editor.IStandaloneCodeEditor;
      onMount(true);
      return () => {
        disposed = true;
      };
    }, [onMount]);
    return null;
  }
  function StrictEditor() {
    const [mounted, setMounted] = useState(false);
    useMonacoActions({ ...params, editorMounted: mounted });
    return createElement(Session, { onMount: setMounted });
  }
  await act(async () => root.render(createElement(StrictMode, null, createElement(StrictEditor))));
  assert.equal(mounts, 2);
  assert.deepEqual(calls, [2]);
});

for (const action of ['find', 'save'] as const) {
  test(`${action} is consumed once across mounts, with independent equal sequences and explicit retries`, async (t) => {
    const root = mount(t);
    const calls: string[] = [];
    const model = { isDisposed: () => false } as Monaco.editor.ITextModel;
    let activeModel: Monaco.editor.ITextModel | null = null;
    const modelListeners = new Set<() => void>();
    const editorStub: Partial<Monaco.editor.IStandaloneCodeEditor> = {
      getModel: () => activeModel,
      onDidChangeModel: (listener) => {
        const notify = () => listener({ oldModelUrl: null, newModelUrl: null });
        modelListeners.add(notify);
        return { dispose: () => modelListeners.delete(notify) };
      },
      getValue: () => 'draft',
      focus: () => {},
      getAction: () => null,
      trigger: (_source, id) => {
        calls.push(id);
      },
    };
    const editor = editorStub as Monaco.editor.IStandaloneCodeEditor;
    const filePathRef = { current: 'a.ts' };
    const render = async (key: string, request: Request | undefined, ready = true) => {
      const params: UseMonacoActionsParams = {
        ...paramsFor(ready ? editor : null),
        filePathRef,
        onSaveRef: {
          current: (value) => {
            calls.push(value);
          },
        },
        editorActionRequest: request,
      };
      await act(async () => root.render(createElement(Editor, { key, params })));
    };
    const request = { action, seq: 1 };
    const result = action === 'find' ? 'actions.find' : 'draft';
    await render('first', request, false);
    await render('first', request);
    assert.deepEqual(calls, []);
    activeModel = model;
    for (const notify of [...modelListeners]) notify();
    assert.deepEqual(calls, [result]);
    assert.equal(modelListeners.size, 0);
    await render('first', { ...request });
    assert.deepEqual(calls, [result]);
    await render('remounted', request);
    await render('remounted', { ...request });
    assert.deepEqual(calls, [result]);
    await render('remounted', { action, seq: 2 });
    await render('independent', { action, seq: 1 });
    assert.deepEqual(calls, [result, result, result]);

    activeModel = null;
    await render('independent', { action, seq: 2 });
    assert.equal(modelListeners.size, 1);
    await render('independent', undefined);
    assert.equal(modelListeners.size, 0);
    await render('independent', { action, seq: 3 });
    filePathRef.current = 'b.ts';
    activeModel = model;
    for (const notify of [...modelListeners]) notify();
    assert.equal(modelListeners.size, 0);
    assert.deepEqual(calls, [result, result, result]);
  });
}

test(':wq only closes the file whose pending write is still current', async (t) => {
  const root = mount(t);
  let model = textModel('A');
  const editor = {
    getModel: () => model,
    getValue: () => model.getValue(),
  } as Monaco.editor.IStandaloneCodeEditor;
  const params = paramsFor(editor);
  const writing = gate();
  const release = gate();
  const writes: string[] = [];
  const closes: string[] = [];
  params.onSaveRef.current = async (value) => {
    writes.push(value);
    if (value === 'A') {
      writing.resolve();
      await release.promise;
    }
  };

  let triggerSave: ((editor: Monaco.editor.IStandaloneCodeEditor) => Promise<boolean>) | undefined;
  function VimEditor() {
    const { triggerSaveWithFormat } = useMonacoActions(params);
    useEffect(() => {
      triggerSave = triggerSaveWithFormat;
    }, [triggerSaveWithFormat]);
    return null;
  }
  await act(async () => root.render(createElement(VimEditor)));

  let runWq: ((adapter: MonacoVimAdapterLike) => void) | undefined;
  let saveResult: Promise<boolean> | undefined;
  const adapter: MonacoVimAdapterLike = { editor, dispose() {} };
  const handle = mountMonacoVimMode({
    editor,
    statusBarNode: null,
    getCallbacks: () => ({
      onSave: () => {
        assert.ok(triggerSave);
        saveResult = triggerSave(editor);
        return saveResult;
      },
      onVimCommand: (command) => {
        if (command === 'close-tab') closes.push(params.filePathRef.current ?? '');
      },
    }),
    loadModule: async () => ({
      VimMode: {
        Vim: {
          unmap() {},
          defineEx(name, _prefix, callback) {
            if (name === 'wq') runWq = callback;
          },
          defineAction() {},
          mapCommand() {},
        },
      },
      initVimMode: () => adapter,
    }),
  });
  t.after(() => handle.dispose());
  assert.equal(await handle.ready, true);
  assert.ok(runWq);

  runWq(adapter);
  await writing.promise;
  model = textModel('B');
  params.filePathRef.current = 'b.ts';
  release.resolve();
  await saveResult;
  assert.deepEqual(closes, []);

  runWq(adapter);
  await saveResult;
  assert.deepEqual(writes, ['A', 'B']);
  assert.deepEqual(closes, ['b.ts']);
});

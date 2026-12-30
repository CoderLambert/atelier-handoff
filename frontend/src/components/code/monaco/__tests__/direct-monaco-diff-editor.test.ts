/**
 * @file 验证 DirectMonacoDiffEditor 选项构造、模型 URI/语言解析与 Diff 会话模型生命周期及销毁逻辑。
 * @implementation 使用最小化 Monaco DiffEditor 假对象验证 createDirectMonacoDiffSession 的单实例复用、同路径增量更新、跨路径模型替换与 dispose 释放，以及 buildMonacoDiffEditorOptions 的默认与切换配置。
 * @updated 2026-12-29T20:26:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDiffModelUris,
  buildMonacoDiffEditorOptions,
  createDirectMonacoDiffSession,
  DEFAULT_HIDE_UNCHANGED_REGIONS,
  resolveDiffLanguage,
  type DirectMonacoDiffApiLike,
  type DirectMonacoDiffEditorLike,
  type DirectMonacoDiffModelLike,
} from '../direct-monaco-diff-editor';

interface FakeDiffModel extends DirectMonacoDiffModelLike {
  value: string;
  languageId: string;
  disposed: boolean;
  setValueCalls: number;
}

function createFakeMonacoDiffEnv() {
  const models = new Map<string, FakeDiffModel>();
  let currentModel: { original: FakeDiffModel; modified: FakeDiffModel } | null = null;
  let currentTheme = '';
  const updatedOptions: Record<string, unknown>[] = [];
  const createDiffEditorCalls: { container: unknown; options: Record<string, unknown> }[] = [];
  const setModelCalls: Array<{ original: FakeDiffModel; modified: FakeDiffModel }> = [];
  const modifiedListeners: Array<() => void> = [];
  let editorDisposed = false;

  const makeModel = (value: string, languageId: string, uriStr: string): FakeDiffModel => {
    const model: FakeDiffModel = {
      value,
      languageId,
      disposed: false,
      setValueCalls: 0,
      uri: { toString: () => uriStr },
      getValue: () => model.value,
      setValue: (next: string) => {
        model.value = next;
        model.setValueCalls += 1;
        if (currentModel?.modified === model) {
          for (const listener of [...modifiedListeners]) listener();
        }
      },
      getLanguageId: () => model.languageId,
      isDisposed: () => model.disposed,
      dispose: () => {
        model.disposed = true;
        models.delete(uriStr);
      },
    };
    return model;
  };

  const modifiedEditor = {
    onDidChangeModelContent: (listener: () => void) => {
      modifiedListeners.push(listener);
      return {
        dispose: () => {
          const idx = modifiedListeners.indexOf(listener);
          if (idx >= 0) modifiedListeners.splice(idx, 1);
        },
      };
    },
  };

  const editor: DirectMonacoDiffEditorLike<FakeDiffModel> = {
    getModel: () => currentModel,
    setModel: (next) => {
      currentModel = next;
      if (next) setModelCalls.push(next);
    },
    getModifiedEditor: () => modifiedEditor,
    updateOptions: (opts) => {
      updatedOptions.push(opts);
    },
    dispose: () => {
      editorDisposed = true;
    },
  };

  let uriSeq = 0;
  const monaco: DirectMonacoDiffApiLike<
    FakeDiffModel,
    DirectMonacoDiffEditorLike<FakeDiffModel>
  > = {
    Uri: {
      from: (parts) => {
        const uriStr = `${parts.scheme}://${parts.authority ?? ''}${parts.path}`;
        return { toString: () => uriStr };
      },
    },
    editor: {
      getModel: (uri) => models.get(uri.toString()) ?? null,
      createModel: (value, language, uri) => {
        const key = uri ? uri.toString() : `inmemory://diff/${++uriSeq}`;
        const model = makeModel(value, language ?? 'plaintext', key);
        models.set(key, model);
        return model;
      },
      createDiffEditor: (container, options) => {
        createDiffEditorCalls.push({ container, options });
        if (typeof options.theme === 'string') currentTheme = options.theme;
        return editor;
      },
      setModelLanguage: (model, languageId) => {
        model.languageId = languageId;
      },
      setTheme: (themeName) => {
        currentTheme = themeName;
      },
    },
  };

  return {
    monaco,
    models,
    editor,
    createDiffEditorCalls,
    setModelCalls,
    updatedOptions,
    getTheme: () => currentTheme,
    isEditorDisposed: () => editorDisposed,
    getCurrentModel: () => currentModel,
    emitModifiedEdit: (nextValue: string) => {
      if (!currentModel) return;
      currentModel.modified.value = nextValue;
      for (const listener of [...modifiedListeners]) listener();
    },
  };
}

test('buildMonacoDiffEditorOptions applies Atelier defaults and advanced diff algorithm', () => {
  const defaults = buildMonacoDiffEditorOptions({});
  assert.equal(defaults.renderSideBySide, true);
  assert.equal(defaults.ignoreTrimWhitespace, false);
  assert.equal(defaults.readOnly, true);
  assert.equal(defaults.diffAlgorithm, 'advanced');
  assert.equal(defaults.automaticLayout, true);
  assert.deepEqual(defaults.hideUnchangedRegions, DEFAULT_HIDE_UNCHANGED_REGIONS);
  assert.deepEqual(DEFAULT_HIDE_UNCHANGED_REGIONS, {
    enabled: true,
    contextLineCount: 3,
    revealLineCount: 20,
  });
});

test('buildMonacoDiffEditorOptions toggles side-by-side, whitespace, unchanged regions, and readOnly', () => {
  const custom = buildMonacoDiffEditorOptions({
    renderSideBySide: false,
    ignoreTrimWhitespace: true,
    hideUnchangedRegions: false,
    readOnly: false,
  });
  assert.equal(custom.renderSideBySide, false);
  assert.equal(custom.ignoreTrimWhitespace, true);
  assert.equal(custom.readOnly, false);
  assert.deepEqual(custom.hideUnchangedRegions, { enabled: false });
});

test('buildDiffModelUris produces distinct original and modified URIs scoped away from regular editor models', () => {
  const env = createFakeMonacoDiffEnv();
  const uris = buildDiffModelUris(env.monaco, '/src/app/my file#1.ts', 'proj-1');
  const orig = uris.original.toString();
  const mod = uris.modified.toString();

  assert.notEqual(orig, mod);
  assert.ok(orig.includes('/src/app/my file#1.ts'));
  assert.ok(mod.includes('/src/app/my file#1.ts'));
  assert.ok(orig.startsWith('atelier-diff-original://'));
  assert.ok(mod.startsWith('atelier-diff-modified://'));

  const localUris = buildDiffModelUris(env.monaco, 'README.md');
  assert.ok(localUris.original.toString().startsWith('atelier-diff-original://local/'));
  assert.ok(localUris.modified.toString().startsWith('atelier-diff-modified://local/'));
});

test('resolveDiffLanguage honors explicit language and falls back to file extension mapping', () => {
  assert.equal(resolveDiffLanguage('src/index.ts', 'javascript'), 'javascript');
  assert.equal(resolveDiffLanguage('src/index.ts'), 'typescript');
  assert.equal(resolveDiffLanguage('styles/app.css'), 'css');
  assert.equal(resolveDiffLanguage('unknown.mysteryext'), 'plaintext');
});

test('createDirectMonacoDiffSession mounts once, emits onChange, updates in-place on same path, swaps and disposes on path change and unmount', () => {
  const env = createFakeMonacoDiffEnv();
  const changes: string[] = [];
  let mountedSync = false;

  const session = createDirectMonacoDiffSession({
    monaco: env.monaco,
    container: { nodeType: 1 },
    filePath: 'src/a.ts',
    originalValue: 'const a = 1;\n',
    modifiedValue: 'const a = 2;\n',
    language: 'typescript',
    theme: 'atelier-active',
    options: buildMonacoDiffEditorOptions({ readOnly: false }),
    onChange: (next) => changes.push(next),
    onMount: (ed) => {
      mountedSync = ed === env.editor;
    },
  });

  assert.equal(mountedSync, true, 'onMount must run synchronously during creation');
  assert.equal(env.createDiffEditorCalls.length, 1);
  assert.equal(env.setModelCalls.length, 1);
  assert.equal(env.getTheme(), 'atelier-active');

  const firstPair = env.getCurrentModel();
  assert.ok(firstPair);
  assert.equal(firstPair.original.getValue(), 'const a = 1;\n');
  assert.equal(firstPair.modified.getValue(), 'const a = 2;\n');
  assert.equal(firstPair.original.getLanguageId(), 'typescript');
  assert.equal(firstPair.modified.getLanguageId(), 'typescript');

  // Same path, same values -> no setValue or model swap
  session.sync({
    filePath: 'src/a.ts',
    originalValue: 'const a = 1;\n',
    modifiedValue: 'const a = 2;\n',
    language: 'typescript',
  });
  assert.equal(env.setModelCalls.length, 1);
  assert.equal(firstPair.original.setValueCalls, 0);
  assert.equal(firstPair.modified.setValueCalls, 0);

  // Same path, changed original & modified & language -> in-place update without emitting spurious onChange
  session.sync({
    filePath: 'src/a.ts',
    originalValue: 'const a = 0;\n',
    modifiedValue: 'const a = 3;\n',
    language: 'javascript',
  });
  assert.equal(env.setModelCalls.length, 1);
  assert.equal(firstPair.original.getValue(), 'const a = 0;\n');
  assert.equal(firstPair.modified.getValue(), 'const a = 3;\n');
  assert.equal(firstPair.original.getLanguageId(), 'javascript');
  assert.equal(firstPair.modified.getLanguageId(), 'javascript');
  assert.deepEqual(changes, [], 'programmatic sync must not echo back via onChange');

  // User edit in modified editor fires onChange
  env.emitModifiedEdit('const a = 42;\n');
  assert.deepEqual(changes, ['const a = 42;\n']);

  // Path change swaps models and disposes previous pair
  session.sync({
    filePath: 'src/b.py',
    originalValue: 'x = 1\n',
    modifiedValue: 'x = 2\n',
    language: 'python',
  });
  assert.equal(env.createDiffEditorCalls.length, 1, 'must reuse single DiffEditor instance');
  assert.equal(env.setModelCalls.length, 2);
  assert.equal(firstPair.original.isDisposed(), true, 'previous original model must be disposed');
  assert.equal(firstPair.modified.isDisposed(), true, 'previous modified model must be disposed');

  const secondPair = env.getCurrentModel();
  assert.ok(secondPair);
  assert.equal(secondPair.original.getLanguageId(), 'python');
  assert.equal(secondPair.modified.getValue(), 'x = 2\n');

  // Options update
  session.updateOptions({ renderSideBySide: false });
  assert.deepEqual(env.updatedOptions, [{ renderSideBySide: false }]);

  // Dispose cleans up editor and active models and is idempotent
  session.dispose();
  session.dispose();
  assert.equal(env.isEditorDisposed(), true);
  assert.equal(secondPair.original.isDisposed(), true);
  assert.equal(secondPair.modified.isDisposed(), true);
  assert.equal(env.models.size, 0);

  // Events after dispose are ignored
  env.emitModifiedEdit('ignored');
  assert.deepEqual(changes, ['const a = 42;\n']);
});

test('concurrent DirectMonacoDiffSession instances on the same filePath own disjoint models', () => {
  const { monaco } = createFakeMonacoDiffEnv();
  const s1 = createDirectMonacoDiffSession({
    monaco,
    container: {} as HTMLElement,
    filePath: 'src/shared.ts',
    projectId: 'proj-1',
    originalValue: 'a1',
    modifiedValue: 'b1',
  });
  const m1 = s1.editor.getModel();
  const s2 = createDirectMonacoDiffSession({
    monaco,
    container: {} as HTMLElement,
    filePath: 'src/shared.ts',
    projectId: 'proj-1',
    originalValue: 'a2',
    modifiedValue: 'b2',
  });
  const m2 = s2.editor.getModel();
  assert.ok(m1 && m2);
  assert.notEqual(m1.original.uri.toString(), m2.original.uri.toString());
  assert.notEqual(m1.modified.uri.toString(), m2.modified.uri.toString());
  assert.equal(m1.modified.getValue(), 'b1');
  assert.equal(m2.modified.getValue(), 'b2');

  s1.dispose();
  assert.equal(m1.original.isDisposed(), true);
  assert.equal(m2.original.isDisposed(), false);
  assert.equal(m2.modified.isDisposed(), false);
  assert.equal(m2.modified.getValue(), 'b2');

  s2.dispose();
});

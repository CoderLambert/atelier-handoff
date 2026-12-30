/**
 * @file 验证 DirectMonacoEditor 同步挂载生命周期、模型复用、路径切换、选项同步与单飞预加载逻辑。
 * @implementation 使用最小化 Monaco 假对象测试 createDirectMonacoSession 的同步创建、keepCurrentModel 行为、onChange 转发与清理，以及 createSingleFlightPreloader 的幂等与失败重试。
 * @updated 2026-12-28T13:30:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createDirectMonacoSession,
  createSingleFlightPreloader,
  type DirectMonacoApiLike,
  type DirectMonacoEditorLike,
  type DirectMonacoModelLike,
} from '../direct-monaco-session';

interface FakeModel extends DirectMonacoModelLike {
  value: string;
  languageId: string;
  disposed: boolean;
}

function createFakeMonacoEnv() {
  const models = new Map<string, FakeModel>();
  let activeModel: FakeModel | null = null;
  let currentTheme = '';
  const updatedOptions: Record<string, unknown>[] = [];
  const createCalls: {
    container: unknown;
    options: Record<string, unknown>;
    overrideServices?: Record<string, unknown>;
  }[] = [];
  const contentListeners: Array<(ev: unknown) => void> = [];
  let editorDisposed = false;

  const makeModel = (value: string, languageId: string, uriStr: string): FakeModel => ({
    value,
    languageId,
    disposed: false,
    uri: { toString: () => uriStr },
    getValue: () => value,
    getLanguageId: () => models.get(uriStr)?.languageId ?? languageId,
    isDisposed: () => models.get(uriStr)?.disposed ?? true,
    dispose: () => {
      const m = models.get(uriStr);
      if (m) m.disposed = true;
      models.delete(uriStr);
    },
  });

  const editor: DirectMonacoEditorLike = {
    getModel: () => activeModel,
    setModel: (model) => {
      activeModel = model as FakeModel | null;
    },
    getValue: () => activeModel?.value ?? '',
    updateOptions: (opts) => {
      updatedOptions.push(opts);
    },
    onDidChangeModelContent: (listener) => {
      contentListeners.push(listener);
      return {
        dispose: () => {
          const idx = contentListeners.indexOf(listener);
          if (idx >= 0) contentListeners.splice(idx, 1);
        },
      };
    },
    dispose: () => {
      editorDisposed = true;
    },
  };

  let anonSeq = 0;
  const monaco: DirectMonacoApiLike = {
    Uri: {
      parse: (value: string) => ({ toString: () => value }),
    },
    editor: {
      getModel: (uri) => models.get(uri.toString()) ?? null,
      createModel: (value, language, uri) => {
        const key = uri ? uri.toString() : `inmemory://model/${++anonSeq}`;
        const model = makeModel(value, language ?? 'plaintext', key);
        models.set(key, model);
        return model;
      },
      create: (container, options, overrideServices) => {
        createCalls.push({ container, options, overrideServices });
        activeModel = (options.model as FakeModel | undefined) ?? null;
        if (typeof options.theme === 'string') currentTheme = options.theme;
        return editor;
      },
      setModelLanguage: (model, languageId) => {
        const target = models.get(model.uri.toString());
        if (target) target.languageId = languageId;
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
    createCalls,
    updatedOptions,
    getTheme: () => currentTheme,
    isEditorDisposed: () => editorDisposed,
    emitContentChange: (nextText: string) => {
      if (activeModel) activeModel.value = nextText;
      for (const listener of [...contentListeners]) listener({ changes: [] });
    },
  };
}

test('createDirectMonacoSession mounts synchronously, reuses existing models, and invokes onMount immediately', () => {
  const env = createFakeMonacoEnv();
  const preExisting = env.monaco.editor.createModel(
    'shared text',
    'typescript',
    env.monaco.Uri.parse('file:///proj/a.ts'),
  );
  let mountedSync = false;
  let receivedChange = '';

  const session = createDirectMonacoSession({
    monaco: env.monaco,
    container: { nodeType: 1 },
    defaultValue: 'ignored because model exists',
    language: 'typescript',
    path: 'file:///proj/a.ts',
    theme: 'atelier-dark',
    options: { readOnly: false },
    overrideServices: { textModelService: { id: 'svc' } },
    keepCurrentModel: true,
    onMount: (ed) => {
      mountedSync = ed === env.editor;
    },
    onChange: (val) => {
      receivedChange = val;
    },
  });

  assert.equal(mountedSync, true, 'onMount must fire synchronously during session creation');
  assert.equal(env.createCalls.length, 1);
  assert.equal(env.editor.getModel(), preExisting);
  assert.equal(env.getTheme(), 'atelier-dark');

  env.emitContentChange('edited text');
  assert.equal(receivedChange, 'edited text');

  session.dispose();
  assert.equal(env.isEditorDisposed(), true);
  assert.equal(preExisting.isDisposed(), false, 'keepCurrentModel: true must preserve model');
});

test('createDirectMonacoSession switches models on path change and respects keepCurrentModel flag', () => {
  const env = createFakeMonacoEnv();
  const session = createDirectMonacoSession({
    monaco: env.monaco,
    container: { nodeType: 1 },
    defaultValue: 'first',
    language: 'typescript',
    path: 'file:///proj/first.ts',
    theme: 'atelier-dark',
    options: {},
    keepCurrentModel: false,
  });

  const firstModel = env.editor.getModel();
  assert.ok(firstModel);

  session.switchPath({
    path: 'file:///proj/second.py',
    defaultValue: 'print(1)',
    language: 'python',
  });

  const secondModel = env.editor.getModel();
  assert.ok(secondModel);
  assert.equal(secondModel.uri.toString(), 'file:///proj/second.py');
  assert.equal(
    firstModel.isDisposed(),
    true,
    'keepCurrentModel: false must dispose previous model',
  );

  session.updateLanguage('markdown');
  assert.equal(secondModel.getLanguageId(), 'markdown');

  session.updateTheme('atelier-light');
  assert.equal(env.getTheme(), 'atelier-light');

  session.updateOptions({ readOnly: true });
  assert.deepEqual(env.updatedOptions, [{ readOnly: true }]);

  session.dispose();
  assert.equal(secondModel.isDisposed(), true);
});

test('createSingleFlightPreloader deduplicates concurrent calls and retries after rejection', async () => {
  let attempts = 0;
  const preload = createSingleFlightPreloader(async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('transient network error');
    return 'loaded';
  });

  await assert.rejects(() => preload(), /transient network error/);
  assert.equal(attempts, 1);

  const [a, b] = await Promise.all([preload(), preload()]);
  assert.equal(a, 'loaded');
  assert.equal(b, 'loaded');
  assert.equal(attempts, 2, 'subsequent calls after success must reuse the cached promise');
});

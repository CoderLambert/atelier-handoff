/**
 * @file 验证 ref-counted AtelierTextModelService 对宿主模型的保护与跨文件 Peek 临时模型的懒加载/自动释放。
 * @updated 2026-12-23T07:35:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAtelierTextModelService } from './monaco-text-model-service';

function createFakeUri(value: string) {
  return {
    scheme: value.split(':')[0] ?? 'file',
    path: value.replace(/^[a-z]+:\/\//i, ''),
    toString: () => value,
  };
}

function createFakeModel(uri: ReturnType<typeof createFakeUri>, text: string, languageId: string) {
  let disposed = false;
  return {
    uri,
    text,
    languageId,
    isDisposed: () => disposed,
    dispose: () => {
      disposed = true;
    },
  };
}

test('createAtelierTextModelService returns non-owning reference for existing host model', async () => {
  const hostUri = createFakeUri('atelier://proj-1/src/host.ts');
  const hostModel = createFakeModel(hostUri, 'export const a = 1;', 'typescript');
  const models = new Map<string, ReturnType<typeof createFakeModel>>([[hostUri.toString(), hostModel]]);
  let readCalls = 0;

  const service = createAtelierTextModelService({
    getModel: (uri) => models.get(uri.toString()) ?? null,
    createModel: (text, lang, uri) => {
      const m = createFakeModel(uri as ReturnType<typeof createFakeUri>, text, lang);
      models.set(uri.toString(), m);
      return m;
    },
    readProjectFile: async () => {
      readCalls += 1;
      return { text: 'should not read' };
    },
    resolveLanguageId: () => 'typescript',
    parseAtelierUri: () => ({ projectId: 'proj-1', relPath: 'src/host.ts' }),
  });

  const ref = await service.createModelReference(hostUri);
  assert.equal(ref.object.textEditorModel, hostModel);
  assert.equal(readCalls, 0);

  ref.dispose();
  assert.equal(hostModel.isDisposed(), false, 'host model must never be disposed by Peek ref');
});

test('createAtelierTextModelService lazily loads missing URI, deduplicates concurrent loads, and disposes on zero refs', async () => {
  const targetUri = createFakeUri('atelier://proj-1/src/target.ts');
  const models = new Map<string, ReturnType<typeof createFakeModel>>();
  let readCalls = 0;
  let resolveRead!: (value: { text: string }) => void;

  const service = createAtelierTextModelService({
    getModel: (uri) => models.get(uri.toString()) ?? null,
    createModel: (text, lang, uri) => {
      const m = createFakeModel(uri as ReturnType<typeof createFakeUri>, text, lang);
      models.set(uri.toString(), m);
      return m;
    },
    readProjectFile: async (_projectId, _relPath) => {
      readCalls += 1;
      return new Promise<{ text: string }>((resolve) => {
        resolveRead = resolve;
      });
    },
    resolveLanguageId: () => 'typescript',
    parseAtelierUri: () => ({ projectId: 'proj-1', relPath: 'src/target.ts' }),
  });

  const p1 = service.createModelReference(targetUri);
  const p2 = service.createModelReference(targetUri);
  resolveRead({ text: 'export function hello() {}' });
  const [ref1, ref2] = await Promise.all([p1, p2]);

  assert.equal(readCalls, 1, 'concurrent loads for same URI must deduplicate');
  assert.equal(ref1.object.textEditorModel, ref2.object.textEditorModel);

  const createdModel = models.get(targetUri.toString());
  assert.ok(createdModel);
  assert.equal(createdModel.isDisposed(), false);

  ref1.dispose();
  assert.equal(createdModel.isDisposed(), false, 'must stay alive while ref2 still holds reference');

  ref2.dispose();
  assert.equal(createdModel.isDisposed(), true, 'temporary Peek model must dispose at ref count 0');
});

/**
 * @file 验证 M5 T5.4 前端 buildAtelierModelUri (Uri.from)、@external/ 二次 LSP 短路与瞬态标签过滤。
 * @implementation 覆盖含空格/#/?/% 与 Windows 盘符 URI 无损构造、monaco-lsp-bridge 零 Uri.parse 残留及 editor-tabs-store 过滤 @external/ 持久化。
 * @updated 2026-12-22T04:12:00-08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  parsePersistedEditorTabs,
  serializeEditorTabs,
  type EditorTabsState,
} from '../../../../../examples/plugins/code-explorer-ide/src/client/editor-tabs-store.js';
import { buildAtelierModelUri, isExternalVirtualPath } from '../monaco-uri.js';

function createFakeMonacoUri() {
  return {
    Uri: {
      from(components: { scheme: string; authority?: string; path?: string }) {
        return {
          scheme: components.scheme,
          authority: components.authority ?? '',
          path: components.path ?? '',
          toString() {
            return `${components.scheme}://${components.authority ?? ''}${components.path ?? ''}`;
          },
        };
      },
      parse() {
        throw new Error('Uri.parse must never be called by buildAtelierModelUri');
      },
    },
  };
}

test('T5.4 frontend: buildAtelierModelUri uses Uri.from and preserves spaces, #, ?, %, and normalized Windows drive letters', () => {
  const fakeMonaco = createFakeMonacoUri() as unknown as Parameters<typeof buildAtelierModelUri>[0];

  const special = buildAtelierModelUri(
    fakeMonaco,
    'proj/1',
    '@external/usr/lib/go 1.22/src/fmt/print#1?v=2%20.go',
  );
  assert.equal(special.scheme, 'atelier');
  assert.equal(special.authority, 'proj%2F1');
  assert.equal(special.path, '/@external/usr/lib/go 1.22/src/fmt/print#1?v=2%20.go');

  const win = buildAtelierModelUri(fakeMonaco, 'p1', '@external/C:/Go/src/fmt/print.go');
  assert.equal(win.path, '/@external/c:/Go/src/fmt/print.go');

  const local = buildAtelierModelUri(fakeMonaco, undefined, '/src/app.ts');
  assert.equal(local.authority, 'local');
  assert.equal(local.path, '/src/app.ts');

  assert.equal(isExternalVirtualPath('@external/usr/include/stdio.h'), true);
  assert.equal(isExternalVirtualPath('src/main.c'), false);
});

test('T5.4 frontend: code-editor-monaco.tsx and monaco-lsp-bridge.ts contain zero Uri.parse calls', () => {
  const bridgeSrc = readFileSync(
    resolve(process.cwd(), 'frontend/src/components/code/monaco-lsp-bridge.ts'),
    'utf8',
  );
  const editorSrc = readFileSync(
    resolve(process.cwd(), 'frontend/src/components/code/code-editor-monaco.tsx'),
    'utf8',
  );
  assert.equal(
    /Uri\.parse\s*\(/u.test(bridgeSrc),
    false,
    'monaco-lsp-bridge.ts must not use Uri.parse',
  );
  assert.equal(
    /Uri\.parse\s*\(/u.test(editorSrc),
    false,
    'code-editor-monaco.tsx must not use Uri.parse',
  );
});

test('T5.4 plugin: editor-tabs-store filters @external/ tabs from serializeEditorTabs and parsePersistedEditorTabs', () => {
  const state: EditorTabsState = {
    tabs: [
      {
        path: 'src/main.go',
        savedContent: '',
        draftContent: '',
        fileSize: 10,
        loaded: true,
        isDirty: false,
        revealSeq: 0,
      },
      {
        path: '@external/usr/lib/go/src/fmt/print.go',
        savedContent: '',
        draftContent: '',
        fileSize: 20,
        loaded: true,
        isDirty: false,
        revealSeq: 0,
      },
    ],
    activePath: '@external/usr/lib/go/src/fmt/print.go',
  };

  const serialized = serializeEditorTabs(state);
  assert.deepEqual(serialized.paths, ['src/main.go']);
  assert.equal(serialized.activePath, 'src/main.go');

  const parsed = parsePersistedEditorTabs({
    paths: ['src/main.go', '@external/c:/go/src/fmt/print.go'],
    activePath: '@external/c:/go/src/fmt/print.go',
  });
  assert.ok(parsed);
  assert.deepEqual(parsed.paths, ['src/main.go']);
  assert.equal(parsed.activePath, 'src/main.go');
});

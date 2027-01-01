/**
 * @file 验证 Code Explorer 工具栏编辑器动作的目标隔离与加载时序。
 * @implementation 在 happy-dom 中点击真实 Surface 工具栏，使用编辑器组状态机切换目标并在宿主 CodeEditor 边界记录请求。
 * @updated 2027-01-01T19:45:00+08:00
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { AtelierHostCodeEditorProps } from '@atelier/plugin-sdk';
import { CodeViewerSurface, type CodeViewerSurfaceProps } from '../CodeViewerSurface';
import {
  createEmptyEditorGroupsState,
  focusGroup,
  getActiveGroup,
  getGroupTabEntries,
  markBufferLoaded,
  openFileInGroup,
  splitGroup,
  updateBufferDraft,
} from '../editor-groups-store';
import { formatPluginMessage } from '../i18n';

const initial = openFileInGroup(createEmptyEditorGroupsState(), 'a.ts');
const loaded = updateBufferDraft(markBufferLoaded(initial, 'a.ts', 'original'), 'a.ts', 'draft');
const findButton = `button[aria-label="${formatPluginMessage('en', 'editor.findTitle')}"]`;

function mountSurface(t: TestContext) {
  const win = new Window();
  const globals = { React, window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true };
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

  const deliveries: string[] = [];
  function CodeEditor({
    editorActionRequest,
    viewStateKey,
    projectId,
  }: AtelierHostCodeEditorProps) {
    useEffect(() => {
      if (editorActionRequest) {
        deliveries.push(`${projectId}/${viewStateKey}/${editorActionRequest.action}`);
      }
    }, [editorActionRequest, projectId, viewStateKey]);
    return null;
  }
  let finishRead: () => void = () => assert.fail('missing file read');
  const readContent = () =>
    new Promise((resolve) => {
      finishRead = () => resolve({ ok: true, data: { text: 'loaded' } });
    });
  let groupsState = loaded;
  const sdk = {
    ui: { components: { CodeEditor } },
    workbench: { files: { saveContent: async () => {}, readContent } },
  };
  const actions = {
    useEditorTabs: () => {
      const group = getActiveGroup(groupsState);
      return {
        groupsState,
        state: { activePath: group.activePath, tabs: getGroupTabEntries(groupsState, group) },
        getBuffer(path: string) {
          return groupsState.buffers[path];
        },
        markLoaded(path: string, text: string) {
          groupsState = markBufferLoaded(groupsState, path, text);
        },
      };
    },
    useNavigationHistory: () => ({}),
    useProjectDiagnostics: () => ({ diagnostics: [], lspDiagnostics: [] }),
    usePinnedFiles: () => [[], () => {}],
    useReferencesPanel: () => ({}),
    subscribeAiInlineFix: () => () => {},
  };
  return {
    deliveries,
    async render(groups = groupsState, projectId = 'one') {
      groupsState = groups;
      const props = {
        sdk,
        actions,
        projectId,
        pluginId: 'code-explorer-ide',
        surfaceId: 'editor',
        title: '',
        close: () => {},
        resourceKey: '',
        refreshSeq: 0,
      };
      await act(async () =>
        root.render(
          React.createElement(
            CodeViewerSurface as React.ComponentType<
              Omit<CodeViewerSurfaceProps, 'sdk' | 'actions'>
            >,
            props,
          ),
        ),
      );
    },
    async click(selector: string) {
      const button = document.querySelector<HTMLButtonElement>(selector);
      assert.ok(button && !button.disabled, selector);
      await act(async () => button.click());
    },
    async finishLoad() {
      await act(async () => finishRead());
    },
  };
}

test('save stays in its single pane, including when a split opens the same file and focus returns', async (t) => {
  const surface = mountSurface(t);
  await surface.render();
  await surface.click('.ce-btn-save-dirty');
  const expected = `one/${loaded.activeGroupId}::a.ts/save`;
  assert.deepEqual(surface.deliveries, [expected]);
  const split = splitGroup(loaded, loaded.activeGroupId, 'horizontal');
  await surface.render(split);
  await surface.render(focusGroup(split, loaded.activeGroupId));
  await surface.render(loaded);
  assert.deepEqual(surface.deliveries, [expected]);
  await surface.click('.ce-btn-save-dirty');
  assert.deepEqual(surface.deliveries, [expected, expected]);
});

test('find never follows a file or project switch, even when returning to the original target', async (t) => {
  const surface = mountSurface(t);
  await surface.render();
  await surface.click(findButton);
  await surface.render(markBufferLoaded(openFileInGroup(loaded, 'b.ts'), 'b.ts', 'b'));
  await surface.render(loaded);
  await surface.click(findButton);
  await surface.render(loaded, 'two');
  await surface.render(loaded);
  const expected = `one/${loaded.activeGroupId}::a.ts/find`;
  assert.deepEqual(surface.deliveries, [expected, expected]);
});

test('leaving a loading tab cancels find even if the file later finishes loading', async (t) => {
  const surface = mountSurface(t);
  await surface.render(initial);
  await surface.click(findButton);
  await surface.render(markBufferLoaded(openFileInGroup(initial, 'b.ts'), 'b.ts', 'b'));
  await surface.finishLoad();
  await surface.render(loaded);
  assert.deepEqual(surface.deliveries, []);
});

test('find waits for the target buffer to load, and a new click still works', async (t) => {
  const surface = mountSurface(t);
  await surface.render(initial);
  await surface.click(findButton);
  assert.deepEqual(surface.deliveries, []);
  await surface.finishLoad();
  const expected = `one/${initial.activeGroupId}::a.ts/find`;
  assert.deepEqual(surface.deliveries, [expected]);
  await surface.click(findButton);
  assert.deepEqual(surface.deliveries, [expected, expected]);
});

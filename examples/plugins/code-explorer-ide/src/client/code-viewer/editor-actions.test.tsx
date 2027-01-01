/**
 * @file 验证 Code Explorer 工具栏和 Vim 编辑器动作的目标隔离。
 * @implementation 在真实 Surface 与宿主 CodeEditor 替身上验证动作、分屏关闭、未保存确认与 Vim 速查。
 * @updated 2027-01-01T21:50:41+08:00
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import React, { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { AtelierEditorVimCommand, AtelierHostCodeEditorProps } from '@atelier/plugin-sdk';
import { CodeViewerSurface, type CodeViewerSurfaceProps } from '../CodeViewerSurface';
import {
  closeTabInGroup,
  createEmptyEditorGroupsState,
  focusGroup,
  getActiveGroup,
  getGroupTabEntries,
  listGroupLeaves,
  markBufferLoaded,
  markBufferSaved,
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
  const effects: string[] = [];
  const vimHandlers = new Map<string, AtelierHostCodeEditorProps['onVimCommand']>();
  function CodeEditor({
    editorActionRequest,
    viewStateKey,
    projectId,
    onVimCommand,
  }: AtelierHostCodeEditorProps) {
    useEffect(() => {
      if (editorActionRequest) {
        deliveries.push(`${projectId}/${viewStateKey}/${editorActionRequest.action}`);
      }
    }, [editorActionRequest, projectId, viewStateKey]);
    useEffect(() => {
      if (!viewStateKey) return;
      vimHandlers.set(viewStateKey, onVimCommand);
      return () => {
        vimHandlers.delete(viewStateKey);
      };
    }, [onVimCommand, viewStateKey]);
    return null;
  }
  let finishRead: () => void = () => assert.fail('missing file read');
  const readContent = () =>
    new Promise((resolve) => {
      finishRead = () => resolve({ ok: true, data: { text: 'loaded' } });
    });
  let groupsState = loaded;
  let activeProjectId = 'one';
  const sdk = {
    context: { getActiveProjectId: () => activeProjectId },
    commands: {
      execute: async (name: string) => {
        effects.push(name);
      },
    },
    ui: {
      components: { CodeEditor },
      focusSlot: (region: string, view: string) => effects.push(`${region}:${view}`),
      toast: () => {},
    },
    workbench: {
      files: {
        saveContent: async ({ path }: { path: string }) => {
          effects.push(`save:${path}`);
          return { ok: true, data: { mtimeMs: 1, bytesWritten: 5 } };
        },
        readContent,
      },
    },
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
        markSaved(path: string, text: string) {
          groupsState = markBufferSaved(groupsState, path, text);
        },
        closeTab(path: string) {
          effects.push(`close:${path}`);
          groupsState = closeTabInGroup(groupsState, group.id, path);
        },
        closeTabInGroup(groupId: string, path: string) {
          effects.push(`close:${groupId}:${path}`);
          groupsState = closeTabInGroup(groupsState, groupId, path);
        },
        focusGroup(groupId: string) {
          groupsState = focusGroup(groupsState, groupId);
        },
        openTabInGroup(groupId: string, path: string) {
          groupsState = openFileInGroup(groupsState, path, { groupId });
        },
        cycleTab(direction: 'next' | 'prev') {
          effects.push(direction);
        },
      };
    },
    useNavigationHistory: () => ({
      goBack: () => {
        effects.push('back');
        return null;
      },
      goForward: () => {
        effects.push('forward');
        return null;
      },
      rollbackOrigin: () => {},
    }),
    useProjectDiagnostics: () => ({ diagnostics: [], lspDiagnostics: [] }),
    usePinnedFiles: () => [[], () => {}],
    useReferencesPanel: () => ({}),
    subscribeAiInlineFix: () => () => {},
  };
  return {
    deliveries,
    effects,
    vimHandlers,
    async vim(view: string, command: AtelierEditorVimCommand) {
      const handle = vimHandlers.get(view);
      assert.ok(handle, view);
      await act(async () => handle(command));
    },
    async render(groups = groupsState, projectId = 'one') {
      groupsState = groups;
      activeProjectId = projectId;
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

const vimEffects = [
  ['save-all', 'save:a.ts'],
  ['nav-back', 'back'],
  ['nav-forward', 'forward'],
  ['quick-open', 'community.code-explorer-ide:quick-open'],
  ['workspace-search', 'community.code-explorer-ide:open-search'],
  ['focus-explorer', 'ide-sidebar:file-tree'],
  ['next-tab', 'next'],
  ['prev-tab', 'prev'],
] as const satisfies readonly (readonly [AtelierEditorVimCommand, string])[];

for (const layout of ['single', 'split'] as const) {
  test(`Vim commands reach the same actions and help in the ${layout} layout`, async (t) => {
    const surface = mountSurface(t);
    const groups =
      layout === 'single' ? loaded : splitGroup(loaded, loaded.activeGroupId, 'horizontal');
    const view = `${groups.activeGroupId}::a.ts`;
    await surface.render(groups);
    for (const [command] of vimEffects) await surface.vim(view, command);
    assert.deepEqual(
      surface.effects,
      vimEffects.map(([, effect]) => effect),
    );
    await surface.vim(view, 'open-vim-cheatsheet');
    assert.equal(document.querySelectorAll('.ce-vim-sheet-backdrop[role="dialog"]').length, 1);
    await surface.click('.ce-vim-sheet-backdrop .ce-icon-btn');
    assert.equal(document.querySelector('.ce-vim-sheet-backdrop'), null);
    await surface.vim(view, 'close-tab');
    assert.equal(
      surface.effects.at(-1),
      layout === 'single' ? 'close:a.ts' : `close:${groups.activeGroupId}:a.ts`,
    );
    assert.equal(surface.effects.length, vimEffects.length + 1);
  });
}

test('Vim close keeps a shared dirty tab in the other group and prompts on its last view', async (t) => {
  const surface = mountSurface(t);
  const split = splitGroup(loaded, loaded.activeGroupId, 'horizontal');
  const sourceView = `${split.activeGroupId}::a.ts`;
  const otherGroup = listGroupLeaves(split.root).find((leaf) => leaf.id !== split.activeGroupId);
  assert.ok(otherGroup);
  const otherView = `${otherGroup.id}::a.ts`;
  await surface.render(split);
  assert.ok(surface.vimHandlers.has(otherView));
  assert.equal(surface.vimHandlers.get(otherView), undefined);
  const staleHandler = surface.vimHandlers.get(sourceView);
  assert.ok(staleHandler);
  const switched = focusGroup(split, otherGroup.id);
  await surface.render(switched);
  await act(async () => staleHandler('close-tab'));
  assert.deepEqual(surface.effects, []);
  await surface.render(split);
  await surface.vim(sourceView, 'close-tab');
  assert.deepEqual(surface.effects, [`close:${split.activeGroupId}:a.ts`]);
  assert.equal(document.querySelector('[role="alertdialog"]'), null);
  await surface.render();
  await surface.vim(otherView, 'close-tab');
  assert.ok(document.querySelector('[role="alertdialog"]'));
  assert.deepEqual(surface.effects, [`close:${split.activeGroupId}:a.ts`]);
});

test('Vim close confirms a dirty tab in its original split group before discarding it', async (t) => {
  const surface = mountSurface(t);
  const split = splitGroup(loaded, loaded.activeGroupId, 'horizontal', 'b.ts');
  const aGroup = loaded.activeGroupId;
  const bGroup = split.activeGroupId;
  const groups = focusGroup(markBufferLoaded(split, 'b.ts', 'other file'), aGroup);
  await surface.render(groups);
  await surface.vim(`${aGroup}::a.ts`, 'close-tab');
  const prompt = document.querySelector('[role="alertdialog"]');
  assert.ok(prompt);
  assert.match(prompt.textContent ?? '', /a\.ts/u);
  assert.deepEqual(surface.effects, []);

  const discardLabel = formatPluginMessage('en', 'editor.discardAndClose');
  const discard = [...prompt.querySelectorAll('button')].find(
    (button) => button.textContent === discardLabel,
  );
  assert.ok(discard);
  await act(async () => discard.click());
  assert.deepEqual(surface.effects, [`close:${aGroup}:a.ts`]);
  await surface.render();
  assert.ok(surface.vimHandlers.has(`${bGroup}::b.ts`));
});

for (const layout of ['single', 'split'] as const) {
  test(`a stale Vim close does not close another file in the same ${layout} group`, async (t) => {
    const surface = mountSurface(t);
    const groups =
      layout === 'single' ? loaded : splitGroup(loaded, loaded.activeGroupId, 'horizontal');
    const groupId = groups.activeGroupId;
    await surface.render(groups);
    const oldCommand = surface.vimHandlers.get(`${groupId}::a.ts`);
    assert.ok(oldCommand);
    await surface.render(markBufferLoaded(openFileInGroup(groups, 'b.ts'), 'b.ts', 'other'));
    await act(async () => oldCommand('close-tab'));
    assert.deepEqual(surface.effects, []);
    await surface.vim(`${groupId}::b.ts`, 'close-tab');
    assert.deepEqual(surface.effects, [
      layout === 'single' ? 'close:b.ts' : `close:${groupId}:b.ts`,
    ]);
  });
}

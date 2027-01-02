/**
 * @file 验证桌面 Gemini 固定字段观察和临时控件引用。
 * @implementation 验证临时引用、草稿保护、任务模式及顶部与输入区两种模型菜单。覆盖提及菜单。聚焦已核对的提及草稿。
 * @updated 2027-01-02T14:27:08+08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { Window } from 'happy-dom';
import { z } from 'zod';
import type { BrowserRefTarget } from '../../desktop/browser/cdp-snapshot.mjs';
import { runControllerTool } from '../../desktop/browser/controller/tool-runner.mjs';
import type { BrowserTab } from '../../desktop/browser/controller/types.mjs';
import { warmGeminiRestore } from '../../desktop/browser/gemini/restore.mjs';
import { focusMentionDraft, guardGeminiControl } from '../../desktop/browser/gemini/control.mjs';
import { snapshotGeminiPage } from '../../desktop/browser/gemini/observation.mjs';
import { clickGeminiSendButton } from '../../desktop/browser/gemini/send.mjs';
import type { CdpCommandSender } from '../../desktop/browser/cdp-driver/ax-find.mjs';
import { executeBrowserTool } from '../../desktop/browser/tool-executor.mjs';
import {
  desktopBrowserAccessibilitySnapshotSchema,
  desktopBrowserArgs,
  desktopBrowserCallSchema,
  desktopBrowserProtocolVersion,
} from '../../shared/desktop/browser.js';
import {
  geminiObservationSchema,
  geminiWebOrigin,
} from '../../shared/desktop/gemini-observation.js';

const home = `${geminiWebOrigin}/app`;
const thread = `${geminiWebOrigin}/u/1/app/fixture`;
const editor = (text = '') => `
  <input-container>
    <rich-textarea>
      <div class="ql-editor" role="textbox" contenteditable="true">${text}</div>
      <div class="ql-clipboard" contenteditable="true" tabindex="-1"></div>
    </rich-textarea>
    <button class="send-button" ${text ? '' : 'disabled'}>Send message</button>
  </input-container>
`;
const toggle = (task: boolean) => `
  <chat-spark-toggle>
    <button aria-pressed="${!task}">对话</button>
    <mat-button-toggle aria-pressed="${task}"><div role="radio">任务</div></mat-button-toggle>
  </chat-spark-toggle>
`;
const plan = '<remy-plan-pill><button>Done</button></remy-plan-pill>';
const evaluateParameters = z.object({ expression: z.string() });
const objectParameters = z.object({ objectId: z.string() });
const functionParameters = objectParameters.extend({
  functionDeclaration: z.string(),
  arguments: z.tuple([z.object({ value: z.unknown() })]),
});

function fixture(url: string, contents: string) {
  const win = new Window({ url });
  Object.defineProperty(win, 'origin', { get: () => win.location.origin });
  win.document.body.innerHTML = `<main>${contents}</main>`;
  win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(0, 0, 100, 40);
  let observedProperties: object[] = [];
  const nodeIds = new Map<unknown, number>();
  const commands: string[] = [];
  const scriptGlobals = {
    URL,
    window: win,
    location: win.location,
    document: win.document,
    HTMLElement: win.HTMLElement,
    HTMLButtonElement: win.HTMLButtonElement,
    getComputedStyle: (element: Parameters<typeof win.getComputedStyle>[0]) => {
      const { display, visibility, opacity } = win.getComputedStyle(element);
      return { display, visibility: visibility || 'visible', opacity };
    },
  };
  const send: CdpCommandSender = async (method, params) => {
    commands.push(method);
    if (method === 'Page.getFrameTree')
      return { frameTree: { frame: { id: 'top', url: win.location.href } } };
    if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 };
    if (method === 'Runtime.evaluate') {
      const { expression } = evaluateParameters.parse(params);
      const value: unknown = runInNewContext(expression, scriptGlobals);
      if (!value || typeof value !== 'object') return { result: {} };
      observedProperties = Object.entries(value).map(([name, entry]) => {
        if (entry instanceof win.Element) {
          let id = nodeIds.get(entry);
          if (id === undefined) {
            id = nodeIds.size + 1;
            nodeIds.set(entry, id);
          }
          return { name, value: { subtype: 'node', objectId: String(id) } };
        }
        return { name, value: { value: entry } };
      });
      return { result: { objectId: 'observation' } };
    }
    if (method === 'Runtime.getProperties') return { result: observedProperties };
    if (method === 'DOM.describeNode')
      return { node: { backendNodeId: Number(objectParameters.parse(params).objectId) } };
    if (method === 'DOM.resolveNode') {
      const { backendNodeId } = z.object({ backendNodeId: z.number() }).parse(params);
      return { object: { objectId: String(backendNodeId) } };
    }
    if (method === 'Runtime.callFunctionOn') {
      const parsed = functionParameters.parse(params);
      const target = [...nodeIds].find(([, id]) => String(id) === parsed.objectId)?.[0];
      const value: unknown = runInNewContext(
        `(${parsed.functionDeclaration}).call(target, expected)`,
        {
          ...scriptGlobals,
          target,
          expected: parsed.arguments[0].value,
        },
      );
      return { result: { value } };
    }
    return {};
  };
  const refs = new Map<string, BrowserRefTarget>();
  const getUrl = () => win.location.href;
  const observe = async (signal = new AbortController().signal) =>
    geminiObservationSchema.parse(
      JSON.parse(
        (
          await snapshotGeminiPage({
            send,
            getUrl,
            refs,
            revision: 1,
            assertTabOwned: () => {},
            signal,
          })
        ).text,
      ),
    );
  return { win, send, refs, getUrl, observe, commands };
}

function snapshotViewFixture(
  page: ReturnType<typeof fixture>,
  options: { visible?: boolean; cancelOnAttach?: boolean; adoptOnAttach?: boolean } = {},
) {
  let visible = options.visible ?? false;
  const abort = new AbortController();
  const view = { getBounds: () => ({ x: 0, y: 0, width: 960, height: 640 }) };
  const trustedView = {};
  const children = visible ? [trustedView, view] : [trustedView];
  const events: string[] = [];
  const owner = {
    isDestroyed: () => false,
    contentView: {
      children,
      addChildView(child: typeof view, index: number) {
        assert.equal(index, 0);
        children.splice(index, 0, child);
        events.push('attach');
        if (options.cancelOnAttach) {
          queueMicrotask(() => abort.abort(new Error('cancelled during frame wait')));
        }
        if (options.adoptOnAttach) {
          queueMicrotask(() => {
            children.splice(children.indexOf(child), 1);
            children.push(child);
            visible = true;
          });
        }
      },
      removeChildView(child: typeof view) {
        children.splice(children.indexOf(child), 1);
        events.push('detach');
      },
    },
  };
  const wc = {
    getURL: page.getUrl,
    getTitle: () => 'Gemini fixture',
    debugger: {
      isAttached: () => true,
      sendCommand: async (method: string, params?: object) => {
        if (method === 'Runtime.evaluate') {
          assert.equal(children.includes(view), true);
          events.push('observe');
        }
        return page.send(method, params);
      },
    },
  };
  const execute = () =>
    executeBrowserTool({
      tab: {
        id: 'tab',
        owner: owner as never,
        view: view as never,
        refs: page.refs,
        cdpBound: true,
        pageEnabled: true,
      },
      wc: wc as never,
      request: {
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: 'cd3cbaed-505a-4d77-9e3a-66958b02e8a4',
        projectId: '947cfb5d-e546-4f7c-bd7a-a743b236e84a',
        runId: '8f20e50b-7951-4251-86c4-4ef378a17a6c',
        name: 'browser_snapshot',
        args: { geminiTask: true },
      },
      context: {
        signal: abort.signal,
        waitForNative: (pending) => pending,
        markInputDispatched: () => assert.fail('Snapshot must remain read-only'),
      },
      siteUrl: (value) => value,
      isVisible: () => visible,
      assertOwned: () => {},
      nextRevision: () => 1,
    });
  return { execute, events, children, trustedView };
}

function restoreOpenFixture(
  page: ReturnType<typeof fixture>,
  options: {
    behavior?: 'dialog' | 'failed' | 'take' | 'cancel';
    activate?: boolean;
    marker?: true;
    onSample?: (count: number) => void;
  } = {},
) {
  const events: string[] = [];
  const view = { getBounds: () => ({ x: 0, y: 0, width: 960, height: 640 }) };
  const trustedView = {};
  const children = [trustedView];
  const owner = {
    isDestroyed: () => false,
    contentView: {
      children,
      addChildView(child: typeof view, index: number) {
        assert.equal(index, 0);
        children.splice(index, 0, child);
        events.push('view:attach');
      },
      removeChildView(child: typeof view) {
        children.splice(children.indexOf(child), 1);
        events.push('view:detach');
      },
    },
  };
  const tab: BrowserTab = {
    id: '11000000-0000-4000-8000-000000000000',
    projectId: '947cfb5d-e546-4f7c-bd7a-a743b236e84a',
    owner: owner as never,
    view: view as never,
    refs: page.refs,
    busy: false,
  };
  const store = {
    selected: new Map(),
    agentTarget: new Map(),
    visibleTabs: new Set(),
    human: new Set(),
    transferring: new Set<string>(),
    generation: 0,
  };
  const cdpEvents = new EventEmitter();
  let debuggerAttached = false;
  let currentUrl = 'about:blank';
  let samples = 0;
  const wc = Object.assign(new EventEmitter(), {
    getURL: () => currentUrl,
    getTitle: () => 'Gemini fixture',
    isDestroyed: () => false,
    isCrashed: () => false,
    stop: () => {},
    loadURL: async (url: string) => {
      assert.equal(children[0], view);
      events.push('navigate');
      currentUrl = url;
    },
    debugger: Object.assign(cdpEvents, {
      isAttached: () => debuggerAttached,
      attach: () => {
        debuggerAttached = true;
        events.push('debugger:attach');
      },
      detach: () => {
        debuggerAttached = false;
        events.push('debugger:detach');
        cdpEvents.emit('detach');
      },
      sendCommand: async (method: string, params?: object) => {
        if (method === 'Runtime.evaluate') {
          assert.equal(children[0], view);
          events.push('observe');
          options.onSample?.(++samples);
          if (options.behavior === 'failed') throw new Error('Fixture CDP failure');
          if (options.behavior === 'dialog') {
            cdpEvents.emit('message', {}, 'Page.javascriptDialogOpening', {
              type: 'alert',
              message: 'private dialog text',
            });
          }
          if (options.behavior === 'take' || options.behavior === 'cancel') {
            const handle = tab.operation;
            assert.ok(handle);
            if (options.behavior === 'take') {
              store.transferring.add(tab.id);
              void handle.done.then(() => store.transferring.delete(tab.id));
            }
            handle.abort.abort();
            return new Promise<never>(() => {});
          }
        }
        if (method === 'Runtime.releaseObjectGroup') {
          events.push(`release:${JSON.stringify(params)}`);
        }
        return page.send(method, params);
      },
    }),
  });
  const execute = () =>
    runControllerTool(
      {
        store,
        createTab: () => tab,
        isProjectDisabled: () => false,
        siteUrl: (url: string) => url,
        tabContents: () => wc,
        ownsTab: () => true,
        repaint: () => {},
        state: () => {},
      } as never,
      desktopBrowserCallSchema.parse({
        type: 'desktop-browser-call',
        protocolVersion: desktopBrowserProtocolVersion,
        id: 'cd3cbaed-505a-4d77-9e3a-66958b02e8a4',
        projectId: tab.projectId,
        runId: '8f20e50b-7951-4251-86c4-4ef378a17a6c',
        name: 'browser_open_tab',
        args: {
          url: page.getUrl(),
          activate: options.activate ?? false,
          geminiRestore: options.marker,
        },
      }),
    );
  return { execute, events, tab, store, wc };
}

test('Gemini snapshot arguments are fixed and mutually exclusive with tree options', () => {
  const schema = desktopBrowserArgs.browser_snapshot;
  assert.deepEqual(schema.parse({ geminiTask: true }), { geminiTask: true });
  assert.equal(
    desktopBrowserAccessibilitySnapshotSchema.safeParse({ geminiTask: true }).success,
    false,
  );
  assert.deepEqual(Object.keys(desktopBrowserAccessibilitySnapshotSchema.shape).sort(), [
    'find',
    'maxNodes',
    'rootRef',
  ]);
  for (const input of [
    { geminiTask: 'true' },
    { geminiTask: true, rootRef: 'r1-1' },
    { geminiTask: true, maxNodes: 20 },
    { geminiTask: true, find: { name: 'Task' } },
    { geminiTask: true, expression: 'document.body' },
  ])
    assert.equal(schema.safeParse(input).success, false);
});

test('mode switch and composer refs use actual nodes and exclude history and the clipboard', async (t) => {
  const options = fixture(
    home,
    `
    <bard-sidenav>${toggle(true)}</bard-sidenav>
    <model-response>${toggle(true)}${editor('old text')}</model-response>
    ${toggle(false)}${editor()}
  `,
  );
  t.after(() => options.win.close());
  const before = await options.observe();
  assert.equal(before.mode, 'chat');
  assert.ok(before.taskRef);
  assert.equal(options.refs.get(before.taskRef)?.gemini?.control, 'taskRef');
  assert.equal(before.inputRef, undefined);
  options.win.document
    .querySelector('main > chat-spark-toggle')
    ?.replaceWith(options.win.document.createRange().createContextualFragment(toggle(true)));
  const after = await options.observe();
  assert.equal(after.mode, 'task');
  assert.ok(after.inputRef);
  assert.equal(options.refs.get(after.inputRef)?.editable, true);
  assert.equal(after.inputText, '');
  assert.equal(after.taskRef, undefined);
});

test('Gemini mode reads bilingual labels, icon controls and scoped wrapper state', async (t) => {
  const options = fixture(
    home,
    `
    <chat-spark-toggle>
      <gem-segmented-button aria-pressed="false" class="gem-segmented-button-selected">
        <button><mat-icon>chat_bubble</mat-icon>对话 / Chat</button>
      </gem-segmented-button>
      <gem-segmented-button aria-pressed="true">
        <button aria-label="Task"><gem-icon>assignment</gem-icon></button>
      </gem-segmented-button>
    </chat-spark-toggle>
    ${editor()}
  `,
  );
  t.after(() => options.win.close());
  const selected = await options.observe();
  assert.equal(selected.mode, 'task');
  assert.ok(selected.inputRef);
  assert.equal(selected.taskRef, undefined);

  const controls = options.win.document.querySelectorAll('gem-segmented-button');
  controls[0]?.removeAttribute('aria-pressed');
  controls[1]?.removeAttribute('aria-pressed');
  const chat = await options.observe();
  assert.equal(chat.mode, 'chat');
  assert.ok(chat.taskRef);
  assert.equal(chat.inputRef, undefined);
});

test('Gemini conflicting labels or selection cannot authorize a mode or writes', async (t) => {
  for (const controls of [
    '<button aria-pressed="true">Chat</button><button aria-label="Chat" aria-pressed="false">任务</button>',
    '<button aria-pressed="false">Chat</button><button aria-label="Chat / Task" aria-pressed="true">任务</button>',
    '<button aria-pressed="true">Chat</button><button aria-pressed="true">Task</button>',
    '<button aria-pressed="false">Chat</button><gem-segmented-button aria-pressed="true"><button aria-pressed="false">Task</button></gem-segmented-button>',
    '<button aria-pressed="false">Chat</button><button>Task</button>',
    '<button aria-pressed="true">Task</button>',
  ]) {
    const options = fixture(home, `<chat-spark-toggle>${controls}</chat-spark-toggle>${editor()}`);
    t.after(() => options.win.close());
    const observed = await options.observe();
    assert.equal(observed.mode, 'unknown');
    assert.equal(observed.taskRef, undefined);
    assert.equal(observed.inputRef, undefined);
    assert.equal(observed.sendRef, undefined);
  }
});

test('a task thread uses its live plan and only returns replies after its latest user message', async (t) => {
  const options = fixture(
    thread,
    `
    ${plan}
    <user-query><div class="query-text">Earlier prompt</div></user-query>
    <model-response><message-content>Earlier reply</message-content></model-response>
    <user-query><div class="query-text">
      <h5 class="cdk-visually-hidden screen-reader-user-query-label">You said: New question Another line</h5>
      <p class="query-text-line">New question</p>
      <p class="query-text-line"><br></p>
      <p class="query-text-line">Another line</p>
    </div></user-query>
    <model-response hidden><message-content>Hidden reply</message-content></model-response>
    ${editor()}
  `,
  );
  t.after(() => options.win.close());
  const before = await options.observe();
  assert.equal(before.mode, 'task');
  assert.equal(before.userCount, 2);
  assert.equal(before.lastUserText, 'New question\n\nAnother line');
  assert.equal(before.replyCount, 1);
  assert.equal(before.lastReplyText, '');
  options.win.document.querySelector('main')?.insertAdjacentHTML(
    'beforeend',
    `
    <model-response>
      <model-thoughts>Private thought</model-thoughts>
      <message-content><div class="markdown">Final answer</div><button>Copy</button></message-content>
    </model-response>
    <button aria-label="Stop generating">Stop</button>
  `,
  );
  const after = await options.observe();
  assert.equal(after.generating, false);
  assert.equal(after.replyCount, 2);
  assert.equal(after.lastReplyText, 'Final answer');
  options.win.document
    .querySelector('input-container')
    ?.insertAdjacentHTML('beforeend', '<button aria-label="停止回答">Stop</button>');
  const generating = await options.observe();
  assert.equal(generating.generating, true);
  assert.equal(generating.inputRef, undefined);
});

test('thread content and hidden controls cannot establish task mode', async (t) => {
  const options = fixture(
    thread,
    `
    <bard-sidenav>${plan}</bard-sidenav>
    <model-response>${plan}<button>Done</button></model-response>
    <div hidden>${plan}</div>
    ${editor()}
  `,
  );
  t.after(() => options.win.close());
  const observation = await options.observe();
  assert.equal(observation.mode, 'unknown');
  assert.equal(observation.inputRef, undefined);
});

test('Gemini counts visible same-text messages separately and ignores transparent history mirrors', async (t) => {
  const pair =
    '<user-query><div class="query-text">Same question</div></user-query><model-response><message-content>Same answer</message-content></model-response>';
  const options = fixture(thread, `${pair}${pair}<div style="opacity:0">${pair}</div>`);
  t.after(() => options.win.close());
  const observed = await options.observe();
  assert.equal(observed.userCount, 2);
  assert.equal(observed.replyCount, 2);
  assert.equal(observed.lastUserText, 'Same question');
  assert.equal(observed.lastReplyText, 'Same answer');
});

test('Gemini reads the visible latest query and preserves multiple lines and blank lines', async (t) => {
  const options = fixture(
    thread,
    `
    <user-query>
      <div hidden><div class="query-text"><p class="query-text-line">Old question</p></div></div>
      <div class="query-text">
        <h5 class="cdk-visually-hidden">Screen reader text</h5>
        <p class="query-text-line">Current question</p>
        <p class="query-text-line" hidden>Hidden paragraph</p>
        <p class="query-text-line"><br></p>
        <p class="query-text-line">Final line</p>
      </div>
    </user-query>
  `,
  );
  t.after(() => options.win.close());
  assert.equal((await options.observe()).lastUserText, 'Current question\n\nFinal line');
});

test('Gemini reads visually rendered aria-hidden query text without the screen reader copy', async (t) => {
  const options = fixture(
    thread,
    `
    <user-query>
      <div style="opacity:0"><div class="query-text">Transparent copy</div></div>
      <div class="query-text" aria-hidden="true">
        <h5 class="cdk-visually-hidden">You said: second question</h5>
        <p class="query-text-line">Second question</p>
        <div style="visibility:hidden"><p class="query-text-line">Hidden line</p></div>
      </div>
    </user-query>
  `,
  );
  t.after(() => options.win.close());
  const observed = await options.observe();
  assert.equal(observed.userCount, 1);
  assert.equal(observed.lastUserText, 'Second question');
});

test('Gemini keeps visible query contents and blank lines without their own layout boxes', async (t) => {
  const options = fixture(
    thread,
    `
    <user-query><div class="query-text" style="display:contents">
      <p class="query-text-line">First line</p>
      <p class="query-text-line" style="display:contents"><br></p>
      <p class="query-text-line" style="display:contents"><span>Final line</span></p>
    </div></user-query>
  `,
  );
  t.after(() => options.win.close());
  for (const element of options.win.document.querySelectorAll('[style="display:contents"]')) {
    element.getBoundingClientRect = () => new options.win.DOMRect(0, 0, 0, 0);
  }
  assert.equal((await options.observe()).lastUserText, 'First line\n\nFinal line');
});

test('Gemini keeps a current empty turn separate from the previous answer and ignores hidden reply text', async (t) => {
  const options = fixture(
    thread,
    `
    <user-query><div class="query-text">Old question</div></user-query>
    <model-response><message-content><p class="markdown">Old answer</p></message-content></model-response>
    <user-query></user-query>
    <model-response><message-content><p class="markdown" hidden>Stale answer</p></message-content></model-response>
  `,
  );
  t.after(() => options.win.close());
  const observed = await options.observe();
  assert.equal(observed.userCount, 2);
  assert.equal(observed.replyCount, 2);
  assert.equal(observed.lastUserText, '');
  assert.equal(observed.lastReplyText, '');
});

test('cross-origin and cancelled snapshots expose no fields or refs', async (t) => {
  const options = fixture('https://gemini.google.com.example.test/app', editor());
  t.after(() => options.win.close());
  await assert.rejects(options.observe(), /https:\/\/gemini\.google\.com/);
  assert.deepEqual(options.commands, []);
  const cancelled = fixture(thread, plan + editor());
  t.after(() => cancelled.win.close());
  await assert.rejects(cancelled.observe(AbortSignal.abort(new Error('cancelled'))), /cancelled/);
  assert.equal(cancelled.refs.size, 0);
});

test('Gemini snapshots mount hidden views below the host and leave visible views in place', async (t) => {
  const page = fixture(thread, plan + editor());
  t.after(() => page.win.close());
  const hidden = snapshotViewFixture(page);
  await hidden.execute();
  assert.deepEqual(hidden.events, ['attach', 'observe', 'detach']);
  assert.deepEqual(hidden.children, [hidden.trustedView]);

  const visible = snapshotViewFixture(page, { visible: true });
  await visible.execute();
  assert.deepEqual(visible.events, ['observe']);
  assert.equal(visible.children[0], visible.trustedView);
  assert.equal(visible.children.length, 2);

  const adopted = snapshotViewFixture(page, { adoptOnAttach: true });
  await adopted.execute();
  assert.deepEqual(adopted.events, ['attach', 'observe']);
  assert.equal(adopted.children[0], adopted.trustedView);
  assert.equal(adopted.children.length, 2);
});

test('Gemini snapshot cancellation while waiting for its frame cleans up without reading the page', async (t) => {
  const page = fixture(thread, plan + editor());
  t.after(() => page.win.close());
  const hidden = snapshotViewFixture(page, { cancelOnAttach: true });
  await assert.rejects(hidden.execute(), /cancelled during frame wait/);
  assert.deepEqual(hidden.events, ['attach', 'detach']);
  assert.deepEqual(hidden.children, [hidden.trustedView]);
  assert.deepEqual(page.commands, []);
});

test('Gemini restore keeps one hidden mount through navigation and a stable complete history', async (t) => {
  const page = fixture(thread, plan + editor());
  t.after(() => page.win.close());
  const view = restoreOpenFixture(page, {
    marker: true,
    onSample(count) {
      const main = page.win.document.querySelector('main');
      assert.ok(main);
      if (count === 2) {
        main.insertAdjacentHTML(
          'beforeend',
          '<user-query><div class="query-text">Question</div></user-query><model-response><message-content>Partial</message-content></model-response>',
        );
      }
      if (count === 3) {
        const reply = main.querySelector('message-content');
        assert.ok(reply);
        reply.textContent = 'Final';
      }
    },
  });
  const result = await view.execute();
  assert.match(result.text ?? '', new RegExp(view.tab.id));
  assert.deepEqual(view.events.slice(0, 4), [
    'view:attach',
    'navigate',
    'debugger:attach',
    'observe',
  ]);
  assert.equal(view.events.at(-1), 'view:detach');
  assert.equal(view.events.filter((event) => event === 'view:attach').length, 1);
  assert.ok(view.events.filter((event) => event === 'observe').length >= 6);
  assert.equal(view.wc.listenerCount('did-start-navigation'), 0);
  assert.equal(page.commands.includes('DOM.describeNode'), false);
  assert.equal(page.refs.size, 0);
});

test('Gemini restore is internal to marked background thread opens and preserves navigation on probe failures', async (t) => {
  const page = fixture(thread, plan + editor());
  const guest = fixture(home, editor());
  t.after(() => {
    page.win.close();
    guest.win.close();
  });
  for (const view of [
    restoreOpenFixture(page),
    restoreOpenFixture(page, { marker: true, activate: true }),
    restoreOpenFixture(guest, { marker: true }),
  ]) {
    await view.execute();
    assert.deepEqual(view.events, ['view:attach', 'navigate', 'view:detach']);
  }
  const failed = restoreOpenFixture(page, { marker: true, behavior: 'failed' });
  const result = await failed.execute();
  assert.match(result.text ?? '', new RegExp(failed.tab.id));
  assert.equal(failed.events.at(-1), 'view:detach');
});

test('Gemini restore gives the new tab ID on handoff and on a modal dialog with no page content', async (t) => {
  const page = fixture(thread, plan + editor());
  t.after(() => page.win.close());
  const take = restoreOpenFixture(page, { marker: true, behavior: 'take' });
  assert.deepEqual(await take.execute(), {
    text: `tabId: ${take.tab.id}\ngemini-restore: human_controlled`,
  });
  assert.equal(take.store.transferring.size, 0);
  assert.deepEqual(take.events.slice(-3), [
    'release:{"objectGroup":"atelier-gemini-restore"}',
    'debugger:detach',
    'view:detach',
  ]);
  const dialog = restoreOpenFixture(page, { marker: true, behavior: 'dialog' });
  assert.deepEqual(await dialog.execute(), {
    text: `tabId: ${dialog.tab.id}\ngemini-restore: approval`,
  });
  const cancelled = restoreOpenFixture(page, { marker: true, behavior: 'cancel' });
  await assert.rejects(cancelled.execute(), /网页操作已取消/);
  assert.equal(cancelled.events.at(-1), 'view:detach');
});

test('Gemini restore deadline drops pending reads without detaching a preexisting debugger', async () => {
  const events = new EventEmitter();
  const commands: string[] = [];
  const wc = Object.assign(events, {
    getURL: () => thread,
    isDestroyed: () => false,
    debugger: {
      isAttached: () => true,
      detach: () => assert.fail('Preexisting debugger must stay attached'),
      sendCommand: async (method: string, params?: object) => {
        commands.push(`${method}:${JSON.stringify(params)}`);
      },
    },
  });
  await warmGeminiRestore({
    wc: wc as never,
    url: thread,
    deadline: performance.now() + 50,
    signal: new AbortController().signal,
    dialogOpened: new Promise(() => {}),
    ensureCdp: async () => {},
    assertOwned: () => {},
    send: async (method) => {
      if (method === 'Page.getFrameTree')
        return { frameTree: { frame: { id: 'top', url: thread } } };
      if (method === 'Page.createIsolatedWorld') return { executionContextId: 7 };
      return new Promise<never>(() => {});
    },
  });
  assert.deepEqual(commands, [
    'Runtime.releaseObjectGroup:{"objectGroup":"atelier-gemini-restore"}',
  ]);
  assert.equal(events.listenerCount('did-start-navigation'), 0);
});

test('blocking surfaces suppress action refs even with a ready task composer', async (t) => {
  const options = fixture(thread, plan + editor('Unsent'));
  t.after(() => options.win.close());
  const main = options.win.document.querySelector('main');
  assert.ok(main);
  main.insertAdjacentHTML('beforeend', '<dialog open>Requires your approval</dialog>');
  const approval = await options.observe();
  assert.equal(approval.blocked, 'approval');
  assert.equal(approval.sendRef, undefined);
  main.querySelector('dialog')?.remove();
  main.insertAdjacentHTML('beforeend', '<div role="alert">Something went wrong</div>');
  const error = await options.observe();
  assert.equal(error.blocked, 'error');
  assert.equal(error.sendRef, undefined);
});

test('an explicit Gemini login link blocks a guest composer and excludes account and hidden links', async (t) => {
  const login =
    '<a href="https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fgemini.google.com%2Fapp">登录</a>';
  const options = fixture(
    home,
    `
      <a href="https://accounts.google.com/Logout">Google Account</a>
      <bard-sidenav>${login}</bard-sidenav>
      <model-response>${login}</model-response>
      <div hidden>${login}</div>
      ${editor()}
    `,
  );
  t.after(() => options.win.close());
  const main = options.win.document.querySelector('main');
  assert.ok(main);
  assert.equal((await options.observe()).blocked, 'none');

  main.insertAdjacentHTML('beforeend', login);
  const guest = await options.observe();
  assert.equal(guest.inputReady, true);
  assert.equal(guest.blocked, 'auth');
  assert.equal(guest.inputRef, undefined);

  main.querySelector(':scope > a[href*="ServiceLogin"]')?.remove();
  main.querySelector('input-container')?.remove();
  assert.equal((await options.observe()).blocked, 'none');
  main.insertAdjacentHTML(
    'beforeend',
    '<a href="https://accounts.google.com/v3/signin/identifier">Sign in</a>',
  );
  assert.equal((await options.observe()).blocked, 'auth');
});

test('only a visible Gemini home sign-in button with an exact label blocks the guest composer', async (t) => {
  const options = fixture(
    home,
    `
      <a href="https://accounts.google.com/ServiceLogin" style="display:none">登录</a>
      <bard-sidenav><gem-button><button>登录</button></gem-button></bard-sidenav>
      <model-response><gem-button><button>Sign in</button></gem-button></model-response>
      <gem-button hidden><button>登录</button></gem-button>
      <gem-button style="opacity:0"><button>登录</button></gem-button>
      <gem-button><button aria-label="Sign in">Sign in options</button></gem-button>
      ${editor()}
    `,
  );
  t.after(() => options.win.close());
  const main = options.win.document.querySelector('main');
  assert.ok(main);
  assert.equal((await options.observe()).blocked, 'none');

  for (const label of ['登录', 'Sign in']) {
    main.insertAdjacentHTML(
      'beforeend',
      `<gem-button id="login"><button> ${label} </button></gem-button>`,
    );
    const guest = await options.observe();
    assert.equal(guest.inputReady, true);
    assert.equal(guest.blocked, 'auth');
    main.querySelector('#login')?.remove();
  }
});

test('Gemini guard binds ref aliases and rejects stale draft before pressing Send', async (t) => {
  const options = fixture(thread, plan + editor('Original'));
  t.after(() => options.win.close());
  const observed = await options.observe();
  assert.ok(observed.sendRef);
  const request = desktopBrowserCallSchema.parse({
    type: 'desktop-browser-call',
    protocolVersion: desktopBrowserProtocolVersion,
    id: 'cd3cbaed-505a-4d77-9e3a-66958b02e8a4',
    projectId: '947cfb5d-e546-4f7c-bd7a-a743b236e84a',
    runId: '8f20e50b-7951-4251-86c4-4ef378a17a6c',
    name: 'browser_click',
    args: { ref: observed.sendRef },
  });
  const session = guardGeminiControl(request, { ...options, hooks: {} }, options.getUrl);
  const hit = options.win.document.querySelector('button.send-button');
  if (!hit) throw new Error('Missing fixture Send button');
  options.win.document.elementFromPoint = () => hit;
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 20, y: 20 });
  const insertions = options.commands.filter(
    (method) => method === 'Input.dispatchMouseEvent',
  ).length;
  const draft = options.win.document.querySelector('.ql-editor');
  if (!draft) throw new Error('Missing fixture draft');
  draft.textContent = 'Different';
  await assert.rejects(
    session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 20, y: 20 }),
    /状态已变化/,
  );
  assert.equal(
    options.commands.filter((method) => method === 'Input.dispatchMouseEvent').length,
    insertions,
  );
});

test('Gemini sends via one fixed button activation and blocks stale or covered targets', async (t) => {
  const options = fixture(thread, plan + editor('Original'));
  t.after(() => options.win.close());
  const observed = await options.observe();
  const target = options.refs.get(observed.sendRef ?? '');
  const button = options.win.document.querySelector('button.send-button');
  const draft = options.win.document.querySelector('.ql-editor');
  assert.ok(target && button && draft);
  options.win.document.elementFromPoint = () => button;
  let clicks = 0;
  let dispatched = false;
  button.addEventListener('click', () => {
    assert.equal(dispatched, true);
    clicks += 1;
  });
  const send = () =>
    clickGeminiSendButton(options.send, options.getUrl, target, () => {
      dispatched = true;
    });
  await send();
  assert.equal(clicks, 1);
  assert.equal(
    options.commands.some((name) => name.startsWith('Input.')),
    false,
  );

  options.win.document.elementFromPoint = () => draft;
  await assert.rejects(send(), /控件或会话状态已变化/);
  assert.equal(clicks, 1);
  options.win.document.elementFromPoint = () => button;
  draft.textContent = 'Different';
  await assert.rejects(send(), /控件或会话状态已变化/);
  assert.equal(clicks, 1);
  draft.textContent = 'Original';
  const replacement = button.cloneNode(true);
  button.replaceWith(replacement);
  await assert.rejects(send(), /控件或会话状态已变化/);
  assert.equal(clicks, 1);
});

test('Gemini restored home draft requires the exact text at focus and at insertion', async (t) => {
  const page = fixture(home, toggle(true) + editor('original'));
  t.after(() => page.win.close());
  const observed = await page.observe();
  assert.ok(observed.inputRef);
  const request = (draft?: string) =>
    desktopBrowserCallSchema.parse({
      type: 'desktop-browser-call',
      protocolVersion: desktopBrowserProtocolVersion,
      id: 'cd3cbaed-505a-4d77-9e3a-66958b02e8a4',
      projectId: '947cfb5d-e546-4f7c-bd7a-a743b236e84a',
      runId: '8f20e50b-7951-4251-86c4-4ef378a17a6c',
      name: 'browser_type',
      args: {
        target: observed.inputRef,
        text: 'second',
        submit: false,
        clear: false,
        geminiReplaceDraft: draft,
      },
    });
  const session = { ...page, hooks: {} };
  for (const text of [undefined, 'different'])
    assert.throws(() => guardGeminiControl(request(text), session, page.getUrl));
  const guarded = guardGeminiControl(request('original'), session, page.getUrl);
  const input = page.win.document.querySelector('.ql-editor');
  assert.ok(input instanceof page.win.HTMLElement);
  await guarded.send('DOM.focus');
  input.focus();
  input.textContent = 'edited';
  await assert.rejects(guarded.send('Input.insertText', { text: 'second' }));
  assert.ok(!page.commands.includes('Input.insertText'));
  assert.equal(input.textContent, 'edited');
  input.textContent = 'original';
  await guarded.send('Input.insertText', { text: 'second' });
  assert.equal(page.win.getSelection()?.toString(), 'original');
});

test('Gemini Quill paragraphs preserve blank lines and indentation for draft comparison', async (t) => {
  const page = fixture(home, toggle(true) + editor('<p>T01</p><p><br></p><p>  file</p>'));
  t.after(() => page.win.close());
  assert.equal((await page.observe()).inputText, 'T01\n\n  file');
  assert.equal(
    desktopBrowserArgs.browser_type.safeParse({
      target: 'r1-1',
      text: 'b',
      geminiReplaceDraft: 'a',
    }).success,
    false,
  );
});

test('Gemini prefill never selects rich drafts with the same visible text', async (t) => {
  for (const draft of ['<p>T01<img alt=""></p>', '<p><a href="/app">T01</a></p>']) {
    const page = fixture(home, toggle(true) + editor(draft));
    t.after(() => page.win.close());
    assert.equal((await page.observe()).inputRef, undefined);
  }
});

test('Gemini task model menu offers only an enabled Neon option and confirms the selection', async (t) => {
  const page = fixture(home, toggle(true) + editor('T01'));
  t.after(() => page.win.close());
  const container = page.win.document.querySelector('input-container');
  assert.ok(container);
  container.insertAdjacentHTML(
    'beforeend',
    '<button data-test-id="bard-mode-menu-button">Helium</button>',
  );
  assert.ok((await page.observe()).modelRef);
  container.insertAdjacentHTML(
    'beforeend',
    '<gem-menu><gem-menu-item role="menuitemradio" data-test-id="bard-mode-option-upsell_TEST" aria-disabled="false">Neon</gem-menu-item></gem-menu>',
  );
  const item = container.querySelector('gem-menu-item');
  assert.ok(item);
  assert.equal((await page.observe()).neonRef, undefined);
  item.setAttribute('data-test-id', 'bard-mode-option-real');
  item.setAttribute('aria-disabled', 'true');
  assert.equal((await page.observe()).neonRef, undefined);
  item.setAttribute('aria-disabled', 'false');
  assert.ok((await page.observe()).neonRef);
  const trigger = container.querySelector('[data-test-id]');
  assert.ok(trigger);
  trigger.textContent = 'Neon';
  assert.equal((await page.observe()).neonSelected, true);
});

test('Gemini wave prefill recognizes the header switcher and scopes Neon to that menu', async (t) => {
  const header = `<chat-app-side-nav-menu-button><bard-mode-switcher>
    <div><gem-button data-test-id="bard-mode-menu-button"><button><span>Gemini</span><span>Neon</span></button></gem-button></div>
  </bard-mode-switcher></chat-app-side-nav-menu-button>`;
  const menu =
    '<gem-menu><gem-menu-item role="menuitemradio" data-test-id="bard-mode-option-real" aria-disabled="false">Neon</gem-menu-item></gem-menu>';
  const page = fixture(home, header + toggle(true) + editor('T09') + menu);
  t.after(() => page.win.close());
  const switcher = page.win.document.querySelector('bard-mode-switcher');
  const button = switcher?.querySelector('button');
  assert.ok(button && switcher);
  assert.equal((await page.observe()).neonSelected, true);
  button.textContent = 'Gemini Helium';
  const closed = await page.observe();
  assert.ok(closed.modelRef);
  assert.equal(closed.neonRef, undefined);
  switcher.insertAdjacentHTML('beforeend', menu);
  assert.ok((await page.observe()).neonRef);
  button.textContent = 'Gemini Neon Pro';
  assert.equal((await page.observe()).neonSelected, false);
  switcher.insertAdjacentHTML('afterend', header);
  const duplicate = await page.observe();
  assert.equal(duplicate.neonSelected, false);
  assert.equal(duplicate.modelRef, undefined);
  assert.equal(duplicate.neonRef, undefined);
});

test('a visible Gemini mention picker blocks task targeting, unrelated menus do not', async (t) => {
  const page = fixture(
    home,
    toggle(false) +
      editor('T09 @') +
      '<div class="cdk-overlay-pane at-mentions-menu-redesign-panel"><div role="menu" class="at-mentions-v2-panel"></div></div>',
  );
  t.after(() => page.win.close());
  const open = await page.observe();
  assert.equal(open.mentionsOpen, true);
  assert.equal(open.taskRef, undefined);
  const focus = (geminiMentionDraft: string, key = 'Escape') =>
    focusMentionDraft({ key, geminiMentionDraft }, page.send, page.getUrl, () => {});
  await assert.rejects(focus('T09 @', 'Enter'));
  await assert.rejects(focus('other'));
  assert.equal(page.win.document.activeElement, page.win.document.body);
  await focus('T09 @');
  assert.equal(page.win.document.activeElement, page.win.document.querySelector('.ql-editor'));
  page.win.document.querySelector('[role=menu]')?.classList.remove('at-mentions-v2-panel');
  const other = await page.observe();
  assert.equal(other.mentionsOpen, undefined);
  await assert.rejects(focus('T09 @'));
  assert.ok(other.taskRef);
});

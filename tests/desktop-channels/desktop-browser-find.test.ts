/**
 * @file 验证浏览器快照定向定位和引用边界。
 * @implementation 使用模拟 CDP 树覆盖字面匹配、忽略节点、编辑器、候选上限及共享请求校验。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  snapshotAccessibilityTree,
  type BrowserRefTarget,
} from '../../desktop/browser/cdp-snapshot.mjs';
import {
  desktopBrowserArgs,
  type DesktopBrowserSnapshotFind,
} from '../../shared/desktop/browser.js';

const property = (name: string, value: string | boolean) => ({ name, value: { value } });
const node = (
  backendDOMNodeId: number,
  role: string,
  name: string,
  ...properties: ReturnType<typeof property>[]
) => ({ backendDOMNodeId, role: { value: role }, name: { value: name }, properties });

async function find(query: DesktopBrowserSnapshotFind, nodes: object[]) {
  const refs = new Map<string, BrowserRefTarget>([
    ['r1-1', { id: 99, editable: false, role: 'button' }],
  ]);
  const { text } = await snapshotAccessibilityTree({
    revision: 2,
    url: 'https://example.test/chat',
    title: 'Chat',
    refs,
    find: query,
    send: async (method) => {
      assert.equal(method, 'Accessibility.getFullAXTree');
      return { nodes };
    },
  });
  return { text, refs };
}

test('find returns the current ref for the named input after 1,700 conversation nodes', async () => {
  const { text, refs } = await find({ role: 'textbox', name: 'reply [chat]' }, [
    ...Array.from({ length: 1700 }, (_, index) =>
      node(index + 100, 'StaticText', `History ${index}`),
    ),
    { ...node(1, 'textbox', 'Reply [chat]'), ignored: true },
    node(2, 'textbox', 'Reply chat'),
    { ...node(3, 'textbox', 'Reply\n[Chat]'), value: { value: 'existing draft' } },
  ]);
  assert.match(text, /matches: 1/);
  assert.match(text, /textbox "Reply \[Chat\]" \[ref=r2-1\] \[editable\]/);
  assert.doesNotMatch(text, /existing draft|History/);
  assert.deepEqual([...refs], [['r2-1', { id: 3, editable: true, role: 'textbox' }]]);
});

test('editable search includes a focusable contenteditable and excludes disabled, read-only and descendant text', async () => {
  const editable = property('editable', 'richtext');
  const { text, refs } = await find({ editable: true }, [
    node(1, 'generic', 'Composer', editable, property('focusable', true)),
    node(2, 'textbox', 'Disabled', property('disabled', true)),
    node(3, 'textbox', 'Read only', property('readonly', true)),
    node(4, 'StaticText', 'Nested', editable),
  ]);
  assert.match(text, /matches: 1/);
  assert.deepEqual(refs.get('r2-1'), { id: 1, editable: true, role: 'generic' });
});

test('find reports ambiguity and issues refs only for returned candidates', async () => {
  const nodes = Array.from({ length: 12 }, (_, i) => node(i + 1, 'textbox', `Field ${i}`));
  const many = await find({ role: 'textbox' }, [...nodes, ...nodes]);
  assert.match(many.text, /matches: 12; showing 10.*ambiguous/);
  assert.equal(many.refs.size, 10);
  const none = await find({ role: 'searchbox' }, nodes);
  assert.match(none.text, /no matching elements/);
  assert.equal(none.refs.size, 0);
});

test('snapshot rejects empty, unknown and incompatible find arguments', () => {
  const schema = desktopBrowserArgs.browser_snapshot;
  assert.deepEqual(schema.parse({ find: { name: '  Reply  ' } }), { find: { name: 'Reply' } });
  for (const args of [
    { find: {} },
    { find: { name: ' ' } },
    { find: { selector: 'textarea' } },
    { find: { editable: false } },
    { rootRef: 'r1-1', find: { role: 'textbox' } },
  ]) {
    assert.equal(schema.safeParse(args).success, false);
  }
});

test('UT-03: findAccessibilityRefs and full snapshot include [checked], [selected], and [pressed]', async () => {
  const nodes = [
    {
      nodeId: 'root',
      role: { value: 'RootWebArea' },
      childIds: ['t1', 'b1', 'c1'],
    },
    {
      nodeId: 't1',
      backendDOMNodeId: 101,
      role: { value: 'tab' },
      name: { value: '任务' },
      properties: [{ name: 'selected', value: { value: true } }],
    },
    {
      nodeId: 'b1',
      backendDOMNodeId: 102,
      role: { value: 'button' },
      name: { value: '任务' },
      properties: [{ name: 'pressed', value: { value: 'true' } }],
    },
    {
      nodeId: 'c1',
      backendDOMNodeId: 103,
      role: { value: 'checkbox' },
      name: { value: '自动发送' },
      properties: [{ name: 'checked', value: { value: true } }],
    },
  ];
  const send = async () => ({ nodes });
  const refs = new Map();

  const foundTab = await snapshotAccessibilityTree({
    send,
    refs,
    revision: 1,
    url: 'https://gemini.google.com/app',
    title: 'Gemini',
    find: { role: 'tab', name: '任务' },
  });
  assert.match(foundTab.text, /\[selected\]/);

  const foundBtn = await snapshotAccessibilityTree({
    send,
    refs,
    revision: 2,
    url: 'https://gemini.google.com/app',
    title: 'Gemini',
    find: { role: 'button', name: '任务' },
  });
  assert.match(foundBtn.text, /\[pressed\]/);

  const foundChk = await snapshotAccessibilityTree({
    send,
    refs,
    revision: 3,
    url: 'https://gemini.google.com/app',
    title: 'Gemini',
    find: { role: 'checkbox', name: '自动发送' },
  });
  assert.match(foundChk.text, /\[checked\]/);

  const full = await snapshotAccessibilityTree({
    send,
    refs,
    revision: 4,
    url: 'https://gemini.google.com/app',
    title: 'Gemini',
  });
  assert.match(full.text, /pressed/);
});

/**
 * @file 验证消息引用格式化、分支/回退入口可见性及回退阻断条件。
 * @implementation 使用纯函数与 React SSR 校验消息操作约束，浏览器交互用例已迁移至 actions.browser.test.ts。
 * @updated 2027-01-01T02:14:35+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { TooltipProvider } from '@components/ui/tooltip';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatMessageText } from '@shared/sessions/message-quotes';
import { activeStatuses, type Draft, type Permission, type Run } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { MessageActions } from '../actions';
import { rewindUnavailableReason } from '../actions-model';

const at = '2026-11-21T00:00:00.000Z';
const userText = '原始用户正文\n第二行';
const assistantText =
  '# 回复\n\n[链接](https://example.test)\n\n第一段内容。\n\n第二段内容。\n\n```ts\nconst answer = 42;\n```';
const initialDraft: Draft = {
  text: '待续草稿',
  mode: 'edit',
  contextPaths: ['current.txt'],
  attachmentIds: ['current-file'],
  extensionSelections: [],
  model: 'fixture-model',
  effort: 'high',
};
const run: Run = {
  id: 'run',
  sessionId: 'session-a',
  projectId: 'project',
  prompt: userText,
  status: 'failed',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: at,
  reason: null,
  error: 'fixture interrupted',
  retryOf: null,
  contextPaths: ['historical.txt'],
  attachmentIds: ['old-file'],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'old-model', maxTurns: 1, timeoutMs: 1000 },
};
const snapshot: Snapshot = {
  session: {
    id: 'session-a',
    projectId: 'project',
    title: 'Fixture A',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: initialDraft,
  },
  project: {
    id: 'project',
    name: 'Fixture',
    path: '/fixture',
    branch: '',
    available: true,
    createdAt: at,
  },
  messageQueue: { items: [], paused: false },
  messages: [
    {
      id: 'user',
      forkAnchor: { sdkSessionId: 'sdk', messageId: 'native-user' },
      sessionId: 'session-a',
      runId: 'run',
      role: 'user',
      text: userText,
      createdAt: at,
    },
    {
      id: 'assistant',
      forkAnchor: { sdkSessionId: 'sdk', messageId: 'native-assistant' },
      sessionId: 'session-a',
      runId: 'run',
      role: 'assistant',
      text: assistantText,
      createdAt: at,
    },
    {
      id: 'empty',
      sessionId: 'session-a',
      runId: 'empty-run',
      role: 'assistant',
      text: '',
      createdAt: at,
    },
  ],
  runs: [run],
  tools: [],
  permissions: [],
  artifacts: [],
  events: [],
  cursor: 0,
  attachments: ['current-file', 'old-file'].map((id) => ({
    id,
    sessionId: 'session-a',
    name: `${id}.txt`,
    mime: 'text/plain',
    size: 10,
    status: 'ready' as const,
    createdAt: at,
  })),
};

test('legacy submission appends separate quotes and normalizes quote line endings', () => {
  assert.equal(
    formatMessageText('草稿  \n', [
      { id: 'a', text: 'a\r\n\r\nb' },
      { id: 'c', text: 'c' },
    ]),
    '草稿  \n\n\n> a\n>\n> b\n\n> c',
  );
  assert.equal(formatMessageText('plain'), 'plain');
});

test('fork affordance requires both an anchored message and an integration callback', () => {
  const message = snapshot.messages[0];
  assert.ok(message);
  const anchor = { sdkSessionId: 'sdk', messageId: 'native', configKey: 'config' };
  const render = (anchored: boolean, handler: boolean) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(MessageActions, {
          message: { ...message, forkAnchor: anchored ? anchor : undefined },
          disabled: false,
          onFork: handler ? () => {} : undefined,
        }),
      ),
    );
  assert.ok(!render(false, true).includes('从这里分支'));
  assert.ok(!render(true, false).includes('从这里分支'));
  assert.ok(render(true, true).includes('从这里分支'));
});

test('rewind is independent from fork and requires a valid anchor, callback and later messages', () => {
  const message = snapshot.messages[0];
  assert.ok(message);
  const render = (options: Partial<Parameters<typeof MessageActions>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(MessageActions, {
          message,
          disabled: false,
          onRewind: () => {},
          subsequentMessageCount: 2,
          ...options,
        }),
      ),
    );
  assert.ok(render().includes('回退对话到此处'));
  assert.ok(!render().includes('从这里分支'));
  assert.ok(render({ onFork: () => {} }).includes('从这里分支'));
  assert.ok(!render({ onRewind: undefined }).includes('回退对话到此处'));
  assert.ok(!render({ subsequentMessageCount: 0 }).includes('回退对话到此处'));
  assert.ok(!render({ message: { ...message, forkAnchor: undefined } }).includes('回退对话到此处'));
  assert.ok(
    !render({
      message: { ...message, forkAnchor: { sdkSessionId: ' ', messageId: 'native' } },
    }).includes('回退对话到此处'),
  );
  assert.ok(
    render({ rewindDisabledReason: '请先处理队列' }).includes(
      'aria-description="请先处理队列" disabled=""',
    ),
  );
});

const permission: Permission = {
  id: 'permission',
  sessionId: 'session-a',
  runId: 'run',
  toolCallId: 'tool',
  kind: 'write',
  path: '/fixture/file.txt',
  command: null,
  before: null,
  after: 'fixture',
  diff: '',
  baseFingerprint: null,
  version: 'v1',
  status: 'pending',
  createdAt: at,
  expiresAt: at,
  reason: 'fixture',
};

test('rewind blocks every active run and unresolved queue, approval or submission state', () => {
  assert.equal(rewindUnavailableReason(snapshot, false), undefined);
  assert.match(rewindUnavailableReason(snapshot, true) ?? '', /提交/);
  assert.match(
    rewindUnavailableReason(
      { ...snapshot, session: { ...snapshot.session, status: 'archived' } },
      false,
    ) ?? '',
    /归档/,
  );
  assert.match(
    rewindUnavailableReason(
      { ...snapshot, project: { ...snapshot.project!, available: false } },
      false,
    ) ?? '',
    /不可用/,
  );
  for (const status of activeStatuses) {
    assert.match(
      rewindUnavailableReason(
        { ...snapshot, runs: [{ ...run, id: 'older-active', status }, run] },
        false,
      ) ?? '',
      /任务/,
    );
  }
  assert.match(
    rewindUnavailableReason({ ...snapshot, permissions: [permission] }, false) ?? '',
    /审批/,
  );
  assert.match(
    rewindUnavailableReason({ ...snapshot, messageQueue: undefined }, false) ?? '',
    /尚未确认/,
  );
  for (const delivery of [undefined, 'waiting', 'sending', 'unknown'] as const) {
    const queue = {
      items: [{ id: 'queued', text: 'fixture', createdAt: at, error: null, delivery }],
      paused: true,
    };
    assert.match(
      rewindUnavailableReason({ ...snapshot, messageQueue: queue }, false) ?? '',
      delivery === 'unknown' ? /投递结果待确认/ : /待处理消息/,
    );
  }
});

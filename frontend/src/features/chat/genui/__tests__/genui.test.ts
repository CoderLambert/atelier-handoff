/**
 * @file 验证前端生成式 UI 的消息流原位混排、白名单动作执行与卡片安全降级渲染。
 * @implementation 覆盖 orderedTranscriptRows 防折叠、actions 校验与状态序列化、以及 RenderUiCard 的运行态/成功态/降级态 SSR 渲染。
 * @updated 2026-12-14T00:24:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Message, Run, ToolCall } from '@shared/types';
import {
  applyUiSpecPatches,
  parseStreamingRenderUiInput,
  RENDER_UI_TOOL_NAME,
  validateUiSpec,
} from '@shared/ui-catalog';
import { orderedTranscriptRows } from '../../transcript/ordered-model';
import { createUiActionHandlers, extractUiOnlyStateKeys, formatReplyWithState } from '../actions';
import { RenderUiCard } from '../render-ui-card';

const at = '2026-12-10T10:00:00.000Z';

const baseRun: Run = {
  id: 'run-1',
  sessionId: 'session-1',
  projectId: 'project-1',
  prompt: '对比方案',
  status: 'completed',
  mode: 'readonly',
  createdAt: at,
  startedAt: at,
  endedAt: at,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
};

function makeTool(overrides: Partial<ToolCall>): ToolCall {
  return {
    id: 'tool-ui-1',
    runId: 'run-1',
    sessionId: 'session-1',
    name: RENDER_UI_TOOL_NAME,
    transcriptOrder: 2,
    inputSummary: '{"title":"巡检简报"}',
    status: 'succeeded',
    output: '',
    startedAt: at,
    endedAt: at,
    ...overrides,
  };
}

test('orderedTranscriptRows keeps render_ui inline at transcriptOrder and never merges with read-only tools', () => {
  const assistantMessage: Message = {
    id: 'msg-1',
    sessionId: 'session-1',
    runId: 'run-1',
    role: 'assistant',
    text: '先看下面的对比卡片：随后可以一键确认。',
    createdAt: at,
    transcriptParts: [
      { id: 'p1', kind: 'text', order: 1, start: 0, end: 10, at },
      { id: 'p2', kind: 'text', order: 4, start: 10, end: 19, at },
    ],
  };
  const tools: ToolCall[] = [
    makeTool({ id: 't-read', name: 'Read', transcriptOrder: 2 }),
    makeTool({ id: 't-ui', name: RENDER_UI_TOOL_NAME, transcriptOrder: 3 }),
  ];

  const rows = orderedTranscriptRows(baseRun, [assistantMessage], tools);
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['text', 'tool', 'ui', 'text'],
  );
  assert.equal(rows[2]?.kind, 'ui');
  if (rows[2]?.kind === 'ui') {
    assert.equal(rows[2].tool.id, 't-ui');
  }
});

test('createUiActionHandlers enforces whitelists, serializes form state, and respects disabled/standalone guards', async () => {
  const sent: string[] = [];
  const copied: string[] = [];
  const openedUrls: string[] = [];
  const notices: Array<{ tone: string; message: string }> = [];

  const labels = {
    replySent: 'sent',
    replyUnavailable: 'reply-unavailable',
    copied: 'copied',
    copyFailed: 'copy-failed',
    invalidUrl: 'invalid-url',
    urlOpened: 'url-opened',
    filePathCopied: 'path-copied',
    fileUnavailable: 'file-unavailable',
    invalidFilePath: 'invalid-path',
  };

  const handlers = createUiActionHandlers({
    disabled: false,
    canOpenFile: true,
    getState: () => ({ branch: 'main', checks: ['typecheck'] }),
    onSendReply: (text) => {
      sent.push(text);
      return true;
    },
    onOpenUrl: (url) => openedUrls.push(url),
    onCopyText: async (text) => {
      copied.push(text);
      return true;
    },
    onNotify: (notice) => notices.push(notice),
    labels,
  });

  await handlers.send_reply?.({ message: '请按配置执行', includeState: true });
  assert.equal(sent.length, 1);
  assert.ok(sent[0]?.includes('请按配置执行'));
  assert.ok(sent[0]?.includes('"branch": "main"'));

  await handlers.open_url?.({ url: 'javascript:void(0)' });
  assert.equal(openedUrls.length, 0);
  assert.equal(notices.at(-1)?.tone, 'danger');

  await handlers.open_url?.({ url: 'https://json-render.dev' });
  assert.deepEqual(openedUrls, ['https://json-render.dev']);

  await handlers.open_file?.({ path: '../secret.txt' });
  assert.equal(notices.at(-1)?.tone, 'danger');

  await handlers.open_file?.({ path: 'shared/ui-catalog/catalog.ts' });
  assert.deepEqual(copied, ['shared/ui-catalog/catalog.ts']);

  assert.equal(formatReplyWithState('hello', {}, true), 'hello');
});

test('RenderUiCard renders loading skeleton, valid json-render tree, and graceful error fallback', () => {
  const loadingHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeTool({ status: 'running', output: '', inputSummary: '{"title":"每日构建巡检"}' }),
      onOutput: () => undefined,
    }),
  );
  assert.ok(loadingHtml.includes('genui-frame is-loading'));
  assert.ok(loadingHtml.includes('每日构建巡检'));

  const validOutput = JSON.stringify({
    ok: true,
    version: 1,
    title: '构建状态',
    elementCount: 3,
    actions: [],
    spec: {
      root: 'c',
      elements: {
        c: { type: 'Card', props: { title: '今日构建概览' }, children: ['m', 't'] },
        m: { type: 'Metric', props: { label: '通过率', value: '98.4%', tone: 'success' } },
        t: {
          type: 'Table',
          props: {
            columns: [{ key: 'step', label: '步骤' }],
            rows: [{ step: 'typecheck' }],
          },
        },
      },
    },
  });

  const renderedHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeTool({ status: 'succeeded', output: validOutput }),
      onOutput: () => undefined,
    }),
  );
  assert.ok(renderedHtml.includes('今日构建概览'));
  assert.ok(renderedHtml.includes('98.4%'));
  assert.ok(renderedHtml.includes('typecheck'));
  assert.ok(renderedHtml.includes('data-transcript-kind="ui"'));

  const corruptedHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeTool({ status: 'succeeded', output: '{not-json' }),
      onOutput: () => undefined,
    }),
  );
  assert.ok(corruptedHtml.includes('genui-frame is-error'));
});

test('ref-delegated action wrapper reflects disabled transition from true to false', async () => {
  const sent: string[] = [];
  const notices: string[] = [];
  let disabled = true;
  const makeHandlers = () =>
    createUiActionHandlers({
      disabled,
      canOpenFile: true,
      getState: () => ({}),
      onSendReply: (text) => {
        sent.push(text);
        return true;
      },
      onCopyText: () => true,
      onNotify: (notice) => notices.push(notice.message),
      labels: {
        replySent: 'sent',
        replyUnavailable: 'unavailable',
        copied: 'copied',
        copyFailed: 'copy-failed',
        invalidUrl: 'invalid-url',
        urlOpened: 'opened',
        filePathCopied: 'file-copied',
        fileUnavailable: 'file-unavailable',
        invalidFilePath: 'invalid-file',
      },
    });
  const ref = { current: makeHandlers() };
  const stableSendReply = (params: Record<string, unknown>) => ref.current.send_reply?.(params);

  await stableSendReply({ message: 'first' });
  assert.equal(sent.length, 0);
  assert.equal(notices.at(-1), 'unavailable');

  disabled = false;
  ref.current = makeHandlers();
  await stableSendReply({ message: 'second' });
  assert.deepEqual(sent, ['second']);
  assert.equal(notices.at(-1), 'sent');
});

test('extractUiOnlyStateKeys and formatReplyWithState filter pure UI state and honor explicit statePaths', () => {
  const checked = validateUiSpec({
    root: 'root',
    state: { activeTab: 'overview', _internal: true, project: 'atelier', nested: { env: 'prod' } },
    elements: {
      root: { type: 'Stack', props: {}, children: ['tabs', 'inp'] },
      tabs: {
        type: 'Tabs',
        props: { tabs: [{ id: 'overview', label: '概览' }], value: { $bindState: '/activeTab' } },
      },
      inp: {
        type: 'Input',
        props: { label: '项目', value: { $bindState: '/project' } },
      },
    },
  });
  assert.equal(checked.ok, true);
  if (!checked.ok) return;

  const uiOnly = extractUiOnlyStateKeys(checked.spec);
  assert.equal(uiOnly.has('activeTab'), true);
  assert.equal(uiOnly.has('project'), false);

  const autoFiltered = formatReplyWithState(
    '已确认',
    { activeTab: 'overview', _internal: true, $tmp: 1, project: 'atelier' },
    true,
    { excludeKeys: uiOnly },
  );
  assert.ok(autoFiltered.includes('"project": "atelier"'));
  assert.equal(autoFiltered.includes('activeTab'), false);
  assert.equal(autoFiltered.includes('_internal'), false);
  assert.equal(autoFiltered.includes('$tmp'), false);

  const explicitPaths = formatReplyWithState(
    '仅回传指定字段',
    { activeTab: 'overview', project: 'atelier', nested: { env: 'prod' } },
    true,
    { excludeKeys: uiOnly, includePaths: ['/project', '/nested/env'] },
  );
  assert.ok(explicitPaths.includes('"project": "atelier"'));
  assert.ok(explicitPaths.includes('"nested/env": "prod"'));
  assert.equal(explicitPaths.includes('activeTab'), false);
});

test('createUiActionHandlers enforces form validation on includeState and prevents rapid duplicate clicks', async () => {
  const sent: string[] = [];
  const notices: Array<{ tone: string; message: string }> = [];
  let formValid = false;

  const handlers = createUiActionHandlers({
    disabled: false,
    canOpenFile: false,
    getState: () => ({ name: formValid ? 'atelier' : '' }),
    validateForm: () => ({ valid: formValid, missingLabels: formValid ? [] : ['项目名称'] }),
    replyCooldownMs: 5000,
    onSendReply: (text) => {
      sent.push(text);
      return true;
    },
    onCopyText: () => true,
    onNotify: (n) => notices.push(n),
    labels: {
      replySent: 'sent',
      replyUnavailable: 'unavailable',
      replyDuplicate: 'duplicate-blocked',
      formatRequiredMissing: (fields) => `missing:${fields.join(',')}`,
      copied: 'copied',
      copyFailed: 'copy-failed',
      invalidUrl: 'invalid-url',
      urlOpened: 'opened',
      filePathCopied: 'file-copied',
      fileUnavailable: 'file-unavailable',
      invalidFilePath: 'invalid-file',
    },
  });

  // 1. Form submission blocked when required field is missing
  await handlers.send_reply?.({ message: '提交表单', includeState: true });
  assert.equal(sent.length, 0);
  assert.equal(notices.at(-1)?.tone, 'warning');
  assert.equal(notices.at(-1)?.message, 'missing:项目名称');

  // 2. After filling required field, first submit succeeds and immediate second click is blocked
  formValid = true;
  await handlers.send_reply?.({ message: '提交表单', includeState: true });
  await handlers.send_reply?.({ message: '提交表单', includeState: true });
  assert.equal(sent.length, 1);
  assert.equal(notices.at(-1)?.message, 'duplicate-blocked');
});

test('RenderUiCard renders progressive streaming preview during running and orderedTranscriptRows keeps stable ui key', () => {
  const partialInput =
    '{"title":"流式指标卡","spec":{"root":"c","elements":{' +
    '"c":{"type":"Card","props":{"title":"流式实时数据"},"children":["m1","m2"]},' +
    '"m1":{"type":"Metric","props":{"label":"吞吐","value":"1.2k/s","tone":"success"}},' +
    '"m2":{"type":"Metric","props":{"label":"错误率"';

  const streamingHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeTool({ status: 'running', output: '', inputSummary: partialInput }),
      onOutput: () => undefined,
    }),
  );
  assert.ok(streamingHtml.includes('data-genui-streaming="true"'));
  assert.ok(streamingHtml.includes('genui-surface-streaming'));
  assert.ok(streamingHtml.includes('inert=""'));
  assert.ok(streamingHtml.includes('流式实时数据'));
  assert.ok(streamingHtml.includes('1.2k/s'));
  assert.equal(
    streamingHtml.includes('错误率'),
    false,
    'Incomplete leaf element should be skipped',
  );

  // orderedTranscriptRows assigns the same `ui:<toolCallId>` key to preparing render_ui notice
  const preparingRun: Run = {
    ...baseRun,
    id: 'r-stream',
    status: 'running',
    transcript: {
      version: 1,
      notices: [
        {
          kind: 'tool_preparing',
          order: 2,
          at: '2026-12-10T00:00:01Z',
          toolCallId: 'r-stream:ui_1',
          toolName: RENDER_UI_TOOL_NAME,
          inputPreview: partialInput,
        },
      ],
    },
  };
  const rows = orderedTranscriptRows(preparingRun, [], []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.kind, 'notice');
  assert.equal(rows[0]?.key, 'ui:r-stream:ui_1');
});

test('parseStreamingRenderUiInput and RenderUiCard support incremental patches with consistent replay', () => {
  const baseChecked = validateUiSpec({
    root: 'card',
    state: { note: 'keep-draft' },
    elements: {
      card: { type: 'Card', props: { title: '部署检查' }, children: ['m1'] },
      m1: { type: 'Metric', props: { label: '覆盖率', value: '82%' } },
    },
  });
  assert.equal(baseChecked.ok, true);
  if (!baseChecked.ok) return;

  const patches = [
    { op: 'replace', path: '/elements/m1/props/value', value: '96%' },
    {
      op: 'add',
      path: '/elements/m2',
      value: { type: 'Metric', props: { label: '告警数', value: 0, tone: 'success' } },
    },
    { op: 'add', path: '/elements/card/children/-', value: 'm2' },
  ];

  // Streaming preview with patches + baseSpecResolver
  const streamingInput = JSON.stringify({
    title: '部署检查（已更新）',
    targetToolId: 't-base',
    patches,
  }).slice(0, -10);
  const preview = parseStreamingRenderUiInput(streamingInput, (id) =>
    id === 't-base' ? baseChecked.spec : undefined,
  );
  assert.ok(preview?.spec);
  assert.equal(preview.title, '部署检查（已更新）');
  assert.equal((preview.spec.elements.m1?.props as { value?: string })?.value, '96%');

  // Final replayed output matches streaming patched spec
  const applied = applyUiSpecPatches(baseChecked.spec, patches);
  assert.equal(applied.ok, true);
  if (!applied.ok) return;
  const patchedHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeTool({
        id: 't-patched',
        status: 'succeeded',
        output: JSON.stringify({
          ok: true,
          version: 1,
          title: '部署检查（已更新）',
          targetToolId: 't-base',
          patchCount: patches.length,
          elementCount: applied.elementCount,
          actions: applied.actions,
          spec: applied.spec,
        }),
      }),
      onOutput: () => undefined,
    }),
  );
  assert.ok(patchedHtml.includes('96%'));
  assert.ok(patchedHtml.includes('告警数'));
  assert.ok(patchedHtml.includes('增量更新 3 处') || patchedHtml.includes('3 patches applied'));
});

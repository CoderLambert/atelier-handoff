/**
 * @file 验证共享 UI Catalog 校验、mcp__atelier__render_ui 输出摘要压缩与无项目会话权限边界。
 * @implementation 覆盖白名单组件/动作、环路与体积上限、安全 URL/路径守卫、模型回执瘦身及 workspaceFree 放行。
 * @updated 2026-12-14T00:24:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyUiSpecPatches,
  compileUiTemplate,
  COMPONENT_SUPPORTED_EVENTS,
  MAX_UI_ELEMENTS,
  parseRenderUiTitleFromInput,
  parseRenderUiToolOutput,
  RENDER_UI_TOOL_NAME,
  renderUiToolDescription,
  parsePartialJson,
  parseStreamingRenderUiInput,
  validateUiSpec,
} from '#shared/ui-catalog/index.js';
import { customOutputSummary } from '#server/infra/tools/output-context.js';
import { nativeSdkOptions } from '#server/infra/agent/native-harness.js';
import { buildRunSdkToolOptions } from '#server/modules/runs/sdk/tool-options.js';

const validDashboardSpec = {
  root: 'card-root',
  state: {
    activeTab: 'overview',
    scheduleTime: '09:00',
    notifyOnFail: true,
    targets: ['typecheck', 'unit'],
  },
  elements: {
    'card-root': {
      type: 'Card',
      props: {
        title: 'MCP 方案对比',
        description: '基于当前工作台实测兼容性',
        badge: '推荐 Context7',
        badgeVariant: 'success',
      },
      children: ['kpi-grid', 'tabs-main', 'form-row', 'action-row'],
    },
    'kpi-grid': {
      type: 'Grid',
      props: { columns: 2, gap: 'sm' },
      children: ['m1', 'm2'],
    },
    m1: {
      type: 'Metric',
      props: { label: '首选推荐', value: 'Context7', delta: '直连', tone: 'success' },
    },
    m2: {
      type: 'Metric',
      props: { label: '接入耗时', value: '< 1 分钟', hint: '支持内联环境变量' },
    },
    'tabs-main': {
      type: 'Tabs',
      props: {
        value: { $bindState: '/activeTab' },
        tabs: [
          { id: 'overview', label: '核心对比' },
          { id: 'setup', label: '接入指引' },
        ],
      },
      children: ['cmp-table', 'setup-alert'],
    },
    'cmp-table': {
      type: 'Table',
      visible: { $state: '/activeTab', eq: 'overview' },
      props: {
        columns: [
          { key: 'name', label: '服务' },
          { key: 'transport', label: '传输', badge: true },
        ],
        rows: [
          { name: 'Context7', transport: 'stdio' },
          { name: 'Exa', transport: 'http' },
        ],
      },
    },
    'setup-alert': {
      type: 'Alert',
      visible: { $state: '/activeTab', eq: 'setup' },
      props: {
        tone: 'info',
        title: '内联密钥',
        message: '可在配置表单直接填入 CONTEXT7_API_KEY。',
      },
    },
    'form-row': {
      type: 'Stack',
      props: { direction: 'vertical', gap: 'sm' },
      children: ['time-input', 'notify-switch', 'checks'],
    },
    'time-input': {
      type: 'Input',
      props: { label: '巡检时间', value: { $bindState: '/scheduleTime' }, inputType: 'time' },
    },
    'notify-switch': {
      type: 'Switch',
      props: { label: '失败提醒', checked: { $bindState: '/notifyOnFail' } },
    },
    checks: {
      type: 'CheckboxGroup',
      props: {
        label: '检查项',
        value: { $bindState: '/targets' },
        options: [
          { value: 'typecheck', label: 'TypeScript 检查' },
          { value: 'unit', label: '单元测试' },
        ],
      },
    },
    'action-row': {
      type: 'Stack',
      props: { direction: 'horizontal', gap: 'sm', wrap: true },
      children: ['btn-send', 'btn-copy', 'btn-url', 'btn-file'],
    },
    'btn-send': {
      type: 'Button',
      props: { label: '确认配置', variant: 'primary' },
      on: {
        press: {
          action: 'send_reply',
          params: { message: '请按上述配置创建巡检任务', includeState: true },
        },
      },
    },
    'btn-copy': {
      type: 'Button',
      props: { label: '复制命令', variant: 'outline' },
      on: {
        press: {
          action: 'copy_text',
          params: { text: 'npx -y @upstash/context7-mcp', label: '安装命令' },
        },
      },
    },
    'btn-url': {
      type: 'Button',
      props: { label: '官方文档', variant: 'ghost' },
      on: {
        press: {
          action: 'open_url',
          params: { url: 'https://json-render.dev/docs' },
        },
      },
    },
    'btn-file': {
      type: 'Button',
      props: { label: '查看配置', variant: 'ghost' },
      on: {
        press: {
          action: 'open_file',
          params: { path: 'shared/ui-catalog/catalog.ts' },
        },
      },
    },
  },
};

test('validateUiSpec accepts rich valid spec with state bindings and whitelisted actions', () => {
  const result = validateUiSpec(validDashboardSpec);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.elementCount, 16);
  assert.deepEqual(
    result.actions.sort(),
    ['copy_text', 'open_file', 'open_url', 'send_reply'].sort(),
  );
});

test('validateUiSpec rejects unknown component types and non-whitelisted actions', () => {
  const badComp = validateUiSpec({
    root: 'x',
    elements: {
      x: { type: 'RawHtmlScript', props: { html: '<b>bad</b>' } },
    },
  });
  assert.equal(badComp.ok, false);

  const badAction = validateUiSpec({
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'Run' },
        on: { press: { action: 'exec_shell', params: { cmd: 'rm -rf /' } } },
      },
    },
  });
  assert.equal(badAction.ok, false);
});

test('validateUiSpec blocks unsafe URL protocols, path traversal, cycles, and oversized specs', () => {
  const badUrl = validateUiSpec({
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'Bad Link' },
        on: { press: { action: 'open_url', params: { url: 'javascript:void(0)' } } },
      },
    },
  });
  assert.equal(badUrl.ok, false);

  const badPath = validateUiSpec({
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'Bad Path' },
        on: { press: { action: 'open_file', params: { path: '../../.env' } } },
      },
    },
  });
  assert.equal(badPath.ok, false);

  const cycle = validateUiSpec({
    root: 'a',
    elements: {
      a: { type: 'Stack', props: {}, children: ['b'] },
      b: { type: 'Stack', props: {}, children: ['a'] },
    },
  });
  assert.equal(cycle.ok, false);

  const tooManyElements: Record<string, unknown> = {
    root: { type: 'Stack', props: {}, children: [] as string[] },
  };
  for (let i = 0; i < MAX_UI_ELEMENTS + 2; i++) {
    tooManyElements[`t${i}`] = { type: 'Text', props: { content: 'x' } };
  }
  const overLimit = validateUiSpec({ root: 'root', elements: tooManyElements });
  assert.equal(overLimit.ok, false);
});

test('parseRenderUiToolOutput and parseRenderUiTitleFromInput parse valid payloads cleanly', () => {
  const envelope = JSON.stringify({
    ok: true,
    version: 1,
    title: '巡检报告',
    elementCount: 16,
    actions: ['send_reply'],
    spec: validDashboardSpec,
  });
  const parsed = parseRenderUiToolOutput(envelope);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.data.title, '巡检报告');
    assert.equal(parsed.data.elementCount, 16);
  }
  assert.equal(
    parseRenderUiTitleFromInput('{"title":"正在构建对比卡","spec":{"root":"a"'),
    '正在构建对比卡',
  );
});

test('customOutputSummary compacts render_ui receipt for model context while DB retains full spec', () => {
  const result = {
    ok: true,
    version: 1,
    title: 'MCP 方案对比',
    summary: '3 项方案对比与推荐',
    elementCount: 16,
    actions: ['send_reply', 'copy_text'],
    spec: validDashboardSpec,
  };
  const raw = JSON.stringify(result);
  const summary = customOutputSummary(RENDER_UI_TOOL_NAME, 'tool-1', result, raw);
  assert.ok(summary);
  assert.ok(summary.length < raw.length);
  const parsed = JSON.parse(summary);
  assert.equal(parsed.rendered, true);
  assert.equal(parsed.title, 'MCP 方案对比');
  assert.equal(parsed.elementCount, 16);
  assert.deepEqual(parsed.actions, ['send_reply', 'copy_text']);
});

test('workspaceFree canUseTool allows render_ui and cross-project schedule list while denying other tools', async () => {
  const options = buildRunSdkToolOptions({
    native: false,
    read: false,
    workspaceFree: true,
    delegate: false,
    exploreTools: [],
    workerTools: [],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
  });
  assert.ok(options.canUseTool);
  const allowUi = await options.canUseTool(
    RENDER_UI_TOOL_NAME,
    { title: 'Test' },
    {
      signal: new AbortController().signal,
      toolUseID: 'u1',
      requestId: 'req-1',
    },
  );
  assert.equal(allowUi?.behavior, 'allow');

  const denyWrite = await options.canUseTool(
    'Write',
    { file_path: 'a.txt' },
    {
      signal: new AbortController().signal,
      toolUseID: 'u2',
      requestId: 'req-2',
    },
  );
  assert.equal(denyWrite?.behavior, 'deny');
});

test('validateUiSpec rejects prototype keys as element IDs or child references', () => {
  const res = validateUiSpec({
    root: 'constructor',
    elements: {
      card: { type: 'Card', props: { title: 'x' }, children: ['toString'] },
    },
  });
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((issue) => issue.path === 'root'));
  assert.ok(res.issues.some((issue) => issue.path.includes('children')));

  const dangerousId = validateUiSpec({
    root: 'card',
    elements: {
      card: { type: 'Card', props: {}, children: [] },
      constructor: { type: 'Text', props: { content: 'bad' }, children: [] },
    },
  });
  assert.equal(dangerousId.ok, false);
  assert.ok(dangerousId.issues.some((issue) => issue.path === 'elements.constructor'));
});

test('renderUiToolDescription includes component prop/action schema hints and nativeSdkOptions includes UI guidance', () => {
  const desc = renderUiToolDescription();
  assert.match(desc, /Table:.*columns.*rows/u);
  assert.match(desc, /Switch:.*checked.*\$bindState/u);
  assert.match(desc, /send_reply:.*includeState/u);

  const nativeOpts = nativeSdkOptions();
  const append =
    typeof nativeOpts.systemPrompt === 'object' && 'append' in nativeOpts.systemPrompt
      ? (nativeOpts.systemPrompt.append ?? '')
      : '';
  assert.match(append, /render_ui/u);
});

test('validateUiSpec normalizes omitted or flattened element props while still enforcing catalog schema', () => {
  const flattened = validateUiSpec({
    root: 'root',
    state: { activeTab: 'overview' },
    elements: {
      root: { type: 'Card', title: '数据库对比', children: ['tabs', 'divider'] },
      tabs: {
        type: 'Tabs',
        tabs: [
          { id: 'overview', label: '概览' },
          { id: 'perf', label: '性能' },
        ],
        value: { $bindState: '/activeTab' },
        children: ['panelOverview'],
      },
      panelOverview: {
        type: 'Stack',
        visible: { $state: '/activeTab', eq: 'overview' },
        children: ['m1'],
      },
      m1: { type: 'Metric', label: '推荐方案', value: 'SQLite', tone: 'success' },
      divider: { type: 'Divider' },
    },
  });
  assert.equal(flattened.ok, true);
  assert.equal(flattened.elementCount, 5);

  // Strict schema validation still rejects invalid prop values after hoisting.
  const invalidHoisted = validateUiSpec({
    root: 'bad',
    elements: {
      bad: { type: 'Grid', columns: 99 },
    },
  });
  assert.equal(invalidHoisted.ok, false);
});

test('validateUiSpec hoists on/visible meta fields nested inside props so buttons stay clickable', () => {
  const nestedBindings = validateUiSpec({
    root: 'root',
    state: { picks: ['ai-eng'] },
    elements: {
      root: { type: 'Stack', props: { direction: 'vertical', gap: 'md' }, children: ['btn'] },
      btn: {
        type: 'Button',
        props: {
          label: '下载勾选项',
          on: {
            press: {
              action: 'send_reply',
              params: { message: '我选好了，请下载勾选项', includeState: true },
            },
          },
        },
      },
    },
  });
  assert.equal(nestedBindings.ok, true);
  if (nestedBindings.ok) {
    assert.deepEqual(nestedBindings.actions, ['send_reply']);
    const btn = nestedBindings.spec.elements.btn as unknown as {
      on?: unknown;
      props: Record<string, unknown>;
    };
    assert.deepEqual(btn.on, {
      press: {
        action: 'send_reply',
        params: { message: '我选好了，请下载勾选项', includeState: true },
      },
    });
    assert.deepEqual(btn.props, { label: '下载勾选项' });
  }

  // A disallowed action hidden inside props.on must still be rejected.
  const nestedIllegal = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Stack', children: ['btn'] },
      btn: {
        type: 'Button',
        props: { label: 'x', on: { press: { action: 'run_shell', params: {} } } },
      },
    },
  });
  assert.equal(nestedIllegal.ok, false);

  // Declaring on at both element level and inside props is ambiguous and rejected.
  const duplicateOn = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Stack', children: ['btn'] },
      btn: {
        type: 'Button',
        on: { press: { action: 'copy_text', params: { text: 'a' } } },
        props: {
          label: 'x',
          on: { press: { action: 'send_reply', params: { message: 'b' } } },
        },
      },
    },
  });
  assert.equal(duplicateOn.ok, false);
  if (!duplicateOn.ok) {
    assert.ok(duplicateOn.issues.some((issue) => issue.path === 'elements.btn.on'));
  }

  // Historical tool outputs containing props.on are repaired on parse as well.
  const historical = parseRenderUiToolOutput(
    JSON.stringify({
      ok: true,
      version: 1,
      title: '历史卡片',
      elementCount: 2,
      actions: [],
      spec: {
        root: 'root',
        elements: {
          root: { type: 'Stack', children: ['btn'] },
          btn: {
            type: 'Button',
            props: {
              label: '下载',
              on: { press: { action: 'send_reply', params: { message: 'go' } } },
            },
          },
        },
      },
    }),
  );
  assert.equal(historical.ok, true);
  if (historical.ok) {
    assert.deepEqual(historical.data.actions, ['send_reply']);
    const btn = historical.data.spec.elements.btn as unknown as {
      on?: unknown;
      props: Record<string, unknown>;
    };
    assert.deepEqual(btn.on, { press: { action: 'send_reply', params: { message: 'go' } } });
    assert.deepEqual(btn.props, { label: '下载' });
  }
});

test('validateUiSpec hoists slots.default and props.children into children and rejects disconnected root', () => {
  const fromSlot = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Card', props: { title: 'Slot Card' }, slots: { default: ['t1'] } },
      t1: { type: 'Text', props: { content: 'hello' } },
    },
  });
  assert.equal(fromSlot.ok, true);
  if (fromSlot.ok) {
    assert.deepEqual(fromSlot.spec.elements.root?.children, ['t1']);
  }

  const fromPropsChildren = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Card', props: { title: 'Props Children', children: ['t1'] } },
      t1: { type: 'Text', props: { content: 'hello' } },
    },
  });
  assert.equal(fromPropsChildren.ok, true);
  if (fromPropsChildren.ok) {
    assert.deepEqual(fromPropsChildren.spec.elements.root?.children, ['t1']);
  }

  const disconnected = validateUiSpec({
    root: 'root',
    elements: {
      root: { type: 'Card', props: {} },
      t1: { type: 'Text', props: { content: 'orphan' } },
    },
  });
  assert.equal(disconnected.ok, false);
});

test('validateUiSpec handles explicit undefined element meta, cleans duplicate props.visible, and normalizes Button on.click to on.press', () => {
  const res = validateUiSpec({
    root: 'root',
    state: { show: true },
    elements: {
      root: {
        type: 'Card',
        props: { title: '边界校验' },
        children: ['panel', 'btnTop', 'btnNested'],
      },
      panel: {
        type: 'Text',
        visible: { $state: '/show', eq: true },
        props: { content: '可见文本', visible: { $state: '/show', eq: false } },
      },
      btnTop: {
        type: 'Button',
        props: { label: '顶层 click 别名' },
        on: { click: { action: 'send_reply', params: { message: 'top-click' } } },
      },
      btnNested: {
        type: 'Button',
        on: undefined,
        props: {
          label: '嵌套 click 别名',
          on: { click: { action: 'copy_text', params: { text: 'nested-click' } } },
        },
      },
    },
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  const panel = res.spec.elements.panel as Record<string, unknown>;
  assert.deepEqual(panel.visible, { $state: '/show', eq: true });
  assert.equal('visible' in (panel.props as Record<string, unknown>), false);

  const btnTop = res.spec.elements.btnTop as Record<string, unknown>;
  assert.deepEqual(btnTop.on, {
    press: { action: 'send_reply', params: { message: 'top-click' } },
  });

  const btnNested = res.spec.elements.btnNested as Record<string, unknown>;
  assert.deepEqual(btnNested.on, {
    press: { action: 'copy_text', params: { text: 'nested-click' } },
  });
  assert.equal('on' in (btnNested.props as Record<string, unknown>), false);
  assert.deepEqual(res.actions.sort(), ['copy_text', 'send_reply']);
});

test('validateUiSpec enforces per-component supported events and normalizes common LLM event aliases', () => {
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Button, ['press']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Tabs, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Input, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Textarea, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Select, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Switch, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.CheckboxGroup, ['change']);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Card, []);
  assert.deepEqual(COMPONENT_SUPPORTED_EVENTS.Text, []);

  // Common LLM aliases normalize cleanly to each component's canonical event.
  const aliased = validateUiSpec({
    root: 'root',
    state: { tab: 'a', name: '', choice: 'x', flag: false },
    elements: {
      root: { type: 'Stack', props: {}, children: ['tabs', 'inp', 'sel', 'sw', 'btn'] },
      tabs: {
        type: 'Tabs',
        props: { tabs: [{ id: 'a', label: 'A' }], value: { $bindState: '/tab' } },
        on: { tabChange: { action: 'setState', params: { statePath: '/t', value: true } } },
      },
      inp: {
        type: 'Input',
        props: { label: '名称', value: { $bindState: '/name' } },
        on: { input: { action: 'setState', params: { statePath: '/i', value: true } } },
      },
      sel: {
        type: 'Select',
        props: {
          label: '选项',
          value: { $bindState: '/choice' },
          options: [{ value: 'x', label: 'X' }],
        },
        on: { select: { action: 'setState', params: { statePath: '/s', value: true } } },
      },
      sw: {
        type: 'Switch',
        props: { label: '开关', checked: { $bindState: '/flag' } },
        on: { toggle: { action: 'setState', params: { statePath: '/w', value: true } } },
      },
      btn: {
        type: 'Button',
        props: { label: '提交' },
        on: { submit: { action: 'send_reply', params: { message: 'ok' } } },
      },
    },
  });
  assert.equal(aliased.ok, true);
  if (aliased.ok) {
    for (const id of ['tabs', 'inp', 'sel', 'sw']) {
      const el = aliased.spec.elements[id] as Record<string, unknown>;
      assert.ok(
        el.on && 'change' in (el.on as Record<string, unknown>),
        `${id} should normalize to on.change`,
      );
    }
    const btn = aliased.spec.elements.btn as Record<string, unknown>;
    assert.ok(
      btn.on && 'press' in (btn.on as Record<string, unknown>),
      'btn should normalize to on.press',
    );
  }

  // Unsupported event on interactive component is rejected.
  const badBtnEvent = validateUiSpec({
    root: 'btn',
    elements: {
      btn: {
        type: 'Button',
        props: { label: 'Hover' },
        on: { hover: { action: 'copy_text', params: { text: 'x' } } },
      },
    },
  });
  assert.equal(badBtnEvent.ok, false);
  if (!badBtnEvent.ok) {
    assert.ok(
      badBtnEvent.issues.some(
        (i) => i.path === 'elements.btn.on.hover' && i.message.includes('press'),
      ),
    );
  }

  // Attaching on to a non-interactive display/layout component is rejected.
  const nonInteractiveOn = validateUiSpec({
    root: 'card',
    elements: {
      card: {
        type: 'Card',
        props: { title: '不可点击卡片' },
        on: { click: { action: 'send_reply', params: { message: 'hi' } } },
      },
    },
  });
  assert.equal(nonInteractiveOn.ok, false);
  if (!nonInteractiveOn.ok) {
    assert.ok(nonInteractiveOn.issues.some((i) => i.path === 'elements.card.on.click'));
  }

  // Declaring both canonical event and its alias on the same element is rejected.
  const duplicateAlias = validateUiSpec({
    root: 'btn',
    elements: {
      btn: {
        type: 'Button',
        props: { label: '冲突' },
        on: {
          press: { action: 'copy_text', params: { text: 'a' } },
          click: { action: 'copy_text', params: { text: 'b' } },
        },
      },
    },
  });
  assert.equal(duplicateAlias.ok, false);
  if (!duplicateAlias.ok) {
    assert.ok(duplicateAlias.issues.some((i) => i.path === 'elements.btn.on.click'));
  }
});

test('validateUiSpec supports Progress, Accordion, Chart, and RadioGroup with strict schemas and event rules', () => {
  const valid = validateUiSpec({
    root: 'root',
    state: { strategy: 'canary', openFaq: 'q1' },
    elements: {
      root: {
        type: 'Stack',
        props: { gap: 'md' },
        children: ['prog', 'acc', 'barChart', 'lineChart', 'radio'],
      },
      prog: {
        type: 'Progress',
        props: { label: '覆盖率', value: 84, max: 100, tone: 'success' },
      },
      acc: {
        type: 'Accordion',
        props: {
          items: [
            {
              id: 'q1',
              title: '为何选择纯 SVG？',
              content: '零额外依赖，体积小且自适应主题。',
              badge: '架构',
            },
            { id: 'q2', title: '最大支持多少数据点？', content: '最多 24 个数据点。' },
          ],
          type: 'single',
          value: { $bindState: '/openFaq' },
        },
        on: {
          toggle: { action: 'setState', params: { statePath: '/toggled', value: true } },
        },
      },
      barChart: {
        type: 'Chart',
        props: {
          type: 'bar',
          title: '各引擎 P95 延迟',
          unit: 'ms',
          data: [
            { label: 'SQLite', value: 4, tone: 'success' },
            { label: 'PostgreSQL', value: 18 },
            { label: 'MySQL', value: 22, tone: 'warning' },
          ],
        },
      },
      lineChart: {
        type: 'Chart',
        props: {
          type: 'line',
          title: '周构建耗时趋势',
          unit: 's',
          data: [
            { label: 'W1', value: 42 },
            { label: 'W2', value: 35 },
            { label: 'W3', value: 28, tone: 'success' },
          ],
        },
      },
      radio: {
        type: 'RadioGroup',
        props: {
          label: '发布策略',
          value: { $bindState: '/strategy' },
          required: true,
          orientation: 'horizontal',
          options: [
            { value: 'canary', label: '灰度发布', description: '先放 10% 流量' },
            { value: 'full', label: '全量发布' },
          ],
        },
        on: {
          select: { action: 'setState', params: { statePath: '/radioChanged', value: true } },
        },
      },
    },
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.elementCount, 6);
    const accEl = valid.spec.elements.acc as unknown as { on?: Record<string, unknown> };
    const radioEl = valid.spec.elements.radio as unknown as { on?: Record<string, unknown> };
    assert.ok(
      accEl.on && 'change' in accEl.on,
      'Accordion toggle alias should normalize to change',
    );
    assert.ok(
      radioEl.on && 'change' in radioEl.on,
      'RadioGroup select alias should normalize to change',
    );
  }

  // Non-interactive display components must reject `on` bindings
  const chartWithEvent = validateUiSpec({
    root: 'c',
    elements: {
      c: {
        type: 'Chart',
        props: { type: 'bar', data: [{ label: 'A', value: 10 }] },
        on: { press: { action: 'copy_text', params: { text: 'x' } } },
      },
    },
  });
  assert.equal(chartWithEvent.ok, false);

  const progressWithEvent = validateUiSpec({
    root: 'p',
    elements: {
      p: {
        type: 'Progress',
        props: { value: 50 },
        on: { change: { action: 'setState', params: { statePath: '/x', value: 1 } } },
      },
    },
  });
  assert.equal(progressWithEvent.ok, false);
});

test('parsePartialJson repairs truncated strings, unicode escapes, dangling keys/colons, and incomplete literals', () => {
  assert.deepEqual(parsePartialJson('{"a":1,"b":"ok"}'), { a: 1, b: 'ok' });
  assert.deepEqual(parsePartialJson('{"title":"部署进度","text":"正在检查第 2'), {
    title: '部署进度',
    text: '正在检查第 2',
  });
  assert.deepEqual(parsePartialJson('{"text":"hello \\u00'), { text: 'hello ' });
  assert.deepEqual(parsePartialJson('{"title":"A","spec":'), { title: 'A' });
  assert.deepEqual(parsePartialJson('{"title":"A","spec"'), { title: 'A' });
  assert.deepEqual(parsePartialJson('{"items":["a","b",'), { items: ['a', 'b'] });
  assert.deepEqual(parsePartialJson('{"ok":tru'), {});
  assert.deepEqual(parsePartialJson('{"ok":true,"count":12.'), { ok: true });
  assert.deepEqual(parsePartialJson('{"ok":true,"delta":-12.'), { ok: true });
  assert.deepEqual(parsePartialJson('{"ok":true,"delta":-12.3e+'), { ok: true });
  assert.deepEqual(parsePartialJson('{"ok":true,"delta":-12.3}'), { ok: true, delta: -12.3 });
  assert.equal(parsePartialJson(''), undefined);
  assert.equal(parsePartialJson('not-json'), undefined);
});

test('parseStreamingRenderUiInput extracts renderable partial specs progressively and skips incomplete leaves', () => {
  // 1) Only title has arrived -> no spec yet, falls back to skeleton with title
  const early = parseStreamingRenderUiInput(
    '{"title":"发布监控","spec":{"root":"root","elements":{',
  );
  assert.equal(early?.title, '发布监控');
  assert.equal(early?.spec, undefined);
  assert.equal(early?.elementCount, 0);

  // 2) Pure layout root with 0 valid children -> keep skeleton
  const emptyRoot = parseStreamingRenderUiInput(
    '{"title":"发布监控","spec":{"root":"root","elements":{"root":{"type":"Stack","children":["m1","m2"]}}}}',
  );
  assert.equal(emptyRoot?.title, '发布监控');
  assert.equal(emptyRoot?.spec, undefined);

  // 3) Root + one complete Metric + one incomplete Metric (missing value) + one unstreamed child id
  const partialJson =
    '{"title":"发布监控","spec":{"root":"root","elements":{' +
    '"root":{"type":"Card","props":{"title":"实时指标"},"children":["m1","m2","m3"]},' +
    '"m1":{"type":"Metric","props":{"label":"成功率","value":"99.8%","tone":"success"},"on":{"press":{"action":"copy_text","params":{"text":"x"}}}},' +
    '"m2":{"type":"Metric","props":{"label":"延迟"';
  const preview = parseStreamingRenderUiInput(partialJson);
  assert.ok(preview?.spec, 'Expected progressive spec once valid child is available');
  assert.equal(preview.title, '发布监控');
  assert.equal(preview.elementCount, 2);
  assert.deepEqual(preview.spec.elements.root?.children, ['m1']);
  assert.equal(
    'm2' in preview.spec.elements,
    false,
    'Incomplete Metric missing required value must be skipped',
  );
  assert.equal('m3' in preview.spec.elements, false);
  const m1 = preview.spec.elements.m1 as Record<string, unknown>;
  assert.equal(m1.on, undefined, 'Streaming preview must strip action bindings');
});

test('compileUiTemplate compiles option_comparison, risk_checklist, and git_diff_review into valid catalog specs', () => {
  const opt = compileUiTemplate(
    'option_comparison',
    {
      summary: '推荐方案 A，改造成本最低。',
      recommendedId: 'opt-a',
      options: [
        {
          id: 'opt-a',
          title: '方案 A',
          badge: '推荐',
          summary: '复用现有调度器',
          pros: ['零新增依赖'],
          cons: ['扩展性一般'],
          effort: '1天',
        },
        {
          id: 'opt-b',
          title: '方案 B',
          summary: '引入独立队列',
          pros: ['高吞吐'],
          cons: ['运维复杂'],
          effort: '4天',
        },
      ],
      allowNote: true,
    },
    '队列方案选型',
  );
  assert.equal(opt.ok, true);
  if (opt.ok) {
    const validated = validateUiSpec(opt.spec);
    assert.equal(validated.ok, true);
  }

  const risk = compileUiTemplate(
    'risk_checklist',
    {
      description: '即将执行数据库索引变更',
      tone: 'warning',
      checks: [
        { id: 'backup', label: '已确认备份可用', defaultChecked: true },
        { id: 'window', label: '处于低峰维护窗口' },
      ],
      allowComment: true,
    },
    '发布前审批清单',
  );
  assert.equal(risk.ok, true);
  if (risk.ok) {
    const validated = validateUiSpec(risk.spec);
    assert.equal(validated.ok, true);
  }

  const git = compileUiTemplate(
    'git_diff_review',
    {
      branch: 'feat/chat-json-render',
      baseBranch: 'main',
      summary: '新增 GenUI 预置模板与工作台动作',
      stats: { files: 4, additions: 210, deletions: 18 },
      files: [
        {
          path: 'shared/ui-catalog/templates.ts',
          status: 'added',
          risk: 'low',
          summary: '模板编译器',
        },
      ],
      primaryFile: 'shared/ui-catalog/templates.ts',
      suggestedTicketTitle: '补充 GenUI 模板端到端回归',
    },
    '变更审核摘要',
  );
  assert.equal(git.ok, true);
  if (git.ok) {
    const validated = validateUiSpec(git.spec);
    assert.equal(validated.ok, true);
    if (validated.ok) {
      assert.ok(validated.actions.includes('open_panel'));
      assert.ok(validated.actions.includes('open_file'));
      assert.ok(validated.actions.includes('create_ticket_draft'));
    }
  }
});

test('validateUiSpec enforces whitelist and cross-panel action rules for open_panel and create_ticket_draft', () => {
  const validSpec = {
    root: 'root',
    elements: {
      root: { type: 'Stack', children: ['b1', 'b2'] },
      b1: {
        type: 'Button',
        props: { label: '打开 Git 刷新' },
        on: {
          press: { action: 'open_panel', params: { target: 'atelier.git', actionId: 'refresh' } },
        },
      },
      b2: {
        type: 'Button',
        props: { label: '创建草案' },
        on: {
          press: {
            action: 'create_ticket_draft',
            params: { title: '跟进安全修复', description: '补齐边界校验', priority: 'high' },
          },
        },
      },
    },
  };
  assert.equal(validateUiSpec(validSpec).ok, true);

  const badTarget = {
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'Bad' },
        on: { press: { action: 'open_panel', params: { target: 'atelier.unknown' } } },
      },
    },
  };
  assert.equal(validateUiSpec(badTarget).ok, false);

  const crossPanelAction = {
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'Cross' },
        on: {
          press: { action: 'open_panel', params: { target: 'atelier.git', actionId: 'reload' } },
        },
      },
    },
  };
  assert.equal(validateUiSpec(crossPanelAction).ok, false);

  const badTicket = {
    root: 'b',
    elements: {
      b: {
        type: 'Button',
        props: { label: 'BadTicket' },
        on: { press: { action: 'create_ticket_draft', params: { title: '', description: '' } } },
      },
    },
  };
  assert.equal(validateUiSpec(badTicket).ok, false);
});

test('parseStreamingRenderUiInput compiles Fixed Schema template + data progressively', () => {
  const streamInput = JSON.stringify({
    title: '变更摘要',
    template: 'git_diff_review',
    data: {
      stats: { files: 2, additions: 40, deletions: 5 },
      files: [{ path: 'src/index.ts', status: 'modified' }],
    },
  });
  const preview = parseStreamingRenderUiInput(streamInput);
  assert.ok(preview?.spec);
  assert.equal(preview.title, '变更摘要');
  assert.ok(preview.elementCount >= 5);
});

test('applyUiSpecPatches applies RFC 6902 patches, enforces security/DAG rules, and rejects unsafe pointers', () => {
  const baseChecked = validateUiSpec({
    root: 'card',
    state: { env: 'dev', notes: 'keep-me' },
    elements: {
      card: { type: 'Card', props: { title: '服务概览' }, children: ['tbl'] },
      tbl: {
        type: 'Table',
        props: {
          columns: [
            { key: 'name', label: '服务' },
            { key: 'status', label: '状态' },
          ],
          rows: [{ name: 'api', status: 'ok' }],
        },
      },
    },
  });
  assert.equal(baseChecked.ok, true);
  if (!baseChecked.ok) return;

  // Add a column + metric without touching /state/notes
  const patched = applyUiSpecPatches(baseChecked.spec, [
    {
      op: 'add',
      path: '/elements/tbl/props/columns/-',
      value: { key: 'latency', label: '延迟' },
    },
    {
      op: 'replace',
      path: '/elements/tbl/props/rows/0/latency',
      value: '18ms',
    },
    {
      op: 'add',
      path: '/elements/m1',
      value: { type: 'Metric', props: { label: 'P95', value: '18ms', tone: 'success' } },
    },
    {
      op: 'add',
      path: '/elements/card/children/-',
      value: 'm1',
    },
  ]);
  assert.equal(patched.ok, true);
  if (patched.ok) {
    assert.equal(patched.elementCount, 3);
    assert.equal((patched.spec.state as Record<string, unknown>).notes, 'keep-me');
  }

  // Reject prototype pollution pointer
  const unsafePtr = applyUiSpecPatches(baseChecked.spec, [
    { op: 'add', path: '/elements/__proto__/polluted', value: true },
  ]);
  assert.equal(unsafePtr.ok, false);

  // Reject patch that introduces an unknown action
  const badActionPatch = applyUiSpecPatches(baseChecked.spec, [
    {
      op: 'add',
      path: '/elements/b1',
      value: {
        type: 'Button',
        props: { label: 'Run' },
        on: { press: { action: 'eval_shell', params: {} } },
      },
    },
    { op: 'add', path: '/elements/card/children/-', value: 'b1' },
  ]);
  assert.equal(badActionPatch.ok, false);
});

test('validateUiSpec validates element-level and hoisted watch rules with action security checks', () => {
  const validWatch = validateUiSpec({
    root: 'form',
    state: { env: 'dev', port: 8080 },
    elements: {
      form: { type: 'Stack', props: {}, children: ['envSelect'] },
      envSelect: {
        type: 'Select',
        props: {
          label: '环境',
          value: { $bindState: '/env' },
          options: [
            { value: 'dev', label: '开发' },
            { value: 'prod', label: '生产' },
          ],
          watch: {
            '/env': {
              action: 'setState',
              params: {
                statePath: '/port',
                value: { $cond: { $state: '/env', eq: 'prod' }, $then: 443, $else: 8080 },
              },
            },
          },
        },
      },
    },
  });
  assert.equal(validWatch.ok, true);
  if (validWatch.ok) {
    const el = validWatch.spec.elements.envSelect as Record<string, unknown>;
    assert.ok(el.watch);
    assert.equal('watch' in (el.props as Record<string, unknown>), false);
  }

  // Reject unsafe watch path or disallowed action
  const badWatchAction = validateUiSpec({
    root: 'form',
    state: { env: 'dev' },
    elements: {
      form: { type: 'Stack', props: {}, children: ['envSelect'] },
      envSelect: {
        type: 'Select',
        props: {
          label: '环境',
          value: { $bindState: '/env' },
          options: [{ value: 'dev', label: '开发' }],
        },
        watch: {
          '/env': { action: 'exec_arbitrary', params: {} },
        },
      },
    },
  });
  assert.equal(badWatchAction.ok, false);

  const badWatchPointer = validateUiSpec({
    root: 'form',
    state: { env: 'dev' },
    elements: {
      form: { type: 'Stack', props: {}, children: ['envSelect'] },
      envSelect: {
        type: 'Select',
        props: {
          label: '环境',
          value: { $bindState: '/env' },
          options: [{ value: 'dev', label: '开发' }],
        },
        watch: {
          '/__proto__/env': { action: 'setState', params: { statePath: '/port', value: 80 } },
        },
      },
    },
  });
  assert.equal(badWatchPointer.ok, false);
});

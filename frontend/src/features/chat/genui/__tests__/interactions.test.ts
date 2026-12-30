/**
 * @file 基于 happy-dom + React 19 createRoot 的 genui 全交互组件真实 DOM 事件测试。
 * @implementation 覆盖 Button（含 props.on / on.click 归一化与 4 类动作）、Tabs、Input、Textarea、Select、Switch、CheckboxGroup 的真实点击/输入事件、状态绑定与 on.change 触发链路。
 * @updated 2026-12-26T02:38:00-06:00
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { act, createElement } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { ToolCall } from '@shared/types';
import {
  applyUiSpecPatches,
  compileUiTemplate,
  COMPONENT_SUPPORTED_EVENTS,
  RENDER_UI_TOOL_NAME,
  renderUiToolOutputSchema,
  validateUiSpec,
} from '@shared/ui-catalog';
import { createUiActionHandlers } from '../actions';
import type { RenderUiCardProps } from '../render-ui-card';

const at = '2026-12-10T14:30:00.000Z';

let domWindow: Window;
let createRootFn: typeof import('react-dom/client').createRoot;
let RenderUiCardComp: typeof import('../render-ui-card').RenderUiCard;

before(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  domWindow = new Window({ url: 'http://localhost/' });
  const bindings: Record<string, unknown> = {
    window: domWindow,
    document: domWindow.document,
    navigator: domWindow.navigator,
    HTMLElement: domWindow.HTMLElement,
    Element: domWindow.Element,
    Node: domWindow.Node,
    Event: domWindow.Event,
    CustomEvent: domWindow.CustomEvent,
    FocusEvent: domWindow.FocusEvent,
    InputEvent: domWindow.InputEvent,
    MouseEvent: domWindow.MouseEvent,
    PointerEvent: domWindow.PointerEvent,
    KeyboardEvent: domWindow.KeyboardEvent,
    HTMLInputElement: domWindow.HTMLInputElement,
    HTMLTextAreaElement: domWindow.HTMLTextAreaElement,
    HTMLButtonElement: domWindow.HTMLButtonElement,
    HTMLFormElement: domWindow.HTMLFormElement,
    HTMLSelectElement: domWindow.HTMLSelectElement,
    HTMLOptionElement: domWindow.HTMLOptionElement,
    SVGElement: domWindow.SVGElement,
    DocumentFragment: domWindow.DocumentFragment,
    DOMRect: domWindow.DOMRect,
    MutationObserver: domWindow.MutationObserver,
    ResizeObserver: class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    getComputedStyle: domWindow.getComputedStyle.bind(domWindow),
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    cancelAnimationFrame: (id: number) => clearTimeout(id),
  };
  for (const [key, value] of Object.entries(bindings)) {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  }
  // Radix UI pointer capture polyfills for happy-dom
  if (!domWindow.HTMLElement.prototype.hasPointerCapture) {
    domWindow.HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!domWindow.HTMLElement.prototype.setPointerCapture) {
    domWindow.HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  if (!domWindow.HTMLElement.prototype.releasePointerCapture) {
    domWindow.HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
  if (!domWindow.HTMLElement.prototype.scrollIntoView) {
    domWindow.HTMLElement.prototype.scrollIntoView = () => undefined;
  }
  ({ createRoot: createRootFn } = await import('react-dom/client'));
  ({ RenderUiCard: RenderUiCardComp } = await import('../render-ui-card'));
});

after(() => {
  domWindow?.close();
});

function buildValidatedTool(
  rawSpec: unknown,
  title = '交互测试卡片',
  id = 'tool-interact',
): ToolCall {
  const validated = validateUiSpec(rawSpec);
  if (!validated.ok) {
    assert.fail(
      `Spec failed validateUiSpec: ${validated.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
    );
  }
  const envelope = renderUiToolOutputSchema.parse({
    ok: true,
    version: 1,
    title,
    spec: validated.spec,
    elementCount: validated.elementCount,
    actions: validated.actions,
  });
  return {
    id,
    runId: 'run-interact',
    sessionId: 'session-interact',
    name: RENDER_UI_TOOL_NAME,
    transcriptOrder: 1,
    inputSummary: JSON.stringify({ title }),
    status: 'succeeded',
    output: JSON.stringify(envelope),
    startedAt: at,
    endedAt: at,
  };
}

function mountCard(props: RenderUiCardProps): {
  container: HTMLElement;
  root: Root;
  rerender: (nextProps: RenderUiCardProps) => Promise<void>;
  unmount: () => Promise<void>;
} {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRootFn(container);
  act(() => {
    root.render(createElement(RenderUiCardComp, props));
  });
  return {
    container,
    root,
    rerender: async (nextProps) => {
      await act(async () => {
        root.render(createElement(RenderUiCardComp, nextProps));
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    element.tagName === 'TEXTAREA'
      ? domWindow.HTMLTextAreaElement.prototype
      : domWindow.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new domWindow.Event('input', { bubbles: true }) as unknown as Event);
  element.dispatchEvent(new domWindow.Event('change', { bubbles: true }) as unknown as Event);
}

test('all interactive components (Tabs, Input, Textarea, Select, Switch, CheckboxGroup, Button) handle real DOM events and state bindings', async () => {
  const replies: string[] = [];
  const openedUrls: string[] = [];
  const openedFiles: string[] = [];

  const tool = buildValidatedTool(
    {
      root: 'root',
      state: {
        activeTab: 'form',
        targetDir: '~/Downloads',
        notes: '初始备注',
        format: 'epub',
        notify: false,
        picks: ['book-1'],
      },
      elements: {
        root: {
          type: 'Card',
          props: { title: '书单下载交互卡' },
          children: ['tabs'],
        },
        tabs: {
          type: 'Tabs',
          props: {
            tabs: [
              { id: 'form', label: '配置页' },
              { id: 'actions', label: '动作页' },
            ],
            value: { $bindState: '/activeTab' },
            defaultValue: 'form',
          },
          on: {
            change: {
              action: 'setState',
              params: { statePath: '/tabsChanged', value: true },
            },
          },
          children: ['formPanel', 'actionsPanel'],
        },
        formPanel: {
          type: 'Stack',
          props: { gap: 'sm' },
          visible: { $state: '/activeTab', eq: 'form' },
          children: [
            'dirInput',
            'notesArea',
            'formatSelect',
            'notifySwitch',
            'picksGroup',
            'submitBtn',
          ],
        },
        dirInput: {
          type: 'Input',
          props: { label: '保存目录', value: { $bindState: '/targetDir' } },
          on: {
            change: { action: 'setState', params: { statePath: '/inputChanged', value: true } },
          },
        },
        notesArea: {
          type: 'Textarea',
          props: { label: '下载备注', value: { $bindState: '/notes' } },
          on: {
            change: { action: 'setState', params: { statePath: '/textareaChanged', value: true } },
          },
        },
        formatSelect: {
          type: 'Select',
          props: {
            label: '首选格式',
            value: { $bindState: '/format' },
            options: [
              { value: 'epub', label: 'EPUB' },
              { value: 'pdf', label: 'PDF' },
            ],
          },
          on: {
            change: { action: 'setState', params: { statePath: '/selectChanged', value: true } },
          },
        },
        notifySwitch: {
          type: 'Switch',
          props: { label: '完成后通知', checked: { $bindState: '/notify' } },
          on: {
            change: { action: 'setState', params: { statePath: '/switchChanged', value: true } },
          },
        },
        picksGroup: {
          type: 'CheckboxGroup',
          props: {
            label: '勾选书籍',
            value: { $bindState: '/picks' },
            options: [
              { value: 'book-1', label: 'AI Engineering' },
              { value: 'book-2', label: 'AI Agents in Action' },
            ],
          },
          on: {
            change: { action: 'setState', params: { statePath: '/checkboxChanged', value: true } },
          },
        },
        submitBtn: {
          type: 'Button',
          // 刻意采用模型常见错位写法 props.on.click，验证归一化 + 真实点击触发 send_reply
          props: {
            label: '下载勾选书籍',
            variant: 'primary',
            on: {
              click: {
                action: 'send_reply',
                params: { message: '下载勾选的书籍到目录', includeState: true },
              },
            },
          },
        },
        actionsPanel: {
          type: 'Stack',
          props: { direction: 'horizontal', gap: 'sm' },
          visible: { $state: '/activeTab', eq: 'actions' },
          children: ['urlBtn', 'fileBtn', 'copyBtn'],
        },
        urlBtn: {
          type: 'Button',
          props: { label: '打开官网' },
          on: { press: { action: 'open_url', params: { url: 'https://json-render.dev' } } },
        },
        fileBtn: {
          type: 'Button',
          props: { label: '打开文件' },
          on: {
            press: {
              action: 'open_file',
              params: { path: 'shared/ui-catalog/validate.ts' },
            },
          },
        },
        copyBtn: {
          type: 'Button',
          props: { label: '复制摘要' },
          on: { press: { action: 'copy_text', params: { text: 'genui-ok' } } },
        },
      },
    },
    '书单下载',
  );

  const mounted = mountCard({
    tool,
    disabled: false,
    canOpenFile: true,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
    onOpenUiUrl: (url) => openedUrls.push(url),
    onOpenUiFile: (path) => {
      openedFiles.push(path);
      return true;
    },
  });

  try {
    const { container } = mounted;

    // 1. Input 输入事件
    const inputEl = container.querySelector('input[type="text"]') as HTMLInputElement | null;
    assert.ok(inputEl, 'Input element should render');
    await act(async () => {
      setNativeValue(inputEl, '~/Downloads/agent-books');
    });

    // 2. Textarea 输入事件
    const textareaEl = container.querySelector('textarea') as HTMLTextAreaElement | null;
    assert.ok(textareaEl, 'Textarea element should render');
    await act(async () => {
      setNativeValue(textareaEl, '优先 EPUB');
    });

    // 3. Select 下拉展开并选择 PDF
    const selectTrigger = container.querySelector(
      'button[role="combobox"]',
    ) as HTMLButtonElement | null;
    assert.ok(selectTrigger, 'Select combobox trigger should render');
    await act(async () => {
      selectTrigger.focus();
      selectTrigger.dispatchEvent(
        new domWindow.KeyboardEvent('keydown', { bubbles: true, key: ' ' }) as unknown as Event,
      );
    });
    const pdfOption = Array.from(document.querySelectorAll('[role="option"]')).find(
      (el) => el.textContent?.trim() === 'PDF',
    ) as HTMLElement | undefined;
    assert.ok(pdfOption, 'Radix Select PDF option should appear in portal');
    await act(async () => {
      pdfOption.dispatchEvent(
        new domWindow.PointerEvent('pointerup', { bubbles: true }) as unknown as Event,
      );
      pdfOption.click();
    });

    // 4. Switch 切换事件
    const switchEl = container.querySelector('input[role="switch"]') as HTMLInputElement | null;
    assert.ok(switchEl, 'Switch input should render');
    assert.equal(switchEl.checked, false);
    await act(async () => {
      switchEl.click();
    });
    assert.equal(switchEl.checked, true);

    // 5. CheckboxGroup 勾选第二项
    const checkboxes = Array.from(
      container.querySelectorAll('[role="checkbox"]'),
    ) as HTMLButtonElement[];
    assert.equal(checkboxes.length, 2);
    assert.equal(checkboxes[0]?.getAttribute('aria-checked'), 'true');
    assert.equal(checkboxes[1]?.getAttribute('aria-checked'), 'false');
    await act(async () => {
      checkboxes[1]?.click();
    });
    assert.equal(checkboxes[1]?.getAttribute('aria-checked'), 'true');

    // 6. Button 点击触发 send_reply 并携带全部更新后状态与 on.change 标记
    const submitBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '下载勾选书籍',
    );
    assert.ok(submitBtn, 'Submit button should render');
    await act(async () => {
      submitBtn.click();
    });
    assert.equal(replies.length, 1, 'Button click should fire send_reply once');
    const payload = replies[0] ?? '';
    assert.ok(payload.includes('下载勾选的书籍到目录'));
    assert.ok(payload.includes('~/Downloads/agent-books'));
    assert.ok(payload.includes('优先 EPUB'));
    assert.ok(payload.includes('"format": "pdf"'));
    assert.ok(payload.includes('"notify": true'));
    assert.ok(payload.includes('"book-1"') && payload.includes('"book-2"'));
    assert.ok(payload.includes('"inputChanged": true'));
    assert.ok(payload.includes('"textareaChanged": true'));
    assert.ok(payload.includes('"selectChanged": true'));
    assert.ok(payload.includes('"switchChanged": true'));
    assert.ok(payload.includes('"checkboxChanged": true'));

    // 7. Tabs 点击切换到「动作页」，验证 visible 面板切换 + open_url / open_file / copy_text
    const actionsTab = Array.from(container.querySelectorAll('button[role="tab"]')).find(
      (btn) => btn.textContent?.trim() === '动作页',
    ) as HTMLButtonElement | undefined;
    assert.ok(actionsTab, 'Second tab should render');
    await act(async () => {
      actionsTab.click();
    });
    assert.equal(actionsTab.getAttribute('aria-selected'), 'true');

    const urlBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '打开官网',
    );
    const fileBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '打开文件',
    );
    const copyBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '复制摘要',
    );
    assert.ok(urlBtn && fileBtn && copyBtn, 'Actions panel buttons should appear after tab switch');

    await act(async () => {
      urlBtn.click();
      fileBtn.click();
      copyBtn.click();
    });
    assert.deepEqual(openedUrls, ['https://json-render.dev']);
    assert.deepEqual(openedFiles, ['shared/ui-catalog/validate.ts']);
  } finally {
    await mounted.unmount();
  }
});

test('Button respects disabled prop transition from true to false via stableHandlers ref delegation', async () => {
  const replies: string[] = [];
  const tool = buildValidatedTool(
    {
      root: 'btn',
      elements: {
        btn: {
          type: 'Button',
          props: { label: '确认执行', variant: 'primary' },
          on: { press: { action: 'send_reply', params: { message: 'confirmed' } } },
        },
      },
    },
    '状态切换测试',
    'tool-disabled-transition',
  );

  const baseProps = {
    tool,
    canOpenFile: true,
    onOutput: () => undefined,
    onSendUiReply: (text: string) => {
      replies.push(text);
      return true;
    },
  };

  const mounted = mountCard({ ...baseProps, disabled: true });
  try {
    const getBtn = () =>
      Array.from(mounted.container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === '确认执行',
      );
    await act(async () => {
      getBtn()?.click();
    });
    assert.equal(replies.length, 0, 'Disabled card must not dispatch send_reply');

    await mounted.rerender({ ...baseProps, disabled: false });
    await act(async () => {
      getBtn()?.click();
    });
    assert.deepEqual(replies, ['confirmed']);
  } finally {
    await mounted.unmount();
  }
});

test('interactive test suite covers 100% of event-emitting catalog components and aliased events fire in DOM', async () => {
  const coveredInteractiveComponents = new Set([
    'Button',
    'Tabs',
    'Input',
    'Textarea',
    'Select',
    'Switch',
    'CheckboxGroup',
    'RadioGroup',
    'Accordion',
  ]);
  const declaredInteractive = Object.entries(COMPONENT_SUPPORTED_EVENTS)
    .filter(([, events]) => events.length > 0)
    .map(([name]) => name);
  for (const name of declaredInteractive) {
    assert.ok(
      coveredInteractiveComponents.has(name),
      `新增交互组件 "${name}" 必须在 interactions.test.ts 中补充真实 DOM 事件测试`,
    );
  }

  const replies: string[] = [];
  const tool = buildValidatedTool(
    {
      root: 'root',
      state: { query: '', enabled: false, inputFired: false, switchFired: false },
      elements: {
        root: { type: 'Stack', props: { gap: 'sm' }, children: ['inp', 'sw', 'btn'] },
        inp: {
          type: 'Input',
          props: { label: '关键词', value: { $bindState: '/query' } },
          on: { input: { action: 'setState', params: { statePath: '/inputFired', value: true } } },
        },
        sw: {
          type: 'Switch',
          props: { label: '启用缓存', checked: { $bindState: '/enabled' } },
          on: {
            toggle: { action: 'setState', params: { statePath: '/switchFired', value: true } },
          },
        },
        btn: {
          type: 'Button',
          props: { label: '提交别名表单', variant: 'primary' },
          on: {
            submit: { action: 'send_reply', params: { message: 'alias-ok', includeState: true } },
          },
        },
      },
    },
    '别名事件测试',
    'tool-alias-events',
  );

  const mounted = mountCard({
    tool,
    canOpenFile: false,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });

  try {
    const inputEl = mounted.container.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement | null;
    assert.ok(inputEl, 'Input should mount');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        domWindow.HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(inputEl, 'sqlite');
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const switchEl = mounted.container.querySelector('[role="switch"]') as HTMLElement | null;
    assert.ok(switchEl, 'Switch should mount');
    await act(async () => {
      switchEl.click();
    });

    const submitBtn = Array.from(mounted.container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === '提交别名表单',
    );
    assert.ok(submitBtn, 'Submit button should mount');
    await act(async () => {
      submitBtn.click();
    });

    assert.equal(replies.length, 1);
    const payload = replies[0] ?? '';
    assert.ok(payload.includes('alias-ok'));
    assert.ok(payload.includes('"query": "sqlite"'));
    assert.ok(payload.includes('"enabled": true'));
    assert.ok(payload.includes('"inputFired": true'));
    assert.ok(payload.includes('"switchFired": true'));
  } finally {
    await mounted.unmount();
  }
});

test('RenderUiCard validates required fields inline, filters pure UI state, and guards rapid duplicate send_reply clicks', async () => {
  const replies: string[] = [];
  const tool = buildValidatedTool(
    {
      root: 'card',
      state: { activeTab: 'cfg', _ephemeral: true, projectName: '', modules: [] },
      elements: {
        card: {
          type: 'Card',
          props: { title: '发布表单校验' },
          children: ['tabs', 'panel'],
        },
        tabs: {
          type: 'Tabs',
          props: {
            tabs: [{ id: 'cfg', label: '配置' }],
            value: { $bindState: '/activeTab' },
          },
        },
        panel: {
          type: 'Stack',
          props: { gap: 'sm' },
          children: ['inp', 'disabledInp', 'chk', 'submitBtn'],
        },
        disabledInp: {
          type: 'Input',
          props: {
            label: '只读禁用项',
            required: true,
            disabled: true,
          },
        },
        inp: {
          type: 'Input',
          props: {
            label: '项目名称',
            required: true,
            value: { $bindState: '/projectName' },
          },
        },
        chk: {
          type: 'CheckboxGroup',
          props: {
            label: '目标环境',
            required: true,
            value: { $bindState: '/modules' },
            options: [{ value: 'prod', label: '生产环境' }],
          },
        },
        submitBtn: {
          type: 'Button',
          props: { label: '立即发布', variant: 'primary' },
          on: {
            press: {
              action: 'send_reply',
              params: { message: '确认发布', includeState: true },
            },
          },
        },
      },
    },
    '表单校验与防连点测试',
    'tool-form-validation-guard',
  );

  const mounted = mountCard({
    tool,
    canOpenFile: false,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });

  try {
    const getSubmitBtn = () =>
      Array.from(mounted.container.querySelectorAll('button')).find(
        (btn) => btn.textContent?.trim() === '立即发布',
      );

    // 1. Clicking submit while required fields are empty blocks send_reply and renders inline errors
    await act(async () => {
      getSubmitBtn()?.click();
    });
    assert.equal(replies.length, 0, 'Empty required fields must block form submission');
    assert.equal(
      mounted.container.querySelectorAll('.genui-field-error').length,
      2,
      'Both required Input and CheckboxGroup should display inline validation error',
    );
    const inputEl = mounted.container.querySelector(
      'input[type="text"]',
    ) as HTMLInputElement | null;
    assert.equal(inputEl?.getAttribute('aria-invalid'), 'true');

    // 2. Fill both required fields -> inline errors clear
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        domWindow.HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(inputEl, 'atelier-desktop');
      inputEl?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const checkboxEl = mounted.container.querySelector(
      '[role="checkbox"]',
    ) as HTMLButtonElement | null;
    await act(async () => {
      checkboxEl?.click();
    });
    assert.equal(
      mounted.container.querySelectorAll('.genui-field-error').length,
      0,
      'Inline errors should disappear once required fields are filled',
    );

    // 3. Rapid double-click on submit button only dispatches once and excludes Tabs/internal UI state
    await act(async () => {
      getSubmitBtn()?.click();
      getSubmitBtn()?.click();
    });
    assert.equal(replies.length, 1, 'Rapid duplicate click must be blocked by cooldown guard');
    const payload = replies[0] ?? '';
    assert.ok(payload.includes('确认发布'));
    assert.ok(payload.includes('"projectName": "atelier-desktop"'));
    assert.ok(payload.includes('"prod"'));
    assert.equal(payload.includes('activeTab'), false, 'Pure UI tab state should be filtered out');
    assert.equal(
      payload.includes('_ephemeral'),
      false,
      'Underscore internal keys should be filtered out',
    );
  } finally {
    await mounted.unmount();
  }
});

test('RadioGroup validates required selection and Accordion toggles sections while filtering UI-only state', async () => {
  const replies: string[] = [];
  const tool = buildValidatedTool(
    {
      root: 'card',
      state: { strategy: '', openSection: 's1', accordionEvents: 0, radioEvents: 0 },
      elements: {
        card: {
          type: 'Card',
          props: { title: '单选与折叠交互验证' },
          children: ['stack'],
        },
        stack: {
          type: 'Stack',
          props: { gap: 'sm' },
          children: ['acc', 'radio', 'btn'],
        },
        acc: {
          type: 'Accordion',
          props: {
            type: 'single',
            value: { $bindState: '/openSection' },
            items: [
              { id: 's1', title: '阶段一说明', content: '这是阶段一的详细说明文本。' },
              { id: 's2', title: '阶段二说明', content: '这是阶段二的详细说明文本。' },
            ],
          },
          on: {
            change: { action: 'setState', params: { statePath: '/accordionEvents', value: 1 } },
          },
        },
        radio: {
          type: 'RadioGroup',
          props: {
            label: '发布策略',
            required: true,
            value: { $bindState: '/strategy' },
            options: [
              { value: 'canary', label: '灰度发布' },
              { value: 'full', label: '全量发布' },
            ],
          },
          on: {
            change: { action: 'setState', params: { statePath: '/radioEvents', value: 1 } },
          },
        },
        btn: {
          type: 'Button',
          props: { label: '提交策略', variant: 'primary' },
          on: {
            press: { action: 'send_reply', params: { message: '已确认策略', includeState: true } },
          },
        },
      },
    },
    '单选与折叠测试',
    'tool-radio-accordion',
  );

  const mounted = mountCard({
    tool,
    canOpenFile: false,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });

  try {
    // 1. Accordion starts with s1 open; clicking s2 switches open panel and fires change
    assert.ok(mounted.container.textContent?.includes('这是阶段一的详细说明文本。'));
    const s2Trigger = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('阶段二说明'),
    );
    assert.ok(s2Trigger, 'Accordion second trigger should mount');
    await act(async () => {
      s2Trigger.click();
    });
    assert.ok(mounted.container.textContent?.includes('这是阶段二的详细说明文本。'));
    assert.ok(!mounted.container.textContent?.includes('这是阶段一的详细说明文本。'));

    // 2. Submitting before choosing a required RadioGroup option is blocked
    const submitBtn = Array.from(mounted.container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '提交策略',
    );
    assert.ok(submitBtn, 'Submit button should mount');
    await act(async () => {
      submitBtn.click();
    });
    assert.equal(replies.length, 0, 'Empty required RadioGroup must block send_reply');
    assert.ok(
      mounted.container.querySelector('[role="alert"]'),
      'Inline required error should show',
    );

    // 3. Selecting a radio option fires change and allows submission; Accordion-only openSection is excluded
    const canaryRadio = mounted.container.querySelector(
      '[role="radio"][data-value="canary"]',
    ) as HTMLButtonElement | null;
    assert.ok(canaryRadio, 'Canary radio input should mount');
    await act(async () => {
      canaryRadio.click();
    });
    await act(async () => {
      submitBtn.click();
    });

    assert.equal(replies.length, 1);
    const payload = replies[0] ?? '';
    assert.ok(payload.includes('"strategy": "canary"'));
    assert.ok(payload.includes('"accordionEvents": 1'));
    assert.ok(payload.includes('"radioEvents": 1'));
    assert.ok(!payload.includes('openSection'), 'Accordion-only UI state should be filtered out');
  } finally {
    await mounted.unmount();
  }
});

test('RenderUiCard transitions seamlessly from streaming preview to interactive succeeded card', async () => {
  const replies: string[] = [];
  const fullSpec = {
    root: 'c',
    elements: {
      c: { type: 'Card', props: { title: '渐进加载卡片' }, children: ['m1', 'btn'] },
      m1: { type: 'Metric', props: { label: '状态', value: '就绪', tone: 'success' } },
      btn: {
        type: 'Button',
        props: { label: '确认执行', variant: 'primary' },
        on: { press: { action: 'send_reply', params: { message: '已确认执行' } } },
      },
    },
  };

  const partialInput = JSON.stringify({ title: '渐进卡片', spec: fullSpec }).slice(0, -18);
  const streamingTool: ToolCall = {
    id: 'tool-stream-transition',
    runId: 'run-stream',
    sessionId: 'sess-stream',
    name: RENDER_UI_TOOL_NAME,
    transcriptOrder: 2,
    inputSummary: partialInput,
    status: 'running',
    output: '',
    startedAt: '2026-12-10T00:00:00Z',
    endedAt: null,
  };

  const mounted = mountCard({
    tool: streamingTool,
    canOpenFile: false,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });

  try {
    // 1. Streaming preview renders Card + Metric, marks streaming, and does not dispatch actions
    assert.ok(mounted.container.querySelector('[data-genui-streaming="true"]'));
    assert.ok(mounted.container.textContent?.includes('渐进加载卡片'));
    assert.ok(mounted.container.textContent?.includes('就绪'));
    const previewBtn = Array.from(mounted.container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '确认执行',
    );
    if (previewBtn) {
      await act(async () => {
        previewBtn.click();
      });
    }
    assert.equal(replies.length, 0, 'Actions must not fire during streaming preview');

    // 2. Transition to succeeded -> streaming flag disappears and button fires send_reply
    const finalTool = buildValidatedTool(fullSpec, '渐进卡片', 'tool-stream-transition');
    await mounted.rerender({
      tool: finalTool,
      canOpenFile: false,
      onOutput: () => undefined,
      onSendUiReply: (text) => {
        replies.push(text);
        return true;
      },
    });
    assert.equal(mounted.container.querySelector('[data-genui-streaming="true"]'), null);
    const finalBtn = Array.from(mounted.container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '确认执行',
    );
    assert.ok(finalBtn, 'Final interactive button should be mounted');
    await act(async () => {
      finalBtn.click();
    });
    assert.deepEqual(replies, ['已确认执行']);
  } finally {
    await mounted.unmount();
  }
});

test('Fixed Schema templates render and dispatch interactive DOM actions end-to-end', async () => {
  const optRes = compileUiTemplate(
    'option_comparison',
    {
      recommendedId: 'a',
      options: [
        { id: 'a', title: '方案A', summary: '低风险', pros: ['快'], cons: ['无'] },
        { id: 'b', title: '方案B', summary: '高扩展', pros: ['稳'], cons: ['慢'] },
      ],
    },
    '方案选型',
  );
  assert.equal(optRes.ok, true);
  if (!optRes.ok) return;

  const replies: string[] = [];
  const mountedOpt = mountCard({
    tool: buildValidatedTool(optRes.spec, '方案选型', 'tool-opt-tmpl'),
    canOpenFile: true,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });
  try {
    const confirmBtn = Array.from(mountedOpt.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('确认所选方案'),
    );
    assert.ok(confirmBtn);
    await act(async () => {
      confirmBtn.click();
    });
    assert.equal(replies.length, 1);
    assert.match(replies[0] ?? '', /"selectedOption": "a"/);
  } finally {
    await mountedOpt.unmount();
  }

  const gitRes = compileUiTemplate(
    'git_diff_review',
    {
      stats: { files: 2, additions: 30, deletions: 4 },
      files: [{ path: 'shared/ui-catalog/templates.ts', status: 'added', risk: 'low' }],
      primaryFile: 'shared/ui-catalog/templates.ts',
      suggestedTicketTitle: '跟进模板单测',
    },
    'Diff 审核',
  );
  assert.equal(gitRes.ok, true);
  if (!gitRes.ok) return;

  const panels: string[] = [];
  const files: string[] = [];
  const drafts: string[] = [];
  const mountedGit = mountCard({
    tool: buildValidatedTool(gitRes.spec, 'Diff 审核', 'tool-git-tmpl'),
    canOpenFile: true,
    canOpenPanel: true,
    canCreateTicketDraft: true,
    onOutput: () => undefined,
    onOpenUiPanel: (target, actionId) => {
      panels.push(`${target}:${actionId ?? ''}`);
      return true;
    },
    onOpenUiFile: (path) => {
      files.push(path);
      return true;
    },
    onCreateTicketDraft: (draft) => {
      drafts.push(draft.title);
      return true;
    },
  });
  try {
    const buttons = Array.from(mountedGit.container.querySelectorAll('button'));
    const gitBtn = buttons.find((b) => b.textContent?.includes('打开 Git 面板'));
    const fileBtn = buttons.find((b) => b.textContent?.includes('查看主变更文件'));
    const ticketBtn = buttons.find((b) => b.textContent?.includes('创建跟进 Ticket 草案'));
    assert.ok(gitBtn && fileBtn && ticketBtn);
    await act(async () => {
      gitBtn.click();
      fileBtn.click();
      ticketBtn.click();
    });
    assert.deepEqual(panels, ['atelier.git:']);
    assert.deepEqual(files, ['shared/ui-catalog/templates.ts']);
    assert.deepEqual(drafts, ['跟进模板单测']);
  } finally {
    await mountedGit.unmount();
  }
});

test('createUiActionHandlers silently intercepts and logs unauthorized or invalid open_panel and create_ticket_draft calls', async () => {
  const rejected: Array<{ action: string; reason: string }> = [];
  const notices: string[] = [];
  let panelCalls = 0;
  let ticketCalls = 0;

  const handlers = createUiActionHandlers({
    disabled: false,
    canOpenFile: false,
    canOpenPanel: false,
    canCreateTicketDraft: false,
    getState: () => ({}),
    onOpenPanel: () => {
      panelCalls += 1;
      return true;
    },
    onCreateTicketDraft: () => {
      ticketCalls += 1;
      return true;
    },
    onRejectedAction: (ev) => {
      rejected.push({ action: ev.action, reason: ev.reason });
    },
    onCopyText: () => true,
    onNotify: (n) => notices.push(n.message),
    labels: {
      replySent: 'sent',
      replyUnavailable: 'unavail',
      copied: 'copied',
      copyFailed: 'copyFail',
      invalidUrl: 'badUrl',
      urlOpened: 'openedUrl',
      filePathCopied: 'copiedPath',
      fileUnavailable: 'fileUnavail',
      invalidFilePath: 'badPath',
    },
  });

  await handlers.open_panel?.({ target: 'atelier.evil' });
  await handlers.open_panel?.({ target: 'atelier.git', actionId: 'reload' });
  await handlers.open_panel?.({ target: 'atelier.git' });
  await handlers.create_ticket_draft?.({ title: '', description: '' });
  await handlers.create_ticket_draft?.({ title: 'Valid', description: 'Valid desc' });

  assert.equal(panelCalls, 0);
  assert.equal(ticketCalls, 0);
  assert.deepEqual(rejected, [
    { action: 'open_panel', reason: 'invalid_params' },
    { action: 'open_panel', reason: 'invalid_panel_action' },
    { action: 'open_panel', reason: 'unauthorized_or_unavailable' },
    { action: 'create_ticket_draft', reason: 'invalid_params' },
    { action: 'create_ticket_draft', reason: 'unauthorized_or_unavailable' },
  ]);
  assert.equal(notices.length, 5);
});

test('RenderUiCard executes client-side cascading Watchers without LLM roundtrip', async () => {
  const replies: string[] = [];
  const spec = {
    root: 'root',
    state: { env: 'dev', port: '8080', region: 'local' },
    elements: {
      root: {
        type: 'Card',
        props: { title: '环境联动配置' },
        children: ['envRadio', 'portInput', 'regionInput', 'submitBtn'],
      },
      envRadio: {
        type: 'RadioGroup',
        props: {
          label: '目标环境',
          value: { $bindState: '/env' },
          options: [
            { value: 'dev', label: '开发环境' },
            { value: 'prod', label: '生产环境' },
          ],
        },
      },
      portInput: {
        type: 'Input',
        props: { label: '端口', value: { $bindState: '/port' } },
        watch: {
          '/env': {
            action: 'setState',
            params: {
              statePath: '/port',
              value: { $cond: { $state: '/env', eq: 'prod' }, $then: '443', $else: '8080' },
            },
          },
        },
      },
      regionInput: {
        type: 'Input',
        props: { label: '区域', value: { $bindState: '/region' } },
        watch: {
          '/env': {
            action: 'setState',
            params: {
              statePath: '/region',
              value: { $cond: { $state: '/env', eq: 'prod' }, $then: 'us-west-2', $else: 'local' },
            },
          },
        },
      },
      submitBtn: {
        type: 'Button',
        props: { label: '提交配置', variant: 'primary' },
        on: {
          press: { action: 'send_reply', params: { message: '配置已确认', includeState: true } },
        },
      },
    },
  };

  const mounted = mountCard({
    tool: buildValidatedTool(spec, '环境联动配置', 'tool-watch-cascade'),
    canOpenFile: false,
    onOutput: () => undefined,
    onSendUiReply: (text) => {
      replies.push(text);
      return true;
    },
  });

  try {
    const prodRadio = mounted.container.querySelector(
      '[role="radio"][data-value="prod"]',
    ) as HTMLButtonElement | null;
    assert.ok(prodRadio, 'prod radio option should exist');
    await act(async () => {
      prodRadio.click();
    });
    // Wait a microtask/tick for async watch effect to settle
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    const portInput = mounted.container.querySelector(
      'input:not([type="radio"])',
    ) as HTMLInputElement | null;
    assert.equal(portInput?.value, '443', 'Watcher should cascade /env -> /port client-side');
    assert.equal(replies.length, 0, 'Cascading watcher must not trigger an LLM reply');

    const submitBtn = Array.from(mounted.container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '提交配置',
    );
    assert.ok(submitBtn);
    await act(async () => {
      submitBtn.click();
    });
    assert.equal(replies.length, 1);
    assert.ok(replies[0]?.includes('"port": "443"'));
    assert.ok(replies[0]?.includes('"region": "us-west-2"'));
  } finally {
    await mounted.unmount();
  }
});

test('RenderUiCard incremental patch preserves unaffected user form input state across updates and targetToolId', async () => {
  const baseChecked = validateUiSpec({
    root: 'card',
    state: { notes: '', env: 'dev' },
    elements: {
      card: { type: 'Card', props: { title: '发布表单' }, children: ['notesInput', 'submitBtn'] },
      notesInput: {
        type: 'Input',
        props: { label: '发布备注', value: { $bindState: '/notes' } },
      },
      submitBtn: {
        type: 'Button',
        props: { label: '提交', variant: 'primary' },
        on: { press: { action: 'send_reply', params: { message: '提交', includeState: true } } },
      },
    },
  });
  assert.equal(baseChecked.ok, true);
  if (!baseChecked.ok) return;

  const baseTool = buildValidatedTool(baseChecked.spec, '发布表单', 'tool-patch-base');
  const mounted = mountCard({
    tool: baseTool,
    canOpenFile: false,
    onOutput: () => undefined,
  });

  try {
    const inputEl = mounted.container.querySelector('input') as HTMLInputElement | null;
    assert.ok(inputEl);
    await act(async () => {
      setNativeValue(inputEl, '保留用户输入内容');
    });
    assert.equal(inputEl.value, '保留用户输入内容');

    // 1. Same-card incremental spec update (adds a Metric without touching /state/notes)
    const patched = applyUiSpecPatches(baseChecked.spec, [
      {
        op: 'add',
        path: '/elements/m1',
        value: { type: 'Metric', props: { label: '新增指标', value: 'OK' } },
      },
      { op: 'add', path: '/elements/card/children/0', value: 'm1' },
    ]);
    assert.equal(patched.ok, true);
    if (!patched.ok) return;

    await mounted.rerender({
      tool: buildValidatedTool(patched.spec, '发布表单', 'tool-patch-base'),
      canOpenFile: false,
      onOutput: () => undefined,
    });
    assert.ok(mounted.container.textContent?.includes('新增指标'));
    const inputAfterSameCard = mounted.container.querySelector('input') as HTMLInputElement | null;
    assert.equal(
      inputAfterSameCard?.value,
      '保留用户输入内容',
      'Same-card patch must preserve unaffected user input',
    );

    // 2. Cross-card targetToolId patch inherits live user input from target card while updating patched state
    const crossPatched = applyUiSpecPatches(patched.spec, [
      { op: 'replace', path: '/state/env', value: 'staging' },
    ]);
    assert.equal(crossPatched.ok, true);
    if (!crossPatched.ok) return;

    const replies: string[] = [];
    const crossMounted = mountCard({
      tool: {
        ...baseTool,
        id: 'tool-patch-child',
        output: JSON.stringify({
          ok: true,
          version: 1,
          title: '发布表单（增量）',
          targetToolId: 'tool-patch-base',
          patchCount: 1,
          elementCount: crossPatched.elementCount,
          actions: crossPatched.actions,
          spec: crossPatched.spec,
        }),
      },
      canOpenFile: false,
      onOutput: () => undefined,
      onSendUiReply: (text) => {
        replies.push(text);
        return true;
      },
    });
    try {
      const childInput = crossMounted.container.querySelector('input') as HTMLInputElement | null;
      assert.equal(childInput?.value, '保留用户输入内容');
      const btn = Array.from(crossMounted.container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === '提交',
      );
      assert.ok(btn);
      await act(async () => {
        btn.click();
      });
      assert.equal(replies.length, 1);
      assert.ok(replies[0]?.includes('"notes": "保留用户输入内容"'));
      assert.ok(replies[0]?.includes('"env": "staging"'));
    } finally {
      await crossMounted.unmount();
    }
  } finally {
    await mounted.unmount();
  }
});

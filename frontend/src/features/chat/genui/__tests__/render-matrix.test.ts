/**
 * @file 针对生成式 UI（genui）的端到端渲染矩阵测试，覆盖全部 20 个 Catalog 组件与典型模型输出形态。
 * @implementation 按生产链路（validateUiSpec -> serializeRenderUiToolOutput -> RenderUiCard -> SSR HTML）验证真实渲染结果非空、无 ErrorBoundary 降级、i18n 插值正确、多 Tab 状态切换与历史/异形 Spec 兼容。
 * @updated 2026-12-10T05:26:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ToolCall } from '@shared/types';
import {
  ALLOWED_UI_COMPONENTS,
  RENDER_UI_TOOL_NAME,
  renderUiToolOutputSchema,
  validateUiSpec,
} from '@shared/ui-catalog';
import { uiI18n } from '@/i18n';
import { RenderUiCard } from '../render-ui-card';

const at = '2026-12-10T13:25:00.000Z';

function makeSucceededTool(output: string, id = 'tool-genui-matrix'): ToolCall {
  return {
    id,
    runId: 'run-genui-matrix',
    sessionId: 'session-genui-matrix',
    name: RENDER_UI_TOOL_NAME,
    transcriptOrder: 1,
    inputSummary: '{}',
    status: 'succeeded',
    output,
    startedAt: at,
    endedAt: at,
  };
}

/**
 * 走完服务端校验 -> 工具输出序列化 -> 前端 RenderUiCard 渲染完整链路，并做通用渲染健康断言。
 */
function renderSpecEndToEnd(
  rawSpec: unknown,
  options: { title: string; summary?: string } = { title: '测试卡片' },
): { html: string; elementCount: number; surfaceHtml: string } {
  const validated = validateUiSpec(rawSpec);
  if (!validated.ok) {
    const detail = validated.issues.map((item) => `${item.path}: ${item.message}`).join('; ');
    assert.fail(`Expected spec to pass validateUiSpec, got: ${detail}`);
  }

  const envelope = renderUiToolOutputSchema.parse({
    ok: true,
    version: 1,
    title: options.title,
    ...(options.summary ? { summary: options.summary } : {}),
    spec: validated.spec,
    elementCount: validated.elementCount,
    actions: validated.actions,
  });
  const toolOutput = JSON.stringify(envelope);

  const html = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeSucceededTool(toolOutput),
      onOutput: () => undefined,
    }),
  );

  // 通用渲染健康守卫：无错误态、无未插值占位符、.genui-surface 绝不为空白
  assert.ok(!html.includes('genui-frame is-error'), 'Rendered card fell back to error state');
  assert.ok(!html.includes('{count}'), `Uninterpolated {count} placeholder found in HTML: ${html}`);
  assert.ok(
    !html.includes('{{count}}'),
    `Uninterpolated {{count}} placeholder found in HTML: ${html}`,
  );
  const surfaceMatch = /<div class="genui-surface">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(surfaceMatch, 'Missing .genui-surface container in rendered HTML');
  const surfaceHtml = surfaceMatch[1] ?? '';
  assert.ok(
    surfaceHtml.trim().length > 0,
    '.genui-surface rendered completely empty (blank card regression)',
  );

  return { html, elementCount: validated.elementCount, surfaceHtml };
}

test('full 24-component catalog matrix renders every registered component cleanly without blank surface', () => {
  const allComponentsSpec = {
    root: 'root',
    state: {
      activeTab: 'overview',
      projectName: 'atelier-handoff',
      notes: '启用本地校验',
      env: 'staging',
      autoDeploy: true,
      checks: ['typecheck', 'unit'],
      strategy: 'canary',
      openFaq: 'faq-1',
    },
    elements: {
      root: {
        type: 'Card',
        props: {
          title: '全量组件渲染矩阵',
          description: '覆盖 Atelier UI Catalog 全部 24 个受控组件',
          badge: '24/24',
          badgeVariant: 'success',
        },
        children: ['mainStack'],
      },
      mainStack: {
        type: 'Stack',
        props: { direction: 'vertical', gap: 'md' },
        children: [
          'secHeading',
          'introText',
          'richMd',
          'badgeRow',
          'kpiGrid',
          'statusAlert',
          'mainTabs',
          'kvSummary',
          'snippet',
          'progressBar',
          'barChart',
          'lineChart',
          'faqAccordion',
          'sep',
          'formGrid',
          'actionBar',
        ],
      },
      secHeading: { type: 'Heading', props: { text: '巡检总览', level: 'h2' } },
      introText: {
        type: 'Text',
        props: { content: '所有组件均应渲染为非空语义节点。', tone: 'muted', size: 'sm' },
      },
      richMd: {
        type: 'Markdown',
        props: {
          content: '支持 **加粗**、`inline-code` 与 [文档链接](https://json-render.dev)。',
        },
      },
      badgeRow: {
        type: 'Stack',
        props: { direction: 'horizontal', gap: 'xs', wrap: true },
        children: ['statusBadge'],
      },
      statusBadge: { type: 'Badge', props: { text: 'Verified', variant: 'outline' } },
      kpiGrid: {
        type: 'Grid',
        props: { columns: 2, gap: 'sm' },
        children: ['metricPass', 'metricLatency'],
      },
      metricPass: {
        type: 'Metric',
        props: {
          label: '用例通过率',
          value: '100%',
          delta: '+2.4%',
          tone: 'success',
          hint: '全量回归',
        },
      },
      metricLatency: {
        type: 'Metric',
        props: { label: 'P95 渲染耗时', value: 14, delta: '-3ms', tone: 'default' },
      },
      statusAlert: {
        type: 'Alert',
        props: { title: '校验通过', message: '所有白名单组件与动作均符合契约。', tone: 'info' },
      },
      mainTabs: {
        type: 'Tabs',
        props: {
          tabs: [
            { id: 'overview', label: '概览表', badge: '2' },
            { id: 'empty', label: '空表态' },
          ],
          value: { $bindState: '/activeTab' },
          defaultValue: 'overview',
        },
        children: ['dataTable'],
      },
      dataTable: {
        type: 'Table',
        props: {
          columns: [
            { key: 'name', label: '组件' },
            { key: 'status', label: '状态', badge: true, align: 'center' },
          ],
          rows: [
            { name: 'Tabs', status: 'OK' },
            { name: 'Table', status: 'OK' },
          ],
          compact: true,
        },
      },
      kvSummary: {
        type: 'KeyValueList',
        props: {
          layout: 'inline',
          items: [
            { label: '分支', value: 'feat/chat-json-render' },
            { label: '健康度', value: '良好', tone: 'success' },
          ],
        },
      },
      snippet: {
        type: 'CodeBlock',
        props: {
          title: '验证命令',
          language: 'bash',
          code: 'npm run test:genui',
        },
      },
      progressBar: {
        type: 'Progress',
        props: {
          label: '测试覆盖率',
          value: 92,
          max: 100,
          tone: 'success',
        },
      },
      barChart: {
        type: 'Chart',
        props: {
          type: 'bar',
          title: '基准延迟对比',
          unit: 'ms',
          data: [
            { label: 'SQLite', value: 4, tone: 'success' },
            { label: 'Postgres', value: 18 },
          ],
        },
      },
      lineChart: {
        type: 'Chart',
        props: {
          type: 'line',
          title: '构建耗时趋势',
          unit: 's',
          data: [
            { label: 'W1', value: 40 },
            { label: 'W2', value: 28, tone: 'success' },
          ],
        },
      },
      faqAccordion: {
        type: 'Accordion',
        props: {
          type: 'single',
          value: { $bindState: '/openFaq' },
          items: [
            {
              id: 'faq-1',
              title: '为何使用纯 SVG？',
              content: '轻量零依赖且主题自适应。',
              badge: '推荐',
            },
            { id: 'faq-2', title: '是否支持多选展开？', content: '设置 type 为 multiple 即可。' },
          ],
        },
      },
      sep: { type: 'Divider', props: { label: '交互配置区' } },
      formGrid: {
        type: 'Grid',
        props: { columns: 2, gap: 'sm' },
        children: [
          'inputName',
          'selectEnv',
          'textareaNotes',
          'switchDeploy',
          'checkSuite',
          'radioStrategy',
        ],
      },
      inputName: {
        type: 'Input',
        props: {
          label: '项目名称',
          value: { $bindState: '/projectName' },
          placeholder: '输入名称',
          required: true,
        },
      },
      selectEnv: {
        type: 'Select',
        props: {
          label: '目标环境',
          value: { $bindState: '/env' },
          options: [
            { value: 'staging', label: '预发环境' },
            { value: 'prod', label: '生产环境' },
          ],
        },
      },
      textareaNotes: {
        type: 'Textarea',
        props: {
          label: '发布备注',
          value: { $bindState: '/notes' },
          rows: 3,
        },
      },
      switchDeploy: {
        type: 'Switch',
        props: {
          label: '自动部署',
          description: '通过单测后自动触发',
          checked: { $bindState: '/autoDeploy' },
        },
      },
      checkSuite: {
        type: 'CheckboxGroup',
        props: {
          label: '检查项',
          value: { $bindState: '/checks' },
          options: [
            { value: 'typecheck', label: '类型检查' },
            { value: 'unit', label: '单元测试', description: '含渲染矩阵' },
          ],
        },
      },
      radioStrategy: {
        type: 'RadioGroup',
        props: {
          label: '发布策略',
          value: { $bindState: '/strategy' },
          orientation: 'horizontal',
          options: [
            { value: 'canary', label: '灰度发布', description: '10% 流量' },
            { value: 'full', label: '全量发布' },
          ],
        },
      },
      actionBar: {
        type: 'Stack',
        props: { direction: 'horizontal', gap: 'sm' },
        children: ['submitBtn'],
      },
      submitBtn: {
        type: 'Button',
        props: { label: '回传配置', variant: 'primary', size: 'sm' },
        on: {
          press: {
            action: 'send_reply',
            params: { message: '按当前配置执行', includeState: true },
          },
        },
      },
    },
  };

  // 确保测试矩阵覆盖了 Catalog 中注册的每一个组件，避免后续新增组件漏测
  const testedTypes = new Set(Object.values(allComponentsSpec.elements).map((el) => el.type));
  const catalogTypes = [...ALLOWED_UI_COMPONENTS];
  for (const componentName of catalogTypes) {
    assert.ok(
      testedTypes.has(componentName),
      `Catalog component "${componentName}" is missing from the full render matrix test`,
    );
  }

  const { html, elementCount } = renderSpecEndToEnd(allComponentsSpec, {
    title: '全量组件矩阵',
  });

  assert.equal(elementCount, Object.keys(allComponentsSpec.elements).length);
  // 校验标题栏与各类代表性组件均真实产出 DOM 内容
  assert.ok(html.includes(`${elementCount} 个组件`));
  assert.ok(html.includes('全量组件渲染矩阵'));
  assert.ok(html.includes('巡检总览'));
  assert.ok(html.includes('<strong>加粗</strong>'));
  assert.match(html, /<code\b[^>]*>inline-code<\/code>/);
  assert.ok(html.includes('Verified'));
  assert.ok(html.includes('100%'));
  assert.ok(html.includes('+2.4%'));
  assert.ok(html.includes('校验通过'));
  assert.ok(html.includes('role="tablist"'));
  assert.ok(html.includes('genui-table'));
  assert.ok(html.includes('feat/chat-json-render'));
  assert.ok(html.includes('npm run test:genui'));
  assert.ok(html.includes('role="separator"'));
  assert.ok(html.includes('value="atelier-handoff"'));
  assert.ok(html.includes('启用本地校验'));
  assert.ok(html.includes('自动部署'));
  assert.ok(html.includes('类型检查'));
  assert.ok(html.includes('回传配置'));
  assert.ok(html.includes('role="progressbar"'));
  assert.ok(html.includes('测试覆盖率'));
  assert.ok(html.includes('基准延迟对比'));
  assert.ok(html.includes('<polyline'));
  assert.ok(html.includes('为何使用纯 SVG？'));
  assert.ok(html.includes('role="radiogroup"'));
  assert.ok(html.includes('灰度发布'));
});

test('multi-tab database comparison scenario switches visible panels accurately by activeTab state', () => {
  const buildSpec = (activeTab: 'overview' | 'perf' | 'matrix') => ({
    root: 'root',
    state: { activeTab },
    elements: {
      root: {
        type: 'Card',
        props: { title: '本地桌面应用数据库对比' },
        children: ['tabs'],
      },
      tabs: {
        type: 'Tabs',
        props: {
          tabs: [
            { id: 'overview', label: '概览' },
            { id: 'perf', label: '性能指标' },
            { id: 'matrix', label: '选型表' },
          ],
          value: { $bindState: '/activeTab' },
          defaultValue: 'overview',
        },
        children: ['panelOverview', 'panelPerf', 'panelMatrix'],
      },
      panelOverview: {
        type: 'Grid',
        props: { columns: 2, gap: 'sm' },
        visible: { $state: '/activeTab', eq: 'overview' },
        children: ['mSqlite', 'mPg'],
      },
      mSqlite: {
        type: 'Metric',
        props: { label: 'SQLite 部署成本', value: '零运维', tone: 'success' },
      },
      mPg: {
        type: 'Metric',
        props: { label: 'PostgreSQL 架构', value: 'C/S 服务', tone: 'warning' },
      },
      panelPerf: {
        type: 'Grid',
        props: { columns: 2, gap: 'sm' },
        visible: { $state: '/activeTab', eq: 'perf' },
        children: ['mLatency', 'mConcurrency'],
      },
      mLatency: {
        type: 'Metric',
        props: { label: '同进程点查延迟', value: '< 0.1ms', tone: 'success' },
      },
      mConcurrency: {
        type: 'Metric',
        props: { label: '多写并发上限', value: 'PG / MySQL 胜出' },
      },
      panelMatrix: {
        type: 'Table',
        props: {
          columns: [
            { key: 'dim', label: '维度' },
            { key: 'sqlite', label: 'SQLite' },
            { key: 'pg', label: 'PostgreSQL' },
            { key: 'mysql', label: 'MySQL' },
          ],
          rows: [
            {
              dim: '打包与升级',
              sqlite: '编译进应用，迁移就是文件 schema 升级',
              pg: '可嵌入式分发但重',
              mysql: '嵌入式分发最笨重',
            },
          ],
        },
        visible: { $state: '/activeTab', eq: 'matrix' },
      },
    },
  });

  const overview = renderSpecEndToEnd(buildSpec('overview'), { title: '数据库对比' });
  assert.ok(overview.html.includes('零运维'));
  assert.ok(overview.html.includes('C/S 服务'));
  assert.ok(!overview.html.includes('&lt; 0.1ms'));
  assert.ok(!overview.html.includes('打包与升级'));

  const perf = renderSpecEndToEnd(buildSpec('perf'), { title: '数据库对比' });
  assert.ok(perf.html.includes('&lt; 0.1ms'));
  assert.ok(perf.html.includes('PG / MySQL 胜出'));
  assert.ok(!perf.html.includes('零运维'));

  const matrix = renderSpecEndToEnd(buildSpec('matrix'), { title: '数据库对比' });
  assert.ok(matrix.html.includes('打包与升级'));
  assert.ok(matrix.html.includes('编译进应用，迁移就是文件 schema 升级'));
  assert.ok(!matrix.html.includes('零运维'));
});

test('LLM quirky inputs (flat props, slots.default, props.children) normalize and render non-empty', () => {
  // 1) 扁平 props + props.children 写法
  const flatAndPropsChildrenSpec = {
    root: 'root',
    elements: {
      root: {
        type: 'Card',
        title: '扁平 Props 兼容卡片',
        props: { children: ['metric1'] },
      },
      metric1: {
        type: 'Metric',
        label: '修复状态',
        value: '正常渲染',
        tone: 'success',
      },
    },
  };
  const flatResult = renderSpecEndToEnd(flatAndPropsChildrenSpec, { title: '扁平兼容' });
  assert.ok(flatResult.html.includes('扁平 Props 兼容卡片'));
  assert.ok(flatResult.html.includes('正常渲染'));

  // 2) slots.default 写法（经过 validateUiSpec 归一化）
  const slotsSpec = {
    root: 'root',
    elements: {
      root: {
        type: 'Card',
        props: { title: 'Slots 归一化卡片' },
        slots: { default: ['grid1'] },
      },
      grid1: {
        type: 'Grid',
        props: { columns: 2 },
        slots: { default: ['txt1'] },
      },
      txt1: {
        type: 'Text',
        props: { content: 'slots.default 子节点内容已正确渲染' },
      },
    },
  };
  const slotsResult = renderSpecEndToEnd(slotsSpec, { title: 'Slots 兼容' });
  assert.ok(slotsResult.html.includes('Slots 归一化卡片'));
  assert.ok(slotsResult.html.includes('slots.default 子节点内容已正确渲染'));

  // 3) 历史落盘数据（跳过 validateUiSpec，直接带 slots.default 喂给 RenderUiCard）
  const legacyPersistedOutput = JSON.stringify({
    ok: true,
    version: 1,
    title: '历史落盘卡片',
    elementCount: 2,
    actions: [],
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Card',
          props: { title: '历史数据容器' },
          slots: { default: ['childText'] },
        },
        childText: {
          type: 'Text',
          props: { content: '历史 slots.default 仍可见' },
        },
      },
    },
  });
  const legacyHtml = renderToStaticMarkup(
    createElement(RenderUiCard, {
      tool: makeSucceededTool(legacyPersistedOutput, 'tool-legacy-slots'),
      onOutput: () => undefined,
    }),
  );
  assert.ok(legacyHtml.includes('历史数据容器'));
  assert.ok(legacyHtml.includes('历史 slots.default 仍可见'));
});

test('i18n interpolates element count cleanly in both zh-CN and en-US locales', async () => {
  const prevLang = uiI18n.resolvedLanguage ?? uiI18n.language;
  const spec = {
    root: 'c',
    elements: {
      c: { type: 'Card', props: { title: 'Locale Check' }, children: ['t'] },
      t: { type: 'Text', props: { content: 'body' } },
    },
  };

  try {
    await uiI18n.changeLanguage('zh-CN');
    const zh = renderSpecEndToEnd(spec, { title: '中文标题' });
    assert.ok(zh.html.includes('2 个组件'));

    await uiI18n.changeLanguage('en-US');
    const en = renderSpecEndToEnd(spec, { title: 'English Title' });
    assert.ok(en.html.includes('2 elements'));
  } finally {
    await uiI18n.changeLanguage(prevLang);
  }
});

test('defensive rendering handles empty tables and escapes script payloads safely', () => {
  const spec = {
    root: 'root',
    elements: {
      root: {
        type: 'Card',
        props: { title: '<script>alert(1)</script>安全卡片' },
        children: ['emptyTbl', 'xssText'],
      },
      emptyTbl: {
        type: 'Table',
        props: {
          columns: [{ key: 'col', label: '列' }],
          rows: [],
          emptyText: '暂无匹配记录',
        },
      },
      xssText: {
        type: 'Text',
        props: { content: '<img src=x onerror=alert(1)>' },
      },
    },
  };

  const { html } = renderSpecEndToEnd(spec, { title: '安全渲染测试' });
  assert.ok(html.includes('暂无匹配记录'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
});

/**
 * @file GenUI 布局与展示类组件的 Storybook 用例集合。
 * @implementation 覆盖 Card、Stack、Grid、Tabs、Heading、Text、Markdown、Badge、Metric、Alert、Table、CodeBlock、KeyValueList、Divider、Progress 与 Accordion。
 * @updated 2026-12-26T06:24:00-08:00
 */
import type { Meta } from '@storybook/react-vite';
import { GenUiStoryHarness, type GenUiStory } from './harness.stories.util';

const meta: Meta<typeof GenUiStoryHarness> = {
  title: 'Chat/GenUI Catalog/Layout & Display',
  component: GenUiStoryHarness,
};

export default meta;

export const CardComponent: GenUiStory = {
  args: {
    title: 'Card',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Card',
          props: {
            title: '部署检查卡片',
            description: '支持标题、描述与状态徽章的主容器。',
            badge: 'Ready',
            badgeVariant: 'success',
          },
          children: ['body'],
        },
        body: {
          type: 'Text',
          props: { content: 'Card 内容区用于承载任意受控子元素。' },
        },
      },
    },
  },
};

export const StackComponent: GenUiStory = {
  args: {
    title: 'Stack',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Stack',
          props: { direction: 'horizontal', gap: 'sm', wrap: true, align: 'center' },
          children: ['b1', 'b2', 'b3'],
        },
        b1: { type: 'Badge', props: { text: 'TypeScript', variant: 'default' } },
        b2: { type: 'Badge', props: { text: 'React 19', variant: 'secondary' } },
        b3: { type: 'Badge', props: { text: 'json-render', variant: 'success' } },
      },
    },
  },
};

export const GridComponent: GenUiStory = {
  args: {
    title: 'Grid',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Grid',
          props: { columns: 3, gap: 'sm' },
          children: ['m1', 'm2', 'm3'],
        },
        m1: { type: 'Metric', props: { label: '单测通过', value: '100%', tone: 'success' } },
        m2: { type: 'Metric', props: { label: '构建耗时', value: '5.4s', delta: '-0.8s' } },
        m3: { type: 'Metric', props: { label: '告警数', value: 0, tone: 'default' } },
      },
    },
  },
};

export const TabsComponent: GenUiStory = {
  args: {
    title: 'Tabs',
    spec: {
      root: 'root',
      state: { activeTab: 'overview' },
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
              { id: 'overview', label: '概览', badge: '推荐' },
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
          children: ['m1', 'm2'],
        },
        m1: { type: 'Metric', props: { label: 'SQLite', value: '零运维', tone: 'success' } },
        m2: { type: 'Metric', props: { label: 'PostgreSQL', value: 'C/S 服务', tone: 'warning' } },
        panelPerf: {
          type: 'Alert',
          props: {
            title: '性能特征',
            message: 'SQLite 同进程点查 < 0.1ms；多写并发场景推荐 PostgreSQL。',
            tone: 'info',
          },
          visible: { $state: '/activeTab', eq: 'perf' },
        },
        panelMatrix: {
          type: 'Table',
          props: {
            columns: [
              { key: 'db', label: '数据库' },
              { key: 'mode', label: '部署方式', badge: true },
            ],
            rows: [
              { db: 'SQLite', mode: '嵌入式单文件' },
              { db: 'PostgreSQL', mode: '独立服务' },
              { db: 'MySQL', mode: '独立服务' },
            ],
          },
          visible: { $state: '/activeTab', eq: 'matrix' },
        },
      },
    },
  },
};

export const HeadingComponent: GenUiStory = {
  args: {
    title: 'Heading',
    spec: {
      root: 'root',
      elements: {
        root: { type: 'Stack', props: { gap: 'xs' }, children: ['h2', 'h3', 'h4'] },
        h2: { type: 'Heading', props: { text: '二级标题 H2', level: 'h2' } },
        h3: { type: 'Heading', props: { text: '三级标题 H3', level: 'h3' } },
        h4: { type: 'Heading', props: { text: '四级标题 H4', level: 'h4' } },
      },
    },
  },
};

export const TextComponent: GenUiStory = {
  args: {
    title: 'Text',
    spec: {
      root: 'root',
      elements: {
        root: { type: 'Stack', props: { gap: 'xs' }, children: ['t1', 't2', 't3'] },
        t1: { type: 'Text', props: { content: '默认正文段落文本', size: 'base', tone: 'default' } },
        t2: {
          type: 'Text',
          props: { content: '辅助说明文本（muted）', size: 'sm', tone: 'muted' },
        },
        t3: {
          type: 'Text',
          props: { content: '风险提示文本（danger）', size: 'xs', tone: 'danger' },
        },
      },
    },
  },
};

export const MarkdownComponent: GenUiStory = {
  args: {
    title: 'Markdown',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Markdown',
          props: {
            content: '支持 **加粗**、`行内代码`、列表与 [链接](https://json-render.dev)。',
          },
        },
      },
    },
  },
};

export const BadgeComponent: GenUiStory = {
  args: {
    title: 'Badge',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Stack',
          props: { direction: 'horizontal', gap: 'xs', wrap: true },
          children: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'],
        },
        b1: { type: 'Badge', props: { text: 'default', variant: 'default' } },
        b2: { type: 'Badge', props: { text: 'secondary', variant: 'secondary' } },
        b3: { type: 'Badge', props: { text: 'outline', variant: 'outline' } },
        b4: { type: 'Badge', props: { text: 'success', variant: 'success' } },
        b5: { type: 'Badge', props: { text: 'warning', variant: 'warning' } },
        b6: { type: 'Badge', props: { text: 'danger', variant: 'danger' } },
      },
    },
  },
};

export const MetricComponent: GenUiStory = {
  args: {
    title: 'Metric',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Metric',
          props: {
            label: '渲染成功率',
            value: '99.8%',
            delta: '+1.2%',
            tone: 'success',
            hint: '近 7 天统计',
          },
        },
      },
    },
  },
};

export const AlertComponent: GenUiStory = {
  args: {
    title: 'Alert',
    spec: {
      root: 'root',
      elements: {
        root: { type: 'Stack', props: { gap: 'xs' }, children: ['a1', 'a2', 'a3', 'a4'] },
        a1: { type: 'Alert', props: { title: '提示', message: '信息通知', tone: 'info' } },
        a2: { type: 'Alert', props: { title: '成功', message: '操作已完成', tone: 'success' } },
        a3: { type: 'Alert', props: { title: '注意', message: '存在待确认项', tone: 'warning' } },
        a4: { type: 'Alert', props: { title: '错误', message: '校验未通过', tone: 'danger' } },
      },
    },
  },
};

export const TableComponent: GenUiStory = {
  args: {
    title: 'Table',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Table',
          props: {
            columns: [
              { key: 'name', label: '模块' },
              { key: 'status', label: '状态', badge: true, align: 'center' },
              { key: 'cases', label: '用例数', align: 'right' },
            ],
            rows: [
              { name: 'ui-catalog', status: 'PASS', cases: 11 },
              { name: 'render-matrix', status: 'PASS', cases: 9 },
            ],
          },
        },
      },
    },
  },
};

export const CodeBlockComponent: GenUiStory = {
  args: {
    title: 'CodeBlock',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'CodeBlock',
          props: {
            title: '运行 genui 专项测试',
            language: 'bash',
            code: 'npm run test:genui',
          },
        },
      },
    },
  },
};

export const KeyValueListComponent: GenUiStory = {
  args: {
    title: 'KeyValueList',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'KeyValueList',
          props: {
            layout: 'inline',
            items: [
              { label: '分支', value: 'feat/chat-json-render' },
              { label: '状态', value: '健康', tone: 'success' },
              { label: '组件数', value: 20 },
            ],
          },
        },
      },
    },
  },
};

export const DividerComponent: GenUiStory = {
  args: {
    title: 'Divider',
    spec: {
      root: 'root',
      elements: {
        root: { type: 'Stack', props: { gap: 'sm' }, children: ['d1', 'd2'] },
        d1: { type: 'Divider', props: {} },
        d2: { type: 'Divider', props: { label: '带标签分割线' } },
      },
    },
  },
};

export const ProgressComponent: GenUiStory = {
  args: {
    title: 'Progress',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Stack',
          props: { gap: 'sm' },
          children: ['p1', 'p2', 'p3'],
        },
        p1: { type: 'Progress', props: { label: '单元测试通过率', value: 100, tone: 'success' } },
        p2: {
          type: 'Progress',
          props: { label: '迁移进度', value: 3, max: 5, valueText: '3 / 5', tone: 'default' },
        },
        p3: { type: 'Progress', props: { label: '内存占用告警', value: 86, tone: 'warning' } },
      },
    },
  },
};

export const AccordionComponent: GenUiStory = {
  args: {
    title: 'Accordion',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Accordion',
          props: {
            type: 'single',
            defaultOpen: ['a1'],
            items: [
              {
                id: 'a1',
                title: '为什么推荐 20–30 个正交组件？',
                content:
                  '既覆盖高频卡片、表单与轻量图表场景，又能避免 tool schema 膨胀和模型选型稀释。',
                badge: '架构建议',
              },
              {
                id: 'a2',
                title: '新增组件如何保证不回归？',
                content:
                  '遵循 .claude/rules/genui.md 的 6 步清单：Catalog、Registry、Prompt、i18n、全量矩阵/DOM 交互单测与 Storybook。',
              },
            ],
          },
        },
      },
    },
  },
};

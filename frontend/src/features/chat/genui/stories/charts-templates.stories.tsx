/**
 * @file GenUI 图表、综合交互与预置模板的 Storybook 用例集合。
 * @implementation 覆盖 Chart 柱状/折线图、全交互 E2E 表单、加载/错误降级态及预置模板卡片。
 * @updated 2026-12-26T06:24:00-08:00
 */
import type { Meta } from '@storybook/react-vite';
import { GenUiStoryHarness, mustCompileTemplate, type GenUiStory } from './harness.stories.util';

const meta: Meta<typeof GenUiStoryHarness> = {
  title: 'Chat/GenUI Catalog/Charts & Templates',
  component: GenUiStoryHarness,
};

export default meta;

export const ChartBarComponent: GenUiStory = {
  args: {
    title: 'Chart (Bar)',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Chart',
          props: {
            type: 'bar',
            title: '本地数据库查询延迟对比（P95）',
            description: '数值越低越好',
            unit: 'ms',
            data: [
              { label: 'SQLite', value: 4, tone: 'success' },
              { label: 'DuckDB', value: 9, tone: 'default' },
              { label: 'PostgreSQL', value: 18, tone: 'warning' },
              { label: 'MySQL', value: 24, tone: 'danger' },
            ],
          },
        },
      },
    },
  },
};

export const ChartLineComponent: GenUiStory = {
  args: {
    title: 'Chart (Line)',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Chart',
          props: {
            type: 'line',
            title: '每周 CI 构建耗时趋势',
            unit: 's',
            data: [
              { label: 'W1', value: 68 },
              { label: 'W2', value: 54 },
              { label: 'W3', value: 46 },
              { label: 'W4', value: 39, tone: 'success' },
            ],
          },
        },
      },
    },
  },
};

export const InteractiveFormAndEvents: GenUiStory = {
  args: {
    title: '全交互事件联调卡片',
    spec: {
      root: 'root',
      state: {
        activeTab: 'form',
        targetDir: '~/Downloads',
        notes: '优先下载 EPUB',
        format: 'epub',
        notify: false,
        picks: ['book-1'],
        eventsFired: '',
      },
      elements: {
        root: {
          type: 'Card',
          props: {
            title: '全交互事件联调',
            description:
              '验证 Tabs / Input / Textarea / Select / Switch / CheckboxGroup / Button 全部事件链路',
            badge: 'E2E',
          },
          children: ['tabs'],
        },
        tabs: {
          type: 'Tabs',
          props: {
            tabs: [
              { id: 'form', label: '表单配置' },
              { id: 'summary', label: '动作验证' },
            ],
            value: { $bindState: '/activeTab' },
            defaultValue: 'form',
          },
          on: {
            change: {
              action: 'setState',
              params: { statePath: '/lastEvent', value: 'tabs:change' },
            },
          },
          children: ['formPanel', 'summaryPanel'],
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
            change: {
              action: 'setState',
              params: { statePath: '/inputChanged', value: true },
            },
          },
        },
        notesArea: {
          type: 'Textarea',
          props: { label: '下载备注', value: { $bindState: '/notes' }, rows: 2 },
          on: {
            change: {
              action: 'setState',
              params: { statePath: '/textareaChanged', value: true },
            },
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
            change: {
              action: 'setState',
              params: { statePath: '/selectChanged', value: true },
            },
          },
        },
        notifySwitch: {
          type: 'Switch',
          props: {
            label: '完成后通知',
            checked: { $bindState: '/notify' },
          },
          on: {
            change: {
              action: 'setState',
              params: { statePath: '/switchChanged', value: true },
            },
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
            change: {
              action: 'setState',
              params: { statePath: '/checkboxChanged', value: true },
            },
          },
        },
        submitBtn: {
          type: 'Button',
          props: {
            label: '下载勾选书籍',
            variant: 'primary',
            on: {
              click: {
                action: 'send_reply',
                params: { message: '开始下载勾选书籍', includeState: true },
              },
            },
          },
        },
        summaryPanel: {
          type: 'Stack',
          props: { gap: 'sm' },
          visible: { $state: '/activeTab', eq: 'summary' },
          children: ['summaryAlert', 'urlBtn'],
        },
        summaryAlert: {
          type: 'Alert',
          props: {
            title: '已切换到动作验证页签',
            message: '点击下方按钮验证 open_url 动作。',
            tone: 'success',
          },
        },
        urlBtn: {
          type: 'Button',
          props: { label: '打开官网', variant: 'outline' },
          on: {
            press: {
              action: 'open_url',
              params: { url: 'https://json-render.dev' },
            },
          },
        },
      },
    },
  },
};

export const LoadingState: GenUiStory = {
  args: {
    title: '巡检报告生成中',
    status: 'running',
    spec: {},
  },
};

export const ErrorFallbackState: GenUiStory = {
  args: {
    title: '损坏输出降级',
    status: 'succeeded',
    rawOutput: '{corrupted-json',
    spec: {},
  },
};

export const OptionComparisonTemplate: GenUiStory = {
  args: {
    title: '架构方案对比确认单',
    spec: mustCompileTemplate(
      'option_comparison',
      {
        summary: '建议优先采用方案 A，兼顾开发周期与可回滚性。',
        recommendedId: 'opt-a',
        options: [
          {
            id: 'opt-a',
            title: '模块化单体',
            badge: '推荐',
            summary: '在现有服务内拆分领域边界',
            pros: ['零跨网延迟', '事务一致'],
            cons: ['需严格守住模块边界'],
            effort: '2 天',
          },
          {
            id: 'opt-b',
            title: '独立微服务',
            summary: '拆出独立进程与队列消费',
            pros: ['独立扩缩容'],
            cons: ['运维与链路追踪复杂度翻倍'],
            effort: '2 周',
          },
        ],
        allowNote: true,
      },
      '架构方案对比确认单',
    ),
  },
};

export const RiskChecklistTemplate: GenUiStory = {
  args: {
    title: '生产发布前风险审批清单',
    spec: mustCompileTemplate(
      'risk_checklist',
      {
        description: '本次变更涉及核心认证中间件，请逐项核对后放行。',
        tone: 'warning',
        checks: [
          { id: 'rollback', label: '已验证灰度开关与一键回滚路径', defaultChecked: true },
          { id: 'tests', label: '鉴权边界回归测试全部通过' },
          { id: 'alerts', label: '已配置 401/403 突增告警' },
        ],
        allowComment: true,
      },
      '生产发布前风险审批清单',
    ),
  },
};

export const GitDiffReviewTemplate: GenUiStory = {
  args: {
    title: 'Git 变更审核摘要卡',
    spec: mustCompileTemplate(
      'git_diff_review',
      {
        branch: 'feat/chat-json-render',
        baseBranch: 'main',
        summary: '完成 GenUI Fixed Schema 预置模板与工作台安全 Action。',
        stats: { files: 6, additions: 342, deletions: 28 },
        files: [
          {
            path: 'shared/ui-catalog/templates.ts',
            status: 'added',
            risk: 'low',
            summary: '预置模板编译器',
          },
          {
            path: 'frontend/src/features/chat/genui/actions.ts',
            status: 'modified',
            risk: 'medium',
            summary: '新增工作台安全动作拦截',
          },
        ],
        primaryFile: 'shared/ui-catalog/templates.ts',
        suggestedTicketTitle: '补充 GenUI Phase 2 真机视觉验收',
      },
      'Git 变更审核摘要卡',
    ),
  },
};

/**
 * @file Atelier 生成式 UI（genui）全量 20 个注册组件与典型场景的 Storybook 展示与交互测试入口。
 * @implementation 通过真实 validateUiSpec -> RenderUiCard 链路渲染每个组件，并提供实时事件回调日志面板，方便人工检视与 Playwright 端到端交互验证。
 * @updated 2026-12-10T06:25:00-08:00
 */
import { useMemo, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ToolCall } from '@shared/types';
import {
  compileUiTemplate,
  RENDER_UI_TOOL_NAME,
  renderUiToolOutputSchema,
  validateUiSpec,
  type AtelierUiSpec,
} from '@shared/ui-catalog';
import { RenderUiCard } from './render-ui-card';

interface ActionLogEntry {
  kind: 'send_reply' | 'open_url' | 'open_file' | 'output';
  payload: string;
}

interface GenUiStoryHarnessProps {
  title: string;
  spec: unknown;
  status?: ToolCall['status'];
  rawOutput?: string;
  disabled?: boolean;
  canOpenFile?: boolean;
}

const storyTimestamp = '2026-12-10T14:25:00.000Z';

function GenUiStoryHarness({
  title,
  spec,
  status = 'succeeded',
  rawOutput,
  disabled = false,
  canOpenFile = true,
}: GenUiStoryHarnessProps) {
  const [logs, setLogs] = useState<ActionLogEntry[]>([]);

  const tool = useMemo<ToolCall>(() => {
    let output = rawOutput ?? '';
    if (status === 'succeeded' && rawOutput === undefined) {
      const validated = validateUiSpec(spec);
      if (validated.ok) {
        const envelope = renderUiToolOutputSchema.parse({
          ok: true,
          version: 1,
          title,
          spec: validated.spec,
          elementCount: validated.elementCount,
          actions: validated.actions,
        });
        output = JSON.stringify(envelope);
      } else {
        output = validated.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
      }
    }
    return {
      id: `story-${title}`,
      runId: 'story-run',
      sessionId: 'story-session',
      name: RENDER_UI_TOOL_NAME,
      transcriptOrder: 1,
      inputSummary: JSON.stringify({ title }),
      status,
      output,
      startedAt: storyTimestamp,
      endedAt: status === 'running' ? null : storyTimestamp,
    };
  }, [rawOutput, spec, status, title]);

  const appendLog = (kind: ActionLogEntry['kind'], payload: string) => {
    setLogs((prev) => [...prev, { kind, payload }]);
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <RenderUiCard
        tool={tool}
        disabled={disabled}
        canOpenFile={canOpenFile}
        onOutput={(t) => appendLog('output', t.id)}
        onSendUiReply={(text) => {
          appendLog('send_reply', text);
          return true;
        }}
        onOpenUiUrl={(url) => {
          appendLog('open_url', url);
        }}
        onOpenUiFile={(path) => {
          appendLog('open_file', path);
          return true;
        }}
      />
      <div
        data-testid="genui-story-action-log"
        className="rounded-lg border border-border bg-muted/40 p-3 font-mono text-xs text-muted-foreground"
      >
        <div className="mb-1 font-sans text-xs font-medium text-foreground">
          Action Events ({logs.length})
        </div>
        {logs.length === 0 ? (
          <div>No action triggered yet.</div>
        ) : (
          <ul className="space-y-1">
            {logs.map((entry, idx) => (
              <li key={`${entry.kind}-${idx}`} data-action-kind={entry.kind}>
                [{entry.kind}] {entry.payload}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const meta: Meta<typeof GenUiStoryHarness> = {
  title: 'Chat/GenUI Catalog',
  component: GenUiStoryHarness,
};

export default meta;
type Story = StoryObj<typeof GenUiStoryHarness>;

// --- Layout & Containers (4) ---

export const CardComponent: Story = {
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

export const StackComponent: Story = {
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

export const GridComponent: Story = {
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

export const TabsComponent: Story = {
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

// --- Display & Data (10) ---

export const HeadingComponent: Story = {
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

export const TextComponent: Story = {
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

export const MarkdownComponent: Story = {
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

export const BadgeComponent: Story = {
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

export const MetricComponent: Story = {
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

export const AlertComponent: Story = {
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

export const TableComponent: Story = {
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

export const CodeBlockComponent: Story = {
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

export const KeyValueListComponent: Story = {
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

export const DividerComponent: Story = {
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

// --- Interactive & Forms (6) ---

export const ButtonComponent: Story = {
  args: {
    title: 'Button',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Stack',
          props: { direction: 'horizontal', gap: 'sm', wrap: true },
          children: ['btnReply', 'btnCopy', 'btnUrl', 'btnFile'],
        },
        btnReply: {
          type: 'Button',
          props: { label: '回传确认', variant: 'primary' },
          on: { press: { action: 'send_reply', params: { message: '已确认执行' } } },
        },
        btnCopy: {
          type: 'Button',
          props: { label: '复制命令', variant: 'outline' },
          on: { press: { action: 'copy_text', params: { text: 'npm run test:genui' } } },
        },
        btnUrl: {
          type: 'Button',
          props: { label: '打开文档', variant: 'ghost' },
          on: { press: { action: 'open_url', params: { url: 'https://json-render.dev' } } },
        },
        btnFile: {
          type: 'Button',
          props: { label: '打开文件', variant: 'secondary' },
          on: {
            press: {
              action: 'open_file',
              params: { path: 'shared/ui-catalog/catalog.ts' },
            },
          },
        },
      },
    },
  },
};

export const InputComponent: Story = {
  args: {
    title: 'Input',
    spec: {
      root: 'root',
      state: { branch: 'feat/chat-json-render' },
      elements: {
        root: {
          type: 'Input',
          props: {
            label: '目标分支',
            value: { $bindState: '/branch' },
            placeholder: '输入分支名',
            helperText: '输入变更会同步写入 state.branch',
            required: true,
          },
        },
      },
    },
  },
};

export const TextareaComponent: Story = {
  args: {
    title: 'Textarea',
    spec: {
      root: 'root',
      state: { notes: '本次变更包含事件归一化与全组件交互测试。' },
      elements: {
        root: {
          type: 'Textarea',
          props: {
            label: '发布说明',
            value: { $bindState: '/notes' },
            rows: 3,
          },
        },
      },
    },
  },
};

export const SelectComponent: Story = {
  args: {
    title: 'Select',
    spec: {
      root: 'root',
      state: { env: 'staging' },
      elements: {
        root: {
          type: 'Select',
          props: {
            label: '部署环境',
            value: { $bindState: '/env' },
            options: [
              { value: 'dev', label: '开发环境' },
              { value: 'staging', label: '预发环境' },
              { value: 'prod', label: '生产环境' },
            ],
          },
        },
      },
    },
  },
};

export const SwitchComponent: Story = {
  args: {
    title: 'Switch',
    spec: {
      root: 'root',
      state: { autoMerge: false },
      elements: {
        root: {
          type: 'Switch',
          props: {
            label: '门禁通过后自动合并',
            description: '开启后将在 CI 全绿时自动合入目标分支',
            checked: { $bindState: '/autoMerge' },
          },
        },
      },
    },
  },
};

export const CheckboxGroupComponent: Story = {
  args: {
    title: 'CheckboxGroup',
    spec: {
      root: 'root',
      state: { books: ['book-1'] },
      elements: {
        root: {
          type: 'CheckboxGroup',
          props: {
            label: '选择要下载的书籍',
            value: { $bindState: '/books' },
            options: [
              { value: 'book-1', label: 'AI Engineering', description: 'EPUB · 29MB' },
              { value: 'book-2', label: 'AI Agents in Action', description: 'EPUB · 10MB' },
              {
                value: 'book-3',
                label: 'Systems Thinking for Agentic AI',
                description: 'EPUB · 25MB',
              },
            ],
          },
        },
      },
    },
  },
};

export const ProgressComponent: Story = {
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

export const AccordionComponent: Story = {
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

export const ChartBarComponent: Story = {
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

export const ChartLineComponent: Story = {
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

export const RadioGroupComponent: Story = {
  args: {
    title: 'RadioGroup',
    spec: {
      root: 'root',
      state: { strategy: 'canary' },
      elements: {
        root: {
          type: 'RadioGroup',
          props: {
            label: '选择发布策略',
            value: { $bindState: '/strategy' },
            required: true,
            options: [
              { value: 'canary', label: '灰度发布', description: '先放 10% 流量观察 15 分钟' },
              { value: 'bluegreen', label: '蓝绿切换', description: '保留旧实例随时秒级回滚' },
              { value: 'full', label: '全量直发', description: '仅限低风险文档或样式更新' },
            ],
          },
        },
      },
    },
  },
};

// --- Composite & Interactive E2E Scenarios ---

export const InteractiveFormAndEvents: Story = {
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
          // 刻意测试模型误将 on.click 嵌套在 props 内的自愈链路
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

export const LoadingState: Story = {
  args: {
    title: '巡检报告生成中',
    status: 'running',
    spec: {},
  },
};

export const ErrorFallbackState: Story = {
  args: {
    title: '损坏输出降级',
    status: 'succeeded',
    rawOutput: '{corrupted-json',
    spec: {},
  },
};

function mustCompileTemplate(template: string, data: unknown, title: string): AtelierUiSpec {
  const res = compileUiTemplate(template, data, title);
  if (!res.ok) throw new Error(`Template compile failed: ${template}`);
  return res.spec;
}

export const OptionComparisonTemplate: Story = {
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

export const RiskChecklistTemplate: Story = {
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

export const GitDiffReviewTemplate: Story = {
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

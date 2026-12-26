/**
 * @file GenUI 表单与交互类组件的 Storybook 用例集合。
 * @implementation 覆盖 Button、Input、Textarea、Select、Switch、CheckboxGroup 与 RadioGroup。
 * @updated 2026-12-26T06:24:00-08:00
 */
import type { Meta } from '@storybook/react-vite';
import { GenUiStoryHarness, type GenUiStory } from './harness.stories.util';

const meta: Meta<typeof GenUiStoryHarness> = {
  title: 'Chat/GenUI Catalog/Forms',
  component: GenUiStoryHarness,
};

export default meta;

export const ButtonComponent: GenUiStory = {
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

export const InputComponent: GenUiStory = {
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

export const TextareaComponent: GenUiStory = {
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

export const SelectComponent: GenUiStory = {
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

export const SwitchComponent: GenUiStory = {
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

export const CheckboxGroupComponent: GenUiStory = {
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

export const RadioGroupComponent: GenUiStory = {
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

/**
 * @file Atelier 生成式 UI（genui）Storybook 概览入口。
 * @implementation 按组件类别拆分为 stories/{layout-display,forms,charts-templates}.stories.tsx，此处保留轻量概览 Story。
 * @updated 2026-12-26T06:24:00-08:00
 */
import type { Meta } from '@storybook/react-vite';
import { GenUiStoryHarness, type GenUiStory } from './stories/harness.stories.util';

const meta: Meta<typeof GenUiStoryHarness> = {
  title: 'Chat/GenUI Catalog',
  component: GenUiStoryHarness,
};

export default meta;

export const Overview: GenUiStory = {
  args: {
    title: 'GenUI Catalog Overview',
    spec: {
      root: 'root',
      elements: {
        root: {
          type: 'Card',
          props: {
            title: 'Atelier GenUI Catalog',
            description:
              '完整组件与模板用例已按类别拆至 Layout & Display、Forms、Charts & Templates 子分组。',
            badge: '24 Components',
            badgeVariant: 'success',
          },
          children: ['body'],
        },
        body: {
          type: 'Text',
          props: { content: '请从左侧 Storybook 目录切换查看各类组件与预置模板的交互用例。' },
        },
      },
    },
  },
};

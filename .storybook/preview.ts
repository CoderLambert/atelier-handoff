/**
 * @file Storybook 预览环境配置，加载 Atelier 全局样式与聊天生成式 UI 样式表。
 * @implementation 复用 frontend/src/styles.css 与 chat.css 保证组件在 Storybook 中与真实工作台视觉一致。
 * @updated 2026-12-10T06:24:00-08:00
 */
import type { Preview } from '@storybook/react-vite';
import '../frontend/src/styles.css';
import '../frontend/src/features/chat/chat.css';

const preview: Preview = {
  parameters: {
    layout: 'padded',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;

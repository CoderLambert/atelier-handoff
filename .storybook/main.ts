/**
 * @file Storybook 主配置，面向 Atelier 生成式 UI（genui）注册组件库。
 * @implementation 使用 @storybook/react-vite 复用 Tailwind CSS v4 与 frontend 路径别名，与主应用打包守卫解耦。
 * @updated 2026-12-10T06:24:00-08:00
 */
import { fileURLToPath, URL } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';
import tailwindcss from '@tailwindcss/vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const frontendDir = fileURLToPath(new URL('../frontend', import.meta.url));

const config: StorybookConfig = {
  stories: ['../frontend/src/features/chat/genui/**/*.stories.@(ts|tsx)'],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  async viteFinal(viteConfig) {
    viteConfig.plugins = [...(viteConfig.plugins ?? []), tailwindcss()];
    viteConfig.resolve = {
      ...viteConfig.resolve,
      alias: {
        ...(Array.isArray(viteConfig.resolve?.alias) ? {} : viteConfig.resolve?.alias),
        '@shared': fileURLToPath(new URL('../shared', import.meta.url)),
        '@features': fileURLToPath(new URL('../frontend/src/features', import.meta.url)),
        '@components': fileURLToPath(new URL('../frontend/src/components', import.meta.url)),
        '@': fileURLToPath(new URL('../frontend/src', import.meta.url)),
      },
    };
    viteConfig.server = {
      ...viteConfig.server,
      fs: {
        ...viteConfig.server?.fs,
        allow: [
          root,
          frontendDir,
          fileURLToPath(new URL('../shared', import.meta.url)),
          fileURLToPath(new URL('../packages/markdown/dist', import.meta.url)),
          fileURLToPath(new URL('../node_modules', import.meta.url)),
        ],
      },
    };
    return viteConfig;
  },
};

export default config;

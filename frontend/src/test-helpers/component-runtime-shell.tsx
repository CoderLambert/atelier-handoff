/**
 * @file 为 L2 组件浏览器测试提供标准 React Provider 挂载壳。
 * @implementation 统一封装 QueryClientProvider（关闭自动重试与缓存残留）、TooltipProvider、可选 Redux Provider、uiI18n 语言初始化与 UiTheme 主题属性设置，消除每个 .browser.test.ts 入口重复手写挂载样板。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Provider as ReduxProvider } from 'react-redux';
import type { Store } from '@reduxjs/toolkit';
import { TooltipProvider } from '@components/ui/tooltip';
import { uiI18n } from '@/i18n';

export interface RenderAtelierComponentOptions {
  readonly containerId?: string;
  readonly locale?: string;
  readonly theme?: string;
  readonly queryClient?: QueryClient | boolean;
  readonly tooltipProvider?: boolean;
  readonly reduxStore?: Store;
}

export interface RenderedAtelierComponent {
  readonly root: Root;
  readonly queryClient: QueryClient | null;
  readonly unmount: () => void;
}

export async function renderAtelierComponent(
  element: ReactNode,
  options: RenderAtelierComponentOptions = {},
): Promise<RenderedAtelierComponent> {
  if (options.theme) {
    document.documentElement.dataset.theme = options.theme;
  }
  if (options.locale) {
    await uiI18n.changeLanguage(options.locale);
  }

  const containerId = options.containerId ?? 'app';
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error(`Missing component test mount container #${containerId}`);
  }

  let content: ReactNode = element;
  if (options.tooltipProvider !== false) {
    content = <TooltipProvider>{content}</TooltipProvider>;
  }

  let queryClient: QueryClient | null = null;
  if (options.queryClient !== false) {
    queryClient =
      options.queryClient instanceof QueryClient
        ? options.queryClient
        : new QueryClient({
            defaultOptions: {
              queries: { retry: false, gcTime: 0 },
              mutations: { retry: false },
            },
          });
    content = <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>;
  }

  if (options.reduxStore) {
    content = <ReduxProvider store={options.reduxStore}>{content}</ReduxProvider>;
  }

  const root = createRoot(container);
  root.render(content);

  return {
    root,
    queryClient,
    unmount: () => {
      root.unmount();
      queryClient?.clear();
    },
  };
}

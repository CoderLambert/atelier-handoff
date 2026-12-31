/**
 * @file 项目偏好提示与确认操作的中英文文案。
 * @implementation 按宿主文档 lang 属性同步工具栏和工作台，服务端渲染默认英文。
 * @updated 2026-12-31T23:35:00+08:00
 */
import { useSyncExternalStore } from 'react';

const en = {
  memory: 'Memory',
  noProject: 'Open a project to manage project memories.',
  enable: 'Enable auto-inject',
  disable: 'Disable auto-inject',
  paused: 'Project Memory auto-inject is paused',
  active: (count: number) =>
    `${count} pinned project memor${count === 1 ? 'y' : 'ies'} auto-injected into prompts`,
  review: 'Review',
  hint: 'Review a suggested preference for this project',
  heading: 'Suggested preference',
  replaces: 'Replaces',
  scope: 'This project only. Save to',
  save: 'Save preference',
  dismiss: 'Dismiss',
  failure: 'Could not apply your choice. Please try again or refresh the list.',
};
const zh: typeof en = {
  memory: '记忆',
  noProject: '请先打开项目以管理项目记忆。',
  enable: '开启自动注入',
  disable: '暂停自动注入',
  paused: '项目记忆自动注入已暂停',
  active: (count) => `自动将 ${count} 条置顶项目记忆注入提示词`,
  review: '待确认',
  hint: '查看本项目待确认的偏好建议',
  heading: '偏好建议',
  replaces: '将替换',
  scope: '仅本项目。保存后写入',
  save: '保存偏好',
  dismiss: '忽略',
  failure: '操作失败，请重试或刷新列表。',
};

function subscribe(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ['lang'] });
  return () => observer.disconnect();
}

export function useMemoryLocale(): 'zh' | 'en' {
  return useSyncExternalStore<'zh' | 'en'>(
    subscribe,
    () => (document.documentElement.lang.toLowerCase().startsWith('zh') ? 'zh' : 'en'),
    () => 'en',
  );
}

export function useSuggestionCopy() {
  return useMemoryLocale() === 'zh' ? zh : en;
}

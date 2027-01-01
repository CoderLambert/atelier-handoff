/**
 * @file 记忆使用方式的中英文提示。
 * @implementation 说明关键词触发与仅手动查询的边界，区分排序与上下文提供。
 * @updated 2027-01-01T00:31:00+08:00
 */
import { useMemoryLocale } from './suggestion-copy';
const en = {
  label: 'When to include',
  always: 'Always',
  relevant: 'When relevant',
  triggers: 'Trigger words',
  manual: 'Manual only',
  input: 'Trigger list',
  example: 'Progress update, Plane',
  invalid: 'Enter 1–8 comma-separated words or phrases (2–48 characters each).',
  pin: 'Pin in list',
  empty: 'Pin memories to keep them at the top of this list.',
  automatic: 'Include memories according to each entry’s recall policy',
  hint: {
    always: 'Include whenever auto-inject is on and space allows.',
    relevant: 'Match the prompt against the title, tags and text.',
    triggers: 'Include when the prompt contains any listed phrase, ignoring case.',
    manual: 'Never include automatically. Search, tools and export can still access it.',
  },
};
const zh: typeof en = {
  label: '何时提供',
  always: '始终提供',
  relevant: '相关时',
  triggers: '指定触发词',
  manual: '仅手动',
  input: '触发词列表',
  example: '进度同步，Plane',
  invalid: '请输入 1–8 个用逗号分隔的词或短语，每个 2–48 字符。',
  pin: '在列表中置顶',
  empty: '置顶记忆后可在此快速查看。',
  automatic: '按每条记忆设置的方式自动提供上下文',
  hint: {
    always: '开启自动注入且预算允许时提供。',
    relevant: '根据输入与标题、标签和正文的相关性提供。',
    triggers: '输入中出现任一词或短语时提供，不区分大小写。',
    manual: '不自动注入。仍可通过搜索、工具和导出读取。',
  },
};
export function useRecallCopy() {
  return useMemoryLocale() === 'zh' ? zh : en;
}

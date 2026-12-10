/**
 * @file 生成供模型理解 Atelier UI Catalog 的工具说明与系统提示词片段。
 * @implementation 复用 catalog.prompt() 自动同步组件与动作白名单，避免提示词与 Zod Schema 漂移。
 * @updated 2026-12-10T02:15:00-08:00
 */
import { atelierUiCatalog, RENDER_UI_SHORT_NAME } from './catalog.js';

export function renderUiToolDescription(): string {
  const componentList = atelierUiCatalog.componentNames.join(', ');
  const actionList = atelierUiCatalog.actionNames.join(', ');
  return [
    'Render a rich, interactive UI card inline in the Atelier chat transcript using a flat json-render spec ({ root, elements, state? }).',
    'Use this when a structured view clearly beats plain Markdown: side-by-side comparisons, KPI/status dashboards, audit reports, or interactive forms/checklists that send structured choices back to chat.',
    'Do NOT use this for simple conversational answers, prose explanations, or plain code snippets (use regular Markdown instead).',
    `Allowed components (${atelierUiCatalog.componentNames.length}): ${componentList}.`,
    `Allowed actions: ${actionList}, plus built-in state actions (setState, pushState, removeState).`,
    'Keep specs concise (<= 28KB, <= 80 elements, acyclic tree). Use { "$bindState": "/path" } for two-way form/tab bindings, { "$state": "/path" } for reading state, and visible: { "$state": "/activeTab", "eq": "tabId" } for tab panels.',
  ].join(' ');
}

export function renderUiCatalogPromptReference(): string {
  return atelierUiCatalog.prompt({
    mode: 'standalone',
    customRules: [
      `Invoke the ${RENDER_UI_SHORT_NAME} tool with { title, summary?, spec: { root, elements, state? } }.`,
      'Always keep Markdown explanation concise before or after the card; do not duplicate the entire table or card contents in Markdown.',
      'Only use allowed component names and allowed actions (send_reply, copy_text, open_url, open_file, setState).',
    ],
  });
}

export function renderUiSystemGuidance(): string {
  return `当回复包含多方案对比、巡检/KPI 仪表盘、结构化数据表或需要用户勾选/填写参数回传的交互表单时，可调用内置工具 ${RENDER_UI_SHORT_NAME} 在消息流原位渲染交互 UI 卡片，前后仍可正常穿插 Markdown 说明，避免在 Markdown 里重复抄写卡片内的完整表格。普通问答、长文解释和单一代码段请直接使用 Markdown，不要滥用 UI 卡片。`;
}

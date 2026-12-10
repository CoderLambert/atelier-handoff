/**
 * @file 生成供模型理解 Atelier UI Catalog 的工具说明与系统提示词片段。
 * @implementation 复用 catalog.prompt() 自动同步组件与动作白名单，并在工具说明中内置精确的 Props 与动作参数速查契约以提升首轮生成准确率。
 * @updated 2026-12-10T02:45:00-08:00
 */
import { atelierUiCatalog, RENDER_UI_SHORT_NAME } from './catalog.js';

const COMPONENT_SCHEMA_SUMMARY = [
  'Layout (use children: string[]):',
  '- Card: { title?, description?, badge?, badgeVariant?, padded? }',
  '- Stack: { direction?: "vertical"|"horizontal", gap?: "xs"|"sm"|"md"|"lg", align?: "start"|"center"|"end"|"stretch", justify?: "start"|"center"|"end"|"between", wrap?: boolean }',
  '- Grid: { columns?: 1|2|3|4, gap?: "xs"|"sm"|"md"|"lg" }',
  '- Tabs: { tabs: [{ id, label, badge? }], value?: { "$bindState": "/tab" }, defaultValue? } (pair panels with visible: { "$state": "/tab", "eq": "tabId" })',
  'Display:',
  '- Heading: { text, level?: "h2"|"h3"|"h4" }',
  '- Text: { content, tone?: "default"|"muted"|"success"|"warning"|"danger", size?: "xs"|"sm"|"base" }',
  '- Markdown: { content }',
  '- Badge: { text, variant?: "default"|"secondary"|"outline"|"success"|"warning"|"danger" }',
  '- Metric: { label, value: string|number, delta?, tone?, hint? }',
  '- Alert: { title?, message, tone?: "info"|"success"|"warning"|"danger" }',
  '- Table: { columns: [{ key, label, align?: "left"|"center"|"right", badge?: boolean }], rows: [{ [key]: string|number|boolean|null }], emptyText?, compact? }',
  '- CodeBlock: { code, language?, title?, copyable? }',
  '- KeyValueList: { items: [{ label, value: string|number|boolean, tone? }], layout?: "stacked"|"inline" }',
  '- Divider: { label? }',
  'Interactive & Forms:',
  '- Button: { label, variant?: "primary"|"secondary"|"outline"|"ghost"|"danger", size?: "sm"|"md", disabled? } with on: { press: { action, params } }',
  '- Input: { label?, value?: { "$bindState": "/field" }, placeholder?, helperText?, inputType?: "text"|"number"|"email"|"url"|"time", required?, disabled? }',
  '- Textarea: { label?, value?: { "$bindState": "/notes" }, placeholder?, helperText?, rows?: 2..10, disabled? }',
  '- Select: { label?, value?: { "$bindState": "/choice" }, placeholder?, helperText?, options: [{ value, label }], disabled? }',
  '- Switch: { label, description?, checked?: { "$bindState": "/flag" }, disabled? }',
  '- CheckboxGroup: { label?, value?: { "$bindState": "/items" }, options: [{ value, label, description? }], disabled? }',
  'Actions:',
  '- send_reply: { message: string, includeState?: boolean }',
  '- copy_text: { text: string, label?: string }',
  '- open_url: { url: "https://..." } (http/https only)',
  '- open_file: { path: "relative/project/file.ts" } (project sessions only)',
  '- Built-in state actions: setState ({ statePath, value }), pushState, removeState.',
].join('\n');

export function renderUiToolDescription(): string {
  return [
    'Render a rich, interactive UI card inline in the Atelier chat transcript using a flat json-render spec ({ root, elements, state? }).',
    'Use this when a structured view clearly beats plain Markdown: side-by-side comparisons, KPI/status dashboards, audit reports, or interactive forms/checklists that send structured choices back to chat.',
    'Do NOT use this for simple conversational answers, prose explanations, or plain code snippets (use regular Markdown instead).',
    'Limits: <= 28KB UTF-8, <= 80 elements, max depth 12, acyclic tree. Initialize bound form/tab defaults in spec.state.',
    COMPONENT_SCHEMA_SUMMARY,
  ].join('\n');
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

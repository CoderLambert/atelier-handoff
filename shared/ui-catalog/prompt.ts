/**
 * @file 生成供模型理解 Atelier UI Catalog 的工具说明与系统提示词片段。
 * @implementation 复用 catalog.prompt() 自动同步组件与动作白名单，并在工具说明中内置精确的元素包装结构示例、Props 与动作参数契约。
 * @updated 2026-12-14T00:17:00-08:00
 */
import { atelierUiCatalog, RENDER_UI_SHORT_NAME } from './catalog.js';

const SPEC_STRUCTURE_EXAMPLE = [
  'Element shape (REQUIRED): every entry in spec.elements MUST wrap component attributes inside "props": { ... }:',
  'Example: { "root": "card", "state": { "tab": "overview" }, "elements": { "card": { "type": "Card", "props": { "title": "Summary" }, "children": ["m1"] }, "m1": { "type": "Metric", "props": { "label": "Score", "value": "98%" }, "children": [] } } }',
].join('\n');

const COMPONENT_SCHEMA_SUMMARY = [
  'Layout (set children: string[]; props inside "props"): ',
  '- Card: props { title?, description?, badge?, badgeVariant?, padded? }',
  '- Stack: props { direction?: "vertical"|"horizontal", gap?: "xs"|"sm"|"md"|"lg", align?: "start"|"center"|"end"|"stretch", justify?: "start"|"center"|"end"|"between", wrap?: boolean }',
  '- Grid: props { columns?: 1|2|3|4, gap?: "xs"|"sm"|"md"|"lg" }',
  '- Tabs: props { tabs: [{ id, label, badge? }], value?: { "$bindState": "/tab" }, defaultValue? } (pair panels with visible: { "$state": "/tab", "eq": "tabId" })',
  'Display (props inside "props"):',
  '- Heading: props { text, level?: "h2"|"h3"|"h4" }',
  '- Text: props { content, tone?: "default"|"muted"|"success"|"warning"|"danger", size?: "xs"|"sm"|"base" }',
  '- Markdown: props { content }',
  '- Badge: props { text, variant?: "default"|"secondary"|"outline"|"success"|"warning"|"danger" }',
  '- Metric: props { label, value: string|number, delta?, tone?, hint? }',
  '- Alert: props { title?, message, tone?: "info"|"success"|"warning"|"danger" }',
  '- Table: props { columns: [{ key, label, align?: "left"|"center"|"right", badge?: boolean }], rows: [{ [key]: string|number|boolean|null }], emptyText?, compact? }',
  '- CodeBlock: props { code, language?, title?, copyable? }',
  '- KeyValueList: props { items: [{ label, value: string|number|boolean, tone? }], layout?: "stacked"|"inline" }',
  '- Divider: props { label? }',
  '- Progress: props { value: number, max?: number, label?, valueText?, tone?: "default"|"success"|"warning"|"danger", showValue?: boolean }',
  '- Accordion: props { items: [{ id, title, content, badge? }], type?: "single"|"multiple", defaultOpen?: string[], value?: { "$bindState": "/openItem" } }',
  '- Chart: props { type: "bar"|"line", title?, description?, data: [{ label, value: number, tone? }], unit?, height?: 120..360, showValues?: boolean, emptyText? }',
  'Interactive & Forms (props inside "props"):',
  '- Button: props { label, variant?: "primary"|"secondary"|"outline"|"ghost"|"danger", size?: "sm"|"md", disabled? }, on: { press: { action, params } }',
  '- Input: props { label?, value?: { "$bindState": "/field" }, placeholder?, helperText?, inputType?: "text"|"number"|"email"|"url"|"time", required?, disabled? }',
  '- Textarea: props { label?, value?: { "$bindState": "/notes" }, placeholder?, helperText?, rows?: 2..10, required?, disabled? }',
  '- Select: props { label?, value?: { "$bindState": "/choice" }, placeholder?, helperText?, options: [{ value, label }], required?, disabled? }',
  '- Switch: props { label, description?, checked?: { "$bindState": "/flag" }, disabled? }',
  '- CheckboxGroup: props { label?, value?: { "$bindState": "/items" }, options: [{ value, label, description? }], required?, disabled? }',
  '- RadioGroup: props { label?, value?: { "$bindState": "/choice" }, options: [{ value, label, description? }], orientation?: "vertical"|"horizontal", required?, disabled? } (prefer over Select for 2-5 visible options)',
  'Actions:',
  '- send_reply: { message: string, includeState?: boolean, statePaths?: string[] } (pure UI Tabs/Accordion state and _-prefixed keys are auto-excluded unless listed in statePaths)',
  '- copy_text: { text: string, label?: string }',
  '- open_url: { url: "https://..." } (http/https only)',
  '- open_file: { path: "relative/project/file.ts" } (project sessions only)',
  '- open_panel: { target: "atelier.git"|"atelier.plan"|"atelier.browser"|"atelier.terminal"|"atelier.schedule"|"atelier.side-chat", actionId?: string }',
  '- create_ticket_draft: { title: string, description: string, priority?: "low"|"medium"|"high" }',
  '- Built-in state actions: setState ({ statePath, value }), pushState, removeState.',
  'Client-side Watchers (element-level watch: { "/statePath": { action: "setState", params: { statePath, value } } }):',
  '- Attach watch at element level to cascade form values or options client-side without extra LLM turns (supports { "$cond", "$then", "$else" } and { "$state" } in setState params.value).',
  'Incremental JSON Patch (pass patches + optional targetToolId instead of full spec when updating an existing card):',
  '- patches: RFC 6902 array [{ op: "add"|"replace"|"remove"|"move"|"copy"|"test", path: "/elements/...", value? }] applied to the target (or latest) card spec while preserving unaffected user form state.',
  'Fixed Schema Presets (pass template + data instead of spec when applicable):',
  '- option_comparison: { summary?, recommendedId?, options: [{ id, title, badge?, summary, pros[], cons[], effort?, risk? }], confirmLabel?, allowNote? }',
  '- risk_checklist: { description?, tone?, checks: [{ id, label, detail?, defaultChecked? }], approveLabel?, rejectLabel?, allowComment? }',
  '- git_diff_review: { branch?, baseBranch?, summary?, stats: { files, additions, deletions }, files: [{ path, status, summary?, risk? }], primaryFile?, suggestedTicketTitle? }',
].join('\n');

export function renderUiToolDescription(): string {
  return [
    'Render a rich, interactive UI card inline in the Atelier chat transcript using a flat json-render spec ({ root, elements, state? }).',
    'Use this when a structured view clearly beats plain Markdown: side-by-side comparisons, KPI/status dashboards, audit reports, or interactive forms/checklists that send structured choices back to chat.',
    'Do NOT use this for simple conversational answers, prose explanations, or plain code snippets (use regular Markdown instead).',
    'Limits: <= 28KB UTF-8, <= 80 elements, max depth 12, acyclic tree. Initialize bound form/tab defaults in spec.state.',
    SPEC_STRUCTURE_EXAMPLE,
    COMPONENT_SCHEMA_SUMMARY,
  ].join('\n');
}

export function renderUiCatalogPromptReference(): string {
  return atelierUiCatalog.prompt({
    mode: 'standalone',
    customRules: [
      `Invoke the ${RENDER_UI_SHORT_NAME} tool with { title, summary?, spec: { root, elements, state? } }.`,
      'Always keep Markdown explanation concise before or after the card; do not duplicate the entire table or card contents in Markdown.',
      'Prefer Fixed Schema presets (template + data) for option comparison, risk checklist, or git diff review.',
      'Only use allowed component names and allowed actions (send_reply, copy_text, open_url, open_file, open_panel, create_ticket_draft, setState).',
    ],
  });
}

export function renderUiSystemGuidance(): string {
  return `当回复包含多方案对比、巡检/KPI 仪表盘、结构化数据表或需要用户勾选/填写参数回传的交互表单时，可调用内置工具 ${RENDER_UI_SHORT_NAME} 在消息流原位渲染交互 UI 卡片，前后仍可正常穿插 Markdown 说明，避免在 Markdown 里重复抄写卡片内的完整表格。普通问答、长文解释和单一代码段请直接使用 Markdown，不要滥用 UI 卡片。`;
}

/**
 * @file 定义 Atelier 会话生成式 UI 的统一 Catalog 契约与动作白名单。
 * @implementation 基于 @json-render/core 与 @json-render/react/schema 声明 24 个受控组件及 4 个白名单动作，供服务端校验与前端渲染共用。
 * @updated 2026-12-10T08:05:00-08:00
 */
import { defineCatalog } from '@json-render/core';
import { schema } from '@json-render/react/schema';
import { z } from 'zod';

export const RENDER_UI_SHORT_NAME = 'render_ui';
export const RENDER_UI_TOOL_NAME = `mcp__atelier__${RENDER_UI_SHORT_NAME}`;

const badgeVariant = z.enum(['default', 'secondary', 'outline', 'success', 'warning', 'danger']);
const buttonVariant = z.enum(['primary', 'secondary', 'outline', 'ghost', 'danger']);
const alertTone = z.enum(['info', 'success', 'warning', 'danger']);
const spacingScale = z.enum(['xs', 'sm', 'md', 'lg']);

export const atelierUiCatalog = defineCatalog(schema, {
  components: {
    // --- Layout & Containers (4) ---
    Card: {
      props: z.object({
        title: z.string().max(160).optional(),
        description: z.string().max(400).optional(),
        badge: z.string().max(60).optional(),
        badgeVariant: badgeVariant.optional(),
        padded: z.boolean().optional(),
      }),
      slots: ['default'],
      description:
        'Primary container card with optional title, subtitle, and status badge. Use as the root or section wrapper.',
    },
    Stack: {
      props: z.object({
        direction: z.enum(['vertical', 'horizontal']).optional(),
        gap: spacingScale.optional(),
        align: z.enum(['start', 'center', 'end', 'stretch']).optional(),
        justify: z.enum(['start', 'center', 'end', 'between']).optional(),
        wrap: z.boolean().optional(),
      }),
      slots: ['default'],
      description: 'Flex layout stack for arranging child elements vertically or horizontally.',
    },
    Grid: {
      props: z.object({
        columns: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
        gap: spacingScale.optional(),
      }),
      slots: ['default'],
      description:
        'Responsive grid layout (1 to 4 columns) for KPI metrics, cards, or form fields.',
    },
    Tabs: {
      props: z.object({
        tabs: z
          .array(
            z.object({
              id: z.string().min(1).max(64),
              label: z.string().min(1).max(80),
              badge: z.string().max(32).optional(),
            }),
          )
          .min(1)
          .max(8),
        value: z.string().optional(),
        defaultValue: z.string().optional(),
      }),
      slots: ['default'],
      events: ['change'],
      description:
        'Interactive tab strip. Bind value with { "$bindState": "/activeTab" } so child panels can conditionally show using visible: { "$state": "/activeTab", "eq": "tabId" }.',
    },

    // --- Display & Data (13) ---
    Heading: {
      props: z.object({
        text: z.string().min(1).max(200),
        level: z.enum(['h2', 'h3', 'h4']).optional(),
      }),
      description: 'Section heading inside a card or layout.',
    },
    Text: {
      props: z.object({
        content: z.string().max(4000),
        tone: z.enum(['default', 'muted', 'success', 'warning', 'danger']).optional(),
        size: z.enum(['xs', 'sm', 'base']).optional(),
      }),
      description: 'Plain paragraph or caption text with semantic tone and size.',
    },
    Markdown: {
      props: z.object({
        content: z.string().max(8000),
      }),
      description:
        'Rich formatted Markdown block (lists, bold, links, inline code) rendered with Atelier Markdown styles.',
    },
    Badge: {
      props: z.object({
        text: z.string().min(1).max(80),
        variant: badgeVariant.optional(),
      }),
      description: 'Compact status pill or category tag.',
    },
    Metric: {
      props: z.object({
        label: z.string().min(1).max(100),
        value: z.union([z.string().max(80), z.number()]),
        delta: z.string().max(80).optional(),
        tone: z.enum(['default', 'success', 'warning', 'danger']).optional(),
        hint: z.string().max(200).optional(),
      }),
      description: 'KPI metric tile displaying a prominent value, label, and optional trend badge.',
    },
    Alert: {
      props: z.object({
        title: z.string().max(160).optional(),
        message: z.string().min(1).max(1200),
        tone: alertTone.optional(),
      }),
      description: 'Callout banner for warnings, errors, confirmations, or key guidance.',
    },
    Table: {
      props: z.object({
        columns: z
          .array(
            z.object({
              key: z.string().min(1).max(64),
              label: z.string().min(1).max(80),
              align: z.enum(['left', 'center', 'right']).optional(),
              badge: z.boolean().optional(),
            }),
          )
          .min(1)
          .max(10),
        rows: z
          .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
          .max(50),
        emptyText: z.string().max(160).optional(),
        compact: z.boolean().optional(),
      }),
      description:
        'Structured comparison or report table with optional badge-styled status columns.',
    },
    CodeBlock: {
      props: z.object({
        code: z.string().max(6000),
        language: z.string().max(40).optional(),
        title: z.string().max(120).optional(),
        copyable: z.boolean().optional(),
      }),
      description: 'Monospace code or configuration block with optional copy button.',
    },
    KeyValueList: {
      props: z.object({
        items: z
          .array(
            z.object({
              label: z.string().min(1).max(100),
              value: z.union([z.string().max(500), z.number(), z.boolean()]),
              tone: z.enum(['default', 'muted', 'success', 'warning', 'danger']).optional(),
            }),
          )
          .min(1)
          .max(30),
        layout: z.enum(['stacked', 'inline']).optional(),
      }),
      description: 'Clean key-value metadata summary list.',
    },
    Divider: {
      props: z.object({
        label: z.string().max(80).optional(),
      }),
      description: 'Subtle visual separator between sections.',
    },
    Progress: {
      props: z.object({
        value: z.number().min(0).max(1_000_000),
        max: z.number().positive().max(1_000_000).optional(),
        label: z.string().max(120).optional(),
        valueText: z.string().max(40).optional(),
        tone: z.enum(['default', 'success', 'warning', 'danger']).optional(),
        showValue: z.boolean().optional(),
      }),
      description: 'Progress or score bar showing completion ratio against a maximum value.',
    },
    Accordion: {
      props: z.object({
        items: z
          .array(
            z.object({
              id: z.string().min(1).max(64),
              title: z.string().min(1).max(160),
              content: z.string().max(4000),
              badge: z.string().max(40).optional(),
            }),
          )
          .min(1)
          .max(15),
        type: z.enum(['single', 'multiple']).optional(),
        defaultOpen: z.array(z.string().min(1).max(64)).max(15).optional(),
        value: z.string().optional(),
      }),
      events: ['change'],
      description:
        'Collapsible disclosure list for FAQs, audit details, or long expandable notes. Optional value binds active item id in single mode.',
    },
    Chart: {
      props: z.object({
        type: z.enum(['bar', 'line']),
        title: z.string().max(160).optional(),
        description: z.string().max(300).optional(),
        data: z
          .array(
            z.object({
              label: z.string().min(1).max(60),
              value: z.number().finite(),
              tone: z.enum(['default', 'success', 'warning', 'danger']).optional(),
            }),
          )
          .max(24),
        unit: z.string().max(24).optional(),
        height: z.number().int().min(120).max(360).optional(),
        showValues: z.boolean().optional(),
        emptyText: z.string().max(160).optional(),
      }),
      description:
        'Lightweight SVG bar or line chart for numeric comparisons and trends (up to 24 data points).',
    },

    // --- Interactive & Forms (7) ---
    Button: {
      props: z.object({
        label: z.string().min(1).max(80),
        variant: buttonVariant.optional(),
        size: z.enum(['sm', 'md']).optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['press'],
      description:
        'Interactive button. Wire clicks via on: { press: { action: "send_reply" | "copy_text" | "open_url" | "open_file" | "setState", params: { ... } } }.',
    },
    Input: {
      props: z.object({
        label: z.string().max(100).optional(),
        value: z.string().optional(),
        placeholder: z.string().max(160).optional(),
        helperText: z.string().max(240).optional(),
        inputType: z.enum(['text', 'number', 'email', 'url', 'time']).optional(),
        required: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description: 'Single-line text input. Bind value with { "$bindState": "/fieldName" }.',
    },
    Textarea: {
      props: z.object({
        label: z.string().max(100).optional(),
        value: z.string().optional(),
        placeholder: z.string().max(200).optional(),
        helperText: z.string().max(240).optional(),
        rows: z.number().int().min(2).max(10).optional(),
        required: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description: 'Multi-line text input. Bind value with { "$bindState": "/notes" }.',
    },
    Select: {
      props: z.object({
        label: z.string().max(100).optional(),
        value: z.string().optional(),
        placeholder: z.string().max(120).optional(),
        helperText: z.string().max(240).optional(),
        options: z
          .array(
            z.object({
              value: z.string().min(1).max(120),
              label: z.string().min(1).max(120),
            }),
          )
          .min(1)
          .max(30),
        required: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description: 'Dropdown selector. Bind value with { "$bindState": "/choice" }.',
    },
    Switch: {
      props: z.object({
        label: z.string().min(1).max(120),
        description: z.string().max(240).optional(),
        checked: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description: 'Boolean toggle switch. Bind checked with { "$bindState": "/enabled" }.',
    },
    CheckboxGroup: {
      props: z.object({
        label: z.string().max(100).optional(),
        value: z.array(z.string()).optional(),
        options: z
          .array(
            z.object({
              value: z.string().min(1).max(120),
              label: z.string().min(1).max(120),
              description: z.string().max(200).optional(),
            }),
          )
          .min(1)
          .max(20),
        required: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description:
        'Multi-select checkbox list. Bind value (string[]) with { "$bindState": "/items" }.',
    },
    RadioGroup: {
      props: z.object({
        label: z.string().max(100).optional(),
        value: z.string().optional(),
        options: z
          .array(
            z.object({
              value: z.string().min(1).max(120),
              label: z.string().min(1).max(120),
              description: z.string().max(200).optional(),
            }),
          )
          .min(1)
          .max(12),
        orientation: z.enum(['vertical', 'horizontal']).optional(),
        required: z.boolean().optional(),
        disabled: z.boolean().optional(),
      }),
      events: ['change'],
      description:
        'Single-select radio list for 2-5 visible choices (prefer Select when >5 options). Bind value with { "$bindState": "/choice" }.',
    },
  },
  actions: {
    send_reply: {
      params: z.object({
        message: z.string().min(1).max(4000),
        includeState: z.boolean().optional(),
        statePaths: z.array(z.string().min(1).max(120)).max(30).optional(),
      }),
      description:
        'Send a structured follow-up message back to the current Atelier conversation. Set includeState: true to append current form state as JSON.',
    },
    copy_text: {
      params: z.object({
        text: z.string().min(1).max(16000),
        label: z.string().max(80).optional(),
      }),
      description: 'Copy text, commands, or config snippets to the user clipboard.',
    },
    open_url: {
      params: z.object({
        url: z.string().url().max(2000),
      }),
      description: 'Open an external http/https URL through Atelier safe link confirmation.',
    },
    open_file: {
      params: z.object({
        path: z.string().min(1).max(500),
      }),
      description:
        'Open or preview a project-relative file path in Atelier (available only in project sessions).',
    },
    open_panel: {
      params: z.object({
        target: z.enum([
          'atelier.git',
          'atelier.plan',
          'atelier.browser',
          'atelier.terminal',
          'atelier.schedule',
          'atelier.side-chat',
        ]),
        actionId: z.string().min(1).max(60).optional(),
      }),
      description:
        'Open a whitelisted Atelier workbench panel or trigger a safe panel intent (subject to permission and workspace validation).',
    },
    create_ticket_draft: {
      params: z.object({
        title: z.string().min(1).max(160),
        description: z.string().min(1).max(2000),
        priority: z.enum(['low', 'medium', 'high']).optional(),
      }),
      description:
        'Prepare a Ticket draft in Atelier for user confirmation (never creates a ticket silently without user approval).',
    },
  },
});

export type AtelierUiCatalog = typeof atelierUiCatalog;
export type AtelierUiSpec = typeof atelierUiCatalog._specType;

export const ALLOWED_UI_COMPONENTS = new Set<string>(atelierUiCatalog.componentNames);
export const COMPONENT_SUPPORTED_EVENTS: Readonly<Record<string, readonly string[]>> =
  Object.fromEntries(
    Object.entries(atelierUiCatalog.data.components).map(([name, def]) => [
      name,
      'events' in def && Array.isArray(def.events) ? [...def.events] : [],
    ]),
  );
export const ALLOWED_UI_ACTIONS = new Set<string>([
  ...atelierUiCatalog.actionNames,
  'setState',
  'pushState',
  'removeState',
  'validateForm',
]);

export const UI_PANEL_ACTION_TARGETS = [
  'atelier.git',
  'atelier.plan',
  'atelier.browser',
  'atelier.terminal',
  'atelier.schedule',
  'atelier.side-chat',
] as const;

export type UiPanelActionTarget = (typeof UI_PANEL_ACTION_TARGETS)[number];

export const openPanelActionParamsSchema = z.object({
  target: z.enum(UI_PANEL_ACTION_TARGETS),
  actionId: z.string().min(1).max(60).optional(),
});

export const createTicketDraftActionParamsSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(2000),
  priority: z.enum(['low', 'medium', 'high']).optional(),
});

export type CreateTicketDraftActionParams = z.infer<typeof createTicketDraftActionParamsSchema>;

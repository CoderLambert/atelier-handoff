/**
 * @file 注册会话内生成式 UI 渲染工具 mcp__atelier__render_ui。
 * @implementation 显式声明扁平 json-render 元素结构并兼容字符串化 spec，校验组件/动作白名单、体积与有向无环图，拒绝子任务直接渲染，返回标准化载荷供前端原位渲染。
 * @updated 2026-12-10T04:01:00-08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  RENDER_UI_SHORT_NAME,
  renderUiToolDescription,
  validateUiSpec,
} from '#shared/ui-catalog/index.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

const READ_ONLY_UI_ANNOTATIONS = {
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
} as const;

const uiElementInputSchema = z
  .object({
    type: z.string().min(1).describe('Component name from the Atelier UI catalog.'),
    props: z
      .record(z.string(), z.unknown())
      .optional()
      .describe('Component props object matching the catalog schema.'),
    children: z.array(z.string()).optional().describe('Child element IDs for container elements.'),
    visible: z.unknown().optional().describe('Optional conditional visibility expression.'),
    on: z.record(z.string(), z.unknown()).optional().describe('Optional event action bindings.'),
    slots: z.record(z.string(), z.unknown()).optional().describe('Optional named slot bindings.'),
  })
  .passthrough();

const uiSpecInputSchema = z.object({
  root: z.string().min(1).max(120).describe('Root element ID in spec.elements.'),
  elements: z
    .record(z.string(), uiElementInputSchema)
    .describe('Flat map of element ID to { type, props, children?, visible?, on? }.'),
  state: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Initial state model for bound form inputs and tabs.'),
});

function parseSpecArgument(raw: z.infer<typeof uiSpecInputSchema> | string): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError(
      'INVALID_INPUT',
      'spec 字符串不是有效的 JSON 对象，请直接传入对象格式的 spec。',
    );
  }
}

export function registerUiTools(host: RunMcpToolHost, registration: ToolRegistration) {
  const { custom, mcpTools } = registration;
  const { getTool, verifyCurrent } = host;

  mcpTools.push(
    custom(
      RENDER_UI_SHORT_NAME,
      renderUiToolDescription(),
      {
        title: z
          .string()
          .trim()
          .min(1)
          .max(160)
          .describe('Short title for the interactive UI card displayed inline in chat.'),
        summary: z
          .string()
          .trim()
          .max(300)
          .optional()
          .describe('Optional concise summary of the rendered view for conversation context.'),
        spec: z
          .union([uiSpecInputSchema, z.string().min(2)])
          .describe(
            'Flat json-render Spec ({ root, elements: { [id]: { type, props, children? } }, state? }) constrained to the Atelier UI catalog.',
          ),
      },
      async (args, id) => {
        if (getTool(id).subagentId) {
          throw new AppError(
            'AGENT_CAPABILITY_DENIED',
            '子任务不能直接渲染会话 UI 卡片，请将结构化结果汇报给主任务。',
            403,
          );
        }
        verifyCurrent();
        const checked = validateUiSpec(parseSpecArgument(args.spec));
        if (!checked.ok) {
          const detail = checked.issues
            .slice(0, 6)
            .map((issue) => `${issue.path}: ${issue.message}`)
            .join('；');
          throw new AppError(
            'INVALID_INPUT',
            `UI Spec 未通过 Catalog 校验（${detail}）。请修正后重试，或改用普通 Markdown 输出。`,
          );
        }
        return {
          ok: true as const,
          version: 1 as const,
          title: args.title,
          ...(args.summary ? { summary: args.summary } : {}),
          elementCount: checked.elementCount,
          actions: checked.actions,
          spec: checked.spec,
        };
      },
      READ_ONLY_UI_ANNOTATIONS,
    ),
  );
}

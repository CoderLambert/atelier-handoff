/**
 * @file 注册会话内生成式 UI 渲染工具 mcp__atelier__render_ui。
 * @implementation 支持直接传入扁平 json-render Spec、Fixed Schema 预置模板（template+data）以及基于既有卡片 Spec 的 RFC 6902 JSON Patch 增量更新（patches+targetToolId），统一校验组件/动作白名单、watchers、体积与有向无环图，拒绝子任务直接渲染。
 * @updated 2026-12-14T00:18:00-08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  applyUiSpecPatches,
  compileUiTemplate,
  parseRenderUiToolOutput,
  RENDER_UI_SHORT_NAME,
  RENDER_UI_TOOL_NAME,
  renderUiToolDescription,
  UI_TEMPLATE_IDS,
  uiPatchOpSchema,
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
  const { getTool, listSessionUiTools, verifyCurrent } = host;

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
        template: z
          .enum(UI_TEMPLATE_IDS)
          .optional()
          .describe(
            'Optional Fixed Schema preset template ID ("option_comparison", "risk_checklist", or "git_diff_review"). When provided, pass structured payload in `data` instead of `spec`.',
          ),
        data: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Structured data payload for the selected Fixed Schema `template`.'),
        targetToolId: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .optional()
          .describe(
            'Optional toolCallId of an earlier succeeded render_ui card to patch incrementally (defaults to the latest succeeded card in this session when `patches` is provided).',
          ),
        patches: z
          .array(uiPatchOpSchema)
          .min(1)
          .max(40)
          .optional()
          .describe(
            'Optional RFC 6902 JSON Patch operations ([{ op, path, value?, from? }]) applied to an existing card spec instead of re-sending the entire tree.',
          ),
        spec: z
          .union([uiSpecInputSchema, z.string().min(2)])
          .optional()
          .describe(
            'Flat json-render Spec ({ root, elements: { [id]: { type, props, children? } }, state? }) constrained to the Atelier UI catalog (required when `template` and `patches` are omitted).',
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

        let resolvedTargetToolId: string | undefined;
        let patchCount: number | undefined;
        let checked: ReturnType<typeof validateUiSpec>;

        if (args.patches && args.patches.length > 0) {
          const currentTool = getTool(id);
          const candidates = (listSessionUiTools?.() ?? []).filter(
            (tool) =>
              tool.id !== currentTool.id &&
              tool.name === RENDER_UI_TOOL_NAME &&
              tool.status === 'succeeded',
          );
          const baseTool = args.targetToolId
            ? candidates.find((tool) => tool.id === args.targetToolId)
            : [...candidates].sort((a, b) => a.startedAt.localeCompare(b.startedAt)).at(-1);
          if (!baseTool) {
            throw new AppError(
              'INVALID_INPUT',
              args.targetToolId
                ? `未找到可增量更新的目标 UI 卡片（targetToolId=${args.targetToolId}）。`
                : '当前会话尚无可供增量更新的已成功 UI 卡片，请改用完整 spec 或 template。',
            );
          }
          const baseParsed = parseRenderUiToolOutput(baseTool.output);
          if (!baseParsed.ok) {
            throw new AppError(
              'INVALID_INPUT',
              `目标 UI 卡片（${baseTool.id}）的输出无法解析，无法应用增量 Patch。`,
            );
          }
          checked = applyUiSpecPatches(baseParsed.data.spec, args.patches);
          resolvedTargetToolId = baseTool.id;
          patchCount = args.patches.length;
        } else {
          let candidateSpec: unknown;
          if (args.template) {
            const compiled = compileUiTemplate(args.template, args.data ?? {}, args.title);
            if (!compiled.ok) {
              const detail = compiled.issues
                .slice(0, 6)
                .map((issue) => `${issue.path}: ${issue.message}`)
                .join('；');
              throw new AppError(
                'INVALID_INPUT',
                `预置模板 "${args.template}" 参数校验失败（${detail}）。请修正后重试。`,
              );
            }
            candidateSpec = compiled.spec;
          } else if (args.spec !== undefined) {
            candidateSpec = parseSpecArgument(args.spec);
          } else {
            throw new AppError(
              'INVALID_INPUT',
              'render_ui 必须提供 `template` + `data`、`patches` 或完整的 `spec` 对象。',
            );
          }
          checked = validateUiSpec(candidateSpec);
        }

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
          ...(args.template ? { template: args.template } : {}),
          ...(resolvedTargetToolId ? { targetToolId: resolvedTargetToolId } : {}),
          ...(patchCount ? { patchCount } : {}),
          elementCount: checked.elementCount,
          actions: checked.actions,
          spec: checked.spec,
        };
      },
      READ_ONLY_UI_ANNOTATIONS,
    ),
  );
}

/**
 * @file 生成不含工具输入、输出与审批凭据的时间线摘要。
 * @implementation 仅保留固定字段及经过工具类型与格式核实的展示元数据。
 * @updated 2027-01-01T20:18:00+08:00
 */
import { parseNativeTool } from '#shared/sessions/interop/native-tool.js';
import { z } from 'zod';
import type { ToolCall } from '#shared/run/types.js';
import type { TranscriptEntry } from '#shared/sessions/performance/projection.js';
import { isReadImageOutput } from '#shared/tools/tool-output-image.js';
import { RENDER_UI_SHORT_NAME, RENDER_UI_TOOL_NAME } from '#shared/ui-catalog/catalog.js';
import { transcriptTextPreview } from './content-projection.js';

type ToolEntry = Extract<TranscriptEntry, { kind: 'tool' }>;
type EntryFields = Pick<ToolEntry, 'id' | 'position' | 'revision' | 'transcriptOrder'>;

const scheduleTools = new Set([
  'mcp__atelier__create_scheduled_task',
  'mcp__atelier__update_scheduled_task',
]);
const bashReceipt = z.object({ stdout: z.string(), stderr: z.string() }).passthrough();
const commandReceipt = z.object({ output: z.string(), code: z.int().nullable() });

function toolPresentation(tool: ToolCall): ToolEntry['presentation'] {
  if (
    tool.name === 'Bash' ||
    tool.name === 'run_command' ||
    tool.name === 'mcp__atelier__run_command'
  )
    return 'bash';
  if (tool.name === RENDER_UI_TOOL_NAME || tool.name === RENDER_UI_SHORT_NAME) return 'render-ui';
  if (isReadImageOutput(tool)) return 'read-image';
  if (tool.status === 'succeeded' && scheduleTools.has(tool.name)) return 'scheduled-task';
  return 'standard';
}

function commandExitCode(tool: ToolCall): number | null | undefined {
  if (tool.outputTruncated || !tool.output || tool.output.length > 32_000) return;
  if (tool.name !== 'Bash' && tool.status === 'failed') {
    const reported = /^命令退出 (-?\d+|null)\r?\n/u.exec(tool.output)?.[1];
    if (reported === 'null') return null;
    if (reported !== undefined && Number.isSafeInteger(Number(reported))) return Number(reported);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(tool.output);
  } catch {
    return;
  }
  if (tool.name !== 'Bash') return commandReceipt.safeParse(parsed).data?.code;
  const receipt = bashReceipt.safeParse(parsed);
  if (!receipt.success) return;
  for (const field of ['exitCode', 'exit_code', 'code']) {
    const value = receipt.data[field];
    if (value === null || (typeof value === 'number' && Number.isSafeInteger(value))) return value;
  }
}

export function hasSavedTranscriptBashLog(tool: ToolCall): boolean {
  return (
    tool.name === 'Bash' &&
    (tool.bashLog?.status === 'complete' || tool.bashLog?.status === 'partial')
  );
}

export function projectTranscriptTool(tool: ToolCall, fields: EntryFields): ToolEntry {
  const presentation = toolPresentation(tool);
  const exitCode = presentation === 'bash' ? commandExitCode(tool) : undefined;
  return {
    ...fields,
    kind: 'tool',
    toolCallId: tool.id,
    runId: tool.runId,
    name: transcriptTextPreview(tool.name, 256),
    ...(parseNativeTool(tool.name, tool.inputSummary) && {
      label: JSON.stringify({ native: 'codex', summary: '' }),
    }),
    status: tool.status,
    startedAt: tool.startedAt,
    endedAt: tool.endedAt,
    subagentId: tool.subagentId,
    permissionId: tool.permissionId,
    hasDetails: Boolean(
      tool.inputSummary ||
      tool.command ||
      tool.output ||
      tool.permissionId ||
      hasSavedTranscriptBashLog(tool),
    ),
    presentation,
    ...(tool.name === 'Bash' && {
      bashPhase: tool.bashExecution?.phase,
      bashControllable: tool.bashExecution?.controllable,
      savedLog: tool.bashLog?.status,
    }),
    ...(exitCode !== undefined && { exitCode }),
  };
}

/**
 * @file 将新运行的权威顺序投影为对话行。
 * @implementation 保留原消息、思考和 UTF-16 文本区间，按历史页边界生成可稳定锚定的相邻只读组。
 * @updated 2027-01-01T13:39:00+08:00
 */
import type { Message, Permission, Run, ToolCall } from '@shared/types';
import { RENDER_UI_TOOL_NAME } from '@shared/ui-catalog';
import type { TranscriptNotice } from '@shared/sessions/ordered-transcript';

type VisibleNotice = Exclude<TranscriptNotice, { kind: 'api_retry' }>;

export type TranscriptRow =
  | {
      kind: 'text' | 'user';
      key: string;
      order: number;
      message: Message;
      text: string;
      at: string;
      footer: boolean;
    }
  | {
      kind: 'thinking';
      key: string;
      order: number;
      message: Message;
      text: string;
      at: string;
    }
  | { kind: 'tool'; key: string; order: number; tools: ToolCall[] }
  | { kind: 'ui'; key: string; order: number; tool: ToolCall }
  | { kind: 'notice'; key: string; order: number; notice: VisibleNotice };

export function isRenderUiTool(tool: Pick<ToolCall, 'name'>): boolean {
  return tool.name === RENDER_UI_TOOL_NAME;
}

const readTools = new Set(['Read', 'read_file', 'list_files']);
const searchTools = new Set(['Grep', 'Glob', 'ToolSearch', 'search_files']);

export function readActivityKind(tool: Pick<ToolCall, 'name'>): 'read' | 'search' | undefined {
  const name = tool.name.replace(/^mcp__atelier__/, '');
  if (readTools.has(name)) return 'read';
  if (searchTools.has(name)) return 'search';
}

export function orderedTranscriptRows(
  run: Run,
  messages: readonly Message[],
  tools: readonly ToolCall[],
  permissions: readonly Permission[] = [],
  maxReadBatchSize = Infinity,
): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  for (const message of messages) {
    if (message.runId !== run.id) continue;
    if (message.role === 'user' && message.transcriptOrder !== undefined) {
      rows.push({
        kind: 'user',
        key: `user:${message.id}`,
        order: message.transcriptOrder,
        message,
        text: message.text,
        at: message.createdAt,
        footer: true,
      });
    } else if (message.role === 'assistant') {
      const parts = message.transcriptParts ?? [];
      let lastTextIndex = -1;
      for (let i = parts.length - 1; i >= 0; i--) {
        if (parts[i]?.kind !== 'thinking') {
          lastTextIndex = i;
          break;
        }
      }
      parts.forEach((part, index) => {
        if (part.kind === 'thinking') {
          if (!part.thinking) return;
          rows.push({
            kind: 'thinking',
            key: part.id,
            order: part.order,
            message,
            text: part.thinking,
            at: part.at,
          });
          return;
        }
        rows.push({
          kind: 'text',
          key: part.id,
          order: part.order,
          message,
          text: message.text.slice(part.start, part.end),
          at: part.at,
          footer: index === lastTextIndex,
        });
      });
    }
  }
  for (const tool of tools) {
    if (tool.runId === run.id && !tool.subagentId && tool.transcriptOrder !== undefined) {
      if (isRenderUiTool(tool)) {
        rows.push({
          kind: 'ui',
          key: `ui:${tool.id}`,
          order: tool.transcriptOrder,
          tool,
        });
      } else {
        rows.push({
          kind: 'tool',
          key: `tool:${tool.id}`,
          order: tool.transcriptOrder,
          tools: [tool],
        });
      }
    }
  }
  for (const notice of run.transcript?.notices ?? []) {
    if (notice.kind === 'api_retry') continue;
    rows.push({
      kind: 'notice',
      key:
        'toolCallId' in notice
          ? notice.kind === 'tool_preparing' && notice.toolName === RENDER_UI_TOOL_NAME
            ? `ui:${notice.toolCallId}`
            : `tool:${notice.toolCallId}`
          : `notice:${notice.order}`,
      order: notice.order,
      notice,
    });
  }
  rows.sort((a, b) => a.order - b.order);
  const manualApprovals = new Set(
    permissions
      .filter(({ decisionSource }) => decisionSource !== 'automatic')
      .map(({ toolCallId }) => toolCallId),
  );
  const canGroup = (tool: ToolCall | undefined) =>
    tool &&
    Boolean(readActivityKind(tool)) &&
    (tool.status === 'succeeded' || tool.status === 'running') &&
    !manualApprovals.has(tool.id);
  const grouped: TranscriptRow[] = [];
  for (const row of rows) {
    const previous = grouped.at(-1);
    if (
      row.kind === 'tool' &&
      canGroup(row.tools[0]) &&
      previous?.kind === 'tool' &&
      previous.tools.length < maxReadBatchSize &&
      Math.floor(previous.order / maxReadBatchSize) === Math.floor(row.order / maxReadBatchSize) &&
      canGroup(previous.tools[0])
    )
      previous.tools.push(...row.tools);
    else grouped.push(row);
  }
  return Number.isFinite(maxReadBatchSize)
    ? grouped.map((row) => {
        if (row.kind !== 'tool' || !canGroup(row.tools[0])) return row;
        // The last tool in each order bucket survives when a page prepends the
        // first part of a batch. Key that group by this unaffected boundary.
        const last = row.tools.at(-1);
        return last ? { ...row, key: `read-group:${last.id}` } : row;
      })
    : grouped;
}

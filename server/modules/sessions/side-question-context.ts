/**
 * @file 从已提交的会话记录冻结侧聊上下文。
 * @implementation 仅保留通过路线与锚点校验的脱敏正文、有限工具回执；无法证明完整时明确标记。
 * @updated 2026-11-29T23:58:00+08:00
 */
import { AppError } from '../../../shared/errors.js';
import { resolveRunScope, runScopeKey } from '../../../shared/run-scope.js';
import type { WorkspaceRunScope } from '../runs/consumer-scope.js';
import type { SideChatSeed } from '../../../shared/side-chat.js';
import type { Message, Run, Session, ToolCall } from '../../../shared/types.js';
import { checkpointUserExcerpt } from '../../infra/tools/evidence.js';
import type { SessionSnapshotRepository } from './session-snapshot-repository.js';

type Rows = ReturnType<SessionSnapshotRepository['readRecovery']>;
const historyBytes = 20 * 1024;
const maxMessages = 40;
const maxReceipts = 8;
// Only a fixed name and success status are exported, never input, output, paths or tool IDs.
const safeReceipts = new Set([
  'Read',
  'Glob',
  'Grep',
  'mcp__atelier__read_file',
  'mcp__atelier__list_files',
  'mcp__atelier__search_files',
]);

export const emptySideChatSeed = (): SideChatSeed => ({
  version: 1,
  history: [],
  toolReceipts: [],
});

function completedText(message: Message, run: Run): boolean {
  return message.role === 'user' || (run.status === 'completed' && Boolean(run.endedAt));
}

type WindowPosition = 'within' | 'after' | 'ambiguous';

function messagePosition(message: Message, run: Run, anchor: Message): WindowPosition {
  if (message.id === anchor.id) return 'within';
  const anchorOrder = anchor.transcriptParts?.at(-1)?.order ?? anchor.transcriptOrder;
  if (message.runId === anchor.runId && anchorOrder !== undefined) {
    const first = message.transcriptParts?.[0]?.order ?? message.transcriptOrder;
    const last = message.transcriptParts?.at(-1)?.order;
    if (first !== undefined && first > anchorOrder) return 'after';
    if ((last ?? (message.role === 'user' ? first : undefined)) !== undefined) {
      return (last ?? first ?? Infinity) < anchorOrder ? 'within' : 'ambiguous';
    }
  }
  if (message.createdAt > anchor.createdAt) return 'after';
  // A legacy assistant row may have been appended after it was first inserted.
  const completeAt = message.role === 'assistant' ? run.endedAt : message.createdAt;
  return completeAt && completeAt < anchor.createdAt ? 'within' : 'ambiguous';
}

function toolPosition(tool: ToolCall, anchor: Message): WindowPosition {
  const anchorOrder = anchor.transcriptParts?.at(-1)?.order ?? anchor.transcriptOrder;
  if (
    tool.runId === anchor.runId &&
    tool.transcriptOrder !== undefined &&
    anchorOrder !== undefined &&
    tool.transcriptOrder > anchorOrder
  )
    return 'after';
  if (tool.startedAt > anchor.createdAt) return 'after';
  return tool.endedAt && tool.endedAt < anchor.createdAt ? 'within' : 'ambiguous';
}

export function freezeSideChatContext(
  session: Session,
  scope: WorkspaceRunScope,
  rows: Rows,
  allowRun: (run: Run) => boolean,
  requestedAnchorMessageId?: string,
  hasAttachments = false,
) {
  const scopeKey = runScopeKey(scope);
  const sessionRuns = rows.runs.filter(
    (run) => run.sessionId === session.id && runScopeKey(resolveRunScope(run)) === scopeKey,
  );
  const owned = new Map(sessionRuns.map((run) => [run.id, run]));
  const allowed = new Set(sessionRuns.filter(allowRun).map((run) => run.id));
  const anchor =
    requestedAnchorMessageId === undefined
      ? undefined
      : rows.messages.find(
          (message) => message.id === requestedAnchorMessageId && message.sessionId === session.id,
        );
  if (requestedAnchorMessageId !== undefined) {
    const run = anchor && owned.get(anchor.runId);
    if (!anchor || !run) throw new AppError('NOT_FOUND', '侧聊锚点不属于来源会话。', 404);
    if (!completedText(anchor, run))
      throw new AppError(
        'SIDE_CHAT_ANCHOR_INCOMPLETE',
        '等待助手回复完成后再从此处创建侧聊。',
        409,
      );
  }
  // Fork copies have no per-message Run provenance. Visibility is not egress authorization.
  let contextLimited = Boolean(session.inheritedMessages?.length || session.fork);
  let remaining = historyBytes;
  let anchorMessageId = anchor?.id ?? null;
  const seed = emptySideChatSeed();
  const relevantRuns = new Set<string>();
  for (let i = rows.messages.length - 1; i >= 0; i--) {
    const message = rows.messages[i];
    if (!message || message.sessionId !== session.id) continue;
    const run = owned.get(message.runId);
    const position = anchor && run ? messagePosition(message, run, anchor) : 'within';
    if (position === 'after') continue;
    if (!run || position === 'ambiguous' || !allowed.has(run.id) || !completedText(message, run)) {
      if (message.text) contextLimited = true;
      continue;
    }
    relevantRuns.add(run.id);
    anchorMessageId ??= message.id;
    const { role, text } = message;
    if (!text || (text.length <= 4_096 && !text.trim())) continue;
    // Drop extremely large rows whole; never cut possible secrets before redaction.
    if (text.length > 64 * 1024) {
      contextLimited = true;
      continue;
    }
    const safe = checkpointUserExcerpt(text, 4_096);
    if (safe !== text) contextLimited = true;
    if (!safe.trim()) continue;
    const item = { role, text: safe };
    const size = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (size > remaining || seed.history.length >= maxMessages) {
      contextLimited = true;
      break;
    }
    remaining -= size;
    seed.history.push(item);
  }
  for (let i = rows.tools.length - 1; i >= 0; i--) {
    const tool = rows.tools[i];
    if (!tool || tool.sessionId !== session.id) continue;
    const position = anchor ? toolPosition(tool, anchor) : 'within';
    if (position === 'after') continue;
    // Even selected receipts hide all of their arguments and payload.
    contextLimited = true;
    if (
      position === 'within' &&
      allowed.has(tool.runId) &&
      seed.toolReceipts.length < maxReceipts &&
      !tool.subagentId &&
      tool.endedAt &&
      tool.status === 'succeeded' &&
      safeReceipts.has(tool.name)
    ) {
      seed.toolReceipts.push({ tool: tool.name, status: 'succeeded' });
    }
  }
  if (
    sessionRuns.some(
      (run) =>
        (!anchor || relevantRuns.has(run.id)) &&
        (!allowed.has(run.id) || run.attachmentIds.length || run.contextPaths.length),
    )
  )
    contextLimited = true;
  if (hasAttachments) contextLimited = true;
  seed.history.reverse();
  seed.toolReceipts.reverse();
  return { seed, contextLimited, anchorMessageId };
}

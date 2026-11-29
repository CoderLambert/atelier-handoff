/**
 * @file 从已提交的会话记录冻结旁问上下文。
 * @implementation 仅投影可见文字与允许列出的完成回执元数据，对消息节选脱敏并限制发送给模型的字节数。
 * @updated 2026-11-29T00:00:00+08:00
 */
import type { InheritedMessage, Run, Session } from '../../../shared/types.js';
import { checkpointUserExcerpt } from '../../tool-evidence.js';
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

export function sideQuestionContext(
  session: Session,
  rows: Rows,
  question: string,
  allowRun?: (run: Run) => boolean,
) {
  const sessionRuns = rows.runs.filter(
    (run) => run.sessionId === session.id && run.projectId === session.projectId,
  );
  const runs = allowRun ? sessionRuns.filter(allowRun) : sessionRuns;
  const owned = new Map(runs.map((run) => [run.id, run]));
  let contextLimited =
    runs.length !== sessionRuns.length ||
    runs.some((run) => run.attachmentIds.length || run.contextPaths.length);
  let remaining = historyBytes;
  const history: Pick<InheritedMessage, 'role' | 'text'>[] = [];
  function append({ role, text }: InheritedMessage): boolean {
    if (!text || (text.length <= 4_096 && !text.trim())) return true;
    // Omit exceptionally large rows whole rather than cutting secrets before redaction.
    if (text.length > 64 * 1024) {
      contextLimited = true;
      return true;
    }
    const safe = checkpointUserExcerpt(text, 4_096);
    if (safe !== text) contextLimited = true;
    const item = { role, text: safe };
    const size = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (size > remaining || history.length >= maxMessages) {
      contextLimited = true;
      return false;
    }
    remaining -= size;
    history.push(item);
    return true;
  }

  // Assistant rows can already contain streamed text during an active run. Only successful
  // terminal runs prove their assistant text complete. Committed user messages are visible earlier.
  let hasRoom = true;
  for (let i = rows.messages.length - 1; i >= 0; i--) {
    const message = rows.messages[i];
    if (!message || message.sessionId !== session.id) continue;
    const run = owned.get(message.runId);
    if (!run) continue;
    if (message.role === 'assistant' && (run.status !== 'completed' || !run.endedAt)) {
      if (message.text) contextLimited = true;
      continue;
    }
    if (!append(message)) {
      hasRoom = false;
      break;
    }
  }
  // Forks own an independent, already-visible copy; never walk the source session or SDK history.
  if (hasRoom)
    for (let i = (session.inheritedMessages?.length ?? 0) - 1; i >= 0; i--) {
      const message = session.inheritedMessages?.[i];
      if (message?.role === 'assistant') contextLimited = true;
      else if (message && !append(message)) break;
    }

  const toolReceipts: { tool: string; status: 'succeeded' }[] = [];
  for (let i = rows.tools.length - 1; i >= 0; i--) {
    const tool = rows.tools[i];
    if (!tool || tool.sessionId !== session.id || !owned.has(tool.runId)) continue;
    if (
      toolReceipts.length < maxReceipts &&
      !tool.subagentId &&
      tool.endedAt &&
      tool.status === 'succeeded' &&
      safeReceipts.has(tool.name)
    )
      toolReceipts.push({ tool: tool.name, status: 'succeeded' });
    // Even for selected receipts the underlying arguments and payload are not available.
    contextLimited = true;
  }

  const safeQuestion = checkpointUserExcerpt(question, 4_000);
  if (safeQuestion !== question) contextLimited = true;
  return {
    runConfig: runs.at(-1)?.config,
    contextLimited,
    prompt: JSON.stringify({
      history: history.reverse(),
      toolReceipts: toolReceipts.reverse(),
      contextLimited,
      question: safeQuestion,
    }),
  };
}

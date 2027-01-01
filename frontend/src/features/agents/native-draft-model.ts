/**
 * @file 从表单、源码和主对话回执生成待复核的原生草稿。
 * @implementation 仅接收严格预览回执的相对文件名、范围与 Markdown，丢弃聊天摘要和权限信息。
 * @updated 2026-12-31T22:24:00+08:00
 */
import { draftPreviewSchema, draftRequestSchema } from '@shared/subagents/draft';
import type { DraftInput } from '@/api/subagents';
import type { Snapshot } from '@/api/types';

export const emptyFields = {
  name: '',
  description: '',
  instructions: '',
  tools: 'Read, Glob, Grep',
  model: '',
  maxTurns: '',
};
export type EditorState = {
  tab: 'fields' | 'markdown' | 'chat';
  fields: typeof emptyFields;
  file?: string;
  scope: DraftInput['scope'];
  markdown: string;
};
export function fileName(editor: EditorState) {
  return editor.file ?? (editor.fields.name ? `${editor.fields.name}.md` : '');
}
export function parseEditor(editor: EditorState) {
  const { scope, fields, markdown, tab } = editor;
  return draftRequestSchema.safeParse({
    scope,
    file: fileName(editor),
    draft:
      tab === 'fields'
        ? {
            kind: 'fields',
            name: fields.name,
            description: fields.description,
            instructions: fields.instructions,
            tools: fields.tools.split(/[,，]/u).map((name) => name.trim()),
            ...(fields.model.trim() ? { model: fields.model.trim() } : {}),
            ...(fields.maxTurns ? { maxTurns: Number(fields.maxTurns) } : {}),
          }
        : { kind: 'markdown', markdown },
  });
}

function parseReceipt(text: string) {
  if (text.length > 30000) return;
  try {
    const value: unknown = JSON.parse(text);
    const result = draftPreviewSchema.safeParse(value);
    if (!result.success || result.data.conflictsChecked) return;
    const { target, markdown } = result.data;
    const match = /^(~\/)?\.claude\/agents\/([^/]+)$/u.exec(target);
    if (!match || !markdown.trim()) return;
    const parsed = draftRequestSchema.safeParse({
      scope: match[1] ? 'user' : 'project',
      file: match[2],
      draft: { kind: 'markdown', markdown },
    });
    if (parsed.success) return { scope: parsed.data.scope, file: parsed.data.file, markdown };
  } catch {
    return;
  }
}
export function parseChatDraft(text: string) {
  if (text.length > 65536) return;
  if (/^\uFEFF?---\r?\n/u.test(text)) return { markdown: text };
  return parseReceipt(text);
}
export function savedDrafts(snapshot: Snapshot | undefined, projectId: string, sessionId: string) {
  if (
    !snapshot ||
    !sessionId ||
    snapshot.project?.id !== projectId ||
    snapshot.session.id !== sessionId ||
    snapshot.session.projectId !== projectId ||
    snapshot.agent ||
    snapshot.session.agentRevisionId ||
    snapshot.session.origin === 'schedule'
  )
    return [];
  const runs = new Set(
    snapshot.runs
      .filter(
        (run) =>
          run.projectId === projectId &&
          run.sessionId === sessionId &&
          !run.agent &&
          !run.sideChat &&
          !run.scheduleMeta &&
          !run.purpose,
      )
      .map((run) => run.id),
  );
  return snapshot.tools
    .flatMap((tool) => {
      if (
        tool.sessionId !== sessionId ||
        !runs.has(tool.runId) ||
        tool.subagentId !== undefined ||
        tool.name !== 'mcp__atelier__preview_subagent' ||
        tool.status !== 'succeeded' ||
        tool.outputTruncated
      )
        return [];
      const draft = parseReceipt(tool.output);
      return draft ? [{ id: tool.id, at: tool.startedAt, draft }] : [];
    })
    .reverse();
}

/**
 * @file 主对话子代理原生配置起草工具。
 * @implementation 复用受控票据和草稿校验，仅用本轮输入生成预览，不接触磁盘、审批或运行派发。
 * @updated 2026-12-31T21:51:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { draftFieldsSchema, draftScopeSchema } from '#shared/subagents/draft.js';
import { previewSubagentDraft } from '#server/modules/subagents/index.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';
import { shouldExposeWorkbenchUiTools } from './workbench-action-tools.js';

function eligible(host: RunMcpToolHost, run = host.run) {
  return (
    shouldExposeWorkbenchUiTools({ projectId: host.projectId, run }) &&
    run.id === host.run.id &&
    run.projectId === host.projectId &&
    run.purpose !== 'compact' &&
    !run.sideChat &&
    !run.agent &&
    host.allowed('read')
  );
}

const chatSchema = draftFieldsSchema.extend({ scope: draftScopeSchema.optional() });

/** Run before plugin callbacks and recording. Do not include malformed input in denial receipts. */
export function validateDraftInput(
  args: unknown,
  projectId: string,
  mode: RunMcpToolHost['run']['mode'],
) {
  const parsed = chatSchema.safeParse(args);
  if (!parsed.success) throw new AppError('INVALID_INPUT', '子代理草稿字段无效。');
  const { scope = 'project', ...fields } = parsed.data;
  const preview = previewSubagentDraft(
    { scope, file: `${fields.name}.md`, draft: { kind: 'fields', ...fields } },
    { projectId, mode },
  );
  if (JSON.stringify(preview).length > 30000)
    throw new AppError('INVALID_INPUT', '请缩短主对话草稿。');
  return preview;
}

export function registerSubagentPreview(
  host: RunMcpToolHost,
  { custom, mcpTools }: ToolRegistration,
) {
  const { projectId, run } = host;
  if (!projectId || !eligible(host)) return;
  mcpTools.push(
    custom(
      'preview_subagent',
      'Draft or revise a Claude Code subagent from the user’s description. Supply the complete proposed fields; omit tools for Read, Glob, Grep. Never include credentials. Show the Markdown for review. This does not check conflicts, save, grant permissions or start the agent.',
      chatSchema.shape,
      async (args, id) => {
        host.verifyCurrent();
        const current = host.getCurrentRun?.() ?? run;
        if (!eligible(host, current) || host.getTool(id).subagentId)
          throw new AppError('AGENT_CAPABILITY_DENIED', '仅主对话可预览子代理草稿。', 403);
        return validateDraftInput(args, projectId, current.mode);
      },
      { annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } },
    ),
  );
}

/**
 * @file 为受控运行将原生 Write/Edit/Bash 审批统一收口到 SDK canUseTool + PermissionService。
 * @implementation 在 PreToolUse 完成路径守卫与 ToolCall 落库后，于 canUseTool 生成 diff 预览、挂起等待桌面/Web/Telegram 审批并复核文件基线，同时对主会话只读放行 ToolSearch 并拒绝子代理越权调用。
 * @updated 2026-12-31T15:35:00+08:00
 */
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { relative } from 'node:path';
import { AppError, type Run, type ToolCall } from '#shared/types.js';
import type { PermissionService } from '#server/infra/agent/permissions.js';
import { readProjectText, resolveProjectPath, MAX_TEXT } from '#server/infra/attachments/files.js';

export interface ControlledCanUseToolDeps {
  run: Run;
  workingDirectory: string;
  runSignal: AbortSignal;
  permissions: PermissionService;
  appToolId: (id: string, agentId?: string) => string;
  branchSignal: (agentId: string) => AbortSignal | undefined;
  finishTool: (
    id: string,
    ok: boolean | 'stopped' | 'unknown',
    output: string,
  ) => ToolCall | undefined;
  cleanError: (error: unknown, maxChars?: number) => string;
  allowed: (capability: 'write' | 'command') => boolean;
  isEditMode: () => boolean;
  verifyDispatch: () => Promise<void>;
}

export async function validateControlledWriteInput(
  workingDirectory: string,
  toolName: 'Write' | 'Edit',
  args: Record<string, unknown>,
): Promise<string> {
  if (typeof args.file_path !== 'string' || !args.file_path.trim())
    throw new AppError('INVALID_INPUT', '缺少有效的文件路径。');
  if (toolName === 'Write') {
    if (typeof args.content !== 'string')
      throw new AppError('INVALID_INPUT', 'Write 缺少字符串 content 参数。');
    if (Buffer.byteLength(args.content, 'utf8') > MAX_TEXT)
      throw new AppError('FILE_TOO_LARGE', '写入内容超过单文件文本大小限制。', 413);
    return await resolveProjectPath(workingDirectory, args.file_path, { create: true });
  }
  if (typeof args.old_string !== 'string' || !args.old_string.length)
    throw new AppError('INVALID_INPUT', 'Edit 缺少有效的 old_string 参数。');
  if (typeof args.new_string !== 'string')
    throw new AppError('INVALID_INPUT', 'Edit 缺少字符串 new_string 参数。');
  return await resolveProjectPath(workingDirectory, args.file_path);
}

function computeEditPreview(before: string, input: Record<string, unknown>): string {
  const oldString = typeof input.old_string === 'string' ? input.old_string : '';
  const newString = typeof input.new_string === 'string' ? input.new_string : '';
  const replaceAll = input.replace_all === true;
  if (!oldString) throw new AppError('INVALID_INPUT', 'Edit 缺少有效的 old_string 参数。');
  const parts = before.split(oldString);
  if (parts.length < 2)
    throw new AppError('AMBIGUOUS_EDIT', '未在文件中找到匹配的 old_string，无法生成差异预览。');
  if (!replaceAll && parts.length !== 2)
    throw new AppError(
      'AMBIGUOUS_EDIT',
      '待替换文本在文件中出现多次，请提供更精确上下文或设置 replace_all。',
    );
  const after = replaceAll
    ? before.replaceAll(oldString, () => newString)
    : before.replace(oldString, () => newString);
  if (Buffer.byteLength(after, 'utf8') > MAX_TEXT)
    throw new AppError('FILE_TOO_LARGE', '修改后的文件内容超过单文件文本大小限制。', 413);
  return after;
}

function toProjectRelative(workingDirectory: string, target: string): string {
  return relative(workingDirectory, target).replaceAll('\\', '/');
}

export function createControlledCanUseTool(deps: ControlledCanUseToolDeps): CanUseTool {
  const {
    run,
    workingDirectory,
    runSignal,
    permissions,
    appToolId,
    branchSignal,
    finishTool,
    cleanError,
    allowed,
    isEditMode,
    verifyDispatch,
  } = deps;

  return async (toolName, input, options) => {
    const toolCallId = appToolId(options.toolUseID, options.agentID);
    const subSignal = options.agentID ? branchSignal(options.agentID) : undefined;
    const signals = [options.signal, runSignal, ...(subSignal ? [subSignal] : [])];
    const combinedSignal = AbortSignal.any(signals);

    try {
      await verifyDispatch();
      if (toolName === 'Write' || toolName === 'Edit') {
        if (!isEditMode() || !allowed('write'))
          throw new AppError('AGENT_CAPABILITY_DENIED', '本轮未开放文件写入权限。', 403);
        const target = await validateControlledWriteInput(workingDirectory, toolName, input);
        const relPath = toProjectRelative(workingDirectory, target);
        let before: string | null = null;
        if (toolName === 'Write') {
          try {
            before = await readProjectText(workingDirectory, relPath);
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== 'FILE_UNAVAILABLE') throw error;
          }
          const after = String(input.content);
          await permissions.request(
            run,
            workingDirectory,
            {
              toolCallId,
              kind: 'write',
              path: relPath,
              before,
              after,
              reason: before === null ? `创建文件 ${relPath}` : `覆盖写入文件 ${relPath}`,
            },
            combinedSignal,
          );
          await verifyDispatch();
          return { behavior: 'allow', updatedInput: { ...input, file_path: target } };
        }
        before = await readProjectText(workingDirectory, relPath);
        const after = computeEditPreview(before, input);
        await permissions.request(
          run,
          workingDirectory,
          {
            toolCallId,
            kind: 'edit',
            path: relPath,
            before,
            after,
            reason: `编辑文件 ${relPath}`,
          },
          combinedSignal,
        );
        await verifyDispatch();
        return { behavior: 'allow', updatedInput: { ...input, file_path: target } };
      }

      if (toolName === 'Bash') {
        if (!isEditMode() || !allowed('command'))
          throw new AppError('AGENT_CAPABILITY_DENIED', '本轮未开放命令执行权限。', 403);
        const command = typeof input.command === 'string' ? input.command.trim() : '';
        if (!command) throw new AppError('INVALID_INPUT', 'Bash 缺少有效的 command 参数。');
        const description =
          typeof input.description === 'string' && input.description.trim()
            ? input.description.trim()
            : '在当前工作区执行本机 Shell 命令';
        await permissions.request(
          run,
          workingDirectory,
          {
            toolCallId,
            kind: 'command',
            command,
            reason: description,
          },
          combinedSignal,
        );
        await verifyDispatch();
        return { behavior: 'allow', updatedInput: input };
      }

      if (toolName === 'ToolSearch') {
        if (options.agentID)
          throw new AppError('AGENT_CAPABILITY_DENIED', '子任务未获此工具权限。', 403);
        return { behavior: 'allow', updatedInput: input };
      }

      return { behavior: 'deny', message: '请使用工作台提供的受控工具。' };
    } catch (error) {
      const message = cleanError(error);
      finishTool(toolCallId, combinedSignal.aborted ? 'stopped' : false, message);
      return { behavior: 'deny', message };
    }
  };
}

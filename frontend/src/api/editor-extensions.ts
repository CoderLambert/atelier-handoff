/**
 * @file 提供前端宿主编辑器扩展管理的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，供 EditorExtensionsClientStore 与 sdk.workbench.editorExtensions 桥接复用。
 * @updated 2026-12-22T12:02:00-08:00
 */
import {
  editorExtensionRuntimeItemSchema,
  editorExtensionsSnapshotSchema,
  type EditorExtensionActionRequest,
  type EditorExtensionRuntimeItem,
  type EditorExtensionsSnapshot,
  type SetEditorExtensionEnabledRequest,
  type UpdateEditorExtensionSettingsRequest,
} from '@shared/editor-extensions';
import { z } from 'zod';
import { api } from './client';

export function listEditorExtensions(
  projectId?: string | null,
  signal?: AbortSignal,
): Promise<EditorExtensionsSnapshot> {
  const suffix = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return api(`/api/editor-extensions${suffix}`, {
    signal,
    schema: editorExtensionsSnapshotSchema,
  });
}

export function setEditorExtensionEnabled(
  request: SetEditorExtensionEnabledRequest,
  signal?: AbortSignal,
): Promise<EditorExtensionRuntimeItem> {
  return api('/api/editor-extensions/toggle', {
    method: 'POST',
    body: request,
    signal,
    schema: editorExtensionRuntimeItemSchema,
  });
}

export function updateEditorExtensionSettings(
  request: UpdateEditorExtensionSettingsRequest,
  signal?: AbortSignal,
): Promise<EditorExtensionRuntimeItem> {
  return api('/api/editor-extensions/settings', {
    method: 'POST',
    body: request,
    signal,
    schema: editorExtensionRuntimeItemSchema,
  });
}

export function restartEditorExtension(
  request: EditorExtensionActionRequest,
  signal?: AbortSignal,
): Promise<EditorExtensionRuntimeItem> {
  return api('/api/editor-extensions/restart', {
    method: 'POST',
    body: request,
    signal,
    schema: editorExtensionRuntimeItemSchema,
  });
}

export function installEditorExtension(
  request: EditorExtensionActionRequest,
  signal?: AbortSignal,
): Promise<EditorExtensionRuntimeItem> {
  return api('/api/editor-extensions/install', {
    method: 'POST',
    body: request,
    signal,
    schema: editorExtensionRuntimeItemSchema,
  });
}

export function uninstallEditorExtension(
  request: EditorExtensionActionRequest,
  signal?: AbortSignal,
): Promise<EditorExtensionRuntimeItem> {
  return api('/api/editor-extensions/uninstall', {
    method: 'POST',
    body: request,
    signal,
    schema: editorExtensionRuntimeItemSchema,
  });
}

const gitLineBlameSchema = z.object({
  oid: z.string(),
  shortOid: z.string(),
  author: z.string(),
  authorTimeMs: z.number(),
  summary: z.string(),
  uncommitted: z.boolean(),
});

const gitLineBlameResponseSchema = z.object({
  blame: gitLineBlameSchema.nullable(),
  isRepository: z.boolean().optional(),
});

export type GitLineBlame = z.infer<typeof gitLineBlameSchema>;
export type GitLineBlameResponse = z.infer<typeof gitLineBlameResponseSchema>;

export async function getGitLineBlameResponse(
  projectId: string,
  path: string,
  line: number,
  signal?: AbortSignal,
): Promise<GitLineBlameResponse> {
  const qs = `path=${encodeURIComponent(path)}&line=${encodeURIComponent(String(line))}`;
  return api(`/api/projects/${encodeURIComponent(projectId)}/git/blame?${qs}`, {
    signal,
    schema: gitLineBlameResponseSchema,
  });
}

export async function getGitLineBlame(
  projectId: string,
  path: string,
  line: number,
  signal?: AbortSignal,
): Promise<GitLineBlame | null> {
  const res = await getGitLineBlameResponse(projectId, path, line, signal);
  return res.blame;
}

/**
 * @file 提供前端宿主编辑器扩展管理的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，供 EditorExtensionsClientStore 与 sdk.workbench.editorExtensions 桥接复用。
 * @updated 2026-12-22T21:15:00-08:00
 */
import {
  customLspServerSchema,
  customLspTestResultSchema,
  editorExtensionRuntimeItemSchema,
  editorExtensionsSnapshotSchema,
  type CustomLspPreset,
  type CustomLspServerConfig,
  type CustomLspTestResult,
  type EditorExtensionActionRequest,
  type EditorExtensionRuntimeItem,
  type EditorExtensionsSnapshot,
  type SetEditorExtensionEnabledRequest,
  type SetFileAssociationRequest,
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

const customLspListResponseSchema = z.object({
  servers: z.array(customLspServerSchema),
  presets: z.array(z.unknown()),
});

const customLspUpsertResponseSchema = z.object({
  server: customLspServerSchema,
});

const customLspDeleteResponseSchema = z.object({
  removed: z.boolean(),
  id: z.string(),
});

export async function listCustomLspServers(signal?: AbortSignal): Promise<{
  readonly servers: readonly CustomLspServerConfig[];
  readonly presets: readonly CustomLspPreset[];
}> {
  const res = await api('/api/editor-extensions/custom-lsp', {
    signal,
    schema: customLspListResponseSchema,
  });
  return {
    servers: res.servers,
    presets: res.presets as readonly CustomLspPreset[],
  };
}

export async function upsertCustomLspServer(
  server: CustomLspServerConfig,
  signal?: AbortSignal,
): Promise<CustomLspServerConfig> {
  const res = await api('/api/editor-extensions/custom-lsp', {
    method: 'POST',
    body: server,
    signal,
    schema: customLspUpsertResponseSchema,
  });
  return res.server;
}

export function deleteCustomLspServer(
  id: string,
  signal?: AbortSignal,
): Promise<{ readonly removed: boolean; readonly id: string }> {
  return api(`/api/editor-extensions/custom-lsp/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    signal,
    schema: customLspDeleteResponseSchema,
  });
}

export function testCustomLspServer(
  request: { readonly server: CustomLspServerConfig; readonly projectId?: string | null },
  signal?: AbortSignal,
): Promise<CustomLspTestResult> {
  return api('/api/editor-extensions/custom-lsp/test', {
    method: 'POST',
    body: request,
    signal,
    schema: customLspTestResultSchema,
  });
}

const fileAssociationsResponseSchema = z.object({
  fileAssociations: z.record(z.string(), z.string()),
});

export async function setEditorFileAssociation(
  request: SetFileAssociationRequest,
  signal?: AbortSignal,
): Promise<Readonly<Record<string, string>>> {
  const res = await api('/api/editor-extensions/file-associations', {
    method: 'POST',
    body: request,
    signal,
    schema: fileAssociationsResponseSchema,
  });
  return res.fileAssociations;
}

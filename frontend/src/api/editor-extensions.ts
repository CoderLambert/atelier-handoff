/**
 * @file 提供前端宿主编辑器扩展管理的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，供 EditorExtensionsClientStore 与 sdk.workbench.editorExtensions 桥接复用。
 * @updated 2026-12-21T03:30:00-08:00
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

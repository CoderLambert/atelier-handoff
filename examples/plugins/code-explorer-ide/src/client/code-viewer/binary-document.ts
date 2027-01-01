/**
 * @file Loads binary editor snapshots and saves flushed per-file drafts.
 * @implementation Reads exact filesystem timestamps with the bytes, bounds encoding, and atomically checkpoints acknowledged revisions.
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginTranslator } from './EditorToolbar';
import type { EditorTabsActions } from '../types';
import { isDependencyReadOnlyPath } from './types';

const MAX_BYTES = 16 * 1024 * 1024;
export const canWriteBinaryPath = (path: string) =>
  !isDependencyReadOnlyPath(path) && /\.(?:png|jpe?g|xlsx|xlsm|ods)$/iu.test(path);

export function isBinaryDraft(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= Math.ceil(MAX_BYTES / 3) * 4 &&
    value.length % 4 === 0 &&
    !/[^A-Za-z0-9+/=]/u.test(value)
  );
}

export async function readBinaryDocument(url: string, signal: AbortSignal, t: PluginTranslator) {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const size = Number(response.headers.get('Content-Length'));
  const mtime = response.headers.get('X-Atelier-Mtime-Ms');
  const version = response.headers.get('X-Atelier-File-Version');
  if (size > MAX_BYTES) throw new Error(t('editor.binarySizeLimit'));
  if (
    !response.headers.has('Content-Length') ||
    !Number.isSafeInteger(size) ||
    size < 0 ||
    !version ||
    !mtime ||
    !Number.isFinite(Number(mtime))
  )
    throw new Error(t('editor.binaryLoadFailed'));
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== size) throw new Error(t('editor.binaryLoadFailed'));
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768)
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  return {
    base64: btoa(chunks.join('')),
    mtimeMs: Number(mtime),
    version,
    size,
    readOnly: response.headers.get('X-Atelier-Read-Only') === '1',
  };
}

export async function saveBinaryDraft(
  sdk: AtelierHostSDK,
  tabs: EditorTabsActions,
  projectId: string | null,
  path: string,
  t: PluginTranslator,
) {
  const denied = {
    ok: false,
    reason: 'invalid-target',
    message: t('editor.binarySaveUnavailable'),
  } as const;
  const registered = (viewerId: string, pluginId: string) =>
    sdk.ui
      .getFileViewers?.(path)
      .some(
        (viewer) =>
          viewer.id === viewerId && viewer.pluginId === pluginId && viewer.binary === 'editable',
      );
  const current = tabs.getBuffer(path)?.binary;
  if (
    !projectId ||
    sdk.context.getActiveProjectId() !== projectId ||
    !current ||
    !registered(current.viewerId, current.pluginId) ||
    current.readOnly ||
    !canWriteBinaryPath(path) ||
    !current.flush ||
    !(await current.flush())
  )
    return denied;
  const buf = tabs.getBuffer(path);
  const binary = buf?.binary;
  if (
    !binary ||
    binary.readOnly ||
    binary.pending ||
    binary.flush !== current.flush ||
    !registered(binary.viewerId, binary.pluginId) ||
    sdk.context.getActiveProjectId() !== projectId ||
    buf?.mtimeMs === undefined ||
    !isBinaryDraft(binary.draft)
  )
    return denied;
  const result = await sdk.workbench.files.saveContent({
    projectId,
    path,
    content: binary.draft,
    encoding: 'base64',
    expectedMtimeMs: buf.mtimeMs,
    expectedVersion: binary.version,
  });
  if (result.ok)
    tabs.updateBuffer(path, (latest) => {
      const next = latest.binary;
      if (!next || next.flush !== binary.flush) return latest;
      const isDirty = next.pending || next.draft !== binary.draft;
      return {
        ...latest,
        binary: { ...next, saved: binary.draft, version: result.data.version ?? binary.version },
        isDirty,
        fileSize: result.data.bytesWritten,
        mtimeMs: result.data.mtimeMs,
        externalChange: undefined,
      };
    });
  return result;
}

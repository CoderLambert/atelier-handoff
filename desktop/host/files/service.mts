/**
 * @file 提供工作台原生文件对话框、交付物原子另存、本机定位与诊断导出服务。
 * @implementation 下沉文件对话框、运行时流式限额下载、临时文件原子重命名与诊断快照原子写入逻辑，与 IPC 传输绑定解耦。
 * @updated 2026-12-27T05:23:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { access, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { release } from 'node:os';
import { app, dialog, shell, type BrowserWindow } from 'electron';
import {
  desktopGitFileLocationSchema,
  type DesktopGitFile,
  type DesktopGitWorktree,
} from '#shared/desktop/files.js';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import { desktopT } from '../i18n.mjs';
import { cancelQuietly, catchMissingFile } from '#shared/utils/async.js';

export type NativeFileRuntimeConnection = { origin: string; pairing: string };
export interface NativeFileActionsOptions {
  readonly onDirectoryPicked?: (dirPath: string) => Promise<void> | void;
}

const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Buffer> {
  const rawLength = response.headers.get('content-length');
  if (rawLength !== null) {
    const declaredLength = Number(rawLength);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await cancelQuietly(response.body);
      throw new Error(desktopT('host.files.tooLarge'));
    }
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error(desktopT('host.files.tooLarge'));
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await cancelQuietly(reader);
        throw new Error(desktopT('host.files.tooLarge'));
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function writeAtomically(
  targetPath: string,
  tempPrefix: string,
  data: Buffer | string,
  assertCurrentConnection: () => void,
): Promise<void> {
  const staged = join(dirname(targetPath), `${tempPrefix}-${randomUUID()}`);
  try {
    await writeFile(staged, data, { flag: 'wx', mode: 0o600 });
    assertCurrentConnection();
    await rename(staged, targetPath);
  } catch (error) {
    await rm(staged, { force: true }).catch(() => {});
    if (error instanceof Error && 'code' in error)
      throw new Error(desktopT('host.files.saveFailed'), { cause: error });
    throw error;
  }
}

export function createNativeFileActionsService(options?: NativeFileActionsOptions) {
  const copies = new Map<string, string>();

  async function pickDirectory(
    owner: BrowserWindow,
    assertCurrentConnection: () => void,
  ): Promise<string | null> {
    const result = await dialog.showOpenDialog(owner, {
      title: desktopT('host.files.chooseDirectory'),
      buttonLabel: desktopT('host.files.chooseButton'),
      properties: ['openDirectory'],
    });
    assertCurrentConnection();
    const picked = result.canceled ? null : (result.filePaths[0] ?? null);
    if (picked) {
      await options?.onDirectoryPicked?.(picked);
      assertCurrentConnection();
    }
    return picked;
  }

  async function saveArtifact(
    owner: BrowserWindow,
    runtime: NativeFileRuntimeConnection,
    input: { id: string; name: string },
    assertCurrentConnection: () => void,
  ): Promise<boolean> {
    const result = await dialog.showSaveDialog(owner, {
      title: desktopT('host.files.saveArtifact'),
      buttonLabel: desktopT('host.files.saveButton'),
      defaultPath: input.name,
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    if (result.canceled || !result.filePath) return false;
    assertCurrentConnection();
    const response = await fetch(
      new URL(`/api/artifacts/${encodeURIComponent(input.id)}/download`, runtime.origin),
      {
        headers: { [desktopPairingHeader]: runtime.pairing },
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      },
    );
    if (!response.ok)
      throw new Error(desktopT('host.files.readFailed'), { cause: `HTTP ${response.status}` });
    const bytes = await readBoundedBytes(response, MAX_ARTIFACT_BYTES);
    const targetPath = result.filePath;
    await writeAtomically(targetPath, '.atelier-save', bytes, assertCurrentConnection);
    copies.set(input.id, targetPath);
    return true;
  }

  async function revealArtifact(id: string, assertCurrentConnection: () => void): Promise<boolean> {
    const savedPath = copies.get(id);
    if (!savedPath) return false;
    try {
      await access(savedPath);
    } catch {
      copies.delete(id);
      return false;
    }
    assertCurrentConnection();
    shell.showItemInFolder(savedPath);
    return true;
  }

  async function revealGitFile(
    runtime: NativeFileRuntimeConnection,
    input: DesktopGitFile,
    assertCurrentConnection: () => void,
  ): Promise<boolean> {
    const url = new URL(
      `/api/projects/${encodeURIComponent(input.projectId)}/git/worktrees/${encodeURIComponent(input.worktreeId)}/file-location`,
      runtime.origin,
    );
    url.searchParams.set('path', input.path);
    const response = await fetch(url, {
      headers: { [desktopPairingHeader]: runtime.pairing },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (!response.ok) return false;
    assertCurrentConnection();
    const value: unknown = await response.json();
    const { location } = desktopGitFileLocationSchema.parse(value);
    if (!isAbsolute(location)) return false;
    assertCurrentConnection();
    shell.showItemInFolder(location);
    return true;
  }

  async function openGitWorktree(
    runtime: NativeFileRuntimeConnection,
    input: DesktopGitWorktree,
    assertCurrentConnection: () => void,
  ): Promise<boolean> {
    const url = new URL(
      `/api/projects/${encodeURIComponent(input.projectId)}/git/worktrees/${encodeURIComponent(input.worktreeId)}/location`,
      runtime.origin,
    );
    const response = await fetch(url, {
      headers: { [desktopPairingHeader]: runtime.pairing },
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (!response.ok) return false;
    assertCurrentConnection();
    const value: unknown = await response.json();
    const { location } = desktopGitFileLocationSchema.parse(value);
    if (!isAbsolute(location)) return false;
    const info = await stat(location).catch(catchMissingFile(undefined));
    if (!info?.isDirectory()) return false;
    assertCurrentConnection();
    const openError = await shell.openPath(location);
    if (openError) throw new Error(openError);
    return true;
  }

  async function exportDiagnostics(
    owner: BrowserWindow,
    assertCurrentConnection: () => void,
  ): Promise<boolean> {
    const result = await dialog.showSaveDialog(owner, {
      title: desktopT('host.files.exportDiagnostics'),
      buttonLabel: desktopT('host.files.exportButton'),
      defaultPath: 'atelier-diagnostics.json',
      properties: ['showOverwriteConfirmation', 'createDirectory'],
    });
    if (result.canceled || !result.filePath) return false;
    assertCurrentConnection();
    const info = {
      formatVersion: 1,
      applicationVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      chromiumVersion: process.versions.chrome,
      system: { platform: process.platform, architecture: process.arch, version: release() },
      packaged: app.isPackaged,
      runtime: 'connected',
      timestamp: new Date().toISOString(),
    };
    await writeAtomically(
      result.filePath,
      '.atelier-diag',
      JSON.stringify(info, null, 2) + '\n',
      assertCurrentConnection,
    );
    return true;
  }

  return {
    pickDirectory,
    saveArtifact,
    revealArtifact,
    revealGitFile,
    openGitWorktree,
    exportDiagnostics,
    reset: () => copies.clear(),
  };
}

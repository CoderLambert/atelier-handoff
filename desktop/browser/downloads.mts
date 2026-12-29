/**
 * @file 管理项目浏览器下载、文件命名、预览读取和系统打开。
 * @implementation 跟踪下载进度并分配保存路径，限定 EEXIST 重试次数、防止 disposeByScope 异步落盘竞态、阻断高危可执行与 Windows 脚本扩展名直接打开，再处理读取、打开和定位请求。
 * @updated 2026-12-25T23:57:00-06:00
 */
import type { DownloadItem, Session, WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { constants, lstatSync, mkdirSync, mkdtempSync } from 'node:fs';
import { copyFile, link, lstat, open, rm } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  browserDownloadPreviewMaxBytes,
  browserDownloadPreviewMime,
  type DesktopBrowserDownload,
} from '#shared/desktop/browser.js';
import { isErrnoException } from '#shared/errors.js';
import { catchMissingFile } from '#shared/utils/async.js';

const requireFromModule = createRequire(import.meta.url);

function getElectronDownloadsDirectory(): string {
  const electronModule: unknown = requireFromModule('electron');
  if (
    typeof electronModule === 'object' &&
    electronModule !== null &&
    'app' in electronModule &&
    typeof electronModule.app === 'object' &&
    electronModule.app !== null &&
    'getPath' in electronModule.app &&
    typeof electronModule.app.getPath === 'function'
  ) {
    return String(electronModule.app.getPath('downloads'));
  }
  throw new Error('无法解析系统下载目录。');
}

export const MAX_DOWNLOAD_SAVE_RETRIES = 100;

const DANGEROUS_DOWNLOAD_EXTENSIONS = new Set([
  '.exe',
  '.com',
  '.bat',
  '.cmd',
  '.desktop',
  '.appimage',
  '.msi',
  '.lnk',
  '.scr',
  '.jar',
  '.ps1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.wsf',
  '.wsh',
  '.hta',
  '.reg',
  '.msc',
  '.pif',
  '.chm',
]);

export function isDangerousDownloadPath(filePath: string): boolean {
  const normalized = filePath.trim().replace(/[. ]+$/u, '');
  const extension = extname(normalized).toLowerCase();
  return DANGEROUS_DOWNLOAD_EXTENSIONS.has(extension);
}

interface Transfer {
  projectId: string;
  entry: DesktopBrowserDownload;
  item?: DownloadItem;
  lastUpdate: number;
  disposed?: boolean;
}

export interface BrowserDownloadsOptions {
  getDownloadsDirectory?: () => string;
  linkFile?: (existingPath: string, newPath: string) => Promise<void>;
  copyFileExclusive?: (src: string, dest: string) => Promise<void>;
  maxSaveRetries?: number;
}

function safeFilename(input: string) {
  // Remove path separators and characters reserved by the desktop platforms.
  const filename = Array.from(input, (character) =>
    character.charCodeAt(0) < 32 || /[<>:"/\\|?*]/u.test(character) ? '_' : character,
  )
    .join('')
    .trim()
    .replace(/^\.+|[. ]+$/gu, '');
  if (!filename) return 'download';
  const extension = extname(filename);
  const base = filename.slice(0, filename.length - extension.length).slice(0, 56);
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu.test(base);
  return `${reserved ? '_' : ''}${base}${extension.slice(0, 18)}`;
}

interface DownloadSource {
  projectId: string;
  findLinkTitle(url: string): Promise<string | undefined>;
}

function usesOpaqueName(filename: string, linkUrl: string): boolean {
  if (!URL.canParse(linkUrl) || !/^\.[a-z0-9]{1,10}$/iu.test(extname(filename))) return false;
  const pathname = new URL(linkUrl).pathname;
  const encodedName = pathname.slice(pathname.lastIndexOf('/') + 1);
  const base = filename.slice(0, filename.length - extname(filename).length);
  return /^[a-f0-9]{24,64}$/iu.test(base) && filename === encodedName;
}

export function createBrowserDownloads(
  publishState: (projectId: string) => void,
  sourceForDownload: (contents: WebContents, url: string) => DownloadSource | undefined,
  options?: BrowserDownloadsOptions,
) {
  const observed = new WeakSet<Session>();
  const transfers = new Map<string, Transfer>();
  const reservedPaths = new Set<string>();
  const directory = () => options?.getDownloadsDirectory?.() ?? getElectronDownloadsDirectory();
  const linkFile = options?.linkFile ?? link;
  const copyFileExclusive =
    options?.copyFileExclusive ??
    ((src: string, dest: string) => copyFile(src, dest, constants.COPYFILE_EXCL));
  const rawMaxRetries = options?.maxSaveRetries;
  const maxSaveRetries =
    rawMaxRetries !== undefined && Number.isFinite(rawMaxRetries)
      ? Math.max(1, Math.trunc(rawMaxRetries))
      : MAX_DOWNLOAD_SAVE_RETRIES;

  function availablePath(name: string): string {
    const suffix = extname(name);
    const base = name.slice(0, name.length - suffix.length);
    let path = join(directory(), name);
    for (
      let index = 1;
      reservedPaths.has(path) || lstatSync(path, { throwIfNoEntry: false });
      index++
    )
      path = join(directory(), `${base} (${index})${suffix}`);
    return path;
  }

  function isTransferActive(transfer: Transfer): boolean {
    return !transfer.disposed && transfers.get(transfer.entry.id) === transfer;
  }

  function notify(transfer: Transfer) {
    if (isTransferActive(transfer)) publishState(transfer.projectId);
  }

  async function saveCompleted(transfer: Transfer, staging: string) {
    for (let attempt = 0; attempt < maxSaveRetries; attempt++) {
      if (!isTransferActive(transfer)) return;
      try {
        await linkFile(staging, transfer.entry.path).catch(async (error: unknown) => {
          const code = isErrnoException(error) ? error.code : undefined;
          if (!['EPERM', 'ENOTSUP', 'EXDEV'].includes(code ?? '')) throw error;
          await copyFileExclusive(staging, transfer.entry.path);
        });
        return;
      } catch (error) {
        if ((isErrnoException(error) ? error.code : undefined) !== 'EEXIST') throw error;
        if (attempt + 1 >= maxSaveRetries) {
          throw new Error('下载文件重命名重试次数已达上限。');
        }
        reservedPaths.delete(transfer.entry.path);
        transfer.entry.path = availablePath(transfer.entry.filename);
        reservedPaths.add(transfer.entry.path);
      }
    }
  }

  function observe(session: Session) {
    if (observed.has(session)) return;
    observed.add(session);
    session.on('will-download', (event, item, contents) => {
      const source = sourceForDownload(contents, item.getURL());
      if (!source) {
        event.preventDefault();
        return;
      }
      const { projectId } = source;
      const id = randomUUID();
      const suggestedFilename = item.getFilename();
      const filename = safeFilename(suggestedFilename);
      const originalUrl = item.getURLChain()[0] ?? item.getURL();
      const transfer: Transfer = {
        projectId,
        entry: {
          id,
          filename,
          path: join(directory(), filename),
          receivedBytes: 0,
          totalBytes: item.getTotalBytes(),
          status: 'progressing',
        },
        item,
        lastUpdate: 0,
      };
      transfers.set(id, transfer);
      const older = [...transfers.values()].filter(
        (entry) => entry.projectId === projectId && entry.entry.status !== 'progressing',
      );
      for (const entry of older.slice(0, Math.max(0, older.length - 19)))
        transfers.delete(entry.entry.id);
      let temporary: string | undefined;
      let reserved = false;
      const refreshBytes = () => {
        transfer.entry.receivedBytes = item.getReceivedBytes();
        transfer.entry.totalBytes = item.getTotalBytes();
      };
      try {
        mkdirSync(directory(), { recursive: true });
        transfer.entry.path = availablePath(filename);
        temporary = mkdtempSync(join(directory(), '.atelier-download-'));
        const staging = join(temporary, 'download');
        reservedPaths.add(transfer.entry.path);
        reserved = true;
        item.setSavePath(staging);
        const nameReady = usesOpaqueName(suggestedFilename, originalUrl)
          ? Promise.race([source.findLinkTitle(originalUrl), delay(500, undefined, { ref: false })])
              .then((title) => {
                const label = title?.replace(/\s+/gu, ' ').trim();
                if (!label || /^(?:点击)?下载(?:附件|文件)?$/u.test(label)) return;
                const suffix = extname(filename);
                const base =
                  suffix && label.toLowerCase().endsWith(suffix.toLowerCase())
                    ? label.slice(0, -suffix.length)
                    : label;
                const name = safeFilename(base + suffix);
                if (name === filename || !isTransferActive(transfer)) return;
                const path = availablePath(name);
                reservedPaths.delete(transfer.entry.path);
                reservedPaths.add(path);
                transfer.entry.filename = name;
                transfer.entry.path = path;
                notify(transfer);
              })
              .catch(() => {})
          : undefined;
        item.on('updated', (_event, state) => {
          refreshBytes();
          transfer.entry.error =
            state === 'interrupted' ? '下载连接中断，正在等待恢复。' : undefined;
          if (Date.now() - transfer.lastUpdate >= 120) {
            transfer.lastUpdate = Date.now();
            notify(transfer);
          }
        });
        const cleanup = temporary;
        item.once('done', (_event, status) => {
          refreshBytes();
          transfer.item = undefined;
          void (async () => {
            try {
              if (status === 'completed') {
                if (!isTransferActive(transfer)) {
                  transfer.entry.status = 'cancelled';
                  return;
                }
                await nameReady;
                if (!isTransferActive(transfer)) {
                  transfer.entry.status = 'cancelled';
                  return;
                }
                await saveCompleted(transfer, staging);
                if (!isTransferActive(transfer)) {
                  await rm(transfer.entry.path, { force: true }).catch(() => {});
                  transfer.entry.status = 'cancelled';
                  return;
                }
              }
              transfer.entry.status = status;
              transfer.entry.error =
                status === 'interrupted' ? '下载中断，请重新打开下载链接。' : undefined;
            } catch {
              transfer.entry.status = 'interrupted';
              transfer.entry.error = '下载文件无法保存到下载目录。';
            } finally {
              reservedPaths.delete(transfer.entry.path);
              await rm(cleanup, { recursive: true, force: true }).catch(() => {});
              notify(transfer);
            }
          })();
        });
      } catch {
        event.preventDefault();
        if (reserved) reservedPaths.delete(transfer.entry.path);
        transfer.item = undefined;
        transfer.entry.status = 'interrupted';
        transfer.entry.error = '无法在下载目录创建文件。';
        if (temporary) void rm(temporary, { recursive: true, force: true }).catch(() => {});
      }
      notify(transfer);
    });
  }

  function lookup(projectId: string, id: string): Transfer {
    const transfer = transfers.get(id);
    if (!transfer || transfer.projectId !== projectId) throw new Error('找不到这条下载。');
    return transfer;
  }

  async function completedFile(projectId: string, id: string) {
    const { entry } = lookup(projectId, id);
    if (entry.status !== 'completed') throw new Error('下载文件尚未保存。');
    const file = await lstat(entry.path).catch(catchMissingFile(undefined));
    if (!file?.isFile()) throw new Error('下载文件已移动或删除。');
    return { path: entry.path, file };
  }

  return {
    directory,
    observe,
    list(projectId: string) {
      return [...transfers.values()]
        .filter((transfer) => transfer.projectId === projectId)
        .map((transfer) => transfer.entry)
        .reverse();
    },
    cancel(projectId: string, id: string) {
      lookup(projectId, id).item?.cancel();
    },
    async reveal(projectId: string, id: string) {
      const { path } = await completedFile(projectId, id);
      const { shell } = await import('electron');
      shell.showItemInFolder(path);
    },
    async openFile(projectId: string, id: string) {
      const { path, file } = await completedFile(projectId, id);
      if (
        (process.platform !== 'win32' && (file.mode & 0o111) !== 0) ||
        isDangerousDownloadPath(path)
      )
        throw new Error('此文件可以在下载文件夹中查看。');
      const { shell } = await import('electron');
      const error = await shell.openPath(path);
      if (error) throw new Error('系统未能打开此文件，请在文件夹中选择应用。');
    },
    async read(projectId: string, id: string) {
      const { path, file } = await completedFile(projectId, id);
      const name = basename(path);
      const mimeType = browserDownloadPreviewMime(name);
      if (!mimeType) throw new Error('请选择系统应用查看此格式。');
      if (file.size > browserDownloadPreviewMaxBytes) throw new Error('此文件超过预览大小限制。');
      const handle = await open(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      ).catch(() => {
        throw new Error('下载文件已移动或删除。');
      });
      try {
        const current = await handle.stat();
        if (
          !current.isFile() ||
          current.dev !== file.dev ||
          current.ino !== file.ino ||
          current.size !== file.size
        )
          throw new Error('文件已发生变化，请重新打开预览。');
        const bytes = new ArrayBuffer(current.size);
        const buffer = new Uint8Array(bytes);
        let offset = 0;
        while (offset < buffer.length) {
          const result = await handle.read(buffer, offset, buffer.length - offset, offset);
          if (!result.bytesRead) throw new Error('文件已发生变化，请重新打开预览。');
          offset += result.bytesRead;
        }
        return { name, mimeType, bytes };
      } finally {
        await handle.close();
      }
    },
    async openDirectory() {
      mkdirSync(directory(), { recursive: true });
      const { shell } = await import('electron');
      const error = await shell.openPath(directory());
      if (error) throw new Error('无法打开系统下载目录。');
    },
    disposeByScope(shouldAffectProject: (projectId: string) => boolean) {
      const matching = [...transfers.values()].filter((transfer) =>
        shouldAffectProject(transfer.projectId),
      );
      for (const transfer of matching) {
        transfer.disposed = true;
        transfers.delete(transfer.entry.id);
        reservedPaths.delete(transfer.entry.path);
        transfer.item?.cancel();
      }
    },
    reset() {
      const active = [...transfers.values()];
      transfers.clear();
      reservedPaths.clear();
      for (const transfer of active) {
        transfer.disposed = true;
        transfer.item?.cancel();
      }
    },
  };
}

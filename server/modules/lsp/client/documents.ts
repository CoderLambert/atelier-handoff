/**
 * @file stdio LSP 客户端的文档打开、增量同步、保存与关闭状态控制器。
 * @implementation 维护打开文档状态与版本递增、didOpen/didChange/didSave/didClose 通知同步及磁盘 mtime 变更检测。
 * @updated 2026-12-26T00:42:00-08:00
 */
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  DidChangeTextDocumentNotification,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  DidSaveTextDocumentNotification,
} from 'vscode-languageserver-protocol';
import { languageIdForPath } from '../registry.js';
import type { LspBackendClient } from '../types.js';
import type { LspDiagnosticsController } from './diagnostics.js';
import type { LspClientSharedContext, OpenDocumentState } from './protocol-helpers.js';

export interface LspDocumentsController {
  readonly openDocuments: ReadonlyMap<string, OpenDocumentState>;
  ensureFileOpened: LspBackendClient['ensureFileOpened'];
  syncDocument: LspBackendClient['syncDocument'];
  notifySaved: LspBackendClient['notifySaved'];
  closeDocument: LspBackendClient['closeDocument'];
}

export function createDocumentsController(options: {
  readonly ctx: LspClientSharedContext;
  readonly openDocuments: Map<string, OpenDocumentState>;
  readonly diagnostics: LspDiagnosticsController;
}): LspDocumentsController {
  const { ctx, openDocuments, diagnostics } = options;
  const { connection, spec, projectRoot, isDisposed, uriForRelative } = ctx;
  const openingDocuments = new Map<string, Promise<void>>();

  const ensureFileOpened = async (relativePath: string): Promise<void> => {
    if (isDisposed()) return;
    const inflight = openingDocuments.get(relativePath);
    if (inflight) return inflight;

    const task = (async () => {
      if (isDisposed()) return;
      const absPath = resolve(projectRoot, relativePath);
      const info = await stat(absPath);
      const existing = openDocuments.get(relativePath);
      if (existing && (existing.dirty || Math.abs(existing.mtimeMs - info.mtimeMs) < 1)) {
        return;
      }
      const text = await readFile(absPath, 'utf8');
      if (isDisposed()) return;
      const latest = openDocuments.get(relativePath);
      if (!latest) {
        openDocuments.set(relativePath, {
          version: 1,
          lastClientVersion: null,
          mtimeMs: info.mtimeMs,
          dirty: false,
          text,
        });
        diagnostics.markPending(relativePath);
        await connection.sendNotification(DidOpenTextDocumentNotification.type, {
          textDocument: {
            uri: uriForRelative(relativePath),
            languageId:
              spec.resolveLanguageId?.(relativePath) ??
              languageIdForPath(relativePath) ??
              spec.languageIds[0] ??
              'plaintext',
            version: 1,
            text,
          },
        });
        return;
      }
      if (!latest.dirty && Math.abs(latest.mtimeMs - info.mtimeMs) >= 1) {
        const nextVersion = latest.version + 1;
        latest.version = nextVersion;
        latest.mtimeMs = info.mtimeMs;
        latest.text = text;
        diagnostics.markPending(relativePath);
        await connection.sendNotification(DidChangeTextDocumentNotification.type, {
          textDocument: { uri: uriForRelative(relativePath), version: nextVersion },
          contentChanges: [{ text }],
        });
      }
    })();

    openingDocuments.set(relativePath, task);
    try {
      await task;
    } finally {
      if (openingDocuments.get(relativePath) === task) {
        openingDocuments.delete(relativePath);
      }
    }
  };

  const syncDocument = async (
    relativePath: string,
    content: string,
    version?: number,
  ): Promise<void> => {
    const existing = openDocuments.get(relativePath);
    const uri = uriForRelative(relativePath);
    if (!existing) {
      const nextVersion = version ?? 1;
      openDocuments.set(relativePath, {
        version: nextVersion,
        lastClientVersion: version ?? null,
        mtimeMs: Date.now(),
        dirty: true,
        text: content,
      });
      diagnostics.markPending(relativePath);
      await connection.sendNotification(DidOpenTextDocumentNotification.type, {
        textDocument: {
          uri,
          languageId:
            spec.resolveLanguageId?.(relativePath) ??
            languageIdForPath(relativePath) ??
            spec.languageIds[0] ??
            'plaintext',
          version: nextVersion,
          text: content,
        },
      });
      diagnostics.schedulePullDiagnostics(relativePath);
      return;
    }
    if (
      version !== undefined &&
      existing.lastClientVersion !== null &&
      version <= existing.lastClientVersion
    ) {
      return;
    }
    const nextVersion = Math.max(existing.version + 1, version ?? existing.version + 1);
    existing.version = nextVersion;
    if (version !== undefined) {
      existing.lastClientVersion = version;
    }
    existing.dirty = true;
    existing.text = content;
    diagnostics.markPending(relativePath);
    await connection.sendNotification(DidChangeTextDocumentNotification.type, {
      textDocument: { uri, version: nextVersion },
      contentChanges: [{ text: content }],
    });
    diagnostics.schedulePullDiagnostics(relativePath);
  };

  return {
    openDocuments,
    ensureFileOpened,
    syncDocument,

    async notifySaved(relativePath, content) {
      const uri = uriForRelative(relativePath);
      if (content !== undefined) {
        await syncDocument(relativePath, content);
      } else {
        await ensureFileOpened(relativePath);
      }
      const existing = openDocuments.get(relativePath);
      if (existing) {
        existing.dirty = false;
        try {
          const info = await stat(resolve(projectRoot, relativePath));
          existing.mtimeMs = info.mtimeMs;
        } catch {
          // Ignore stat race after save.
        }
      }
      await connection.sendNotification(DidSaveTextDocumentNotification.type, {
        textDocument: { uri },
        ...(content !== undefined ? { text: content } : {}),
      });
      diagnostics.schedulePullDiagnostics(relativePath);
    },

    async closeDocument(relativePath) {
      diagnostics.clearFile(relativePath);
      if (!openDocuments.has(relativePath)) return;
      openDocuments.delete(relativePath);
      if (!isDisposed()) {
        await connection.sendNotification(DidCloseTextDocumentNotification.type, {
          textDocument: { uri: uriForRelative(relativePath) },
        });
      }
    },
  };
}

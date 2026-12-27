/**
 * @file 管理 Code Explorer IDE 按项目隔离的 LSP 与编辑器诊断融合通道。
 * @implementation 单项目共享唯一 LSP 诊断订阅，融合本地 Monaco 语法诊断与后端 LSP 诊断并按引用计数回收。
 * @updated 2026-12-26T19:15:00-08:00
 */
import { useEffect, useState } from 'react';
import type { AtelierHostSDK, LspDiagnostic } from '@atelier/plugin-sdk';
import { mergeFileDiagnostics } from '../diagnostics-tree-counts';
import { scopeKey, type ProjectDiagnosticsSnapshot } from '../types';

const EMPTY_DIAGNOSTICS: ProjectDiagnosticsSnapshot = {
  diagnostics: [],
  lspDiagnostics: [],
  truncated: false,
};

function buildMergedProjectDiagnostics(
  lspDiagnostics: readonly LspDiagnostic[],
  editorDiagnosticsByPath: ReadonlyMap<string, readonly LspDiagnostic[]>,
): readonly LspDiagnostic[] {
  if (editorDiagnosticsByPath.size === 0) return lspDiagnostics;
  const merged: LspDiagnostic[] = [...lspDiagnostics];
  const seen = new Set<string>(
    lspDiagnostics.map((d) => `${d.path}:${d.line}:${d.column}:${d.severity}:${d.message}`),
  );
  for (const items of editorDiagnosticsByPath.values()) {
    for (const item of items) {
      const key = `${item.path}:${item.line}:${item.column}:${item.severity}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged;
}

function diagnosticsListEqual(a: readonly LspDiagnostic[], b: readonly LspDiagnostic[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      !x ||
      !y ||
      x.path !== y.path ||
      x.line !== y.line ||
      x.column !== y.column ||
      x.endLine !== y.endLine ||
      x.endColumn !== y.endColumn ||
      x.severity !== y.severity ||
      x.message !== y.message ||
      x.source !== y.source ||
      x.code !== y.code
    ) {
      return false;
    }
  }
  return true;
}

export interface DiagnosticsRuntime {
  readonly useProjectDiagnostics: (projectId: string | null) => ProjectDiagnosticsSnapshot;
  readonly reportEditorDiagnostics: (
    projectId: string | null,
    filePath: string,
    diagnostics: readonly LspDiagnostic[],
  ) => void;
  readonly dispose: () => void;
}

export function createDiagnosticsRuntime(sdk: AtelierHostSDK): DiagnosticsRuntime {
  interface ProjectDiagChannel {
    lspDiagnostics: readonly LspDiagnostic[];
    editorDiagnosticsByPath: Map<string, readonly LspDiagnostic[]>;
    truncated: boolean;
    snapshot: ProjectDiagnosticsSnapshot;
    listeners: Set<(snap: ProjectDiagnosticsSnapshot) => void>;
    unsubscribe: (() => void) | null;
    disposed: boolean;
  }

  const diagChannels = new Map<string, ProjectDiagChannel>();

  function publishDiagChannel(channel: ProjectDiagChannel): void {
    channel.snapshot = {
      diagnostics: buildMergedProjectDiagnostics(
        channel.lspDiagnostics,
        channel.editorDiagnosticsByPath,
      ),
      lspDiagnostics: channel.lspDiagnostics,
      truncated: channel.truncated,
    };
    for (const listener of channel.listeners) listener(channel.snapshot);
  }

  function getOrCreateDiagChannel(projectId: string): ProjectDiagChannel {
    const existing = diagChannels.get(projectId);
    if (existing) return existing;

    const channel: ProjectDiagChannel = {
      lspDiagnostics: [],
      editorDiagnosticsByPath: new Map(),
      truncated: false,
      snapshot: EMPTY_DIAGNOSTICS,
      listeners: new Set(),
      unsubscribe: null,
      disposed: false,
    };
    diagChannels.set(projectId, channel);

    const diagApi = sdk.workbench?.diagnostics;
    if (diagApi) {
      const pushedPaths = new Set<string>();
      void diagApi
        .list({ projectId, limit: 200 })
        .then((res) => {
          if (channel.disposed || !res.ok) return;
          const preserved =
            pushedPaths.size > 0
              ? channel.lspDiagnostics.filter((item) => pushedPaths.has(item.path))
              : [];
          const freshFromList =
            pushedPaths.size > 0
              ? res.data.diagnostics.filter((item) => !pushedPaths.has(item.path))
              : res.data.diagnostics;
          channel.lspDiagnostics = [...freshFromList, ...preserved];
          channel.truncated = Boolean(res.data.truncated);
          publishDiagChannel(channel);
        })
        .catch(() => undefined);

      channel.unsubscribe = diagApi.onDidChange(
        (event) => {
          if (channel.disposed) return;
          pushedPaths.add(event.path);
          channel.lspDiagnostics = mergeFileDiagnostics(
            channel.lspDiagnostics,
            event.path,
            event.diagnostics,
          );
          publishDiagChannel(channel);
        },
        { projectId },
      );
    }

    return channel;
  }

  function reportEditorDiagnostics(
    projectId: string | null,
    filePath: string,
    diagnostics: readonly LspDiagnostic[],
  ): void {
    if (!projectId || !filePath) return;
    const channel = getOrCreateDiagChannel(projectId);
    const prev = channel.editorDiagnosticsByPath.get(filePath) ?? [];
    if (diagnosticsListEqual(prev, diagnostics)) return;
    if (diagnostics.length === 0) {
      channel.editorDiagnosticsByPath.delete(filePath);
    } else {
      channel.editorDiagnosticsByPath.set(filePath, diagnostics);
    }
    publishDiagChannel(channel);
  }

  function releaseDiagChannelIfIdle(projectId: string): void {
    const channel = diagChannels.get(projectId);
    if (!channel || channel.listeners.size > 0) return;
    channel.disposed = true;
    channel.unsubscribe?.();
    channel.unsubscribe = null;
    diagChannels.delete(projectId);
  }

  function useProjectDiagnostics(projectId: string | null): ProjectDiagnosticsSnapshot {
    const scope = scopeKey(projectId);
    const readCurrent = (): ProjectDiagnosticsSnapshot =>
      projectId ? (diagChannels.get(projectId)?.snapshot ?? EMPTY_DIAGNOSTICS) : EMPTY_DIAGNOSTICS;
    const [entry, setEntry] = useState(() => ({ scope, value: readCurrent() }));
    const snapshot = entry.scope === scope ? entry.value : readCurrent();

    useEffect(() => {
      if (!projectId) {
        setEntry({ scope, value: EMPTY_DIAGNOSTICS });
        return;
      }
      const channel = getOrCreateDiagChannel(projectId);
      setEntry({ scope, value: channel.snapshot });
      const listener = (next: ProjectDiagnosticsSnapshot) => setEntry({ scope, value: next });
      channel.listeners.add(listener);
      return () => {
        channel.listeners.delete(listener);
        releaseDiagChannelIfIdle(projectId);
      };
    }, [projectId, scope]);

    return snapshot;
  }

  return {
    useProjectDiagnostics,
    reportEditorDiagnostics,
    dispose() {
      for (const ch of diagChannels.values()) {
        ch.disposed = true;
        try {
          ch.unsubscribe?.();
        } catch {
          /* ignore */
        }
        ch.listeners.clear();
      }
      diagChannels.clear();
    },
  };
}

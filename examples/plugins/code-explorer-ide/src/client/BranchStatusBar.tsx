/**
 * @file Code Explorer IDE 状态栏插槽：展示当前 Git 分支、脏文件数、实时 LSP 诊断 E/W 计数与搜索入口。
 * @implementation 订阅 sdk.workbench.diagnostics.onDidChange 实时聚合工作区级 Error/Warning 计数，数字统一使用 tabular-nums。
 * @updated 2026-12-20T15:46:00-08:00
 */
import { useEffect, useState } from 'react';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, GitBranch, Search, Sparkles } from 'lucide-react';
import {
  PLUGIN_ID,
  type CodeExplorerActions,
  type GitStatusResponse,
  type WorkerActivityPayload,
} from './types';

export interface BranchStatusBarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function BranchStatusBar({ projectId, sdk, actions }: BranchStatusBarProps) {
  const [branch, setBranch] = useState('HEAD');
  const [dirtyCount, setDirtyCount] = useState(0);
  const [toolCalls, setToolCalls] = useState(0);
  const [offline, setOffline] = useState(false);
  const [diagErrors, setDiagErrors] = useState(0);
  const [diagWarnings, setDiagWarnings] = useState(0);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const status = await sdk.worker.call<GitStatusResponse>('git.status', {});
        if (!alive) return;
        setBranch(status?.branch || 'HEAD');
        setDirtyCount(Array.isArray(status?.files) ? status.files.length : 0);
        setOffline(false);
      } catch {
        if (alive) setOffline(true);
      }
    };
    void refresh();

    let unsubEvent: (() => void) | null = null;
    void sdk.worker
      .onEvent((evt) => {
        if (!alive) return;
        const payload = evt?.payload as WorkerActivityPayload | undefined;
        if (evt?.event === 'workspace.activity' && typeof payload?.recentToolCalls === 'number') {
          setToolCalls(payload.recentToolCalls);
        }
        if (evt?.event === 'run.completed') {
          if (typeof payload?.recentToolCalls === 'number') {
            setToolCalls(payload.recentToolCalls);
          }
          void refresh();
        }
      })
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, sdk]);

  useEffect(() => {
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi || !projectId) {
      setDiagErrors(0);
      setDiagWarnings(0);
      return;
    }
    let alive = true;
    const countsByFile = new Map<string, { errors: number; warnings: number }>();

    const syncSummary = () => {
      let errors = 0;
      let warnings = 0;
      for (const item of countsByFile.values()) {
        errors += item.errors;
        warnings += item.warnings;
      }
      setDiagErrors(errors);
      setDiagWarnings(warnings);
    };

    void diagApi.list({ projectId, limit: 200 }).then((res) => {
      if (!alive || !res.ok) return;
      countsByFile.clear();
      for (const d of res.data.diagnostics) {
        const entry = countsByFile.get(d.path) ?? { errors: 0, warnings: 0 };
        if (d.severity === 'error') entry.errors += 1;
        else if (d.severity === 'warning') entry.warnings += 1;
        countsByFile.set(d.path, entry);
      }
      syncSummary();
    });

    const off = diagApi.onDidChange(
      (event) => {
        if (!alive) return;
        countsByFile.set(event.path, {
          errors: event.errorCount,
          warnings: event.warningCount,
        });
        syncSummary();
      },
      { projectId },
    );

    return () => {
      alive = false;
      off();
    };
  }, [projectId, sdk]);

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-status-bar">
      <button
        type="button"
        className="ce-btn"
        onClick={() => actions.openDiffSurface('')}
        title="Open Git Inspector"
      >
        <GitBranch size={12} aria-hidden="true" />
        <span className="ce-status-branch">{offline ? 'IDE offline' : branch}</span>
        {!offline && (
          <span className={dirtyCount > 0 ? 'ce-dot ce-dot--warning' : 'ce-dot ce-dot--success'} />
        )}
        {!offline && dirtyCount > 0 && (
          <span className="ce-status-dirty">{`${dirtyCount} changed`}</span>
        )}
      </button>

      <span
        className="ce-status-diag"
        title={`LSP Diagnostics: ${diagErrors} errors, ${diagWarnings} warnings`}
      >
        <span className={`ce-diag-count ${diagErrors > 0 ? 'ce-diag-count--error' : ''}`}>
          <AlertCircle size={11} aria-hidden="true" />
          {diagErrors}
        </span>
        <span className={`ce-diag-count ${diagWarnings > 0 ? 'ce-diag-count--warning' : ''}`}>
          <AlertTriangle size={11} aria-hidden="true" />
          {diagWarnings}
        </span>
      </span>

      <button
        type="button"
        className="ce-btn"
        onClick={actions.openSearchSurface}
        title="Search across workspace files"
      >
        <Search size={12} aria-hidden="true" />
        Search
      </button>

      {toolCalls > 0 && (
        <span className="ce-status-tools" title="AI tool calls observed in this workspace session">
          <Sparkles size={11} aria-hidden="true" />
          {`${toolCalls} tools`}
        </span>
      )}
    </div>
  );
}

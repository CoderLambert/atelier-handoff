/**
 * @file Code Explorer IDE 状态栏插槽：展示当前 Git 分支、脏文件数、实时 LSP 诊断 E/W 计数与搜索入口。
 * @implementation 订阅 sdk.workbench.diagnostics.onDidChange 实时聚合工作区级 Error/Warning 计数，数字统一使用 tabular-nums。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { usePluginI18n } from './i18n';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, GitBranch, Search, Sparkles } from 'lucide-react';
import {
  PLUGIN_ID,
  type CodeExplorerActions,
  type GitStatusResponse,
  type WorkerActivityPayload,
} from './types';
import { HostTooltip } from './host-ui-registry';

export interface BranchStatusBarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function BranchStatusBar({ projectId, sdk, actions }: BranchStatusBarProps) {
  const { t } = usePluginI18n();
  const [branch, setBranch] = useState('HEAD');
  const [isGitRepo, setIsGitRepo] = useState(true);
  const [dirtyCount, setDirtyCount] = useState(0);
  const [toolCalls, setToolCalls] = useState(0);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const status = await sdk.worker.call<GitStatusResponse>('git.status', {}, { projectId });
        if (!alive) return;
        const repoAvailable = status?.isRepository !== false;
        setIsGitRepo(repoAvailable);
        setBranch(repoAvailable ? status?.branch || 'HEAD' : '');
        setDirtyCount(repoAvailable && Array.isArray(status?.files) ? status.files.length : 0);
        setOffline(false);
      } catch {
        if (alive) setOffline(true);
      }
    };
    void refresh();

    let unsubEvent: (() => void) | null = null;
    void sdk.worker
      .onEvent(
        (evt) => {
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
        },
        { projectId },
      )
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

  const { diagnostics } = actions.useProjectDiagnostics(projectId);
  const { totalErrors: diagErrors, totalWarnings: diagWarnings } = useMemo(
    () => aggregateDiagnosticsByTreePath(diagnostics),
    [diagnostics],
  );

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-status-bar">
      <HostTooltip
        content={!offline && !isGitRepo ? t('status.noGitRepoTitle') : t('status.openGitDiff')}
      >
        <button
          type="button"
          className="ce-btn"
          disabled={!offline && !isGitRepo}
          onClick={() => actions.openDiffSurface('')}
        >
          <GitBranch size={12} aria-hidden="true" />
          <span className="ce-status-branch">
            {offline ? t('status.offline') : !isGitRepo ? t('status.noGitRepo') : branch}
          </span>
          {!offline && isGitRepo && (
            <span
              className={dirtyCount > 0 ? 'ce-dot ce-dot--warning' : 'ce-dot ce-dot--success'}
            />
          )}
          {!offline && isGitRepo && dirtyCount > 0 && (
            <span className="ce-status-dirty">{t('status.changed', { count: dirtyCount })}</span>
          )}
        </button>
      </HostTooltip>

      <HostTooltip
        content={t('status.lspDiagnosticsTitle', { errors: diagErrors, warnings: diagWarnings })}
      >
        <span className="ce-status-diag">
          <span className={`ce-diag-count ${diagErrors > 0 ? 'ce-diag-count--error' : ''}`}>
            <AlertCircle size={11} aria-hidden="true" />
            {diagErrors}
          </span>
          <span className={`ce-diag-count ${diagWarnings > 0 ? 'ce-diag-count--warning' : ''}`}>
            <AlertTriangle size={11} aria-hidden="true" />
            {diagWarnings}
          </span>
        </span>
      </HostTooltip>

      <HostTooltip content={t('status.searchTitle')}>
        <button type="button" className="ce-btn" onClick={actions.openSearchSurface}>
          <Search size={12} aria-hidden="true" />
          {t('status.search')}
        </button>
      </HostTooltip>

      {toolCalls > 0 && (
        <HostTooltip content={t('status.toolsTitle')}>
          <span className="ce-status-tools">
            <Sparkles size={11} aria-hidden="true" />
            {t('status.tools', { count: toolCalls })}
          </span>
        </HostTooltip>
      )}
    </div>
  );
}

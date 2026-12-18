import { useEffect, useState } from 'react';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { GitBranch, Search, Sparkles } from 'lucide-react';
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
          <span
            className={dirtyCount > 0 ? 'ce-dot ce-dot--warning' : 'ce-dot ce-dot--success'}
          />
        )}
        {!offline && dirtyCount > 0 && (
          <span className="ce-status-dirty">{`${dirtyCount} changed`}</span>
        )}
      </button>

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
        <span
          className="ce-status-tools"
          title="AI tool calls observed in this workspace session"
        >
          <Sparkles size={11} aria-hidden="true" />
          {`${toolCalls} tools`}
        </span>
      )}
    </div>
  );
}

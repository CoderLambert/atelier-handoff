/**
 * @file examples/plugins/git-release-pilot/src/client/ReleaseStatusSlot.tsx
 * @implementation Git Release Pilot 状态栏分支与脏文件计数插槽组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import { useEffect, useState } from 'react';
import { GitBranch } from 'lucide-react';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import type { GitOverviewResult } from './types';
import { HostTooltip } from './host-tooltip';

export interface ReleaseStatusSlotProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly onOpenPilot: () => void;
}

export function ReleaseStatusSlot({ projectId, sdk, onOpenPilot }: ReleaseStatusSlotProps) {
  const openPilotSurface = onOpenPilot;
  const [branch, setBranch] = useState('HEAD');
  const [dirtyCount, setDirtyCount] = useState(0);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const overview = await sdk.worker.call<GitOverviewResult>('git.overview', { limit: 1 });
        if (!alive) return;
        setBranch(overview?.branch || 'HEAD');
        setDirtyCount(
          typeof overview?.dirtyCount === 'number'
            ? overview.dirtyCount
            : Array.isArray(overview?.files)
              ? overview.files.length
              : 0,
        );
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
        if (evt?.event === 'git.committed' || evt?.event === 'changelog.written') {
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
  }, [projectId, sdk.worker]);

  return (
    <HostTooltip content="Open Git Release Pilot (Commit Composer & Release Notes)">
      <button type="button" className="grp-status-btn" onClick={openPilotSurface}>
        <GitBranch size={12} aria-hidden="true" />
        <span className="grp-status-label">
          {offline ? 'Release · offline' : `Release · ${branch} · ${dirtyCount}`}
        </span>
        {!offline && (
          <span
            className="grp-status-dot"
            data-state={dirtyCount > 0 ? 'dirty' : 'clean'}
            aria-hidden="true"
          />
        )}
      </button>
    </HostTooltip>
  );
}

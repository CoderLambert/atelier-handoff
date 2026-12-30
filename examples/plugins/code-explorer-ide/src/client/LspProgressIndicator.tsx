/**
 * @file 编辑器 LSP 启动、索引构建与慢查询进度指示器组件。
 * @implementation 通过 sdk.workbench.diagnostics.getStatus 冷启动回填与 onProgress 实时订阅维护活动进度表，支持多 LSP 合并、防闪烁最小展示时长与就绪短暂停留淡出。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { AtelierHostSDK, LspProgressEvent, LspProgressItem } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from './i18n';
import { HostTooltip } from './host-ui-registry';

const MIN_VISIBLE_MS = 450;
const READY_HOLD_MS = 1200;

const SERVER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  typescript: 'TypeScript',
  pyright: 'Pyright',
  ruff: 'Ruff',
  'rust-analyzer': 'Rust',
  gopls: 'Go',
  clangd: 'C/C++',
  tailwindcss: 'Tailwind',
  eslint: 'ESLint',
  oxlint: 'Oxlint',
  biome: 'Biome',
  vue: 'Vue',
  svelte: 'Svelte',
  json: 'JSON',
  css: 'CSS',
  html: 'HTML',
  yaml: 'YAML',
};

export function formatLspServerDisplayName(serverId: string): string {
  const mapped = SERVER_DISPLAY_NAMES[serverId.toLowerCase()];
  if (mapped) return mapped;
  if (!serverId) return 'LSP';
  return serverId.charAt(0).toUpperCase() + serverId.slice(1);
}

export function applyLspProgressEvent(
  prev: ReadonlyMap<string, LspProgressItem>,
  event: LspProgressEvent,
  now = Date.now(),
): Map<string, LspProgressItem> {
  const next = new Map(prev);
  const key = `${event.serverId}\0${event.token}`;
  if (event.phase === 'begin') {
    next.set(key, {
      serverId: event.serverId,
      token: event.token,
      kind: event.kind,
      title: event.title,
      ...(event.message !== undefined ? { message: event.message } : {}),
      ...(event.percentage !== undefined ? { percentage: event.percentage } : {}),
      startedAt: now,
    });
  } else if (event.phase === 'report') {
    const existing = next.get(key);
    next.set(key, {
      serverId: event.serverId,
      token: event.token,
      kind: existing?.kind ?? event.kind,
      title: event.title || existing?.title || 'Indexing',
      ...(event.message !== undefined
        ? { message: event.message }
        : existing?.message !== undefined
          ? { message: existing.message }
          : {}),
      ...(event.percentage !== undefined
        ? { percentage: event.percentage }
        : existing?.percentage !== undefined
          ? { percentage: existing.percentage }
          : {}),
      startedAt: existing?.startedAt ?? now,
    });
  } else {
    next.delete(key);
  }
  return next;
}

const KIND_PRIORITY: Readonly<Record<LspProgressItem['kind'], number>> = {
  indexing: 0,
  starting: 1,
  querying: 2,
};

export function selectPrimaryLspProgress(
  items: readonly LspProgressItem[],
): LspProgressItem | null {
  const first = items[0];
  if (!first) return null;
  let best = first;
  for (let i = 1; i < items.length; i += 1) {
    const candidate = items[i];
    if (candidate && KIND_PRIORITY[candidate.kind] < KIND_PRIORITY[best.kind]) {
      best = candidate;
    }
  }
  return best;
}

export interface LspProgressState {
  readonly items: readonly LspProgressItem[];
  readonly isActive: boolean;
  readonly showReady: boolean;
}

export function useLspProgressState(
  sdk: AtelierHostSDK,
  projectId: string | null | undefined,
): LspProgressState {
  const [itemsMap, setItemsMap] = useState<ReadonlyMap<string, LspProgressItem>>(() => new Map());
  const [displayItems, setDisplayItems] = useState<readonly LspProgressItem[]>([]);
  const [showReady, setShowReady] = useState(false);

  const shownAtRef = useRef<number | null>(null);
  const minHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setItemsMap(new Map());
    setDisplayItems([]);
    setShowReady(false);
    shownAtRef.current = null;
    if (minHoldTimerRef.current) {
      clearTimeout(minHoldTimerRef.current);
      minHoldTimerRef.current = null;
    }
    if (readyTimerRef.current) {
      clearTimeout(readyTimerRef.current);
      readyTimerRef.current = null;
    }

    if (!projectId) return;
    const diagApi = sdk.workbench?.diagnostics;
    if (!diagApi) return;

    let cancelled = false;

    if (typeof diagApi.getStatus === 'function') {
      void diagApi
        .getStatus({ projectId })
        .then((res) => {
          if (cancelled || !res.ok) return;
          const initial = res.data.activeProgress;
          if (!initial || initial.length === 0) return;
          setItemsMap((prev) => {
            const next = new Map(prev);
            for (const item of initial) {
              const key = `${item.serverId}\0${item.token}`;
              if (!next.has(key)) {
                next.set(key, item);
              }
            }
            return next;
          });
        })
        .catch(() => undefined);
    }

    const unsubscribe =
      typeof diagApi.onProgress === 'function'
        ? diagApi.onProgress(
            (event) => {
              if (cancelled) return;
              setItemsMap((prev) => applyLspProgressEvent(prev, event));
            },
            { projectId },
          )
        : undefined;

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [sdk, projectId]);

  const rawItems = useMemo(() => [...itemsMap.values()], [itemsMap]);

  useEffect(() => {
    if (rawItems.length > 0) {
      if (minHoldTimerRef.current) {
        clearTimeout(minHoldTimerRef.current);
        minHoldTimerRef.current = null;
      }
      if (readyTimerRef.current) {
        clearTimeout(readyTimerRef.current);
        readyTimerRef.current = null;
      }
      if (shownAtRef.current === null) {
        shownAtRef.current = Date.now();
      }
      setShowReady(false);
      setDisplayItems(rawItems);
      return;
    }

    if (shownAtRef.current === null) {
      setDisplayItems([]);
      return;
    }

    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);

    const transitionToReady = () => {
      minHoldTimerRef.current = null;
      shownAtRef.current = null;
      setDisplayItems([]);
      setShowReady(true);
      readyTimerRef.current = setTimeout(() => {
        readyTimerRef.current = null;
        setShowReady(false);
      }, READY_HOLD_MS);
    };

    if (remaining > 0) {
      minHoldTimerRef.current = setTimeout(transitionToReady, remaining);
    } else {
      transitionToReady();
    }
  }, [rawItems]);

  useEffect(
    () => () => {
      if (minHoldTimerRef.current) clearTimeout(minHoldTimerRef.current);
      if (readyTimerRef.current) clearTimeout(readyTimerRef.current);
    },
    [],
  );

  return {
    items: displayItems,
    isActive: displayItems.length > 0,
    showReady,
  };
}

export function LspProgressBar({ active }: { readonly active: boolean }): ReactElement | null {
  if (!active) return null;
  return (
    <div className="ce-lsp-topbar" aria-hidden="true">
      <div className="ce-lsp-topbar-track" />
    </div>
  );
}

export function LspProgressPill({
  items,
  showReady,
  t,
}: {
  readonly items: readonly LspProgressItem[];
  readonly showReady: boolean;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}): ReactElement | null {
  if (items.length === 0) {
    if (!showReady) return null;
    return (
      <span className="ce-lsp-progress ce-lsp-progress--ready" role="status" aria-live="polite">
        <svg
          className="ce-lsp-check"
          viewBox="0 0 16 16"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3.5 8.5l3 3 6-6.5" />
        </svg>
        <span>{t('editor.lspProgressReady')}</span>
      </span>
    );
  }

  const primary = selectPrimaryLspProgress(items);
  if (!primary) return null;
  const server = formatLspServerDisplayName(primary.serverId);
  let label: string;
  if (primary.kind === 'starting') {
    label = t('editor.lspProgressStarting', { server });
  } else if (primary.kind === 'querying') {
    label = t('editor.lspProgressQuerying', { server });
  } else {
    label = t('editor.lspProgressIndexing', { server });
  }
  const pct =
    typeof primary.percentage === 'number' && Number.isFinite(primary.percentage)
      ? `${Math.max(0, Math.min(100, Math.round(primary.percentage)))}%`
      : null;

  const tooltip = items
    .map((item) => {
      const name = formatLspServerDisplayName(item.serverId);
      const detail = item.message ? `${item.title} — ${item.message}` : item.title;
      const itemPct =
        typeof item.percentage === 'number' && Number.isFinite(item.percentage)
          ? ` (${Math.max(0, Math.min(100, Math.round(item.percentage)))}%)`
          : '';
      return `${name}: ${detail}${itemPct}`;
    })
    .join('\n');

  return (
    <HostTooltip content={tooltip}>
      <span className="ce-lsp-progress ce-lsp-progress--active" role="status" aria-live="polite">
        <svg
          className="ce-lsp-spinner"
          viewBox="0 0 16 16"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="8" cy="8" r="5.5" opacity="0.22" />
          <path d="M13.5 8a5.5 5.5 0 0 0-5.5-5.5" />
        </svg>
        <span className="ce-lsp-progress-label">{label}</span>
        {pct ? <span className="ce-lsp-progress-pct">{pct}</span> : null}
        {items.length > 1 ? (
          <span className="ce-lsp-progress-extra">+{items.length - 1}</span>
        ) : null}
      </span>
    </HostTooltip>
  );
}

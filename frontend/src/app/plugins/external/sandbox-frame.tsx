/**
 * @file 渲染无同源特权的外部插件沙箱 iframe 容器（sandbox="allow-scripts allow-forms"）。
 * @implementation 加载 /plugin-assets/:pluginId/:versionKey/:uiEntry，自动建立 MessageChannel Bridge，实时同步工作台主题变量、语言、项目上下文与 PluginStorage SSE 更新。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  dispatchPluginShellShortcut,
  getLastPluginShellPreferences,
  registerActivePluginShellTarget,
} from '@features/shortcuts';
import { pluginStorageScopeForProject } from '@/use-query/plugins/use-plugin-storage';
import type { InstalledExternalPlugin, PluginBridgeContext } from '@shared/plugins';
import { useUiTranslation } from '@/i18n';
import {
  collectThemeCssVars,
  createPluginBridgeSession,
  resolveExternalPluginAssetUrl,
  type PluginBridgeSession,
} from './bridge-host';
import { createShellRuntimeSession, type ShellRuntimeSession } from './shell-runtime-host';
import { subscribePluginStorageUpdates } from './storage-events';

export interface ExternalPluginSandboxFrameProps {
  readonly installed: InstalledExternalPlugin;
  readonly projectId?: string | null;
  readonly sessionId?: string | null;
}

export function ExternalPluginSandboxFrame(props: ExternalPluginSandboxFrameProps) {
  const { installed } = props;
  if (
    installed.trustLevel === 'sandboxed' &&
    ((installed.source.kind === 'local' && installed.id.startsWith('orca-generated.')) ||
      (installed.source.kind === 'github' && installed.source.orca))
  ) {
    return (
      <iframe
        title={installed.manifest.name}
        src={resolveExternalPluginAssetUrl(installed)}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="h-full min-h-0 w-full flex-1 border-0 bg-transparent"
      />
    );
  }
  return <BridgedSandboxFrame {...props} />;
}
function BridgedSandboxFrame({
  installed,
  projectId = null,
  sessionId = null,
}: ExternalPluginSandboxFrameProps) {
  const { locale } = useUiTranslation('plugins');
  const { t: tShortcuts } = useUiTranslation('shortcuts');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<PluginBridgeSession | null>(null);
  const shellRuntimeRef = useRef<ShellRuntimeSession | null>(null);
  const projectIdRef = useRef<string | null>(projectId);
  projectIdRef.current = projectId;
  const [toast, setToast] = useState<{ message: string; variant: 'info' | 'success' | 'error' }>();

  const assetUrl = useMemo(() => resolveExternalPluginAssetUrl(installed), [installed]);
  const hintLabels = useMemo(
    () => ({
      hudTitle: tShortcuts('hintHudTitle'),
      hudPlaceholder: tShortcuts('hintHudPlaceholder'),
      hudNoMatch: tShortcuts('hintHudNoMatch'),
    }),
    [tShortcuts],
  );

  const buildContext = (): PluginBridgeContext => {
    const { theme, cssVars } = collectThemeCssVars();
    return {
      pluginId: installed.id,
      projectId: projectId ?? null,
      sessionId: sessionId ?? null,
      locale,
      theme,
      cssVars,
    };
  };

  useEffect(() => {
    const initialTheme = collectThemeCssVars();
    const session = createPluginBridgeSession({
      initialContext: buildContext(),
      handlers: {
        showToast: (message, variant) => {
          setToast({ message, variant });
        },
      },
    });
    bridgeRef.current = session;

    const shellRuntime = createShellRuntimeSession({
      initialPreferences: getLastPluginShellPreferences(),
      initialCssVars: initialTheme.cssVars,
      initialLabels: hintLabels,
      onShortcutTrigger: (action) => {
        const iframe = iframeRef.current;
        if (iframe && typeof document !== 'undefined' && document.activeElement === iframe) {
          iframe.blur();
        }
        if (typeof window !== 'undefined' && typeof window.focus === 'function') {
          window.focus();
        }
        dispatchPluginShellShortcut(action, iframe);
      },
    });
    shellRuntimeRef.current = shellRuntime;

    const unregisterShellTarget = iframeRef.current
      ? registerActivePluginShellTarget({
          iframe: iframeRef.current,
          openHint: () => shellRuntime.post({ kind: 'hint.open' }),
          closeHint: () => shellRuntime.post({ kind: 'hint.close' }),
          syncPreferences: (preferences) =>
            shellRuntime.post({ kind: 'preferences.sync', preferences }),
        })
      : undefined;

    const observer =
      typeof MutationObserver !== 'undefined' && typeof document !== 'undefined'
        ? new MutationObserver(() => {
            const { theme, cssVars } = collectThemeCssVars();
            session.pushEvent({
              kind: 'host-event',
              event: 'theme.changed',
              payload: { theme, cssVars },
            });
            shellRuntime.post({ kind: 'theme.sync', cssVars });
          })
        : undefined;
    if (observer && typeof document !== 'undefined') {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme'],
      });
    }

    const unsubscribeStorage = subscribePluginStorageUpdates((notice) => {
      if (notice.pluginId !== installed.id) return;
      const activeScope = pluginStorageScopeForProject(projectIdRef.current);
      if (notice.scope !== 'global' && notice.scope !== activeScope) return;
      session.pushEvent({
        kind: 'host-event',
        event: 'storage.updated',
        payload: notice,
      });
    });

    return () => {
      unregisterShellTarget?.();
      unsubscribeStorage();
      observer?.disconnect();
      shellRuntime.dispose();
      shellRuntimeRef.current = null;
      session.dispose();
      bridgeRef.current = null;
    };
    // Re-create bridge only when plugin identity or installed version changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installed.id, installed.updatedAt]);

  useEffect(() => {
    bridgeRef.current?.updateContext(buildContext());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, sessionId, locale]);

  useEffect(() => {
    shellRuntimeRef.current?.post({ kind: 'labels.sync', labels: hintLabels });
  }, [hintLabels]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden">
      <iframe
        ref={iframeRef}
        title={installed.manifest.name}
        src={assetUrl}
        sandbox="allow-scripts allow-forms"
        referrerPolicy="no-referrer"
        className="h-full w-full flex-1 border-0 bg-transparent"
        onLoad={() => {
          const target = iframeRef.current?.contentWindow;
          if (target) {
            bridgeRef.current?.attach(target);
            shellRuntimeRef.current?.attach(target);
          }
        }}
      />
      {toast ? (
        <div
          role="status"
          className="bg-popover text-popover-foreground border-border absolute right-4 bottom-4 z-20 max-w-sm rounded-lg border px-3 py-2 text-xs shadow-md"
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}

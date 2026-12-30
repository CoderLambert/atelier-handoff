/**
 * @file ExtensionsSidebar 的扩展快照加载、订阅刷新与 Vim 快捷键模式监听 Hook。
 * @implementation 从 ExtensionsSidebar.tsx 拆分数据获取与事件订阅生命周期，支持项目切换清理与单项乐观更新。
 * @updated 2026-12-29T23:44:00-08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AtelierHostSDK,
  EditorExtensionRuntimeItem,
  EditorExtensionsSnapshot,
} from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export interface UseExtensionsSnapshotParams {
  readonly sdk: AtelierHostSDK;
  readonly projectId: string | null;
  readonly t: (key: PluginMessageKey) => string;
}

export function useExtensionsSnapshot({ sdk, projectId, t }: UseExtensionsSnapshotParams) {
  const extApi = sdk.workbench?.editorExtensions;
  const [snapshot, setSnapshot] = useState<EditorExtensionsSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [vimModeEnabled, setVimModeEnabled] = useState<boolean>(
    () => sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === 'vim',
  );

  const tRef = useRef(t);
  tRef.current = t;
  const reqGenRef = useRef(0);

  useEffect(() => {
    setVimModeEnabled(sdk.workbench?.getShortcutPreferences?.().editorKeymapMode === 'vim');
    return sdk.workbench?.onDidChangeShortcutPreferences?.((next) => {
      setVimModeEnabled(next.editorKeymapMode === 'vim');
    });
  }, [sdk]);

  useEffect(() => {
    reqGenRef.current += 1;
    setSnapshot(null);
    setError('');
  }, [projectId]);

  const loadSnapshot = useCallback(async () => {
    if (!extApi) {
      setLoading(false);
      return;
    }
    const gen = ++reqGenRef.current;
    setLoading(true);
    setError('');
    const res = await extApi.list({ projectId: projectId ?? null });
    if (reqGenRef.current !== gen) return;
    if (res.ok) {
      setSnapshot(res.data);
    } else {
      setError(res.message ?? tRef.current('extensions.loadError'));
    }
    setLoading(false);
  }, [extApi, projectId]);

  useEffect(() => {
    let alive = true;
    if (!extApi) {
      setLoading(false);
      return;
    }
    void (async () => {
      const gen = ++reqGenRef.current;
      setLoading(true);
      const res = await extApi.list({ projectId: projectId ?? null });
      if (!alive || reqGenRef.current !== gen) return;
      if (res.ok) {
        setSnapshot(res.data);
        setError('');
      } else {
        setError(res.message ?? tRef.current('extensions.loadError'));
      }
      setLoading(false);
    })();

    const unsubscribe = extApi.onDidChange(
      () => {
        if (!alive) return;
        const gen = ++reqGenRef.current;
        void extApi.list({ projectId: projectId ?? null }).then((next) => {
          if (alive && reqGenRef.current === gen && next.ok) {
            setSnapshot(next.data);
          }
        });
      },
      { projectId: projectId ?? null },
    );

    return () => {
      alive = false;
      reqGenRef.current += 1;
      unsubscribe();
    };
  }, [extApi, projectId]);

  const applyUpdatedItem = useCallback((updated: EditorExtensionRuntimeItem) => {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((it) => (it.manifest.id === updated.manifest.id ? updated : it)),
          }
        : prev,
    );
  }, []);

  return {
    extApi,
    snapshot,
    loading,
    error,
    vimModeEnabled,
    loadSnapshot,
    applyUpdatedItem,
  };
}

/**
 * @file Code Explorer IDE 编辑器扩展、语言关联与快捷键偏好 Hook。
 * @implementation 订阅宿主 shortcutPreferences 与 editorExtensions，推导动态 LSP 语言规则并处理格式化工具缺失提示。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback, useEffect, useState } from 'react';
import { resolveExtensionLanguageId } from '@atelier/plugin-sdk';
import type {
  AtelierHostSDK,
  DynamicLspLanguageRule,
  EditorExtensionsSnapshot,
} from '@atelier/plugin-sdk';
import { PLUGIN_I18N_DICTIONARIES, type PluginLocale, type PluginMessageKey } from '../i18n';
import { resolvePlatformInstallHint } from '../types';

export interface UseEditorExtensionsOptions {
  readonly sdk: AtelierHostSDK;
  readonly projectId: string | null;
  readonly activePath: string | null;
  readonly locale: PluginLocale;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
  readonly triggerEditorAction: (
    action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll',
  ) => void;
}

export function useEditorExtensions({
  sdk,
  projectId,
  activePath,
  locale,
  t,
  triggerEditorAction,
}: UseEditorExtensionsOptions) {
  const [shortcutPrefs, setShortcutPrefs] = useState(() =>
    sdk.workbench.getShortcutPreferences?.(),
  );
  useEffect(() => {
    setShortcutPrefs(sdk.workbench.getShortcutPreferences?.());
    return sdk.workbench.onDidChangeShortcutPreferences?.((next) => {
      setShortcutPrefs(next);
    });
  }, [sdk]);

  const [editorExtSnapshot, setEditorExtSnapshot] = useState<EditorExtensionsSnapshot | null>(null);
  const [languageOverrides, setLanguageOverrides] = useState<Readonly<Record<string, string>>>({});
  const [dynamicRules, setDynamicRules] = useState<readonly DynamicLspLanguageRule[]>([]);
  const [fileAssociations, setFileAssociations] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    const extApi = sdk.workbench?.editorExtensions;
    if (!extApi) {
      setEditorExtSnapshot(null);
      setDynamicRules([]);
      return;
    }
    let active = true;
    const refresh = () => {
      void extApi
        .list({ projectId: projectId ?? null })
        .then((res) => {
          if (!active || !res.ok) return;
          setEditorExtSnapshot(res.data);
          const nextRules: DynamicLspLanguageRule[] = [];
          for (const item of res.data.items) {
            if (!item.manifest.custom || !item.effectiveEnabled) continue;
            const spec = item.manifest.launchSpec;
            const langId = item.manifest.languages[0];
            if (!langId || !spec) continue;
            nextRules.push({
              languageId: langId,
              languageIdByExtension: spec.languageIdByExtension,
              extensions: spec.extensions ?? [],
              filenames: spec.filenames ?? [],
            });
          }
          setDynamicRules(nextRules);
          setFileAssociations(res.data.fileAssociations ?? {});
        })
        .catch(() => {
          /* ignore transient extension snapshot errors */
        });
    };
    refresh();
    const unsub = extApi.onDidChange?.(() => refresh(), { projectId: projectId ?? null });
    return () => {
      active = false;
      unsub?.();
    };
  }, [projectId, sdk]);

  const handleFormatDocument = useCallback(() => {
    triggerEditorAction('format');
    const extApi = sdk.workbench?.editorExtensions;
    if (!activePath || !extApi) return;
    const extLang = resolveExtensionLanguageId(activePath);
    if (!extLang) return;
    const requestedPath = activePath;
    void extApi
      .list({ projectId: projectId ?? null })
      .then((res) => {
        if (!res.ok || activePath !== requestedPath) return;
        const matching = res.data.items.filter(
          (item) =>
            item.manifest.kind === 'formatter' &&
            item.effectiveEnabled &&
            item.manifest.languages.includes(extLang),
        );
        if (matching.length === 0) return;
        const hasInstalled = matching.some(
          (item) => item.installState === 'installed' || item.installState === 'workspace-local',
        );
        if (hasInstalled) return;
        const missing = matching.find((item) => item.installState === 'not-installed');
        if (!missing) return;
        const dict = PLUGIN_I18N_DICTIONARIES[locale];
        const nameKey = missing.manifest.nameKey;
        const displayName = Object.prototype.hasOwnProperty.call(dict, nameKey)
          ? t(nameKey as PluginMessageKey)
          : nameKey;
        if (missing.manifest.installable) {
          sdk.ui.toast({
            message: t('editor.formatMissingInstallable', { name: displayName }),
            tone: 'warning',
            durationMs: 4200,
          });
          return;
        }
        const cmd = resolvePlatformInstallHint(missing.manifest.installHints);
        if (cmd) {
          sdk.ui.toast({
            message: t('editor.formatMissingCli', { name: displayName, cmd }),
            tone: 'warning',
            durationMs: 4800,
          });
        }
      })
      .catch(() => undefined);
  }, [activePath, locale, projectId, sdk, t, triggerEditorAction]);

  const handleSelectLanguage = useCallback((overrideKey: string, nextLang: string | null) => {
    if (!overrideKey) return;
    setLanguageOverrides((prev) => {
      const next = { ...prev };
      if (nextLang) {
        next[overrideKey] = nextLang;
      } else {
        delete next[overrideKey];
      }
      return next;
    });
  }, []);

  const handleSetFileAssociation = useCallback(
    async (overrideKey: string, pattern: string, nextLang: string | null) => {
      const extApi = sdk.workbench?.editorExtensions;
      if (!extApi?.setFileAssociation) return;
      const res = await extApi.setFileAssociation({
        pattern,
        languageId: nextLang,
        scope: 'global',
        projectId: projectId ?? null,
      });
      if (res.ok) {
        setFileAssociations(res.data);
        if (overrideKey) {
          setLanguageOverrides((prev) => {
            const next = { ...prev };
            delete next[overrideKey];
            return next;
          });
        }
        sdk.ui.toast({
          message: nextLang
            ? t('editor.languageAssociationSaved', { pattern, lang: nextLang })
            : t('editor.languageAssociationCleared', { pattern }),
          tone: 'success',
          durationMs: 2600,
        });
      }
    },
    [projectId, sdk, t],
  );

  return {
    shortcutPrefs,
    editorExtSnapshot,
    languageOverrides,
    dynamicRules,
    fileAssociations,
    handleFormatDocument,
    handleSelectLanguage,
    handleSetFileAssociation,
  };
}

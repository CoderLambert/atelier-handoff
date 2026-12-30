/**
 * @file WorkspaceSearchSurface 的安全替换执行与脏标签保护 Hook。
 * @implementation 从 useWorkspaceSearchController 拆离单条/单文件/全量替换编排，保持竞态取消与 Toast 反馈完全一致。
 * @updated 2026-12-29T23:45:00-08:00
 */
import { useCallback, type MutableRefObject } from 'react';
import type { AstSearchLanguage, AtelierHostSDK } from '@atelier/plugin-sdk';
import { usePluginI18n } from '../i18n';
import { type PendingReplaceAll } from '../search/ReplaceAllConfirmBanner';
import { runEngineReplace } from '../search/search-engine-runner';
import {
  basename,
  type EditorTabsActions,
  type SearchMatch,
  type SearchResult,
  type WorkspaceSearchActions,
} from '../types';

export interface UseWorkspaceReplaceOptions {
  readonly engine: 'text' | 'ast';
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly query: string;
  readonly showReplace: boolean;
  readonly replaceQuery: string;
  readonly astLanguage: AstSearchLanguage;
  readonly astDeleteMatch: boolean;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly replacing: boolean;
  readonly grouped: ReadonlyArray<readonly [string, readonly SearchMatch[]]>;
  readonly dirtyTabSet: ReadonlySet<string>;
  readonly result: SearchResult | null;
  readonly searchPanel: WorkspaceSearchActions;
  readonly editorTabsRef: MutableRefObject<EditorTabsActions>;
  readonly searchGenRef: MutableRefObject<number>;
  readonly astAbortRef: MutableRefObject<AbortController | null>;
  readonly setReplacing: (next: boolean) => void;
  readonly setPendingReplaceAll: (next: PendingReplaceAll | null) => void;
  readonly setReplaceSummary: (next: string) => void;
}

export function useWorkspaceReplace({
  engine,
  projectId,
  sdk,
  query,
  showReplace,
  replaceQuery,
  astLanguage,
  astDeleteMatch,
  caseSensitive,
  wholeWord,
  useRegex,
  includePattern,
  excludePattern,
  replacing,
  grouped,
  dirtyTabSet,
  result,
  searchPanel,
  editorTabsRef,
  searchGenRef,
  astAbortRef,
  setReplacing,
  setPendingReplaceAll,
  setReplaceSummary,
}: UseWorkspaceReplaceOptions) {
  const { t } = usePluginI18n();

  const performReplace = useCallback(
    async (options: {
      readonly paths: readonly string[];
      readonly skipPaths?: readonly string[];
      readonly singleMatch?: {
        readonly line: number;
        readonly column: number;
        readonly endLine?: number;
        readonly endColumn?: number;
        readonly expectedText?: string;
      };
    }) => {
      const q = query.trim();
      if (!q || replacing || options.paths.length === 0) return;

      const liveDirtySet = new Set(
        editorTabsRef.current.state.tabs.filter((tab) => tab.isDirty).map((tab) => tab.path),
      );
      const liveSkip = new Set(options.skipPaths ?? []);
      const livePaths: string[] = [];
      for (const p of options.paths) {
        if (liveDirtySet.has(p)) liveSkip.add(p);
        else livePaths.push(p);
      }
      if (livePaths.length === 0) {
        const msg = t('search.skippedAllDirty');
        setPendingReplaceAll(null);
        setReplaceSummary(msg);
        sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
        return;
      }

      const gen = ++searchGenRef.current;
      astAbortRef.current?.abort();
      setReplacing(true);
      setPendingReplaceAll(null);
      searchPanel.setError('');
      try {
        const out = await runEngineReplace({
          engine,
          projectId,
          sdk,
          query: q,
          showReplace,
          replaceQuery,
          astLanguage,
          astDeleteMatch,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern,
          excludePattern,
          livePaths,
          liveSkip,
          getLiveEditorTabs: () => editorTabsRef.current,
          singleMatch: options.singleMatch,
          t,
        });
        if (searchGenRef.current !== gen) return;
        setReplaceSummary(out.summaryMessage);
        sdk.ui.toast({
          message: out.summaryMessage,
          tone: out.toastTone,
          durationMs: out.toastDurationMs,
        });
        searchPanel.setResult(out.refreshed.result, out.refreshed.executedParams);
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        searchPanel.setError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (searchGenRef.current === gen) setReplacing(false);
      }
    },
    [
      astAbortRef,
      astDeleteMatch,
      astLanguage,
      caseSensitive,
      editorTabsRef,
      engine,
      excludePattern,
      includePattern,
      projectId,
      query,
      replaceQuery,
      replacing,
      sdk,
      searchGenRef,
      searchPanel,
      setPendingReplaceAll,
      setReplaceSummary,
      setReplacing,
      showReplace,
      t,
      useRegex,
      wholeWord,
    ],
  );

  const handleRequestReplaceAll = () => {
    if (grouped.length === 0 || !query.trim() || replacing) return;
    const eligiblePaths: string[] = [];
    const dirtyPaths: string[] = [];
    let eligibleMatchCount = 0;
    for (const [filePath, list] of grouped) {
      if (dirtyTabSet.has(filePath)) dirtyPaths.push(filePath);
      else {
        eligiblePaths.push(filePath);
        eligibleMatchCount += list.length;
      }
    }
    setPendingReplaceAll({
      eligiblePaths,
      dirtyPaths,
      eligibleMatchCount,
      truncated: Boolean(result?.truncated),
      truncatedReason: result?.truncatedReason ?? null,
    });
  };

  const handleReplaceSingleFile = (filePath: string) => {
    if (dirtyTabSet.has(filePath)) {
      const msg = t('search.skippedSingleDirty', { name: basename(filePath) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
      return;
    }
    void performReplace({ paths: [filePath] });
  };

  const handleReplaceSingleMatch = (match: SearchMatch) => {
    if (dirtyTabSet.has(match.path)) {
      const msg = t('search.skippedSingleDirty', { name: basename(match.path) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
      return;
    }
    void performReplace({
      paths: [match.path],
      singleMatch: {
        line: match.line,
        column: match.column,
        endLine: match.endLine,
        endColumn: match.endColumn,
        expectedText: match.matchText,
      },
    });
  };

  return {
    performReplace,
    handleRequestReplaceAll,
    handleReplaceSingleFile,
    handleReplaceSingleMatch,
  };
}

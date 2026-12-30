/**
 * @file 封装文本与 AST 双引擎搜索及安全替换的异步调度适配器。
 * @implementation 统一协调插件 Worker RPC（search.grep/search.replace/fs.readFile）与服务端 AST HTTP 客户端（searchAstWorkspace/replaceAstWorkspace），并在替换后同步刷新干净的已打开标签页。
 * @updated 2026-12-27T20:30:00-08:00
 */
import type { AstSearchLanguage, AtelierHostSDK } from '@atelier/plugin-sdk';
import { getEditorTab } from '../editor-tabs-store';
import type { PluginMessageKey } from '../i18n';
import { replaceAstWorkspace, searchAstWorkspace } from '../runtime/ast-fix-client';
import type {
  CodeExplorerActions,
  ExecutedSearchParams,
  SearchEngineMode,
  SearchReplaceResult,
  SearchResult,
} from '../types';
import { mapAstSearchResponseToSearchResult } from './ast-search-helpers';

export interface RunEngineSearchInput {
  readonly engine: SearchEngineMode;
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
  readonly signal?: AbortSignal;
}

export interface RunEngineSearchOutput {
  readonly result: SearchResult;
  readonly executedParams: ExecutedSearchParams;
}

export async function runEngineSearch(input: RunEngineSearchInput): Promise<RunEngineSearchOutput> {
  const inc = input.includePattern.trim();
  const exc = input.excludePattern.trim();
  if (input.engine === 'ast' && input.projectId) {
    const effectiveReplace = input.astDeleteMatch ? '' : input.replaceQuery;
    const raw = await searchAstWorkspace(
      input.projectId,
      {
        pattern: input.query,
        ...(input.showReplace ? { rewrite: effectiveReplace } : {}),
        language: input.astLanguage,
        include: inc || undefined,
        exclude: exc || undefined,
        maxMatches: 120,
      },
      input.signal,
    );
    return {
      result: mapAstSearchResponseToSearchResult(raw),
      executedParams: {
        engine: 'ast',
        query: input.query,
        caseSensitive: true,
        wholeWord: false,
        useRegex: false,
        includePattern: inc,
        excludePattern: exc,
        astLanguage: input.astLanguage,
        astReplaceQuery: input.showReplace ? effectiveReplace : '',
        astDeleteMatch: input.astDeleteMatch,
      },
    };
  }

  const res = await input.sdk.worker.call<SearchResult>(
    'search.grep',
    {
      query: input.query,
      caseSensitive: input.caseSensitive,
      wholeWord: input.wholeWord,
      regex: input.useRegex,
      include: inc || undefined,
      exclude: exc || undefined,
      maxMatches: 120,
    },
    { projectId: input.projectId },
  );
  return {
    result: res,
    executedParams: {
      engine: 'text',
      query: input.query,
      caseSensitive: input.caseSensitive,
      wholeWord: input.wholeWord,
      useRegex: input.useRegex,
      includePattern: inc,
      excludePattern: exc,
    },
  };
}

export interface RunEngineReplaceInput extends RunEngineSearchInput {
  readonly livePaths: readonly string[];
  readonly liveSkip: ReadonlySet<string>;
  readonly getLiveEditorTabs: () => ReturnType<CodeExplorerActions['useEditorTabs']>;
  readonly singleMatch?: {
    readonly line: number;
    readonly column: number;
    readonly endLine?: number;
    readonly endColumn?: number;
    readonly expectedText?: string;
  };
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export interface RunEngineReplaceOutput {
  readonly summaryMessage: string;
  readonly toastTone: 'info' | 'warning';
  readonly toastDurationMs: number;
  readonly refreshed: RunEngineSearchOutput;
}

export async function syncCleanOpenTabsAfterAstReplace(params: {
  readonly changedPaths: readonly string[];
  readonly projectId: string;
  readonly callWorker: <T>(
    method: string,
    payload: Record<string, unknown>,
    opts: { readonly projectId: string },
  ) => Promise<T>;
  readonly getLiveEditorTabs: () => {
    readonly state: Parameters<typeof getEditorTab>[0];
    readonly markLoaded: (
      path: string,
      content: string,
      options?: {
        readonly mtimeMs?: number;
        readonly fileSize?: number;
        readonly forceReload?: boolean;
      },
    ) => void;
  };
}): Promise<void> {
  const { changedPaths, projectId, callWorker, getLiveEditorTabs } = params;
  for (const changedPath of changedPaths) {
    const preTab = getEditorTab(getLiveEditorTabs().state, changedPath);
    if (!preTab || preTab.isDirty) continue;
    try {
      const fileData = await callWorker<{ content?: string }>(
        'fs.readFile',
        { path: changedPath },
        { projectId },
      );
      const statData = await callWorker<{ mtimeMs?: number; size?: number }>(
        'fs.stat',
        { path: changedPath },
        { projectId },
      ).catch(() => null);
      const liveTabs = getLiveEditorTabs();
      const postTab = getEditorTab(liveTabs.state, changedPath);
      if (postTab && !postTab.isDirty && typeof fileData?.content === 'string') {
        const mtimeMs =
          typeof statData?.mtimeMs === 'number' && Number.isFinite(statData.mtimeMs)
            ? statData.mtimeMs
            : undefined;
        const fileSize =
          statData?.size !== undefined && Number.isFinite(Number(statData.size))
            ? Number(statData.size)
            : undefined;
        liveTabs.markLoaded(changedPath, fileData.content, {
          mtimeMs,
          fileSize,
          forceReload: true,
        });
      }
    } catch {
      // Ignore transient reload error; user can reopen tab.
    }
  }
}

export async function runEngineReplace(
  input: RunEngineReplaceInput,
): Promise<RunEngineReplaceOutput> {
  const { getLiveEditorTabs, livePaths, liveSkip, projectId, sdk, t } = input;
  const inc = input.includePattern.trim();
  const exc = input.excludePattern.trim();

  if (input.engine === 'ast' && projectId) {
    const effectiveRewrite = input.astDeleteMatch ? '' : input.replaceQuery;
    const firstLivePath = livePaths[0];
    if (input.singleMatch && firstLivePath === undefined) {
      const refreshed = await runEngineSearch({ ...input, showReplace: true });
      return {
        summaryMessage: t('search.astReplaceConflict'),
        toastTone: 'warning',
        toastDurationMs: 3200,
        refreshed,
      };
    }
    const astRes = await replaceAstWorkspace(projectId, {
      pattern: input.query,
      rewrite: effectiveRewrite,
      language: input.astLanguage,
      include: inc || undefined,
      exclude: exc || undefined,
      ...(firstLivePath !== undefined &&
      input.singleMatch &&
      input.singleMatch.endLine !== undefined &&
      input.singleMatch.endColumn !== undefined &&
      input.singleMatch.expectedText !== undefined
        ? {
            singleMatch: {
              path: firstLivePath,
              line: input.singleMatch.line,
              column: input.singleMatch.column,
              endLine: input.singleMatch.endLine,
              endColumn: input.singleMatch.endColumn,
              expectedText: input.singleMatch.expectedText,
            },
          }
        : {
            paths: [...livePaths],
            skipPaths: [...liveSkip],
          }),
    });

    let summaryMessage: string;
    let toastTone: 'info' | 'warning' = 'info';
    let toastDurationMs = 2200;

    if (astRes.conflict) {
      summaryMessage = t('search.astReplaceConflict');
      toastTone = 'warning';
      toastDurationMs = 3200;
    } else {
      await syncCleanOpenTabsAfterAstReplace({
        changedPaths: astRes.changedPaths,
        projectId,
        callWorker: (method, payload, opts) => sdk.worker.call(method, payload, opts),
        getLiveEditorTabs,
      });
      const dirtySkippedSet = new Set<string>([...liveSkip, ...astRes.skippedPaths]);
      const hasSkips = dirtySkippedSet.size > 0;
      summaryMessage = hasSkips
        ? t('search.replacedWithSkips', {
            count: astRes.replacements,
            files: astRes.filesChanged,
            notes: t('search.skipDirtyNote', { count: dirtySkippedSet.size }),
          })
        : t('search.replacedDone', {
            count: astRes.replacements,
            files: astRes.filesChanged,
          });
      toastTone = hasSkips ? 'warning' : 'info';
      toastDurationMs = hasSkips ? 3400 : 2200;
    }

    const refreshed = await runEngineSearch({ ...input, showReplace: true });
    return { summaryMessage, toastTone, toastDurationMs, refreshed };
  }

  const res = await sdk.worker.call<SearchReplaceResult>(
    'search.replace',
    {
      query: input.query,
      replacement: input.replaceQuery,
      caseSensitive: input.caseSensitive,
      wholeWord: input.wholeWord,
      regex: input.useRegex,
      paths: [...livePaths],
      skipPaths: [...liveSkip],
      singleMatch: input.singleMatch,
    },
    { projectId },
  );

  const liveTabs = getLiveEditorTabs();
  for (const replaced of res.replacedFiles ?? []) {
    const openTab = getEditorTab(liveTabs.state, replaced.path);
    if (openTab && !openTab.isDirty) {
      liveTabs.markLoaded(replaced.path, replaced.content, {
        mtimeMs: replaced.mtimeMs,
        fileSize: replaced.fileSize,
        forceReload: true,
      });
    }
  }

  const dirtySkippedSet = new Set<string>([
    ...liveSkip,
    ...(res.skippedFiles ?? []).filter((f) => f.reason === 'dirty-tab').map((f) => f.path),
  ]);
  const otherSkippedCount = (res.skippedFiles ?? []).filter((f) => f.reason !== 'dirty-tab').length;
  const skipNotes: string[] = [];
  if (dirtySkippedSet.size > 0) {
    skipNotes.push(t('search.skipDirtyNote', { count: dirtySkippedSet.size }));
  }
  if (otherSkippedCount > 0) {
    skipNotes.push(t('search.skipOtherNote', { count: otherSkippedCount }));
  }
  const hasSkips = skipNotes.length > 0;
  const summaryMessage = hasSkips
    ? t('search.replacedWithSkips', {
        count: res.totalReplacements,
        files: res.replacedFiles.length,
        notes: skipNotes.join(', '),
      })
    : t('search.replacedDone', {
        count: res.totalReplacements,
        files: res.replacedFiles.length,
      });

  const refreshed = await runEngineSearch(input);
  return {
    summaryMessage,
    toastTone: hasSkips ? 'warning' : 'info',
    toastDurationMs: hasSkips ? 3400 : 2200,
    refreshed,
  };
}

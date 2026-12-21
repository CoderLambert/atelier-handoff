/**
 * @file 提供内置 Inline Git Blame 行尾弱提示扩展（builtin.inline-git-blame）。
 * @implementation 监听光标行变化并防抖查询服务端单行 Git Blame，使用克制的 --ui-muted-foreground 弱色调在行尾渲染作者、相对时间与提交摘要，自动缓存、防竞态并在停用时完整清理。
 * @updated 2026-12-21T06:58:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { getGitLineBlame, type GitLineBlame } from '@/api/editor-extensions';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

const DEBOUNCE_MS = 350;
const MAX_CACHE_ENTRIES = 128;
const MAX_SUMMARY_LENGTH = 48;
const STYLE_ELEMENT_ID = 'atelier-inline-git-blame-styles';

let activeStyleRefCount = 0;

function isChineseLocale(locale?: string): boolean {
  const raw = locale ?? (typeof document !== 'undefined' ? document.documentElement?.lang : '');
  return raw.toLowerCase().startsWith('zh');
}

export function formatRelativeBlameTime(
  authorTimeMs: number,
  nowMs: number = Date.now(),
  locale?: string,
): string {
  if (!Number.isFinite(authorTimeMs) || authorTimeMs <= 0) return '';
  const zh = isChineseLocale(locale);
  const diffSec = Math.max(0, Math.floor((nowMs - authorTimeMs) / 1000));
  if (diffSec < 60) return zh ? '刚刚' : 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return zh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return zh ? `${diffHr} 小时前` : `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return zh ? `${diffDay} 天前` : `${diffDay}d ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return zh ? `${diffMonth} 个月前` : `${diffMonth}mo ago`;
  const diffYear = Math.floor(diffDay / 365);
  return zh ? `${diffYear} 年前` : `${diffYear}y ago`;
}

export function formatInlineGitBlame(
  blame: GitLineBlame,
  nowMs: number = Date.now(),
  locale?: string,
): string {
  if (blame.uncommitted) {
    return isChineseLocale(locale) ? '你，未提交更改' : 'You, Uncommitted changes';
  }
  const relTime = formatRelativeBlameTime(blame.authorTimeMs, nowMs, locale);
  const head = relTime ? `${blame.author}, ${relTime}` : blame.author;
  const cleanSummary = blame.summary.replace(/\s+/gu, ' ').trim();
  if (!cleanSummary) return head;
  const summary =
    cleanSummary.length > MAX_SUMMARY_LENGTH
      ? `${cleanSummary.slice(0, MAX_SUMMARY_LENGTH - 1)}…`
      : cleanSummary;
  return `${head} • ${summary}`;
}

function retainBlameStyles(): void {
  activeStyleRefCount += 1;
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = [
    '.atelier-inline-git-blame {',
    '  color: var(--ui-muted-foreground);',
    '  opacity: 0.62;',
    '  font-style: italic;',
    '  margin-left: 2.2em;',
    '  pointer-events: none;',
    '  user-select: none;',
    '}',
  ].join('\n');
  document.head.appendChild(style);
}

function releaseBlameStyles(): void {
  activeStyleRefCount = Math.max(0, activeStyleRefCount - 1);
  if (activeStyleRefCount > 0 || typeof document === 'undefined') return;
  document.getElementById(STYLE_ELEMENT_ID)?.remove();
}

export interface InlineGitBlameOptions {
  readonly fetchBlame?: (
    projectId: string,
    path: string,
    line: number,
    signal?: AbortSignal,
  ) => Promise<GitLineBlame | null>;
  readonly debounceMs?: number;
}

export function createInlineGitBlameExtension(
  options: InlineGitBlameOptions = {},
): MonacoClientExtension {
  const fetchBlame = options.fetchBlame ?? getGitLineBlame;
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  return {
    id: 'builtin.inline-git-blame',
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      retainBlameStyles();
      const nonGitProjects = new Set<string>();

      const mountSub = ctx.onDidMountEditor((editor) => {
        let decorationIds: string[] = [];
        let timer: ReturnType<typeof setTimeout> | undefined;
        let inflight: AbortController | undefined;
        let contentSub: Monaco.IDisposable | undefined;
        let disposed = false;
        const lineCache = new Map<string, GitLineBlame | null>();

        const clearDecorations = () => {
          if (decorationIds.length === 0 || typeof editor.deltaDecorations !== 'function') {
            decorationIds = [];
            return;
          }
          try {
            const model = editor.getModel();
            if (model && !model.isDisposed()) {
              decorationIds = editor.deltaDecorations(decorationIds, []);
            } else {
              decorationIds = [];
            }
          } catch {
            decorationIds = [];
          }
        };

        const cancelPending = () => {
          if (timer) {
            clearTimeout(timer);
            timer = undefined;
          }
          if (inflight) {
            inflight.abort();
            inflight = undefined;
          }
        };

        const renderBlame = (
          model: Monaco.editor.ITextModel,
          lineNumber: number,
          blame: GitLineBlame | null,
        ) => {
          if (
            disposed ||
            model.isDisposed() ||
            editor.getModel() !== model ||
            typeof editor.deltaDecorations !== 'function'
          ) {
            return;
          }
          if (!blame) {
            clearDecorations();
            return;
          }
          const lineCount =
            typeof model.getLineCount === 'function' ? model.getLineCount() : lineNumber;
          if (lineNumber < 1 || lineNumber > lineCount) {
            clearDecorations();
            return;
          }
          const maxCol =
            typeof model.getLineMaxColumn === 'function' ? model.getLineMaxColumn(lineNumber) : 1;
          const content = formatInlineGitBlame(blame);
          decorationIds = editor.deltaDecorations(decorationIds, [
            {
              range: {
                startLineNumber: lineNumber,
                startColumn: maxCol,
                endLineNumber: lineNumber,
                endColumn: maxCol,
              },
              options: {
                after: {
                  content,
                  inlineClassName: 'atelier-inline-git-blame',
                },
                stickiness:
                  ctx.monaco.editor?.TrackedRangeStickiness?.NeverGrowsWhenTypingAtEdges ?? 1,
              },
            },
          ]);
        };

        const requestBlameForCursor = async () => {
          if (disposed) return;
          const model = editor.getModel();
          if (!model || model.isDisposed()) {
            clearDecorations();
            return;
          }
          const modelCtx = ctx.getActiveModelContext(model);
          if (!modelCtx || nonGitProjects.has(modelCtx.projectId)) {
            clearDecorations();
            return;
          }
          const pos = typeof editor.getPosition === 'function' ? editor.getPosition() : null;
          if (!pos || pos.lineNumber < 1) {
            clearDecorations();
            return;
          }

          const lineNumber = pos.lineNumber;
          const versionBefore =
            typeof model.getVersionId === 'function' ? model.getVersionId() : 0;
          const cacheKey = `${modelCtx.projectId}:${modelCtx.filePath}:${versionBefore}:${lineNumber}`;
          if (lineCache.has(cacheKey)) {
            renderBlame(model, lineNumber, lineCache.get(cacheKey) ?? null);
            return;
          }

          const ac = new AbortController();
          inflight = ac;
          try {
            const blame = await fetchBlame(
              modelCtx.projectId,
              modelCtx.filePath,
              lineNumber,
              ac.signal,
            );
            if (ac.signal.aborted || disposed) return;
            if (model.isDisposed() || editor.getModel() !== model) return;
            const versionAfter =
              typeof model.getVersionId === 'function' ? model.getVersionId() : 0;
            if (versionAfter !== versionBefore) return;
            const curPos = typeof editor.getPosition === 'function' ? editor.getPosition() : null;
            if (!curPos || curPos.lineNumber !== lineNumber) return;

            if (lineCache.size >= MAX_CACHE_ENTRIES) {
              const firstKey = lineCache.keys().next().value;
              if (firstKey !== undefined) lineCache.delete(firstKey);
            }
            lineCache.set(cacheKey, blame);
            renderBlame(model, lineNumber, blame);
          } catch (error) {
            if (ac.signal.aborted || disposed) return;
            const status =
              typeof error === 'object' && error !== null && 'status' in error
                ? (error as { status?: unknown }).status
                : undefined;
            const code =
              typeof error === 'object' && error !== null && 'code' in error
                ? (error as { code?: unknown }).code
                : undefined;
            // Only cache non-Git repositories; do not poison the project on FILE_UNAVAILABLE 404s.
            if (status === 404 && code === 'GIT_NOT_REPOSITORY') {
              nonGitProjects.add(modelCtx.projectId);
            }
            clearDecorations();
          } finally {
            if (inflight === ac) inflight = undefined;
          }
        };

        const scheduleQuery = () => {
          cancelPending();
          clearDecorations();
          if (disposed) return;
          timer = setTimeout(() => {
            timer = undefined;
            void requestBlameForCursor();
          }, debounceMs);
        };

        const bindModel = () => {
          contentSub?.dispose();
          contentSub = undefined;
          lineCache.clear();
          const model = editor.getModel();
          if (model && !model.isDisposed() && typeof model.onDidChangeContent === 'function') {
            contentSub = model.onDidChangeContent(() => {
              lineCache.clear();
              clearDecorations();
              cancelPending();
            });
          }
          scheduleQuery();
        };

        const cursorSub =
          typeof editor.onDidChangeCursorPosition === 'function'
            ? editor.onDidChangeCursorPosition(scheduleQuery)
            : undefined;
        const modelSub =
          typeof editor.onDidChangeModel === 'function'
            ? editor.onDidChangeModel(bindModel)
            : undefined;
        bindModel();

        return {
          dispose() {
            disposed = true;
            cancelPending();
            contentSub?.dispose();
            cursorSub?.dispose();
            modelSub?.dispose();
            lineCache.clear();
            clearDecorations();
          },
        };
      });

      return {
        dispose() {
          mountSub.dispose();
          nonGitProjects.clear();
          releaseBlameStyles();
        },
      };
    },
  };
}

export const inlineGitBlameExtension: MonacoClientExtension = createInlineGitBlameExtension();

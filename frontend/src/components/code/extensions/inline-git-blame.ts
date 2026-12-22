/**
 * @file 提供内置 Inline Git Blame 行尾弱提示扩展（builtin.inline-git-blame）。
 * @implementation 监听光标行变化并防抖查询服务端单行 Git Blame，使用克制的 --ui-muted-foreground 弱色调在行尾渲染作者、相对时间与提交摘要，自动缓存非 Git 项目、防竞态并在停用时完整清理。
 * @updated 2026-12-22T12:02:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import {
  getGitLineBlameResponse,
  type GitLineBlame,
  type GitLineBlameResponse,
} from '@/api/editor-extensions';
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
    '.monaco-editor .view-line span.atelier-inline-git-blame,',
    '.atelier-inline-git-blame {',
    '  color: var(--ui-muted-foreground);',
    '  opacity: 0.72;',
    '  font-style: italic;',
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

function normalizeBlameResult(raw: GitLineBlame | GitLineBlameResponse | null): {
  blame: GitLineBlame | null;
  isRepository: boolean;
} {
  if (raw && 'blame' in raw) {
    return {
      blame: raw.blame,
      isRepository: raw.isRepository !== false,
    };
  }
  return { blame: raw, isRepository: true };
}

export interface InlineGitBlameOptions {
  readonly fetchBlame?: (
    projectId: string,
    path: string,
    line: number,
    signal?: AbortSignal,
  ) => Promise<GitLineBlame | GitLineBlameResponse | null>;
  readonly debounceMs?: number;
}

export function createInlineGitBlameExtension(
  options: InlineGitBlameOptions = {},
): MonacoClientExtension {
  const fetchBlame = options.fetchBlame ?? getGitLineBlameResponse;
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS;

  return {
    id: 'builtin.inline-git-blame',
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      retainBlameStyles();
      const nonGitProjects = new Set<string>();

      const mountSub = ctx.onDidMountEditor((editor) => {
        let decorations: Monaco.editor.IEditorDecorationsCollection | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let inflight: AbortController | undefined;
        let contentSub: Monaco.IDisposable | undefined;
        let disposed = false;
        const lineCache = new Map<string, GitLineBlame | null>();

        const ensureCollection = (): Monaco.editor.IEditorDecorationsCollection | undefined => {
          if (decorations) return decorations;
          if (typeof editor.createDecorationsCollection !== 'function') return undefined;
          decorations = editor.createDecorationsCollection();
          return decorations;
        };

        const clearDecorations = () => {
          if (!decorations) return;
          try {
            decorations.clear();
          } catch {
            decorations = undefined;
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
          if (disposed || model.isDisposed() || editor.getModel() !== model) {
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
          const collection = ensureCollection();
          if (!collection) return;
          const maxCol =
            typeof model.getLineMaxColumn === 'function' ? model.getLineMaxColumn(lineNumber) : 1;
          const content = formatInlineGitBlame(blame);
          collection.set([
            {
              range: {
                startLineNumber: lineNumber,
                startColumn: maxCol,
                endLineNumber: lineNumber,
                endColumn: maxCol,
              },
              options: {
                showIfCollapsed: true,
                after: {
                  content: `    ${content}`,
                  inlineClassName: 'atelier-inline-git-blame',
                  cursorStops: ctx.monaco.editor?.InjectedTextCursorStops?.None ?? 3,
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
          const versionBefore = typeof model.getVersionId === 'function' ? model.getVersionId() : 0;
          const cacheKey = `${modelCtx.projectId}:${modelCtx.filePath}:${versionBefore}:${lineNumber}`;
          if (lineCache.has(cacheKey)) {
            renderBlame(model, lineNumber, lineCache.get(cacheKey) ?? null);
            return;
          }

          const ac = new AbortController();
          inflight = ac;
          try {
            const raw = await fetchBlame(
              modelCtx.projectId,
              modelCtx.filePath,
              lineNumber,
              ac.signal,
            );
            if (ac.signal.aborted || disposed) return;
            const { blame, isRepository } = normalizeBlameResult(raw);
            if (!isRepository) {
              nonGitProjects.add(modelCtx.projectId);
              clearDecorations();
              return;
            }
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
              scheduleQuery();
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

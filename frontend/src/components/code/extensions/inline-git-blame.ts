/**
 * @file 提供内置 Inline Git Blame 行尾弱提示与悬停提交详情卡片扩展（builtin.inline-git-blame）。
 * @implementation 监听光标行变化并防抖查询服务端单行 Git Blame，在行尾渲染克制弱提示，悬停行尾时通过 Monaco HoverProvider 展示完整提交详情与复制 Hash 操作，自动缓存非 Git 项目并在停用时完整清理。
 * @updated 2026-12-22T13:12:00-08:00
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
const COPY_OID_COMMAND_ID = 'atelier.inlineGitBlame.copyOid';
export const OPEN_COMMIT_DIFF_COMMAND_ID = 'atelier.inlineGitBlame.openCommitDiff';
export const OPEN_COMMIT_DIFF_EVENT = 'atelier:open-git-commit-diff';

let activeStyleRefCount = 0;

function isChineseLocale(locale?: string): boolean {
  const raw = locale ?? (typeof document !== 'undefined' ? document.documentElement?.lang : '');
  return raw.toLowerCase().startsWith('zh');
}

function escapeMarkdownInline(text: string): string {
  return text.replace(/([\\`*_{}[\]()#+\-.!<>|])/gu, '\\$1');
}

function formatBlameTimestamp(authorTimeMs: number, locale?: string): string {
  if (!Number.isFinite(authorTimeMs) || authorTimeMs <= 0) return '';
  try {
    return new Intl.DateTimeFormat(isChineseLocale(locale) ? 'zh-CN' : 'en-US', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(authorTimeMs));
  } catch {
    return new Date(authorTimeMs).toISOString().slice(0, 16).replace('T', ' ');
  }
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

export function formatInlineGitBlameHoverMarkdown(
  blame: GitLineBlame,
  nowMs: number = Date.now(),
  locale?: string,
  options?: { readonly copyCommandId?: string; readonly openDiffCommandId?: string },
): string {
  const zh = isChineseLocale(locale);
  if (blame.uncommitted) {
    return zh
      ? '**Git Blame** · 未提交更改\n\n当前行包含本地未提交的修改。'
      : '**Git Blame** · Uncommitted changes\n\nThis line contains local uncommitted edits.';
  }

  const author = escapeMarkdownInline(blame.author.trim() || (zh ? '未知作者' : 'Unknown'));
  const relTime = formatRelativeBlameTime(blame.authorTimeMs, nowMs, locale);
  const absTime = formatBlameTimestamp(blame.authorTimeMs, locale);
  const timePart = relTime && absTime ? `${relTime} (${absTime})` : relTime || absTime;
  const summary = escapeMarkdownInline(blame.summary.replace(/\s+/gu, ' ').trim());

  const lines: string[] = [
    `**Git Blame** · \`${blame.shortOid}\``,
    '',
    timePart ? `${author} · ${timePart}` : author,
  ];
  if (summary) {
    lines.push('', summary);
  }
  const oidArg = encodeURIComponent(JSON.stringify([blame.oid]));
  const actionLinks: string[] = [];
  if (options?.copyCommandId) {
    actionLinks.push(
      `[${zh ? '复制 Hash' : 'Copy Hash'}](command:${options.copyCommandId}?${oidArg})`,
    );
  }
  if (options?.openDiffCommandId) {
    actionLinks.push(
      `[${zh ? '查看提交 Diff' : 'View Commit Diff'}](command:${options.openDiffCommandId}?${oidArg})`,
    );
  }
  const suffix = actionLinks.length > 0 ? ` · ${actionLinks.join(' · ')}` : '';
  lines.push('', `\`${blame.oid}\`${suffix}`);
  return lines.join('\n');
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
  readonly onOpenCommitDiff?: (oid: string) => void;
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
      const activeLineBlameByModel = new WeakMap<
        Monaco.editor.ITextModel,
        { readonly versionId: number; readonly lineNumber: number; readonly blame: GitLineBlame }
      >();

      const copyCmdSub =
        typeof ctx.monaco.editor?.registerCommand === 'function'
          ? ctx.monaco.editor.registerCommand(COPY_OID_COMMAND_ID, (_accessor, oid?: unknown) => {
              if (typeof oid !== 'string' || !oid) return;
              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                void navigator.clipboard.writeText(oid).catch(() => {});
              }
            })
          : undefined;

      const openDiffCmdSub =
        typeof ctx.monaco.editor?.registerCommand === 'function'
          ? ctx.monaco.editor.registerCommand(
              OPEN_COMMIT_DIFF_COMMAND_ID,
              (_accessor, oid?: unknown) => {
                if (typeof oid !== 'string' || !oid) return;
                if (options.onOpenCommitDiff) {
                  options.onOpenCommitDiff(oid);
                  return;
                }
                if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                  window.dispatchEvent(
                    new CustomEvent(OPEN_COMMIT_DIFF_EVENT, { detail: { oid } }),
                  );
                }
              },
            )
          : undefined;

      const hoverSub =
        typeof ctx.monaco.languages?.registerHoverProvider === 'function'
          ? ctx.monaco.languages.registerHoverProvider('*', {
              provideHover(model, position) {
                const entry = activeLineBlameByModel.get(model);
                if (!entry || entry.lineNumber !== position.lineNumber) return null;
                const version = typeof model.getVersionId === 'function' ? model.getVersionId() : 0;
                if (version !== entry.versionId) return null;
                const maxCol =
                  typeof model.getLineMaxColumn === 'function'
                    ? model.getLineMaxColumn(position.lineNumber)
                    : 1;
                // Only show the commit card when hovering near/on the end-of-line blame hint
                // so normal LSP symbol hovers mid-line stay clean and uncluttered.
                if (position.column < Math.max(1, maxCol - 1)) return null;
                return {
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: Math.max(1, maxCol - 1),
                    endLineNumber: position.lineNumber,
                    endColumn: maxCol,
                  },
                  contents: [
                    {
                      value: formatInlineGitBlameHoverMarkdown(entry.blame, Date.now(), undefined, {
                        copyCommandId: copyCmdSub ? COPY_OID_COMMAND_ID : undefined,
                        openDiffCommandId: openDiffCmdSub ? OPEN_COMMIT_DIFF_COMMAND_ID : undefined,
                      }),
                      isTrusted: true,
                    },
                  ],
                };
              },
            })
          : undefined;

      const mountSub = ctx.onDidMountEditor((editor) => {
        let decorations: Monaco.editor.IEditorDecorationsCollection | undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let inflight: AbortController | undefined;
        let contentSub: Monaco.IDisposable | undefined;
        let lastBoundModel: Monaco.editor.ITextModel | null = null;
        let disposed = false;
        const lineCache = new Map<string, GitLineBlame | null>();

        const ensureCollection = (): Monaco.editor.IEditorDecorationsCollection | undefined => {
          if (decorations) return decorations;
          if (typeof editor.createDecorationsCollection !== 'function') return undefined;
          decorations = editor.createDecorationsCollection();
          return decorations;
        };

        const clearDecorations = () => {
          if (lastBoundModel) {
            activeLineBlameByModel.delete(lastBoundModel);
          }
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
          const versionId = typeof model.getVersionId === 'function' ? model.getVersionId() : 0;
          activeLineBlameByModel.set(model, { versionId, lineNumber, blame });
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
          if (lastBoundModel) {
            activeLineBlameByModel.delete(lastBoundModel);
          }
          contentSub?.dispose();
          contentSub = undefined;
          lineCache.clear();
          const model = editor.getModel();
          lastBoundModel = model && !model.isDisposed() ? model : null;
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
            lastBoundModel = null;
          },
        };
      });

      return {
        dispose() {
          mountSub.dispose();
          hoverSub?.dispose();
          copyCmdSub?.dispose();
          openDiffCmdSub?.dispose();
          nonGitProjects.clear();
          releaseBlameStyles();
        },
      };
    },
  };
}

export const inlineGitBlameExtension: MonacoClientExtension = createInlineGitBlameExtension();

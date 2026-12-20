/**
 * @file 提供 Git 文件阅读器的源码高亮视口与 Markdown 预览视口组件。
 * @implementation 封装 Shiki 语法高亮、逐行搜索高亮标记、Markdown Frontmatter 展示与滚动位置恢复。
 * @updated 2026-12-04T06:38:00Z
 */
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { loadCodeHighlighter, Markdown, type HighlightResult } from '@atelier/markdown';
import { readMarkdownFrontmatter } from '@components/markdown-frontmatter';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { languageForPath } from '../diff';
import type { GitReaderScroll } from './reader-helpers';
import {
  clearDomMatches,
  highlightDomMatches,
  setActiveDomMatch,
  splitLineTokensWithMatches,
  type LineMatch,
} from './search';

type TokenStyle = CSSProperties & {
  '--git-token-light'?: string;
  '--git-token-dark'?: string;
};

function SearchableLine({
  text,
  tokens,
  matches,
  activeMatchIndex,
}: {
  text: string;
  tokens: HighlightResult['tokens'][number] | undefined;
  matches: readonly LineMatch[];
  activeMatchIndex: number;
}) {
  const slices = splitLineTokensWithMatches(text, tokens, matches);
  return slices.map((slice, index) => {
    const inner = slice.htmlStyle ? (
      <span
        className="git-syntax-token"
        style={
          {
            '--git-token-light': slice.htmlStyle.color,
            '--git-token-dark': slice.htmlStyle['--shiki-dark'],
          } as TokenStyle
        }
      >
        {slice.content}
      </span>
    ) : (
      slice.content
    );
    if (slice.matchIndex !== undefined) {
      return (
        <mark
          key={index}
          className="git-search-match"
          data-git-search-mark={slice.matchIndex}
          data-active={slice.matchIndex === activeMatchIndex ? 'true' : undefined}
        >
          {inner}
        </mark>
      );
    }
    return <Fragment key={index}>{inner}</Fragment>;
  });
}

export function SourceViewport({
  path,
  lines,
  position,
  onScroll,
  code,
  wordWrap,
  matchesByLine,
  activeMatchIndex,
  searchActive,
  initialLine,
  initialLineSeq,
}: {
  path: string;
  lines: readonly string[];
  position?: GitReaderScroll;
  onScroll: (position: GitReaderScroll) => void;
  code: RefObject<HTMLElement | null>;
  wordWrap: boolean;
  matchesByLine: ReadonlyMap<number, LineMatch[]>;
  activeMatchIndex: number;
  searchActive: boolean;
  initialLine?: number;
  initialLineSeq?: number;
}) {
  const { t } = useUiTranslation('git');
  const viewport = useRef<HTMLDivElement>(null);
  const initial = useRef(position);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    if (initialLine && initialLine > 0 && lines.length > 0) {
      const clampedLine = Math.min(initialLine, lines.length);
      const lineHeight = el.scrollHeight / Math.max(lines.length, 1);
      const targetTop = Math.max(
        0,
        Math.round((clampedLine - 1) * lineHeight - el.clientHeight / 3),
      );
      el.scrollTo({ top: targetTop, left: 0 });
      return;
    }
    if (initial.current) el.scrollTo(initial.current);
  }, [initialLine, initialLineSeq, lines.length]);

  const source = useMemo(() => lines.join('\n'), [lines]);
  const numbers = useMemo(() => lines.map((_, index) => index + 1).join('\n'), [lines]);
  const [highlight, setHighlight] = useState<{ text: string; tokens: HighlightResult['tokens'] }>();
  useEffect(() => {
    const languageId = languageForPath(path);
    if (!languageId || source.length > 80_000 || lines.length > 3000) return;
    let active = true;
    void loadCodeHighlighter()
      .then((highlighter) => {
        const language = highlighter.getSupportedLanguages().find((item) => item === languageId);
        if (!active || !language) return;
        const receive = ({ tokens }: HighlightResult) => {
          if (active) setHighlight({ text: source, tokens });
        };
        const cached = highlighter.highlight(
          { code: source, language, themes: highlighter.getThemes() },
          receive,
        );
        if (cached) receive(cached);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [path, source, lines.length]);

  useEffect(() => {
    if (!searchActive) return;
    const activeEl = viewport.current?.querySelector<HTMLElement>('mark[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [searchActive, activeMatchIndex, matchesByLine]);

  const activeTokens = highlight?.text === source ? highlight.tokens : undefined;

  return (
    <div
      className="git-reader-viewport"
      ref={viewport}
      role="region"
      tabIndex={0}
      aria-label={t('diff.fileReader')}
      onScroll={({ currentTarget }) => {
        onScroll({ top: currentTarget.scrollTop, left: currentTarget.scrollLeft });
      }}
    >
      <div className="git-reader-source" data-wrap={wordWrap ? 'true' : undefined}>
        {!wordWrap ? (
          <pre className="git-reader-numbers" aria-hidden="true">
            {numbers}
          </pre>
        ) : null}
        <pre className="git-reader-code">
          <code ref={code}>
            {lines.map((line, index) => {
              const lineMatches = matchesByLine.get(index) ?? [];
              const tokens = activeTokens?.[index];
              const renderedLine = (
                <SearchableLine
                  text={line}
                  tokens={tokens}
                  matches={lineMatches}
                  activeMatchIndex={activeMatchIndex}
                />
              );
              if (wordWrap) {
                return (
                  <Fragment key={index}>
                    {index > 0 ? '\n' : null}
                    <span className="git-reader-wrap-line" data-line={index + 1}>
                      {renderedLine}
                    </span>
                  </Fragment>
                );
              }
              return (
                <Fragment key={index}>
                  {index > 0 ? '\n' : null}
                  {renderedLine}
                </Fragment>
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}

export function MarkdownPreviewViewport({
  text,
  position,
  onScroll,
  searchQuery,
  caseSensitive,
  activeMatchIndex,
  onMatchCountChange,
}: {
  text: string;
  position?: GitReaderScroll;
  onScroll: (position: GitReaderScroll) => void;
  searchQuery: string;
  caseSensitive: boolean;
  activeMatchIndex: number;
  onMatchCountChange: (count: number) => void;
}) {
  const { t, locale } = useUiTranslation('git');
  const viewport = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const initial = useRef(position);
  useLayoutEffect(() => {
    if (initial.current) viewport.current?.scrollTo(initial.current);
  }, []);

  const frontmatter = useMemo(() => readMarkdownFrontmatter(text), [text]);
  const body = frontmatter ? frontmatter.body : text;

  useLayoutEffect(() => {
    const container = previewRef.current;
    if (!container) return;
    const count = highlightDomMatches(container, searchQuery, caseSensitive);
    onMatchCountChange(count);
    return () => {
      clearDomMatches(container);
    };
  }, [text, searchQuery, caseSensitive, onMatchCountChange]);

  useEffect(() => {
    const container = previewRef.current;
    if (!container || !searchQuery) return;
    const activeEl = setActiveDomMatch(container, activeMatchIndex);
    activeEl?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [searchQuery, activeMatchIndex, text, caseSensitive]);

  return (
    <div
      className="git-reader-viewport"
      ref={viewport}
      role="region"
      tabIndex={0}
      aria-label={t('diff.fileReader')}
      onScroll={({ currentTarget }) => {
        onScroll({ top: currentTarget.scrollTop, left: currentTarget.scrollLeft });
      }}
    >
      <div className="git-reader-preview" ref={previewRef}>
        {frontmatter ? (
          <section className="markdown-metadata" aria-label={t('diff.metadata')}>
            <h2>{t('diff.metadata')}</h2>
            <dl>
              {frontmatter.fields.map(({ key, value, structured }, index) => (
                <div key={index}>
                  <dt>{key}</dt>
                  <dd>{structured ? <pre>{value}</pre> : value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}
        {body.trim() ? (
          <Markdown
            text={body}
            locale={locale}
            onCopyText={writeClipboardText}
            className="markdown-body git-reader-markdown"
          />
        ) : frontmatter ? (
          <p className="git-reader-empty-body">{t('diff.emptyMarkdownBody')}</p>
        ) : null}
      </div>
    </div>
  );
}

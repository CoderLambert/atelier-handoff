/**
 * @file 展示 Git 文件和提交的差异预览。
 * @implementation 支持行内和左右布局、文件卡片操作及按语言延迟加载高亮，为特殊格式保留原始补丁回退。
 * @updated 2026-12-29T00:32:00-08:00
 */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown, Columns2, FileCode2, List } from 'lucide-react';
import { Button } from '@components/ui/button';
import { loadCodeHighlighter, type HighlightResult } from '@atelier/markdown';
import { useUiTranslation } from '@/i18n';
import {
  describeGitPatch,
  splitDiffRows,
  type GitDiffHunk,
  type GitDiffLine,
  type PatchFile,
} from './diff-model';
import { AppTooltip } from '@components/ui/tooltip';

const aliases: Readonly<Record<string, string>> = {
  cjs: 'javascript',
  cts: 'typescript',
  h: 'c',
  hpp: 'cpp',
  mjs: 'javascript',
  mts: 'typescript',
  'code-workspace': 'jsonc',
};

export function languageForPath(path: string) {
  const name = path.split('/').at(-1)?.toLowerCase() ?? '';
  if (/^(?:dockerfile|containerfile)(?:\.|$)/u.test(name)) return 'dockerfile';
  if (name === 'makefile' || name === 'gnumakefile') return 'make';
  if (name === '.gitattributes' || name === '.gitconfig') return 'ini';
  const extension = name.includes('.') ? (name.split('.').at(-1) ?? '') : '';
  return aliases[extension] ?? extension;
}

type Tokens = HighlightResult['tokens'];
type TokenStyle = CSSProperties & {
  '--git-token-light'?: string;
  '--git-token-dark'?: string;
};

function useHunkTokens(path: string | undefined, lines: GitDiffLine[]) {
  const [highlight, setHighlight] = useState<{
    path: string;
    lines: GitDiffLine[];
    old?: Tokens;
    new?: Tokens;
  }>();
  useEffect(() => {
    if (!path) return;
    const candidate = languageForPath(path);
    if (!candidate) return;
    let active = true;
    void loadCodeHighlighter()
      .then((highlighter) => {
        if (!active) return;
        const language = highlighter.getSupportedLanguages().find((item) => item === candidate);
        if (!language) return;
        for (const side of ['old', 'new'] as const) {
          const source = lines
            .filter((line) => (side === 'old' ? line.oldLine : line.newLine) !== null)
            .map((line) => line.text.replace(/\r$/u, ''))
            .join('\n');
          if (!source) continue;
          const receive = ({ tokens }: HighlightResult) => {
            if (!active) return;
            setHighlight((current) => ({
              ...(current?.path === path && current.lines === lines ? current : { path, lines }),
              [side]: tokens,
            }));
          };
          const cached = highlighter.highlight(
            { code: source, language, themes: highlighter.getThemes() },
            receive,
          );
          if (cached) receive(cached);
        }
      })
      .catch(() => {
        // Plain text is already available if the tokenizer cannot load.
      });
    return () => {
      active = false;
    };
  }, [path, lines]);

  return highlight?.path === path && highlight?.lines === lines ? highlight : undefined;
}

export function HighlightedLine({
  text,
  tokens,
}: {
  text: string;
  tokens: Tokens[number] | undefined;
}) {
  if (!tokens?.length) return text;
  return tokens.map(({ content, htmlStyle }, index) => {
    const style: TokenStyle = {
      '--git-token-light': htmlStyle?.color,
      '--git-token-dark': htmlStyle?.['--shiki-dark'],
    };
    return (
      <span key={index} className="git-syntax-token" style={style}>
        {content}
      </span>
    );
  });
}

function DiffLineContent({ line, tokens }: { line: GitDiffLine; tokens?: Tokens[number] }) {
  const { t } = useUiTranslation('inspector');
  const crlf = line.text.endsWith('\r');
  return (
    <>
      <code>
        <HighlightedLine text={crlf ? line.text.slice(0, -1) : line.text} tokens={tokens} />
      </code>
      {crlf ? (
        <AppTooltip content={t('diff.crlf')} side="top">
          <span className="git-line-note">␍</span>
        </AppTooltip>
      ) : null}
      {line.noFinalNewline ? (
        <span className="git-line-note">{t('diff.noFinalNewline')}</span>
      ) : null}
    </>
  );
}

function SplitPatchHunk({ hunk, path }: { hunk: GitDiffHunk; path: string | undefined }) {
  const tokens = useHunkTokens(path, hunk.lines);
  const rows: Array<{
    before: ReturnType<typeof splitDiffRows>[number]['before'];
    after: ReturnType<typeof splitDiffRows>[number]['after'];
    beforeTokens: NonNullable<NonNullable<typeof tokens>['old']>[number] | undefined;
    afterTokens: NonNullable<NonNullable<typeof tokens>['new']>[number] | undefined;
  }> = [];
  let beforeOffset = 0;
  let afterOffset = 0;
  for (const { before, after } of splitDiffRows(hunk.lines)) {
    const beforeTokens = before ? tokens?.old?.[beforeOffset] : undefined;
    const afterTokens = after ? tokens?.new?.[afterOffset] : undefined;
    if (before) beforeOffset++;
    if (after) afterOffset++;
    rows.push({ before, after, beforeTokens, afterTokens });
  }
  return (
    <tbody>
      <tr className="git-diff-hunk">
        <td colSpan={4}>{hunk.header}</td>
      </tr>
      {rows.map(({ before, after, beforeTokens, afterTokens }, index) => {
        return (
          <tr className="git-diff-split-row" key={index}>
            <td className="git-diff-number" data-kind={before?.kind}>
              {before?.oldLine}
            </td>
            <td className="git-diff-text" data-kind={before?.kind}>
              {before && <DiffLineContent line={before} tokens={beforeTokens} />}
            </td>
            <td className="git-diff-number" data-kind={after?.kind}>
              {after?.newLine}
            </td>
            <td className="git-diff-text" data-kind={after?.kind}>
              {after && <DiffLineContent line={after} tokens={afterTokens} />}
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}

function PatchHunk({ hunk, path }: { hunk: GitDiffHunk; path: string | undefined }) {
  const { t } = useUiTranslation('inspector');
  const tokens = useHunkTokens(path, hunk.lines);
  const rows: Array<{
    line: GitDiffHunk['lines'][number];
    previous: NonNullable<NonNullable<typeof tokens>['old']>[number] | undefined;
    next: NonNullable<NonNullable<typeof tokens>['new']>[number] | undefined;
  }> = [];
  let oldIndex = 0;
  let newIndex = 0;
  for (const line of hunk.lines) {
    const previous = line.oldLine === null ? undefined : tokens?.old?.[oldIndex];
    const next = line.newLine === null ? undefined : tokens?.new?.[newIndex];
    if (line.oldLine !== null) oldIndex++;
    if (line.newLine !== null) newIndex++;
    rows.push({ line, previous, next });
  }
  return (
    <tbody>
      <tr className="git-diff-hunk">
        <td colSpan={4}>{hunk.header}</td>
      </tr>
      {rows.map(({ line, previous, next }, index) => {
        return (
          <tr className="git-diff-line" data-kind={line.kind} key={index}>
            <td className="git-diff-number">{line.oldLine}</td>
            <td className="git-diff-number">{line.newLine}</td>
            <td className="git-diff-sign" aria-label={t(`diff.${line.kind}`)}>
              {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
            </td>
            <td className="git-diff-text">
              <DiffLineContent line={line} tokens={line.kind === 'removed' ? previous : next} />
            </td>
          </tr>
        );
      })}
    </tbody>
  );
}

export interface PatchFileCardProps {
  file: PatchFile;
  filename?: string;
  highlight?: boolean;
  collapsible?: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  split?: boolean;
  actions?: ReactNode;
  hideHeader?: boolean;
}

export function PatchFileCard({
  file,
  filename,
  highlight = true,
  collapsible = false,
  isCollapsed = false,
  onToggleCollapse,
  split = false,
  actions,
  hideHeader = false,
}: PatchFileCardProps) {
  const { t, locale } = useUiTranslation('git');
  const { t: diff } = useUiTranslation('inspector');
  const format = new Intl.NumberFormat(locale);
  const toggleLabel = t(isCollapsed ? 'diff.expandFile' : 'diff.collapseFile');
  const headerLabel = filename ?? (collapsible ? t('diff.rawPatchSection') : undefined);
  const name = headerLabel ? (
    <AppTooltip content={headerLabel} side="top">
      <span className="git-patch-name">
        <FileCode2 aria-hidden="true" />
        <span className="truncate">{headerLabel}</span>
      </span>
    </AppTooltip>
  ) : null;
  const Hunk = split ? SplitPatchHunk : PatchHunk;

  return (
    <div className="git-patch">
      {!hideHeader && (headerLabel || file.kind === 'text') ? (
        <header className="git-patch-heading">
          {collapsible && headerLabel ? (
            <AppTooltip content={toggleLabel} side="top">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="git-patch-toggle"

                aria-expanded={!isCollapsed}
                aria-label={t('diff.fileAction', { action: toggleLabel, path: headerLabel })}
                onClick={onToggleCollapse}
              >
                <ChevronDown aria-hidden="true" data-collapsed={isCollapsed} />
                {name}
              </Button>
            </AppTooltip>
          ) : (
            name
          )}
          {file.kind === 'text' ? (
            <div className="git-patch-stats flex items-center gap-2">
              <span
                className="git-diff-added text-xs"
                aria-label={diff('diff.addedLines', { count: file.added })}
              >
                +{format.format(file.added)}
              </span>
              <span
                className="git-diff-removed text-xs"
                aria-label={diff('diff.removedLines', { count: file.removed })}
              >
                −{format.format(file.removed)}
              </span>
            </div>
          ) : null}
          {actions}
        </header>
      ) : null}
      {isCollapsed ? null : file.kind === 'raw' ? (
        <>
          {file.binary ? <p className="git-feedback">{t('diff.binary')}</p> : null}
          <pre className="git-patch-raw">
            {file.text.split('\n').map((line, i) => {
              const kind =
                line.startsWith('+') && !line.startsWith('+++')
                  ? 'added'
                  : line.startsWith('-') && !line.startsWith('---')
                    ? 'removed'
                    : undefined;
              return kind ? (
                <span key={i} className="git-raw-line" data-kind={kind}>
                  {line + '\n'}
                </span>
              ) : (
                line + '\n'
              );
            })}
          </pre>
        </>
      ) : (
        <>
          {file.metadata.length ? (
            <pre className="git-patch-raw">{file.metadata.join('\n')}</pre>
          ) : null}
          <table
            className={split ? 'git-diff-table git-diff-table-split' : 'git-diff-table'}
            aria-label={filename}
          >
            {split ? (
              <>
                <colgroup>
                  <col className="git-diff-number-column" />
                  <col />
                </colgroup>
                <colgroup>
                  <col className="git-diff-number-column" />
                  <col />
                </colgroup>
              </>
            ) : (
              <colgroup>
                <col className="git-diff-number-column" />
                <col className="git-diff-number-column" />
                <col className="git-diff-sign-column" />
                <col />
              </colgroup>
            )}
            {split ? (
              <thead>
                <tr>
                  <th colSpan={2} scope="colgroup">
                    {t('diff.before')}
                  </th>
                  <th colSpan={2} scope="colgroup">
                    {t('diff.after')}
                  </th>
                </tr>
              </thead>
            ) : (
              <thead className="sr-only">
                <tr>
                  <th scope="col">{diff('diff.oldLine')}</th>
                  <th scope="col">{diff('diff.newLine')}</th>
                  <th scope="col">{t('diff.change')}</th>
                  <th scope="col">{t('diff.content')}</th>
                </tr>
              </thead>
            )}
            {file.hunks.map((hunk, hunkIndex) => (
              <Hunk key={hunkIndex} hunk={hunk} path={highlight ? file.path : undefined} />
            ))}
          </table>
        </>
      )}
    </div>
  );
}

export function GitPatch({ text, path, split }: { text: string; path?: string; split?: boolean }) {
  const { t } = useUiTranslation('git');
  const files = useMemo(() => describeGitPatch(text, path), [text, path]);
  const highlight = text.length <= 96_000;
  return (
    <div className="git-diff-code" role="region" aria-label={t('diff.preview')} tabIndex={0}>
      {files.map((file, index) => {
        const filename = !path || files.length > 1 ? file.path : undefined;
        return (
          <PatchFileCard
            key={file.path ? `${index}:${file.path}` : index}
            file={file}
            filename={filename}
            highlight={highlight}
            split={split}
          />
        );
      })}
    </div>
  );
}

export function GitDiffLayoutButton({ split, onToggle }: { split: boolean; onToggle: () => void }) {
  const { t } = useUiTranslation('git');
  const label = t(split ? 'diff.inline' : 'diff.split');
  const Icon = split ? List : Columns2;
  return (
    <AppTooltip content={label} side="top">
      <Button
        type="button"
        size="icon-xs"
        variant={split ? 'secondary' : 'ghost'}

        aria-label={label}
        onClick={onToggle}
      >
        <Icon aria-hidden="true" />
      </Button>
    </AppTooltip>
  );
}

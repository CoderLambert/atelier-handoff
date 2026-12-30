/**
 * @file 提供宿主与插件共享的通用代码差异块（DiffBlock）原语组件与 Unified Diff 解析器。
 * @implementation 位于 frontend/src/components/code/ 以遵守 no-app-to-feature-internals 边界，支持 Unified/Split 布局切换、严格 hunk 行数边界解析、行号渲染与超长补丁降级。
 * @updated 2026-12-29T23:10:00-08:00
 */
import { useMemo, useState } from 'react';
import { useUiTranslation } from '@/i18n';
import { Button } from '../ui/button';
import { cn } from '../ui/utils';
import { AppTooltip } from '@components/ui/tooltip';

export interface UnifiedDiffLine {
  readonly kind: 'added' | 'removed' | 'context';
  readonly oldLine?: number;
  readonly newLine?: number;
  readonly text: string;
}

export interface UnifiedDiffHunk {
  readonly header: string;
  readonly oldStart: number;
  readonly newStart: number;
  readonly lines: readonly UnifiedDiffLine[];
}

export interface ParsedUnifiedDiff {
  readonly hunks: readonly UnifiedDiffHunk[];
  readonly additions: number;
  readonly deletions: number;
  readonly oldPath?: string;
  readonly newPath?: string;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;
const MAX_RENDERED_LINES = 2400;

export function parseUnifiedDiff(diff: string): ParsedUnifiedDiff {
  const normalized = diff.replace(/\r\n/gu, '\n').replace(/\n$/u, '');
  if (!normalized) {
    return { hunks: [], additions: 0, deletions: 0 };
  }
  const rawLines = normalized.split('\n');
  const hunks: UnifiedDiffHunk[] = [];
  let current: {
    header: string;
    oldStart: number;
    newStart: number;
    lines: UnifiedDiffLine[];
  } | null = null;
  let oldLine = 0;
  let newLine = 0;
  let oldRemaining = 0;
  let newRemaining = 0;
  let additions = 0;
  let deletions = 0;
  let oldPath: string | undefined;
  let newPath: string | undefined;

  for (const raw of rawLines) {
    if (!current) {
      if (raw.startsWith('--- ') && !oldPath) {
        const candidate = raw.slice(4).trim().replace(/^a\//u, '');
        if (candidate && candidate !== '/dev/null') oldPath = candidate;
        continue;
      }
      if (raw.startsWith('+++ ') && !newPath) {
        const candidate = raw.slice(4).trim().replace(/^b\//u, '');
        if (candidate && candidate !== '/dev/null') newPath = candidate;
        continue;
      }
    }
    const hunkMatch = HUNK_HEADER_RE.exec(raw);
    if (hunkMatch) {
      if (current) hunks.push(current);
      oldLine = Number(hunkMatch[1]);
      oldRemaining = hunkMatch[2] !== undefined ? Number(hunkMatch[2]) : 1;
      newLine = Number(hunkMatch[3]);
      newRemaining = hunkMatch[4] !== undefined ? Number(hunkMatch[4]) : 1;
      current = { header: raw, oldStart: oldLine, newStart: newLine, lines: [] };
      continue;
    }
    if (!current) continue;
    if (raw.startsWith('\\ No newline')) continue;
    if (raw.startsWith('diff --git ') || (oldRemaining <= 0 && newRemaining <= 0)) {
      hunks.push(current);
      current = null;
      continue;
    }
    if (raw.startsWith('+')) {
      current.lines.push({ kind: 'added', newLine: newLine++, text: raw.slice(1) });
      newRemaining -= 1;
      additions += 1;
    } else if (raw.startsWith('-')) {
      current.lines.push({ kind: 'removed', oldLine: oldLine++, text: raw.slice(1) });
      oldRemaining -= 1;
      deletions += 1;
    } else if (raw.startsWith(' ') || raw === '') {
      current.lines.push({
        kind: 'context',
        oldLine: oldLine++,
        newLine: newLine++,
        text: raw.startsWith(' ') ? raw.slice(1) : '',
      });
      oldRemaining -= 1;
      newRemaining -= 1;
    }
  }
  if (current) hunks.push(current);

  return { hunks, additions, deletions, oldPath, newPath };
}

interface SplitDiffRow {
  readonly left?: UnifiedDiffLine;
  readonly right?: UnifiedDiffLine;
}

function buildSplitRows(lines: readonly UnifiedDiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line) break;
    if (line.kind === 'context') {
      rows.push({ left: line, right: line });
      i += 1;
      continue;
    }
    const removed: UnifiedDiffLine[] = [];
    const added: UnifiedDiffLine[] = [];
    while (i < lines.length) {
      const next = lines[i];
      if (!next || next.kind !== 'removed') break;
      removed.push(next);
      i += 1;
    }
    while (i < lines.length) {
      const next = lines[i];
      if (!next || next.kind !== 'added') break;
      added.push(next);
      i += 1;
    }
    const count = Math.max(removed.length, added.length);
    for (let k = 0; k < count; k += 1) {
      rows.push({ left: removed[k], right: added[k] });
    }
  }
  return rows;
}

export interface DiffBlockProps {
  readonly diff: string;
  readonly filePath?: string;
  readonly defaultMode?: 'unified' | 'split';
  readonly className?: string;
  readonly labels?: {
    readonly unified?: string;
    readonly split?: string;
    readonly empty?: string;
    readonly truncated?: string;
  };
}

const LINE_TONES: Readonly<Record<UnifiedDiffLine['kind'], string>> = {
  added: 'bg-success-soft text-success',
  removed: 'bg-destructive-soft text-destructive',
  context: '',
};

const LINE_NUM_CLASS =
  'w-10 select-none border-r border-border/50 px-2 text-right align-top text-muted-foreground';

export function DiffBlock({
  diff,
  filePath,
  defaultMode = 'unified',
  className,
  labels,
}: DiffBlockProps) {
  const { t } = useUiTranslation('plugins');
  const [mode, setMode] = useState<'unified' | 'split'>(defaultMode);
  const parsed = useMemo(() => parseUnifiedDiff(diff), [diff]);
  const totalLines = useMemo(
    () => parsed.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0),
    [parsed.hunks],
  );

  if (parsed.hunks.length === 0) {
    return (
      <div
        className={cn(
          'rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground',
          className,
        )}
      >
        {labels?.empty ?? t('diff.empty')}
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/30 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          {filePath ? <span className="truncate font-mono font-medium">{filePath}</span> : null}
          <span className="font-mono text-success">+{parsed.additions}</span>
          <span className="font-mono text-destructive">-{parsed.deletions}</span>
        </div>
        <div className="inline-flex items-center gap-1" role="group">
          <Button
            type="button"
            size="xs"
            variant={mode === 'unified' ? 'secondary' : 'ghost'}
            aria-pressed={mode === 'unified'}
            onClick={() => setMode('unified')}
          >
            {labels?.unified ?? t('diff.unified')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={mode === 'split' ? 'secondary' : 'ghost'}
            aria-pressed={mode === 'split'}
            onClick={() => setMode('split')}
          >
            {labels?.split ?? t('diff.split')}
          </Button>
        </div>
      </div>

      {totalLines > MAX_RENDERED_LINES ? (
        <div className="flex flex-col">
          <div className="border-b border-border/60 bg-muted/20 px-3 py-1.5 text-xs text-muted-foreground">
            {labels?.truncated ?? t('diff.truncated')}
          </div>
          <pre className="max-h-96 overflow-auto p-3 font-mono text-xs whitespace-pre">
            {diff.slice(0, 64_000)}
          </pre>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={cn(
              'w-full border-collapse font-mono text-xs leading-5',
              mode === 'split' && 'table-fixed',
            )}
          >
            {mode === 'split' ? (
              <colgroup>
                <col className="w-10" />
                <col className="w-5" />
                <col style={{ width: 'calc(50% - 60px)' }} />
                <col className="w-10" />
                <col className="w-5" />
                <col style={{ width: 'calc(50% - 60px)' }} />
              </colgroup>
            ) : null}
            {mode === 'split' &&
            parsed.oldPath &&
            parsed.newPath &&
            parsed.oldPath !== parsed.newPath ? (
              <thead>
                <tr className="border-b border-border/70 bg-muted/50 text-2xs font-medium text-muted-foreground">
                  <th
                    colSpan={3}
                    className="border-r-2 border-border px-2.5 py-1 text-left font-mono"
                  >
                    <AppTooltip content={parsed.oldPath}>
                      <span className="block truncate">{parsed.oldPath}</span>
                    </AppTooltip>
                  </th>
                  <th colSpan={3} className="px-2.5 py-1 text-left font-mono">
                    <AppTooltip content={parsed.newPath}>
                      <span className="block truncate">{parsed.newPath}</span>
                    </AppTooltip>
                  </th>
                </tr>
              </thead>
            ) : null}
            <tbody>
              {parsed.hunks.map((hunk, hunkIdx) => (
                <DiffHunkRows key={`${hunkIdx}:${hunk.header}`} hunk={hunk} mode={mode} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DiffHunkRows({
  hunk,
  mode,
}: {
  readonly hunk: UnifiedDiffHunk;
  readonly mode: 'unified' | 'split';
}) {
  const splitRows = useMemo(
    () => (mode === 'split' ? buildSplitRows(hunk.lines) : []),
    [hunk.lines, mode],
  );

  return (
    <>
      <tr className="border-y border-border/50 bg-muted/40 text-muted-foreground">
        <td colSpan={mode === 'split' ? 6 : 4} className="px-2 py-0.5 text-2xs">
          {hunk.header}
        </td>
      </tr>
      {mode === 'unified'
        ? hunk.lines.map((line, idx) => (
            <tr key={idx}>
              <td className={cn(LINE_NUM_CLASS, LINE_TONES[line.kind])}>{line.oldLine ?? ''}</td>
              <td className={cn(LINE_NUM_CLASS, LINE_TONES[line.kind])}>{line.newLine ?? ''}</td>
              <td
                className={cn('w-5 select-none px-1 text-center align-top', LINE_TONES[line.kind])}
              >
                {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
              </td>
              <td className={cn('whitespace-pre px-2 align-top', LINE_TONES[line.kind])}>
                <code>{line.text || ' '}</code>
              </td>
            </tr>
          ))
        : splitRows.map((row, idx) => (
            <tr key={idx}>
              <SplitCell line={row.left} side="old" />
              <SplitCell line={row.right} side="new" />
            </tr>
          ))}
    </>
  );
}

function SplitCell({
  line,
  side,
}: {
  readonly line?: UnifiedDiffLine;
  readonly side: 'old' | 'new';
}) {
  const dividerClass = side === 'old' ? 'border-r-2 border-border' : '';
  if (!line) {
    return <td colSpan={3} className={cn('bg-muted/20', dividerClass)} />;
  }
  return (
    <>
      <td className={cn(LINE_NUM_CLASS, LINE_TONES[line.kind])}>
        {side === 'old' ? (line.oldLine ?? '') : (line.newLine ?? '')}
      </td>
      <td className={cn('w-5 select-none px-1 text-center align-top', LINE_TONES[line.kind])}>
        {line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}
      </td>
      <td
        className={cn(
          'whitespace-pre-wrap [overflow-wrap:anywhere] px-2 align-top',
          dividerClass,
          LINE_TONES[line.kind],
        )}
      >
        <code>{line.text || ' '}</code>
      </td>
    </>
  );
}

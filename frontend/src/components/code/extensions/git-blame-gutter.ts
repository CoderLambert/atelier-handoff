/**
 * @file 提供 Monaco 整文件 Git Blame 边栏装饰构建器与生命周期控制器。
 * @implementation 使用 createDecorationsCollection（禁用已废弃的 deltaDecorations）在每个连续 blame 块起始行渲染作者、短 OID 与时间标签，并提供悬停提交摘要与安全更新/清理接口。
 * @updated 2026-12-29T21:15:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { GitFileBlameBlock } from '@shared/git/git-workbench';

const ZERO_OID_PATTERN = /^0+$/u;
const MAX_AUTHOR_LENGTH = 16;

export type BlameGutterTimeFormatter = (authorTimeMs: number) => string;

export interface BlameGutterOptions {
  readonly formatTime?: BlameGutterTimeFormatter;
}

export interface BlameGutterHandle extends Monaco.IDisposable {
  update(blocks: readonly GitFileBlameBlock[]): void;
}

function defaultFormatTime(authorTimeMs: number): string {
  if (!Number.isFinite(authorTimeMs) || authorTimeMs <= 0) return '';
  try {
    return new Date(authorTimeMs).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

function escapeMarkdown(text: string): string {
  return text.replace(/([\\`*_{}[\]()#+\-.!<>|])/gu, '\\$1');
}

function truncateLabel(text: string, maxLength: number): string {
  const clean = text.replace(/\s+/gu, ' ').trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, maxLength - 1)}…`;
}

export function buildBlameGutterDecorations(
  blocks: readonly GitFileBlameBlock[],
  formatTime: BlameGutterTimeFormatter = defaultFormatTime,
): Monaco.editor.IModelDeltaDecoration[] {
  return blocks.map((block) => {
    const uncommitted = ZERO_OID_PATTERN.test(block.oid);
    const shortOid = block.oid.slice(0, 7);
    const author = truncateLabel(
      block.author || (uncommitted ? 'Uncommitted' : 'Unknown'),
      MAX_AUTHOR_LENGTH,
    );
    const formattedTime = uncommitted ? '' : formatTime(block.authorTimeMs).trim();
    const parts = [author, shortOid, formattedTime].filter(Boolean);
    const content = parts.join(' · ');

    const lineRange =
      block.endLine > block.startLine
        ? `L${block.startLine}-L${block.endLine}`
        : `L${block.startLine}`;
    const hoverLines = uncommitted
      ? [`**Git Blame** · ${lineRange}`, '', `\`${shortOid}\` · Uncommitted changes`]
      : [
          `**Git Blame** · \`${shortOid}\` · ${lineRange}`,
          '',
          formattedTime
            ? `${escapeMarkdown(block.author)} · ${escapeMarkdown(formattedTime)}`
            : escapeMarkdown(block.author),
        ];
    const cleanSummary = block.summary.replace(/\s+/gu, ' ').trim();
    if (cleanSummary && !uncommitted) {
      hoverLines.push('', escapeMarkdown(cleanSummary));
    }

    return {
      range: {
        startLineNumber: block.startLine,
        startColumn: 1,
        endLineNumber: block.startLine,
        endColumn: 1,
      },
      options: {
        isWholeLine: false,
        hoverMessage: {
          value: hoverLines.join('\n'),
        },
        before: {
          content: ` ${content} `,
          inlineClassName: 'atelier-git-blame-gutter',
          cursorStops: 3, // Monaco.editor.InjectedTextCursorStops.None
        },
        stickiness: 1, // Monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
      },
    };
  });
}

export function attachMonacoGitBlameGutter(
  editor: Monaco.editor.IStandaloneCodeEditor,
  blocks: readonly GitFileBlameBlock[],
  options: BlameGutterOptions = {},
): BlameGutterHandle {
  const formatTime = options.formatTime ?? defaultFormatTime;
  const collection = editor.createDecorationsCollection(
    buildBlameGutterDecorations(blocks, formatTime),
  );
  let disposed = false;

  return {
    update(nextBlocks: readonly GitFileBlameBlock[]) {
      if (disposed) return;
      collection.set(buildBlameGutterDecorations(nextBlocks, formatTime));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      collection.clear();
    },
  };
}

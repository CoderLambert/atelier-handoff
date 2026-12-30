/**
 * @file 零依赖、无 XSS 风险的轻量 Markdown 渲染组件，支持 GitHub/OpenAPI 风格 Callout（> [!NOTE] 等）、列表、行内代码与安全链接。
 * @implementation 纯 React 节点解析渲染（不使用 dangerouslySetInnerHTML），同时服务于文档预览（DocView）与接口设计说明预览（DesignView）。
 * @updated 2026-12-20T02:08:00-08:00
 */
import React from 'react';

type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: 'Note',
  tip: 'Tip',
  important: 'Important',
  warning: 'Warning',
  caution: 'Caution',
};

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\/[^\s<>]+$/iu.test(url.trim());
}

/**
 * Render inline markdown (`code`, **bold**, [text](https://...)) into safe React nodes.
 */
export function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: `code`, **bold**, or [label](url)
  const tokenRe = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)/gu;
  let lastIndex = 0;
  let key = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      nodes.push(
        <code key={`c-${key++}`} className="as-md-code">
          {match[1]}
        </code>,
      );
    } else if (match[2] !== undefined) {
      nodes.push(<strong key={`b-${key++}`}>{match[2]}</strong>);
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const href = match[4];
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={`a-${key++}`}
            className="as-md-link"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {match[3]}
          </a>,
        );
      } else {
        nodes.push(match[0]);
      }
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function InlineMarkdown({
  text,
  className,
}: {
  text: string;
  className?: string;
}): React.ReactElement {
  return <span className={className}>{renderInlineMarkdown(text)}</span>;
}

type MdBlock =
  | { kind: 'callout'; callout: CalloutKind; lines: string[] }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'p'; lines: string[] };

function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n?/gu, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Blockquote or GitHub-style Callout (> [!NOTE])
    if (/^>\s?/u.test(trimmed)) {
      const qLines: string[] = [];
      while (i < lines.length && /^>\s?/u.test((lines[i] ?? '').trim())) {
        qLines.push((lines[i] ?? '').trim().replace(/^>\s?/u, ''));
        i += 1;
      }
      const first = (qLines[0] ?? '').trim();
      const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/iu.exec(first);
      if (calloutMatch?.[1]) {
        const callout = calloutMatch[1].toLowerCase() as CalloutKind;
        const bodyLines = qLines.slice(1).filter((l) => l.trim().length > 0);
        blocks.push({ kind: 'callout', callout, lines: bodyLines });
      } else {
        blocks.push({ kind: 'quote', lines: qLines.filter((l) => l.trim().length > 0) });
      }
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/u.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/u.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^[-*]\s+/u, ''));
        i += 1;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/u.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/u.test((lines[i] ?? '').trim())) {
        items.push((lines[i] ?? '').trim().replace(/^\d+\.\s+/u, ''));
        i += 1;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? '').trim();
      if (!cur || /^>\s?/u.test(cur) || /^[-*]\s+/u.test(cur) || /^\d+\.\s+/u.test(cur)) {
        break;
      }
      pLines.push(cur);
      i += 1;
    }
    if (pLines.length > 0) {
      blocks.push({ kind: 'p', lines: pLines });
    }
  }

  return blocks;
}

export function MarkdownText({
  text,
  className = '',
}: {
  text: string;
  className?: string;
}): React.ReactElement | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const blocks = parseMarkdownBlocks(trimmed);

  return (
    <div className={`as-md-root ${className}`.trim()}>
      {blocks.map((block, idx) => {
        if (block.kind === 'callout') {
          return (
            <div key={idx} className="as-md-callout" data-kind={block.callout}>
              <div className="as-md-callout-title">{CALLOUT_LABELS[block.callout]}</div>
              <div className="as-md-callout-body">
                {block.lines.map((line, li) => (
                  <p key={li} className="as-md-p">
                    {renderInlineMarkdown(line)}
                  </p>
                ))}
              </div>
            </div>
          );
        }
        if (block.kind === 'quote') {
          return (
            <blockquote key={idx} className="as-md-quote">
              {block.lines.map((line, li) => (
                <p key={li} className="as-md-p">
                  {renderInlineMarkdown(line)}
                </p>
              ))}
            </blockquote>
          );
        }
        if (block.kind === 'ul') {
          return (
            <ul key={idx} className="as-md-list">
              {block.items.map((item, li) => (
                <li key={li}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.kind === 'ol') {
          return (
            <ol key={idx} className="as-md-list as-md-list-ol">
              {block.items.map((item, li) => (
                <li key={li}>{renderInlineMarkdown(item)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={idx} className="as-md-p">
            {renderInlineMarkdown(block.lines.join(' '))}
          </p>
        );
      })}
    </div>
  );
}

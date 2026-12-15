/**
 * @file 提供面向语音播报（TTS）的 Markdown 纯文本清洗与自然句界分段纯函数。
 * @implementation 去除 Markdown 语法噪声、按策略处理代码块与链接 URL，并将长文本切分为首段低延迟（约 80–120 字）与后续常规段（约 200–300 字）的播报队列。
 * @updated 2026-12-15T12:10:00+08:00
 */
import type { VoiceTtsCodeBlockMode } from './voice-tts.js';

export interface CleanMarkdownForTtsOptions {
  codeBlockMode?: VoiceTtsCodeBlockMode;
  stripLinks?: boolean;
  codeBlockAnnouncement?: string;
}

export interface SplitTtsChunksOptions {
  firstChunkMinChars?: number;
  firstChunkMaxChars?: number;
  chunkMaxChars?: number;
}

const DEFAULT_CODE_BLOCK_ANNOUNCEMENT = '此处包含一段代码。';
const STRONG_BOUNDARY_RE = /[。！？!?；;…]+/gu;
const WEAK_BOUNDARY_RE = /[，,、：:]+/gu;

export function cleanMarkdownForTts(
  markdown: string,
  options: CleanMarkdownForTtsOptions = {},
): string {
  const codeBlockMode = options.codeBlockMode ?? 'skip';
  const stripLinks = options.stripLinks !== false;
  const announcement = options.codeBlockAnnouncement ?? DEFAULT_CODE_BLOCK_ANNOUNCEMENT;

  let text = markdown.replace(/\r\n?/gu, '\n');

  // Remove or announce fenced code blocks (``` or ~~~)
  text = text.replace(
    /(^|\n)[ \t]*(?:```+|~~~+)[^\n]*\n[\s\S]*?(?:\n[ \t]*(?:```+|~~~+)[ \t]*(?=\n|$)|$)/gu,
    (_, prefix: string) =>
      codeBlockMode === 'announce' ? `${prefix}\n${announcement}\n` : `${prefix}\n`,
  );

  // Strip images: ![alt](url) -> alt (or empty)
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/gu, (_, alt: string) => alt.trim());

  // Markdown links: [label](url) -> label (if stripLinks) or label url
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/gu, (_, label: string, url: string) =>
    stripLinks ? label : `${label} ${url}`,
  );

  // Reference-style links: [label][ref] -> label, and drop link definitions [ref]: url
  text = text.replace(/^[ \t]*\[[^\]]+\]:[ \t]+\S+.*$/gmu, '');
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/gu, '$1');

  // Autolinks <https://...> or bare URLs when stripLinks is enabled
  if (stripLinks) {
    text = text.replace(/<https?:\/\/[^>]+>/gu, '');
    text = text.replace(/\bhttps?:\/\/[^\s)）\]】>]+/gu, '');
  } else {
    text = text.replace(/<(https?:\/\/[^>]+)>/gu, '$1');
  }

  // Inline code: remove backticks, keep readable token
  text = text.replace(/`+([^`]+)`+/gu, '$1');

  // Remove HTML tags
  text = text.replace(/<\/?[a-zA-Z][^>]*>/gu, ' ');

  // Remove horizontal rules & table separator lines
  text = text.replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gmu, '');
  text = text.replace(
    /^[ \t]*\|?(?:[ \t]*:?-{2,}:?[ \t]*\|)+[ \t]*:?-{2,}:?[ \t]*\|?[ \t]*$/gmu,
    '',
  );

  // Convert table rows to comma-separated readable cells
  text = text.replace(/^[ \t]*\|(.+)\|[ \t]*$/gmu, (_, row: string) =>
    row
      .split('|')
      .map((cell) => cell.trim())
      .filter(Boolean)
      .join('，'),
  );

  // Strip heading markers, blockquote markers, task list checkboxes, and list bullets
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gmu, '');
  text = text.replace(/^[ \t]*(?:>[ \t]*)+/gmu, '');
  text = text.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\][ \t]+/gmu, '');
  text = text.replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gmu, '');

  // Strip emphasis, bold, strikethrough markers while keeping inner text
  text = text.replace(/(\*\*|__)(.*?)\1/gu, '$2');
  text = text.replace(/~~(.*?)~~/gu, '$1');
  text = text.replace(/(^|[^\w])([*_])([^\s*_](?:.*?[^\s*_])?)\2(?=[^\w]|$)/gu, '$1$3');

  // Unescape common markdown escapes
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!|>~])/gu, '$1');

  // Collapse excess whitespace and blank lines
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter(Boolean)
    .join('\n');

  return text.trim();
}

function splitByPattern(text: string, pattern: RegExp): string[] {
  const parts: string[] = [];
  let cursor = 0;
  pattern.lastIndex = 0;
  let match = pattern.exec(text);
  while (match !== null) {
    const end = match.index + match[0].length;
    const segment = text.slice(cursor, end).trim();
    if (segment) parts.push(segment);
    cursor = end;
    match = pattern.exec(text);
  }
  const rest = text.slice(cursor).trim();
  if (rest) parts.push(rest);
  return parts;
}

function hardSplitUnit(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  // First try splitting on weak punctuation (commas/colons)
  const weakParts = splitByPattern(text, WEAK_BOUNDARY_RE);
  if (weakParts.length > 1) {
    const merged: string[] = [];
    let current = '';
    for (const part of weakParts) {
      if (!current) {
        if (part.length > maxChars) {
          merged.push(...sliceBySpaceOrLength(part, maxChars));
        } else {
          current = part;
        }
      } else if (current.length + part.length <= maxChars) {
        current += part;
      } else {
        merged.push(current);
        if (part.length > maxChars) {
          merged.push(...sliceBySpaceOrLength(part, maxChars));
          current = '';
        } else {
          current = part;
        }
      }
    }
    if (current) merged.push(current);
    return merged;
  }
  return sliceBySpaceOrLength(text, maxChars);
}

function sliceBySpaceOrLength(text: string, maxChars: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > maxChars) {
    let splitAt = rest.lastIndexOf(' ', maxChars);
    if (splitAt < Math.floor(maxChars * 0.5)) {
      splitAt = maxChars;
    }
    const piece = rest.slice(0, splitAt).trim();
    if (piece) out.push(piece);
    rest = rest.slice(splitAt).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export function splitTtsChunks(cleanText: string, options: SplitTtsChunksOptions = {}): string[] {
  const normalized = cleanText.trim();
  if (!normalized) return [];

  const firstMin = Math.max(20, options.firstChunkMinChars ?? 80);
  const firstMax = Math.max(firstMin, options.firstChunkMaxChars ?? 120);
  const regularMax = Math.max(firstMax, options.chunkMaxChars ?? 280);

  // Extract sentence-level units across paragraphs
  const units: string[] = [];
  const paragraphs = normalized
    .split(/\n+/u)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const para of paragraphs) {
    const sentences = splitByPattern(para, STRONG_BOUNDARY_RE);
    for (const sentence of sentences) {
      units.push(sentence);
    }
  }

  const chunks: string[] = [];
  let current = '';

  const currentLimit = () => (chunks.length === 0 ? firstMax : regularMax);

  const flush = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
    current = '';
  };

  for (const unit of units) {
    const limit = currentLimit();
    const pieces = unit.length > limit ? hardSplitUnit(unit, limit) : [unit];
    for (const piece of pieces) {
      const activeLimit = currentLimit();
      if (!current) {
        current = piece;
      } else {
        const separator = /[a-zA-Z0-9]$/.test(current) && /^[a-zA-Z0-9]/.test(piece) ? ' ' : '';
        if (current.length + separator.length + piece.length <= activeLimit) {
          current = `${current}${separator}${piece}`;
        } else {
          flush();
          current = piece;
        }
      }
      // For the first chunk, flush promptly once we reach the target low-latency window
      if (chunks.length === 0 && current.length >= firstMin) {
        flush();
      }
    }
  }

  flush();
  return chunks;
}

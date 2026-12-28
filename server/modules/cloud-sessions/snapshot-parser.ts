/**
 * @file 解析浏览器多标签与 CDP 无障碍快照输出并检测输入框草稿状态。
 * @implementation 提供标签页 ID/URL 解析、支持精确标签过滤的节点 ref 提取、输入框前缀指纹防串扰校验及带重试的语义查找。
 * @updated 2026-12-28T09:45:00Z
 */
import type {
  CloudSessionBrowserDriver,
  EditablePromptInspection,
  EditablePromptState,
} from './types.js';

const PROMPT_FINGERPRINT_LEN = 160;

export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new Error('操作已取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('操作已取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function parseOpenTabResult(text: string): {
  tabId?: string;
  url?: string;
  title?: string;
} {
  const tabIdMatch = /^tabId:\s*([0-9a-f-]{36})\s*$/im.exec(text);
  const urlMatch = /^(?:已打开|当前地址：|url:)\s*(https?:\/\/\S+)/im.exec(text);
  const titleMatch = /^(?:页面标题：|title:)\s*(.*)$/im.exec(text);
  return {
    tabId: tabIdMatch?.[1],
    url: urlMatch?.[1],
    title: titleMatch?.[1]?.trim(),
  };
}

export function parseSnapshotUrl(text: string): string | undefined {
  const match = /^(?:url:|当前地址：|已打开)\s*(https?:\/\/\S+)/im.exec(text);
  return match?.[1];
}

export function isStalePageRefError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('该页面引用已失效');
}

function normalizePromptText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function extractEditableSubtreeText(snapshotText: string): string {
  const parts: string[] = [];
  for (const line of snapshotText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('url:') || trimmed.startsWith('title:')) continue;
    const valueMatch = /\bvalue=("(?:[^"\\]|\\.)*")/.exec(trimmed);
    if (valueMatch?.[1]) {
      try {
        const parsed = JSON.parse(valueMatch[1]) as unknown;
        if (typeof parsed === 'string' && parsed.trim()) parts.push(parsed);
      } catch {
        /* ignore malformed quoted value */
      }
    }
    const textMatch = /^-\s+text\s+("(?:[^"\\]|\\.)*")/.exec(trimmed);
    if (textMatch?.[1]) {
      try {
        const parsed = JSON.parse(textMatch[1]) as unknown;
        if (typeof parsed === 'string' && parsed.trim()) parts.push(parsed);
      } catch {
        /* ignore malformed quoted text */
      }
    }
  }
  return normalizePromptText(parts.join(' '));
}

function extractSnapshotLineLabel(line: string): string | undefined {
  const labelMatch = /^\s*-\s+\S+\s+("(?:[^"\\]|\\.)*")\s+\[ref=/.exec(line);
  if (!labelMatch?.[1]) return undefined;
  try {
    const parsed = JSON.parse(labelMatch[1]) as unknown;
    return typeof parsed === 'string' ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function parseSnapshotFirstMatch(
  text: string,
  options?: { exactName?: string },
): { ref?: string; line?: string } {
  if (text.includes('(no matching elements)')) return {};
  const expectedExact = options?.exactName?.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const line of text.split('\n')) {
    if (line.includes('[disabled]')) continue;
    const match = /\[ref=(r[1-9]\d*-[1-9]\d*)\]/.exec(line);
    if (!match?.[1]) continue;
    if (expectedExact) {
      const actualLabel = extractSnapshotLineLabel(line)?.replace(/\s+/g, ' ').trim().toLowerCase();
      if (actualLabel !== expectedExact) continue;
    }
    return { ref: match[1], line };
  }
  return {};
}

export function parseSnapshotFirstRef(text: string): string | undefined {
  return parseSnapshotFirstMatch(text).ref;
}

export function matchesAnyPattern(
  line: string | undefined,
  patterns: readonly RegExp[] | undefined,
): boolean {
  if (!line || !patterns?.length) return false;
  // Strip textbox draft value="..." so user prompts quoting "问问 Gemini"/"Ask Gemini" do not spoof mode detection.
  const labelOnly = line.replace(/\bvalue="(?:[^"\\]|\\.)*"/g, '');
  return patterns.some((pattern) => pattern.test(labelOnly));
}

export function snapshotMatchesAnyLinePattern(
  snapshotText: string | undefined,
  patterns: readonly RegExp[] | undefined,
): boolean {
  if (!snapshotText || !patterns?.length || snapshotText.includes('(no matching elements)')) {
    return false;
  }
  for (const line of snapshotText.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('- ')) continue;
    if (matchesAnyPattern(trimmed, patterns)) return true;
  }
  return false;
}

export async function inspectEditablePrompt(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  inputRef: string,
  promptText: string,
  signal?: AbortSignal,
): Promise<EditablePromptInspection> {
  try {
    const snap = await driver.invoke(
      {
        name: 'browser_snapshot',
        tabId,
        args: { rootRef: inputRef, maxNodes: 80 },
      },
      signal,
    );
    const snapText = snap.text ?? '';
    // snapshotAccessibilityTree(rootRef) clears prior revision refs and mints a fresh ref for the root node.
    const refreshedRef = parseSnapshotFirstRef(snapText);
    const existing = extractEditableSubtreeText(snapText);
    if (!existing) return { state: 'empty', refreshedRef };
    const targetNorm = normalizePromptText(promptText);
    const fingerprint = targetNorm.slice(0, PROMPT_FINGERPRINT_LEN);
    if (fingerprint && existing.startsWith(fingerprint)) {
      return { state: 'already_present', refreshedRef };
    }
    return { state: 'has_other_text', refreshedRef };
  } catch {
    // Graceful fallback when rootRef read fails: default to clear:true so restored cross-tab drafts are overwritten cleanly.
    return { state: 'has_other_text' };
  }
}

export async function inspectEditablePromptState(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  inputRef: string,
  promptText: string,
  signal?: AbortSignal,
): Promise<EditablePromptState> {
  const inspected = await inspectEditablePrompt(driver, tabId, inputRef, promptText, signal);
  return inspected.state;
}

export async function findFirstRefWithRetries(
  driver: CloudSessionBrowserDriver,
  tabId: string,
  queries: readonly Record<string, unknown>[],
  maxAttempts: number,
  pollIntervalMs: number,
  signal?: AbortSignal,
): Promise<{ ref?: string; line?: string; latestUrl?: string }> {
  let latestUrl: string | undefined;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    signal?.throwIfAborted();
    for (const find of queries) {
      const snap = await driver.invoke(
        {
          name: 'browser_snapshot',
          tabId,
          args: { find },
        },
        signal,
      );
      const text = snap.text ?? '';
      latestUrl = parseSnapshotUrl(text) ?? latestUrl;
      const exactName =
        find.exact === true && typeof find.name === 'string' ? find.name : undefined;
      const matched = parseSnapshotFirstMatch(text, exactName ? { exactName } : undefined);
      if (matched.ref) return { ref: matched.ref, line: matched.line, latestUrl };
    }
    if (attempt + 1 < maxAttempts) {
      await defaultSleep(pollIntervalMs, signal);
    }
  }
  return { ref: undefined, latestUrl };
}

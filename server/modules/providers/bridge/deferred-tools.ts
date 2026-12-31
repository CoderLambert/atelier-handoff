/**
 * @file 无状态归一化 Anthropic /v1/messages 请求中的延迟加载工具与 tool_reference 引用块。
 * @implementation 兼容 Claude Agent SDK 0.3.358 DeferredToolPlaceholder 预裁剪模式与全量 defer_loading 模式，保留 /compact 后已解锁工具、展开 tool_reference 为完整函数签名文本并降级未解锁强制 tool_choice，供内置协议桥与托管 Shunt 回环转发层共用。
 * @updated 2026-12-31T15:35:00+08:00
 */
import { isRecord } from './helpers.js';

const DEFERRED_TOOL_PLACEHOLDER_NAME = 'DeferredToolPlaceholder';

const TOOLS_USED_SUMMARY_PATTERN =
  /<tools-used-before-summary>([\s\S]*?)<\/tools-used-before-summary>/gu;

interface DeferredToolDescriptor {
  readonly description?: string;
  readonly inputSchema?: unknown;
}

function collectSummaryToolNames(text: string, target: Set<string>): void {
  for (const match of text.matchAll(TOOLS_USED_SUMMARY_PATTERN)) {
    const list = match[1];
    if (!list) continue;
    for (const rawName of list.split(',')) {
      const trimmed = rawName.trim();
      if (trimmed) target.add(trimmed);
    }
  }
}

function collectUnlockedToolNames(rawMessages: unknown): Set<string> {
  const unlocked = new Set<string>();
  if (!Array.isArray(rawMessages)) return unlocked;

  for (const rawMsg of rawMessages) {
    if (!isRecord(rawMsg) || typeof rawMsg.role !== 'string') continue;
    if (typeof rawMsg.content === 'string') {
      collectSummaryToolNames(rawMsg.content, unlocked);
      continue;
    }
    if (!Array.isArray(rawMsg.content)) continue;

    for (const block of rawMsg.content) {
      if (!isRecord(block) || typeof block.type !== 'string') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        collectSummaryToolNames(block.text, unlocked);
      } else if (block.type === 'tool_reference' && typeof block.tool_name === 'string') {
        const name = block.tool_name.trim();
        if (name) unlocked.add(name);
      } else if (block.type === 'tool_result' && Array.isArray(block.content)) {
        for (const sub of block.content) {
          if (
            isRecord(sub) &&
            sub.type === 'tool_reference' &&
            typeof sub.tool_name === 'string' &&
            sub.tool_name.trim()
          ) {
            unlocked.add(sub.tool_name.trim());
          }
        }
      } else if (
        rawMsg.role === 'assistant' &&
        block.type === 'tool_use' &&
        typeof block.name === 'string' &&
        block.name.trim()
      ) {
        unlocked.add(block.name.trim());
      }
    }
  }
  return unlocked;
}

function formatToolReferenceLine(
  toolName: string,
  defs: ReadonlyMap<string, DeferredToolDescriptor>,
): string {
  const def = defs.get(toolName);
  if (!def) return `Loaded tool: ${toolName}`;
  return `<function>${JSON.stringify({
    name: toolName,
    ...(def.description !== undefined ? { description: def.description } : {}),
    parameters: def.inputSchema ?? { type: 'object', properties: {} },
  })}</function>`;
}

function rewriteContentBlockArray(
  blocks: readonly unknown[],
  defs: ReadonlyMap<string, DeferredToolDescriptor>,
): { blocks: unknown[]; changed: boolean } {
  let changed = false;
  const result: unknown[] = [];
  let pendingLines: string[] = [];

  const flushPending = () => {
    if (pendingLines.length === 0) return;
    result.push({
      type: 'text',
      text: `<functions>\n${pendingLines.join('\n')}\n</functions>`,
    });
    pendingLines = [];
  };

  for (const block of blocks) {
    if (isRecord(block) && block.type === 'tool_reference') {
      changed = true;
      if (typeof block.tool_name === 'string' && block.tool_name.trim()) {
        pendingLines.push(formatToolReferenceLine(block.tool_name.trim(), defs));
      }
      continue;
    }
    flushPending();
    if (isRecord(block) && block.type === 'tool_result' && Array.isArray(block.content)) {
      const nested = rewriteContentBlockArray(block.content, defs);
      if (nested.changed) {
        changed = true;
        result.push({ ...block, content: nested.blocks });
        continue;
      }
    }
    result.push(block);
  }
  flushPending();
  return { blocks: result, changed };
}

export function stripDeferredToolSearchBetas(
  headerValue: string | string[] | undefined,
): string | undefined {
  if (headerValue === undefined) return undefined;
  const raw = Array.isArray(headerValue) ? headerValue.join(',') : headerValue;
  const kept = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(
      (entry) =>
        entry.length > 0 &&
        !entry.startsWith('advanced-tool-use-') &&
        !entry.startsWith('tool-search-tool-'),
    );
  return kept.length > 0 ? kept.join(',') : undefined;
}

export function rewriteDeferredAnthropicPayload(rawBody: unknown): unknown {
  if (!isRecord(rawBody)) return rawBody;

  const defs = new Map<string, DeferredToolDescriptor>();
  let nextTools = rawBody.tools;
  let toolsChanged = false;
  let activeToolNames: Set<string> | undefined;

  if (Array.isArray(rawBody.tools)) {
    let hasPlaceholder = false;
    let hasDeferredField = false;
    for (const item of rawBody.tools) {
      if (!isRecord(item)) continue;
      if (item.name === DEFERRED_TOOL_PLACEHOLDER_NAME) {
        hasPlaceholder = true;
        continue;
      }
      if ('defer_loading' in item) hasDeferredField = true;
      if (typeof item.name === 'string' && item.name.trim()) {
        defs.set(item.name, {
          ...(typeof item.description === 'string' ? { description: item.description } : {}),
          ...(item.input_schema !== undefined ? { inputSchema: item.input_schema } : {}),
        });
      }
    }

    if (hasPlaceholder || hasDeferredField) {
      const unlocked = hasPlaceholder ? undefined : collectUnlockedToolNames(rawBody.messages);
      const filtered: unknown[] = [];
      activeToolNames = new Set<string>();
      for (const item of rawBody.tools) {
        if (!isRecord(item)) {
          filtered.push(item);
          continue;
        }
        if (item.name === DEFERRED_TOOL_PLACEHOLDER_NAME) {
          toolsChanged = true;
          continue;
        }
        const name = typeof item.name === 'string' ? item.name : '';
        if (item.defer_loading === true && !hasPlaceholder && unlocked && !unlocked.has(name)) {
          toolsChanged = true;
          continue;
        }
        if (name) activeToolNames.add(name);
        if ('defer_loading' in item) {
          toolsChanged = true;
          const { defer_loading: _omitted, ...cleanItem } = item;
          filtered.push(cleanItem);
        } else {
          filtered.push(item);
        }
      }
      if (toolsChanged) nextTools = filtered;
    }
  }

  let nextMessages = rawBody.messages;
  let messagesChanged = false;
  if (Array.isArray(rawBody.messages)) {
    const updatedMessages: unknown[] = [];
    for (const rawMsg of rawBody.messages) {
      if (isRecord(rawMsg) && rawMsg.role === 'user' && Array.isArray(rawMsg.content)) {
        const rewritten = rewriteContentBlockArray(rawMsg.content, defs);
        if (rewritten.changed) {
          messagesChanged = true;
          updatedMessages.push({ ...rawMsg, content: rewritten.blocks });
          continue;
        }
      }
      updatedMessages.push(rawMsg);
    }
    if (messagesChanged) nextMessages = updatedMessages;
  }

  let nextToolChoice = rawBody.tool_choice;
  let toolChoiceChanged = false;
  if (
    toolsChanged &&
    activeToolNames &&
    isRecord(rawBody.tool_choice) &&
    rawBody.tool_choice.type === 'tool' &&
    typeof rawBody.tool_choice.name === 'string' &&
    !activeToolNames.has(rawBody.tool_choice.name)
  ) {
    toolChoiceChanged = true;
    nextToolChoice = activeToolNames.size > 0 ? { type: 'auto' } : undefined;
  }

  if (!toolsChanged && !messagesChanged && !toolChoiceChanged) {
    return rawBody;
  }

  const clone: Record<string, unknown> = { ...rawBody };
  if (toolsChanged) clone.tools = nextTools;
  if (messagesChanged) clone.messages = nextMessages;
  if (toolChoiceChanged) {
    if (nextToolChoice === undefined) delete clone.tool_choice;
    else clone.tool_choice = nextToolChoice;
  }
  return clone;
}

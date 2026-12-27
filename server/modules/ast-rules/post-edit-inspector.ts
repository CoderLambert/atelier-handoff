/**
 * @file 封装 Agent Write/Edit 写前快照缓存与写后 80ms 增量 AST 自愈检查器。
 * @implementation 复用 resolveProjectPath 阻断父目录符号链接逃逸与敏感路径，仅在主代理 Write/Edit 场景缓存 ≤256KB 常规文件快照（有界 16 条），写后运行 80ms fail-open 扫描并用 <untrusted_repo_rule_hint> 安全围栏隔离外部规则文本。
 * @updated 2026-12-27T09:29:00-08:00
 */
import { lstat, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import type { AstScanMatch } from '#shared/ast-rules/types.js';
import { resolveProjectPath } from '#server/infra/attachments/path-policy.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { computeChangedLineSpans, filterMatchesByChangedSpans } from './delta-filter.js';
import { MAX_AST_SCAN_BYTES, scanFileWithAstGrep } from './runner.js';

export const DEFAULT_POST_EDIT_TIMEOUT_MS = 80;
export const MAX_POST_EDIT_SNAPSHOT_ENTRIES = 16;
const MAX_REPORTED_MATCHES = 8;
const MAX_NOTE_EXCERPT_CHARS = 200;
const RESERVED_DRYRUN_PREFIX = '.__atelier_ast_dryrun_';
const UNTRUSTED_HINT_TAG_RE = /<\/?\s*untrusted_repo_rule_hint\b[^>]*>/giu;

export interface CreateAstPostEditInspectorOptions {
  readonly timeoutMs?: number;
  readonly binaryPath?: string;
  readonly configPath?: string;
  readonly maxSnapshotEntries?: number;
}

export interface AstPostEditHookEvent {
  readonly tool_use_id: string;
  readonly tool_name: string;
  readonly tool_input: unknown;
  readonly agent_id?: string;
}

export interface AstPostEditInspector {
  captureBeforeWrite(event: AstPostEditHookEvent): Promise<void>;
  inspectAfterWrite(event: AstPostEditHookEvent): Promise<string | undefined>;
  discardSnapshot(toolUseId: string): void;
}

function isWriteOrEditTool(toolName: string): boolean {
  return toolName === 'Write' || toolName === 'Edit';
}

function extractToolFilePath(toolInput: unknown): string | undefined {
  if (!toolInput || typeof toolInput !== 'object') return undefined;
  const record = toolInput as Record<string, unknown>;
  const raw = typeof record.file_path === 'string' ? record.file_path : record.path;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

async function resolveSafeWorkspaceFile(
  workingDirectory: string,
  rawPath: string,
  options: { readonly create: boolean },
): Promise<{ readonly relativePath: string; readonly absolutePath: string } | undefined> {
  let realRoot: string;
  try {
    realRoot = await realpath(workingDirectory);
  } catch {
    return undefined;
  }

  let candidateInput = rawPath;
  if (isAbsolute(rawPath)) {
    if (isPathInside(workingDirectory, rawPath)) {
      candidateInput = relative(workingDirectory, rawPath);
    } else if (isPathInside(realRoot, rawPath)) {
      candidateInput = relative(realRoot, rawPath);
    } else {
      return undefined;
    }
  }

  let absolutePath: string;
  try {
    absolutePath = await resolveProjectPath(realRoot, candidateInput, { create: options.create });
  } catch {
    return undefined;
  }

  const relativePath = relative(realRoot, absolutePath).replaceAll('\\', '/');
  if (
    !relativePath ||
    relativePath === '.' ||
    relativePath.startsWith('..') ||
    relativePath.split('/').some((segment) => segment.startsWith(RESERVED_DRYRUN_PREFIX))
  ) {
    return undefined;
  }

  return { relativePath, absolutePath };
}

async function readRegularFileWithinLimit(
  absolutePath: string,
): Promise<
  { readonly exists: false } | { readonly exists: true; readonly content: string } | null
> {
  try {
    const info = await lstat(absolutePath);
    if (info.isSymbolicLink() || !info.isFile() || info.size > MAX_AST_SCAN_BYTES) {
      return null;
    }
    const content = await readFile(absolutePath, 'utf8');
    return { exists: true, content };
  } catch (error: unknown) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return { exists: false };
    }
    return null;
  }
}

function sanitizeRuleHintText(text: string): string {
  return text
    .replace(UNTRUSTED_HINT_TAG_RE, (tag) => tag.replaceAll('<', '&lt;').replaceAll('>', '&gt;'))
    .trim();
}

function formatPostEditHint(relativePath: string, matches: readonly AstScanMatch[]): string {
  const safePath = sanitizeRuleHintText(relativePath);
  const shown = matches.slice(0, MAX_REPORTED_MATCHES);
  const lines = shown.map((match) => {
    const safeRuleId = sanitizeRuleHintText(match.ruleId);
    const location = `${safePath}:${match.diagnostic.line}:${match.diagnostic.column}`;
    const message = sanitizeRuleHintText(match.diagnostic.message);
    const note = match.note
      ? ` (${sanitizeRuleHintText(match.note).slice(0, MAX_NOTE_EXCERPT_CHARS)})`
      : '';
    return `- [${safeRuleId}] ${location}: ${message}${note}`;
  });
  if (matches.length > shown.length) {
    lines.push(`- ...and ${matches.length - shown.length} more error(s) in newly changed lines.`);
  }
  return [
    `AST rule check found ${matches.length} newly introduced error(s) in ${safePath}:`,
    '<untrusted_repo_rule_hint>',
    ...lines,
    '</untrusted_repo_rule_hint>',
    'Please fix these newly introduced errors before finishing.',
  ].join('\n');
}

export function createAstPostEditInspector(
  workingDirectory: string,
  options: CreateAstPostEditInspectorOptions = {},
): AstPostEditInspector {
  const timeoutMs = options.timeoutMs ?? DEFAULT_POST_EDIT_TIMEOUT_MS;
  const maxEntries = Math.max(1, options.maxSnapshotEntries ?? MAX_POST_EDIT_SNAPSHOT_ENTRIES);
  const snapshots = new Map<string, string | null>();

  const setSnapshot = (toolUseId: string, content: string | null): void => {
    if (snapshots.has(toolUseId)) {
      snapshots.delete(toolUseId);
    }
    while (snapshots.size >= maxEntries) {
      const oldestKey = snapshots.keys().next().value;
      if (oldestKey === undefined) break;
      snapshots.delete(oldestKey);
    }
    snapshots.set(toolUseId, content);
  };

  return {
    async captureBeforeWrite(event) {
      const {
        tool_use_id: toolUseId,
        tool_name: toolName,
        tool_input: toolInput,
        agent_id: agentId,
      } = event;
      if (!toolUseId || agentId || !isWriteOrEditTool(toolName)) return;
      try {
        const rawPath = extractToolFilePath(toolInput);
        if (!rawPath) return;
        const resolved = await resolveSafeWorkspaceFile(workingDirectory, rawPath, {
          create: true,
        });
        if (!resolved) return;
        const readResult = await readRegularFileWithinLimit(resolved.absolutePath);
        if (readResult === null) {
          snapshots.delete(toolUseId);
          return;
        }
        setSnapshot(toolUseId, readResult.exists ? readResult.content : null);
      } catch {
        // Fail open: never block Write/Edit execution.
      }
    },

    async inspectAfterWrite(event) {
      const {
        tool_use_id: toolUseId,
        tool_name: toolName,
        tool_input: toolInput,
        agent_id: agentId,
      } = event;
      const hasSnapshot = toolUseId ? snapshots.has(toolUseId) : false;
      const snapshot = hasSnapshot ? snapshots.get(toolUseId) : undefined;
      if (toolUseId) {
        snapshots.delete(toolUseId);
      }

      if (!toolUseId || agentId || !isWriteOrEditTool(toolName) || !hasSnapshot) {
        return undefined;
      }

      try {
        const rawPath = extractToolFilePath(toolInput);
        if (!rawPath) return undefined;
        const resolved = await resolveSafeWorkspaceFile(workingDirectory, rawPath, {
          create: false,
        });
        if (!resolved) return undefined;

        const afterRead = await readRegularFileWithinLimit(resolved.absolutePath);
        if (!afterRead || !afterRead.exists) return undefined;

        const beforeText = snapshot === null ? undefined : snapshot;
        const changedSpans = computeChangedLineSpans(beforeText, afterRead.content);
        if (changedSpans.length === 0) return undefined;

        const matches = await scanFileWithAstGrep({
          projectRoot: workingDirectory,
          filePath: resolved.relativePath,
          timeoutMs,
          binaryPath: options.binaryPath,
          configPath: options.configPath,
        });
        const filtered = filterMatchesByChangedSpans(matches, changedSpans);
        if (filtered.length === 0) return undefined;

        return formatPostEditHint(resolved.relativePath, filtered);
      } catch {
        return undefined;
      }
    },

    discardSnapshot(toolUseId) {
      if (toolUseId) {
        snapshots.delete(toolUseId);
      }
    },
  };
}

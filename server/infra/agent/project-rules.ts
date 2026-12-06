/**
 * @file 扫描、解析并按路径动态注入项目 `.claude/rules/**\/*.md` 与子目录 `CLAUDE.md`。
 * @implementation 保持 SDK `settingSources: []` 执行面隔离，在工作台上下文层安全实现全局常驻规则、YAML frontmatter `paths:` 条件规则、子代理启动注入与按执行主体去重预算控制。
 * @updated 2026-12-06T01:05:00-06:00
 */
import { closeSync, fstatSync, lstatSync, readdirSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { openReadOnlySync } from '#server/infra/platform/fs-safe.js';

export const MAX_RULE_FILE_BYTES = 16 * 1024;
export const MAX_UNCONDITIONAL_RULES_BYTES = 32 * 1024;
export const MAX_SCOPED_ACTOR_BYTES = 48 * 1024;
const SUBDIR_CLAUDE_LIMIT_BYTES = 8 * 1024;
const MAX_SCANNED_RULE_FILES = 64;

export interface ProjectRule {
  /** 相对于 workingDirectory 的 POSIX 路径，如 `.claude/rules/frontend.md` */
  id: string;
  /** 标准化后的 glob 列表；空数组表示全局常驻规则 */
  paths: string[];
  /** 去除 frontmatter 后的纯 Markdown 规则正文 */
  body: string;
  truncated: boolean;
}

export interface ProjectRuleDiagnostic {
  id: string;
  reason: string;
}

export interface ProjectRuleCatalog {
  unconditional: ProjectRule[];
  scoped: ProjectRule[];
  diagnostics: ProjectRuleDiagnostic[];
}

export interface ProjectRuleInjector {
  readonly catalog: ProjectRuleCatalog;
  subagentStartupContext(): string;
  matchToolInput(toolName: string, toolInput: unknown, actorId?: string): string | undefined;
}

const DIRECTORY_TOOLS = new Set([
  'Glob',
  'Grep',
  'mcp__atelier__list_files',
  'mcp__atelier__search_files',
]);

function toPosixRelative(root: string, target: string): string | undefined {
  const rel = relative(root, target);
  if (!rel || rel === '.' || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel))
    return undefined;
  return rel.split(sep).join('/');
}

function readBoundedFile(fullPath: string, limit: number): { buffer: Buffer; truncated: boolean } {
  let fd: number | undefined;
  try {
    fd = openReadOnlySync(fullPath, { noFollow: true, nonBlock: true });
    if (!fstatSync(fd).isFile()) return { buffer: Buffer.alloc(0), truncated: false };
    const buffer = Buffer.alloc(limit + 1);
    const size = readSync(fd, buffer, 0, buffer.length, 0);
    return {
      buffer: buffer.subarray(0, Math.min(size, limit)),
      truncated: size > limit,
    };
  } catch {
    return { buffer: Buffer.alloc(0), truncated: false };
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function parseRuleFrontmatter(
  rawText: string,
): { ok: true; paths: string[]; body: string } | { ok: false; reason: string } {
  const trimmedStart = rawText.startsWith('\uFEFF') ? rawText.slice(1) : rawText;
  if (!/^---[ \t]*\r?\n/u.test(trimmedStart)) {
    return { ok: true, paths: [], body: trimmedStart.trim() };
  }
  const openMatch = /^---[ \t]*\r?\n/u.exec(trimmedStart);
  const rest = trimmedStart.slice(openMatch ? openMatch[0].length : 4);
  const closeMatch = /\r?\n---[ \t]*(?:\r?\n|$)/u.exec(rest);
  if (!closeMatch) {
    return { ok: false, reason: 'frontmatter 缺少结束分隔符 ---' };
  }
  const yamlSource = rest.slice(0, closeMatch.index);
  const body = rest.slice(closeMatch.index + closeMatch[0].length).trim();
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlSource);
  } catch (error) {
    return {
      ok: false,
      reason: `YAML frontmatter 解析失败: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (parsed === null || parsed === undefined) {
    return { ok: true, paths: [], body };
  }
  if (typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'frontmatter 必须为键值对象' };
  }
  const record = parsed as Record<string, unknown>;
  const rawPaths = record.paths !== undefined ? record.paths : record.globs;
  if (rawPaths === undefined || rawPaths === null) {
    return { ok: true, paths: [], body };
  }
  const list =
    typeof rawPaths === 'string' ? [rawPaths] : Array.isArray(rawPaths) ? rawPaths : null;
  if (!list) {
    return { ok: false, reason: 'frontmatter paths/globs 必须为字符串或字符串数组' };
  }
  const normalized: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') {
      return { ok: false, reason: 'frontmatter paths/globs 包含非字符串元素' };
    }
    const pattern = item.trim().replace(/^\.\//u, '');
    if (pattern) normalized.push(pattern);
  }
  return { ok: true, paths: normalized, body };
}

function collectMarkdownFiles(
  realRoot: string,
  dir: string,
  results: Array<{ fullPath: string; relPosix: string }>,
): void {
  if (results.length >= MAX_SCANNED_RULE_FILES) return;
  let entries: string[];
  try {
    entries = readdirSync(dir).sort();
  } catch {
    return;
  }
  for (const name of entries) {
    if (results.length >= MAX_SCANNED_RULE_FILES) break;
    const fullPath = join(dir, name);
    let stat;
    try {
      stat = lstatSync(fullPath);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      collectMarkdownFiles(realRoot, fullPath, results);
      continue;
    }
    if (!stat.isFile() || !name.endsWith('.md')) continue;
    const relPosix = toPosixRelative(realRoot, fullPath);
    if (!relPosix) continue;
    results.push({ fullPath, relPosix });
  }
}

export function loadProjectRuleCatalog(workingDirectory: string): ProjectRuleCatalog {
  const catalog: ProjectRuleCatalog = { unconditional: [], scoped: [], diagnostics: [] };
  let realRoot: string;
  try {
    realRoot = realpathSync(workingDirectory);
  } catch {
    return catalog;
  }
  const rulesRoot = join(realRoot, '.claude', 'rules');
  try {
    const stat = lstatSync(rulesRoot);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return catalog;
  } catch {
    return catalog;
  }
  const files: Array<{ fullPath: string; relPosix: string }> = [];
  collectMarkdownFiles(realRoot, rulesRoot, files);
  files.sort((a, b) => (a.relPosix < b.relPosix ? -1 : a.relPosix > b.relPosix ? 1 : 0));

  for (const { fullPath, relPosix } of files) {
    const { buffer, truncated } = readBoundedFile(fullPath, MAX_RULE_FILE_BYTES);
    const rawText = buffer.toString('utf8');
    if (!rawText.trim()) continue;
    const parsed = parseRuleFrontmatter(rawText);
    if (!parsed.ok) {
      catalog.diagnostics.push({ id: relPosix, reason: parsed.reason });
      continue;
    }
    if (!parsed.body) continue;
    const rule: ProjectRule = {
      id: relPosix,
      paths: parsed.paths,
      body: parsed.body,
      truncated,
    };
    if (rule.paths.length > 0) catalog.scoped.push(rule);
    else catalog.unconditional.push(rule);
  }
  return catalog;
}

export function formatUnconditionalRuleBlocks(
  catalog: ProjectRuleCatalog,
  budgetBytes = MAX_UNCONDITIONAL_RULES_BYTES,
): string[] {
  const blocks: string[] = [];
  let remaining = budgetBytes;
  for (const rule of catalog.unconditional) {
    if (remaining <= 0) break;
    const bodyBuffer = Buffer.from(rule.body, 'utf8');
    const slice = bodyBuffer.subarray(0, remaining);
    const text = slice.toString('utf8').trim();
    if (!text) continue;
    const excerpt = rule.truncated || bodyBuffer.length > remaining;
    blocks.push(`${rule.id}${excerpt ? '（节选，完整规则可用 Read 读取）' : ''}\n${text}`);
    remaining -= slice.length;
  }
  return blocks;
}

function matchesRulePattern(relPosix: string, pattern: string, isDirTool: boolean): boolean {
  try {
    if (posix.matchesGlob(relPosix, pattern)) return true;
    if (isDirTool) {
      const probe = `${relPosix.replace(/\/+$/u, '')}/__dir_probe__`;
      if (posix.matchesGlob(probe, pattern)) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function extractToolPaths(toolName: string, toolInput: unknown): string[] {
  if (!toolInput || typeof toolInput !== 'object' || Array.isArray(toolInput)) return [];
  const input = toolInput as Record<string, unknown>;
  const candidates: unknown[] = [];
  if (toolName === 'Read' || toolName === 'Edit' || toolName === 'Write') {
    candidates.push(input.file_path);
  } else if (toolName === 'NotebookEdit') {
    candidates.push(input.notebook_path);
  } else if (
    toolName === 'Glob' ||
    toolName === 'Grep' ||
    toolName === 'mcp__atelier__list_files' ||
    toolName === 'mcp__atelier__search_files' ||
    toolName === 'mcp__atelier__write_file' ||
    toolName === 'mcp__atelier__edit_file' ||
    toolName === 'mcp__atelier__delete_file' ||
    toolName === 'mcp__atelier__publish_artifact'
  ) {
    candidates.push(input.path);
  }
  return candidates.filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
}

function discoverSubdirClaudeFiles(
  realRoot: string,
  relPosix: string,
): Array<{ id: string; fullPath: string }> {
  const parts = relPosix.split('/');
  const results: Array<{ id: string; fullPath: string }> = [];
  // Check ancestor directories (excluding root itself, which is loaded at startup).
  for (let depth = 1; depth < parts.length; depth += 1) {
    const dirPosix = parts.slice(0, depth).join('/');
    const candidateId = `${dirPosix}/CLAUDE.md`;
    const candidatePath = join(realRoot, ...parts.slice(0, depth), 'CLAUDE.md');
    try {
      const stat = lstatSync(candidatePath);
      if (stat.isFile() && !stat.isSymbolicLink()) {
        results.push({ id: candidateId, fullPath: candidatePath });
      }
    } catch {
      // Optional subdirectory CLAUDE.md
    }
  }
  return results;
}

export function createProjectRuleInjector(
  workingDirectory: string,
  preloadedCatalog?: ProjectRuleCatalog,
): ProjectRuleInjector {
  const catalog = preloadedCatalog ?? loadProjectRuleCatalog(workingDirectory);
  let realRoot: string;
  try {
    realRoot = realpathSync(workingDirectory);
  } catch {
    realRoot = resolve(workingDirectory);
  }
  const actorState = new Map<string, { injectedIds: Set<string>; injectedBytes: number }>();

  const stateFor = (actorId?: string) => {
    const key = actorId || 'main';
    let state = actorState.get(key);
    if (!state) {
      state = { injectedIds: new Set(), injectedBytes: 0 };
      actorState.set(key, state);
    }
    return state;
  };

  return {
    catalog,
    subagentStartupContext(): string {
      const blocks = formatUnconditionalRuleBlocks(catalog);
      return blocks.length ? `项目全局规则（用户本轮指令优先）\n${blocks.join('\n\n')}` : '';
    },
    matchToolInput(toolName: string, toolInput: unknown, actorId?: string): string | undefined {
      const rawPaths = extractToolPaths(toolName, toolInput);
      if (!rawPaths.length) return undefined;
      const isDirTool = DIRECTORY_TOOLS.has(toolName);
      const state = stateFor(actorId);
      if (state.injectedBytes >= MAX_SCOPED_ACTOR_BYTES) return undefined;

      const snippets: string[] = [];
      for (const rawPath of rawPaths) {
        const resolved = isAbsolute(rawPath) ? resolve(rawPath) : resolve(realRoot, rawPath);
        const relPosix = toPosixRelative(realRoot, resolved);
        if (!relPosix) continue;

        for (const rule of catalog.scoped) {
          if (state.injectedBytes >= MAX_SCOPED_ACTOR_BYTES) break;
          if (state.injectedIds.has(rule.id)) continue;
          if (!rule.paths.some((pattern) => matchesRulePattern(relPosix, pattern, isDirTool))) {
            continue;
          }
          const remaining = MAX_SCOPED_ACTOR_BYTES - state.injectedBytes;
          const bodyBuffer = Buffer.from(rule.body, 'utf8');
          const slice = bodyBuffer.subarray(0, remaining);
          const text = slice.toString('utf8').trim();
          if (!text) continue;
          const excerpt = rule.truncated || bodyBuffer.length > remaining;
          state.injectedIds.add(rule.id);
          state.injectedBytes += slice.length;
          snippets.push(
            `[项目路径规则自动加载：${rule.id}（命中 ${relPosix}）${excerpt ? '（节选，完整规则可用 Read 读取）' : ''}]\n${text}`,
          );
        }

        // Also auto-load ancestor subdirectory CLAUDE.md once per actor.
        const subClaudeCandidates = isDirTool
          ? discoverSubdirClaudeFiles(realRoot, `${relPosix}/__probe__`)
          : discoverSubdirClaudeFiles(realRoot, relPosix);
        for (const candidate of subClaudeCandidates) {
          if (state.injectedBytes >= MAX_SCOPED_ACTOR_BYTES) break;
          if (state.injectedIds.has(candidate.id)) continue;
          const remaining = Math.min(
            SUBDIR_CLAUDE_LIMIT_BYTES,
            MAX_SCOPED_ACTOR_BYTES - state.injectedBytes,
          );
          const { buffer, truncated } = readBoundedFile(candidate.fullPath, remaining);
          const text = buffer.toString('utf8').trim();
          if (!text) continue;
          state.injectedIds.add(candidate.id);
          state.injectedBytes += buffer.length;
          snippets.push(
            `[子目录协作说明自动加载：${candidate.id}（命中 ${relPosix}）${truncated ? '（节选，完整说明可用 Read 读取）' : ''}]\n${text}`,
          );
        }
      }
      return snippets.length ? snippets.join('\n\n') : undefined;
    },
  };
}

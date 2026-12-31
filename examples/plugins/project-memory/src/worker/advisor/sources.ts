/**
 * @file 项目记忆规则顾问的只读静态来源收集。
 * @implementation 仅沿宿主目录清单遍历项目说明、规则和 Skill，限制桥调用与 UTF-8 预算，保留正文行号。
 * @updated 2026-12-31T23:35:00+08:00
 */
import { parseDocument } from 'yaml';

export type RuleSource = {
  kind: 'project' | 'scoped' | 'skill';
  source: string;
  paths: string[];
  body: string;
  startLine: number;
};

type Read = (method: 'stat' | 'readFile' | 'readdir', path: string) => Promise<unknown>;
type Entry = { name: string; isFile: boolean; isDirectory: boolean };
type Origin = 'root' | 'rule' | 'skill';

const MAX_DIRECTORIES = 64;
const MAX_ENTRIES = 4096;
const MAX_RULE_DEPTH = 6;
const MAX_FILES = 64;
const MAX_FILE_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 512 * 1024;
const MAX_YAML_BYTES = 8 * 1024;
const skillSlug = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u;
const delimiter = /^---[ \t]*$/u;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEntry(value: unknown): value is Entry {
  return (
    record(value) &&
    typeof value.name === 'string' &&
    value.name.length > 0 &&
    value.name.length <= 255 &&
    !/[/\\:\p{Cc}]|[. ]$/u.test(value.name) &&
    typeof value.isFile === 'boolean' &&
    typeof value.isDirectory === 'boolean' &&
    value.isFile !== value.isDirectory
  );
}

// 路径模式只做条件标注，不解释为文件路径或执行 glob。
function parsePaths(yaml: string, origin: 'rule' | 'skill'): string[] {
  if (Buffer.byteLength(yaml) > MAX_YAML_BYTES) throw new Error('frontmatter too large');
  const document = parseDocument(yaml, {
    uniqueKeys: true,
    stringKeys: true,
    resolveKnownTags: false,
    prettyErrors: false,
  });
  if (document.errors.length || document.warnings.length) throw new Error('invalid frontmatter');
  const metadata: unknown = document.toJS({ maxAliasCount: 0 });
  if (metadata === null && origin === 'rule') return [];
  if (!record(metadata)) throw new Error('expected mapping');
  const raw = origin === 'rule' && metadata.paths === undefined ? metadata.globs : metadata.paths;
  if (raw === undefined || raw === null) return [];
  const list: unknown[] = Array.isArray(raw) ? raw : [raw];
  if (list.length > 64) throw new Error('too many paths');
  const paths: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string' || item.length > 512 || /\p{Cc}/u.test(item)) {
      throw new Error('invalid path');
    }
    const path = origin === 'rule' ? item.trim().replace(/^\.\//u, '') : item.trim();
    if (path) paths.push(path);
  }
  return paths;
}

function parseSource(source: string, origin: Origin, text: string): RuleSource | undefined {
  const lines = text.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  let paths: string[] = [];
  let first = 0;
  // 根说明与宿主 projectInstructionContext 一致，按普通 Markdown 对待。
  if (origin !== 'root' && delimiter.test(lines[0] ?? '')) {
    const end = lines.findIndex((line, i) => i > 0 && delimiter.test(line));
    if (end < 0) throw new Error('unclosed frontmatter');
    paths = parsePaths(lines.slice(1, end).join('\n'), origin);
    first = end + 1;
  }
  while (first < lines.length && !lines[first]?.trim()) first++;
  if (first === lines.length) return undefined;
  const kind = origin === 'skill' ? 'skill' : paths.length ? 'scoped' : 'project';
  return {
    kind,
    source,
    paths,
    body: lines.slice(first).join('\n').trimEnd(),
    startLine: first + 1,
  };
}

export async function collectSources(
  read: Read,
): Promise<{ sources: RuleSource[]; partial: boolean }> {
  const sources: RuleSource[] = [];
  let partial = false;
  let directories = 0;
  let remainingEntries = MAX_ENTRIES;
  let files = 0;
  let remainingBytes = MAX_TOTAL_BYTES;

  // 只根据已列出的目录项下钻。缺项是正常情况，已列出的目标不可读则不是。
  async function list(path: string): Promise<Entry[]> {
    if (directories >= MAX_DIRECTORIES || !remainingEntries) {
      partial = true;
      return [];
    }
    directories++;
    let result: unknown;
    try {
      result = await read('readdir', path);
    } catch {
      partial = true;
      return [];
    }
    if (!Array.isArray(result)) {
      partial = true;
      return [];
    }
    if (result.length > remainingEntries) partial = true;
    const entries: unknown[] = result.slice(0, remainingEntries);
    remainingEntries -= entries.length;
    return entries.filter((entry): entry is Entry => {
      if (isEntry(entry)) return true;
      partial = true;
      return false;
    });
  }

  async function add(source: string, origin: Origin) {
    if (files >= MAX_FILES || remainingBytes <= 0) {
      partial = true;
      return;
    }
    files++;
    try {
      const stat = await read('stat', source);
      if (
        !record(stat) ||
        stat.isFile !== true ||
        stat.isDirectory !== false ||
        typeof stat.size !== 'number' ||
        !Number.isSafeInteger(stat.size) ||
        stat.size < 0 ||
        stat.size > Math.min(MAX_FILE_BYTES, remainingBytes)
      ) {
        partial = true;
        return;
      }
      const text = await read('readFile', source);
      if (typeof text !== 'string') {
        partial = true;
        return;
      }
      // stat 和读取之间可能发生变更；解析失败的正文也计入总预算。
      const bytes = Buffer.byteLength(text);
      remainingBytes -= bytes;
      if (bytes > MAX_FILE_BYTES || remainingBytes < 0 || text.includes('\0')) {
        partial = true;
        return;
      }
      const parsed = parseSource(source, origin, text);
      if (parsed) sources.push(parsed);
    } catch {
      partial = true;
    }
  }

  async function rules(path: string, depth: number): Promise<void> {
    for (const entry of await list(path)) {
      const child = `${path}/${entry.name}`;
      if (entry.isDirectory) {
        if (depth >= MAX_RULE_DEPTH) partial = true;
        else await rules(child, depth + 1);
      } else if (entry.name.endsWith('.md')) await add(child, 'rule');
    }
  }

  const root = await list('');
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    if (root.some((e) => e.isFile && e.name === name)) await add(name, 'root');
  }
  if (root.some((e) => e.isDirectory && e.name === '.claude')) {
    const claude = await list('.claude');
    if (claude.some((e) => e.isDirectory && e.name === 'rules')) await rules('.claude/rules', 0);
    if (claude.some((e) => e.isDirectory && e.name === 'skills')) {
      for (const entry of await list('.claude/skills')) {
        if (!entry.isDirectory || !skillSlug.test(entry.name)) continue;
        const path = `.claude/skills/${entry.name}`;
        if ((await list(path)).some((e) => e.isFile && e.name === 'SKILL.md')) {
          await add(`${path}/SKILL.md`, 'skill');
        }
      }
    }
  }
  return { sources, partial };
}

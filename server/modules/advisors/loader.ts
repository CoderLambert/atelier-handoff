/**
 * @file 扫描并缓存单个目录下的专家顾问 Markdown 文件。
 * @implementation 基于目录与文件 mtime 做轻量缓存避免重复扫盘，单文件解析失败隔离记录到 issues 而不阻塞其余专家加载。
 * @updated 2026-12-11T04:42:00-08:00
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  ADVISOR_TOKEN_WARN_THRESHOLD,
  parseAdvisorMarkdown,
  type AdvisorDefinition,
  type AdvisorLoadIssue,
  type AdvisorSource,
} from '#shared/advisors/index.js';

export interface LoadedAdvisorDir {
  items: AdvisorDefinition[];
  issues: AdvisorLoadIssue[];
}

interface CacheEntry {
  signature: string;
  result: LoadedAdvisorDir;
}

const dirCache = new Map<string, CacheEntry>();

function hashContent(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex').slice(0, 12);
}

function buildDirectorySignature(dirPath: string): { signature: string; files: string[] } | null {
  if (!existsSync(dirPath)) return null;
  let entries: string[];
  try {
    entries = readdirSync(dirPath)
      .filter((name) => name.endsWith('.md'))
      .sort();
  } catch {
    return null;
  }
  const parts: string[] = [];
  for (const name of entries) {
    try {
      const stat = statSync(join(dirPath, name));
      if (!stat.isFile()) continue;
      parts.push(`${name}:${stat.size}:${Math.trunc(stat.mtimeMs)}`);
    } catch {
      parts.push(`${name}:err`);
    }
  }
  return { signature: parts.join('|'), files: entries };
}

export function loadAdvisorsFromDir(
  dirPath: string,
  source: AdvisorSource,
  displayRoot?: string,
): LoadedAdvisorDir {
  const inspected = buildDirectorySignature(dirPath);
  if (!inspected) {
    dirCache.delete(`${source}:${dirPath}`);
    return { items: [], issues: [] };
  }

  const cacheKey = `${source}:${dirPath}`;
  const cached = dirCache.get(cacheKey);
  if (cached && cached.signature === inspected.signature) return cached.result;

  const items: AdvisorDefinition[] = [];
  const issues: AdvisorLoadIssue[] = [];

  for (const name of inspected.files) {
    const fullPath = join(dirPath, name);
    const sourcePath = displayRoot ? relative(displayRoot, fullPath) : name;
    try {
      const raw = readFileSync(fullPath, 'utf8');
      const parsed = parseAdvisorMarkdown(raw);
      const definition: AdvisorDefinition = {
        ...parsed.frontmatter,
        source,
        sourcePath,
        hash: hashContent(raw),
        estimatedTokens: parsed.estimatedTokens,
        sections: parsed.sections,
      };
      if (definition.estimatedTokens > ADVISOR_TOKEN_WARN_THRESHOLD) {
        console.warn(
          `[advisors] "${definition.id}" (${sourcePath}) is ~${definition.estimatedTokens} tokens (recommended <= ${ADVISOR_TOKEN_WARN_THRESHOLD}).`,
        );
      }
      items.push(definition);
    } catch (error) {
      issues.push({
        source,
        filePath: sourcePath,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const result = { items, issues };
  dirCache.set(cacheKey, { signature: inspected.signature, result });
  return result;
}

export function clearAdvisorLoaderCache(): void {
  dirCache.clear();
}

/**
 * @file 构建前端文件级运行时反向依赖图（含 .browser.test.* 内 ENTRY_CODE 模板引用）并发现现存 E2E 测试文件。
 * @implementation 扫描 frontend/src 生产源码与 .browser.test.*（排除纯 L1 单测、Storybook 与纯编译期 import/export type），将路径别名与相对导入解析至具体文件，提供多跳 BFS 文件级反向闭包查询以消除目录桶强连通环误扩散。
 * @updated 2026-12-31T03:28:00+08:00
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export type ScopeUnit = `feature:${string}` | `app:${string}` | `query:${string}`;

export interface AvailableE2ETests {
  readonly component: readonly string[];
  readonly web: readonly string[];
  readonly desktop: readonly string[];
}

export interface FrontendDependencyGraph {
  /** targetFile -> Set of files that import/re-export targetFile at runtime */
  readonly fileReverseDeps: ReadonlyMap<string, ReadonlySet<string>>;
  /** All known non-L1-test frontend source/style/browser-test files on disk */
  readonly knownFiles: ReadonlySet<string>;
}

const FROM_CLAUSE_PATTERN =
  /(?:^|[;\n\r`])\s*(?:import|export)\s+([^;'"`]+?)\s+from\s+['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_PATTERN = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const SIDE_EFFECT_IMPORT_PATTERN = /(?:^|[;\n\r`])\s*import\s+['"]([^'"]+)['"]/g;
const CSS_IMPORT_PATTERN = /@import\s+['"]([^'"]+)['"]/g;

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.css', '.json'] as const;
const INDEX_SUFFIXES = ['/index.ts', '/index.tsx', '/index.mts'] as const;

export function scopeUnitForPath(posixPath: string): ScopeUnit | null {
  const featureMatch = /^frontend\/src\/features\/([^/]+)\//.exec(posixPath);
  if (featureMatch?.[1]) {
    return `feature:${featureMatch[1]}`;
  }
  const appMatch = /^frontend\/src\/app\/([^/]+)\//.exec(posixPath);
  if (appMatch?.[1]) {
    return `app:${appMatch[1]}`;
  }
  const queryMatch = /^frontend\/src\/use-query\/([^/]+)\//.exec(posixPath);
  if (queryMatch?.[1]) {
    return `query:${queryMatch[1]}`;
  }
  return null;
}

export function isPureTypeImportClause(rawClause: string): boolean {
  const cleaned = rawClause
    .replace(/\/\/[^\n\r]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (!cleaned) {
    return false;
  }
  if (/^type(?:\s|\{|$)/.test(cleaned)) {
    return true;
  }
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    const inner = cleaned.slice(1, -1).trim();
    if (!inner) {
      return true;
    }
    const items = inner
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    return items.length > 0 && items.every((item) => /^type\s+/.test(item));
  }
  return false;
}

export function extractRuntimeImportSpecifiers(sourceText: string): string[] {
  const specifiers = new Set<string>();

  FROM_CLAUSE_PATTERN.lastIndex = 0;
  let fromMatch = FROM_CLAUSE_PATTERN.exec(sourceText);
  while (fromMatch !== null) {
    const clause = fromMatch[1] ?? '';
    const specifier = fromMatch[2]?.trim();
    if (specifier && !isPureTypeImportClause(clause)) {
      specifiers.add(specifier);
    }
    fromMatch = FROM_CLAUSE_PATTERN.exec(sourceText);
  }

  for (const pattern of [DYNAMIC_IMPORT_PATTERN, SIDE_EFFECT_IMPORT_PATTERN, CSS_IMPORT_PATTERN]) {
    pattern.lastIndex = 0;
    let match = pattern.exec(sourceText);
    while (match !== null) {
      const specifier = match[1]?.trim();
      if (specifier) {
        specifiers.add(specifier);
      }
      match = pattern.exec(sourceText);
    }
  }

  return [...specifiers];
}

export function resolveFrontendImportPath(
  sourcePosixPath: string,
  rawSpecifier: string,
  knownFiles: ReadonlySet<string>,
): string | null {
  const specifier = (rawSpecifier.split('?')[0] ?? '').trim();
  if (!specifier) {
    return null;
  }
  let candidateBase: string | null = null;
  if (specifier.startsWith('@features/')) {
    candidateBase = `frontend/src/features/${specifier.slice('@features/'.length)}`;
  } else if (specifier.startsWith('@components/')) {
    candidateBase = `frontend/src/components/${specifier.slice('@components/'.length)}`;
  } else if (specifier.startsWith('@/')) {
    candidateBase = `frontend/src/${specifier.slice('@/'.length)}`;
  } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const fromBrowserTestCss =
      /\.browser\.test\.tsx?$/.test(sourcePosixPath) && specifier.endsWith('.css');
    const resolvedRelative = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePosixPath), specifier),
    );
    if (knownFiles.has(resolvedRelative)) {
      return resolvedRelative;
    }
    if (fromBrowserTestCss) {
      const fromSrcRoot = path.posix.normalize(path.posix.join('frontend/src', specifier));
      if (knownFiles.has(fromSrcRoot)) {
        return fromSrcRoot;
      }
    }
    candidateBase = resolvedRelative;
  }

  if (!candidateBase) {
    return null;
  }

  if (knownFiles.has(candidateBase)) {
    return candidateBase;
  }

  const strippedJsExt = candidateBase.replace(/\.(?:js|mjs|cjs)$/, '');
  if (knownFiles.has(strippedJsExt)) {
    return strippedJsExt;
  }

  for (const ext of RESOLVE_EXTENSIONS) {
    const withExt = `${strippedJsExt}${ext}`;
    if (knownFiles.has(withExt)) {
      return withExt;
    }
  }
  for (const indexSuffix of INDEX_SUFFIXES) {
    const withIndex = `${strippedJsExt}${indexSuffix}`;
    if (knownFiles.has(withIndex)) {
      return withIndex;
    }
  }
  return null;
}

export function expandReverseClosure<T>(
  initialNodes: Iterable<T>,
  reverseDeps: ReadonlyMap<T, ReadonlySet<T>>,
): Set<T> {
  const visited = new Set<T>();
  const queue: T[] = [];
  for (const node of initialNodes) {
    if (!visited.has(node)) {
      visited.add(node);
      queue.push(node);
    }
  }
  while (queue.length > 0) {
    const current = queue.shift();
    if (current === undefined) {
      continue;
    }
    const dependents = reverseDeps.get(current);
    if (!dependents) {
      continue;
    }
    for (const dependent of dependents) {
      if (!visited.has(dependent)) {
        visited.add(dependent);
        queue.push(dependent);
      }
    }
  }
  return visited;
}

function isNonRuntimeFrontendFile(posixPath: string): boolean {
  if (/\.browser\.test\.tsx?$/.test(posixPath)) {
    return false;
  }
  return /\.(?:test|spec|stories)\.[cm]?tsx?$/.test(posixPath);
}

async function walkFiles(dirPath: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const results: string[] = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

function toRepoPosixPath(repoRoot: string, absolutePath: string): string {
  return path.relative(repoRoot, absolutePath).replace(/\\/g, '/');
}

export async function buildFrontendDependencyGraph(
  repoRoot: string,
): Promise<FrontendDependencyGraph> {
  const frontendSrcRoot = path.join(repoRoot, 'frontend', 'src');
  const allAbsFiles = await walkFiles(frontendSrcRoot);
  const candidateFiles = allAbsFiles
    .map((abs) => toRepoPosixPath(repoRoot, abs))
    .filter((rel) => /\.(?:[cm]?tsx?|css|json)$/.test(rel) && !isNonRuntimeFrontendFile(rel));

  const knownFiles = new Set<string>(candidateFiles);
  const fileReverseDeps = new Map<string, Set<string>>();

  await Promise.all(
    candidateFiles.map(async (sourcePosixPath) => {
      if (sourcePosixPath.endsWith('.json')) {
        return;
      }
      const text = await readFile(path.join(repoRoot, sourcePosixPath), 'utf8');
      for (const specifier of extractRuntimeImportSpecifiers(text)) {
        const targetFile = resolveFrontendImportPath(sourcePosixPath, specifier, knownFiles);
        if (!targetFile || targetFile === sourcePosixPath) {
          continue;
        }
        let dependents = fileReverseDeps.get(targetFile);
        if (!dependents) {
          dependents = new Set<string>();
          fileReverseDeps.set(targetFile, dependents);
        }
        dependents.add(sourcePosixPath);
      }
    }),
  );

  return { fileReverseDeps, knownFiles };
}

export async function discoverAvailableTests(repoRoot: string): Promise<AvailableE2ETests> {
  const [frontendFiles, e2eSpecFiles] = await Promise.all([
    walkFiles(path.join(repoRoot, 'frontend', 'src')),
    walkFiles(path.join(repoRoot, 'tests', 'e2e', 'specs')),
  ]);

  const component = frontendFiles
    .map((file) => toRepoPosixPath(repoRoot, file))
    .filter((file) => /\.browser\.test\.tsx?$/.test(file))
    .sort();

  const web: string[] = [];
  const desktop: string[] = [];
  for (const file of e2eSpecFiles
    .map((item) => toRepoPosixPath(repoRoot, item))
    .filter((item) => /\.e2e\.ts$/.test(item))
    .sort()) {
    if (file.startsWith('tests/e2e/specs/desktop/')) {
      desktop.push(file);
    } else {
      web.push(file);
    }
  }

  return { component, web, desktop };
}

/**
 * @file 构建前端三域（feature/app/query）反向引用依赖图并发现现存 E2E 测试文件。
 * @implementation 全文扫描 frontend/src/{features,app,use-query} 下的 ts/tsx 源码（含 .browser.test.* 内 ENTRY_CODE 模板字符串），提取静态/动态 import 与相对路径引用，提供多跳 BFS 反向传递闭包查询。
 * @updated 2026-12-30T23:59:00+08:00
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export type ScopeUnit = `feature:${string}` | `app:${string}` | `query:${string}`;

export interface AvailableE2ETests {
  readonly component: readonly string[];
  readonly web: readonly string[];
  readonly desktop: readonly string[];
}

const IMPORT_SPECIFIER_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bimport\s+['"]([^'"]+)['"]/g,
] as const;

export function scopeUnitForPath(posixPath: string): ScopeUnit | null {
  const featureMatch = posixPath.match(/^frontend\/src\/features\/([^/]+)\//);
  if (featureMatch?.[1]) {
    return `feature:${featureMatch[1]}`;
  }
  const appMatch = posixPath.match(/^frontend\/src\/app\/([^/]+)\//);
  if (appMatch?.[1]) {
    return `app:${appMatch[1]}`;
  }
  const queryMatch = posixPath.match(/^frontend\/src\/use-query\/([^/]+)\//);
  if (queryMatch?.[1]) {
    return `query:${queryMatch[1]}`;
  }
  return null;
}

export function extractImportSpecifiers(sourceText: string): string[] {
  const specifiers = new Set<string>();
  for (const pattern of IMPORT_SPECIFIER_PATTERNS) {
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

export function resolveSpecifierToScopeUnit(
  sourcePosixPath: string,
  specifier: string,
  knownAppAreas?: ReadonlySet<string>,
): ScopeUnit | null {
  if (specifier.startsWith('@features/')) {
    const domain = specifier.slice('@features/'.length).split('/')[0];
    return domain ? `feature:${domain}` : null;
  }
  if (specifier.startsWith('@/features/')) {
    const domain = specifier.slice('@/features/'.length).split('/')[0];
    return domain ? `feature:${domain}` : null;
  }
  if (specifier.startsWith('@/use-query/')) {
    const domain = specifier.slice('@/use-query/'.length).split('/')[0];
    return domain ? `query:${domain}` : null;
  }
  if (specifier.startsWith('@/app/')) {
    const rest = specifier.slice('@/app/'.length);
    const segments = rest.split('/');
    const area = segments[0];
    if (!area) {
      return null;
    }
    if (segments.length > 1 || (knownAppAreas && knownAppAreas.has(area))) {
      return `app:${area}`;
    }
    return null;
  }
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    const resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(sourcePosixPath), specifier),
    );
    const direct = scopeUnitForPath(resolved);
    if (direct) {
      return direct;
    }
    // Handle barrel imports pointing directly to a scope directory (e.g. "../plugins")
    const dirWithSlash = `${resolved}/`;
    const fromDir = scopeUnitForPath(dirWithSlash);
    if (fromDir) {
      if (fromDir.startsWith('app:') && knownAppAreas) {
        const area = fromDir.slice('app:'.length);
        return knownAppAreas.has(area) ? fromDir : null;
      }
      return fromDir;
    }
  }
  return null;
}

export function expandReverseClosure(
  initialScopes: Iterable<ScopeUnit>,
  reverseDeps: ReadonlyMap<ScopeUnit, ReadonlySet<ScopeUnit>>,
): Set<ScopeUnit> {
  const visited = new Set<ScopeUnit>();
  const queue: ScopeUnit[] = [];
  for (const scope of initialScopes) {
    if (!visited.has(scope)) {
      visited.add(scope);
      queue.push(scope);
    }
  }
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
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

export async function buildScopeReverseDeps(
  repoRoot: string,
): Promise<Map<ScopeUnit, Set<ScopeUnit>>> {
  const appRoot = path.join(repoRoot, 'frontend', 'src', 'app');
  const knownAppAreas = new Set<string>();
  try {
    const appEntries = await readdir(appRoot, { withFileTypes: true });
    for (const entry of appEntries) {
      if (entry.isDirectory()) {
        knownAppAreas.add(entry.name);
      }
    }
  } catch {
    // Ignore if app root is absent
  }

  const scanRoots = [
    path.join(repoRoot, 'frontend', 'src', 'features'),
    appRoot,
    path.join(repoRoot, 'frontend', 'src', 'use-query'),
  ];
  const allFiles = (await Promise.all(scanRoots.map((root) => walkFiles(root)))).flat();
  const sourceFiles = allFiles.filter((filePath) => /\.[cm]?tsx?$/.test(filePath));

  const reverseDeps = new Map<ScopeUnit, Set<ScopeUnit>>();

  await Promise.all(
    sourceFiles.map(async (absolutePath) => {
      const posixPath = toRepoPosixPath(repoRoot, absolutePath);
      const sourceScope = scopeUnitForPath(posixPath);
      if (!sourceScope) {
        return;
      }
      const text = await readFile(absolutePath, 'utf8');
      for (const specifier of extractImportSpecifiers(text)) {
        const targetScope = resolveSpecifierToScopeUnit(posixPath, specifier, knownAppAreas);
        if (!targetScope || targetScope === sourceScope) {
          continue;
        }
        let dependents = reverseDeps.get(targetScope);
        if (!dependents) {
          dependents = new Set<ScopeUnit>();
          reverseDeps.set(targetScope, dependents);
        }
        dependents.add(sourceScope);
      }
    }),
  );

  return reverseDeps;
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

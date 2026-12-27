/**
 * @file 检查前端数据请求与查询层边界。
 * @implementation 复用共享只读 Babel AST 识别请求及查询调用，对照遗留清单检查新增调用与陈旧豁免条目，禁止向 api() 的内联 options.body 属性传入 JSON.stringify(...)，并隔离上报单文件语法错误。
 * @updated 2026-12-28T03:25:00+08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';
import { SourceParseError, createSourceSnapshot, type SourceSnapshot } from './shared-snapshot.mjs';

const defaultRepoRoot = fileURLToPath(new URL('../../', import.meta.url));
const budget = z.record(z.string(), z.array(z.string()));
const queryMethods = new Set([
  'useQuery',
  'useQueries',
  'useSuspenseQuery',
  'useSuspenseQueries',
  'useInfiniteQuery',
  'useMutation',
  'queryOptions',
  'infiniteQueryOptions',
  'mutationOptions',
  'useQueryClient',
]);
const trackedMethod = (module: string, name: string) =>
  (module === '@tanstack/react-query' && queryMethods.has(name)) ||
  (module.endsWith('/api/client') && ['api', 'apiAudio', 'bootstrap'].includes(name)) ||
  name === 'useResource';

function unwrapExpression(node: t.Node): t.Node {
  let current: t.Node = node;
  while (
    t.isParenthesizedExpression(current) ||
    t.isTSAsExpression(current) ||
    t.isTSSatisfiesExpression(current) ||
    t.isTSNonNullExpression(current) ||
    t.isTSTypeAssertion(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isJsonIdentifier(node: t.Node): boolean {
  const unwrapped = unwrapExpression(node);
  if (t.isIdentifier(unwrapped, { name: 'JSON' })) return true;
  if (
    t.isMemberExpression(unwrapped) &&
    !unwrapped.computed &&
    t.isIdentifier(unwrapped.object) &&
    ['window', 'globalThis'].includes(unwrapped.object.name) &&
    t.isIdentifier(unwrapped.property, { name: 'JSON' })
  ) {
    return true;
  }
  return false;
}

function containsJsonStringifyCall(node: t.Node): boolean {
  const unwrapped = unwrapExpression(node);
  if (t.isCallExpression(unwrapped)) {
    const callee = unwrapExpression(unwrapped.callee);
    if (t.isMemberExpression(callee) && isJsonIdentifier(callee.object)) {
      if (!callee.computed && t.isIdentifier(callee.property, { name: 'stringify' })) return true;
      if (callee.computed && t.isStringLiteral(callee.property, { value: 'stringify' })) {
        return true;
      }
    }
    if (t.isIdentifier(callee, { name: 'String' }) && unwrapped.arguments.length > 0) {
      return unwrapped.arguments.some((arg) => containsJsonStringifyCall(arg));
    }
    return false;
  }
  if (t.isTemplateLiteral(unwrapped)) {
    return unwrapped.expressions.some((expr) => containsJsonStringifyCall(expr));
  }
  if (t.isBinaryExpression(unwrapped) && unwrapped.operator === '+') {
    return containsJsonStringifyCall(unwrapped.left) || containsJsonStringifyCall(unwrapped.right);
  }
  if (t.isConditionalExpression(unwrapped)) {
    return (
      containsJsonStringifyCall(unwrapped.consequent) ||
      containsJsonStringifyCall(unwrapped.alternate)
    );
  }
  if (t.isLogicalExpression(unwrapped)) {
    return containsJsonStringifyCall(unwrapped.left) || containsJsonStringifyCall(unwrapped.right);
  }
  return false;
}

function isBodyProperty(prop: t.ObjectMember | t.SpreadElement): prop is t.ObjectProperty {
  if (!t.isObjectProperty(prop)) return false;
  if (!prop.computed && t.isIdentifier(prop.key, { name: 'body' })) return true;
  if (t.isStringLiteral(prop.key, { value: 'body' })) return true;
  return false;
}

function findApiStringifiedBodyErrors(file: string, tree: t.File): string[] {
  const apiFns = new Set<string>();
  const apiNamespaces = new Set<string>();
  for (const node of tree.program.body) {
    if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
    if (!node.source.value.endsWith('/api/client')) continue;
    for (const spec of node.specifiers) {
      if (t.isImportNamespaceSpecifier(spec)) apiNamespaces.add(spec.local.name);
      if (!t.isImportSpecifier(spec) || spec.importKind === 'type') continue;
      const importedName = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
      if (importedName === 'api' || importedName === 'apiAudio') {
        apiFns.add(spec.local.name);
      }
    }
  }
  if (apiFns.size === 0 && apiNamespaces.size === 0) return [];

  const found: string[] = [];
  t.traverseFast(tree, (node) => {
    if (!t.isCallExpression(node)) return;
    const fn = node.callee;
    const isApiCall =
      (t.isIdentifier(fn) && apiFns.has(fn.name)) ||
      (t.isMemberExpression(fn) &&
        !fn.computed &&
        t.isIdentifier(fn.object) &&
        apiNamespaces.has(fn.object.name) &&
        t.isIdentifier(fn.property) &&
        (fn.property.name === 'api' || fn.property.name === 'apiAudio'));
    if (!isApiCall) return;

    const optionsArg = node.arguments[1];
    if (!optionsArg) return;
    const unwrappedOptions = unwrapExpression(optionsArg);
    if (!t.isObjectExpression(unwrappedOptions)) return;

    for (const prop of unwrappedOptions.properties) {
      if (!isBodyProperty(prop)) continue;
      if (containsJsonStringifyCall(prop.value)) {
        const line = prop.loc?.start.line;
        const location = line ? `${file}:${line}` : file;
        found.push(
          `${location}: api() 会自动序列化 JSON 请求体，禁止向 body 属性传入 JSON.stringify(...)。`,
        );
      }
    }
  });
  return found;
}

export function checkLegacyBudget(
  oldSites: Readonly<Record<string, readonly string[]>>,
  legacy: Readonly<Record<string, readonly string[]>>,
): string[] {
  const errors: string[] = [];
  const remainingByFile = new Map<string, string[]>();
  for (const [file, sites] of Object.entries(legacy)) {
    remainingByFile.set(file, [...sites]);
  }

  for (const [file, sites] of Object.entries(oldSites)) {
    const allowed = remainingByFile.get(file) ?? [];
    for (const site of sites) {
      const index = allowed.indexOf(site);
      if (index >= 0) allowed.splice(index, 1);
      else
        errors.push(
          `${file}: ${site.split(':')[0]} 应移入 frontend/src/use-query/<领域>/，业务编排放入功能 hook。`,
        );
    }
  }

  for (const [file, remaining] of remainingByFile.entries()) {
    const original = legacy[file] ?? [];
    if (original.length === 0) {
      errors.push(
        `${file}: scripts/checks/query-legacy.json 包含空的陈旧豁免条目，请运行 --inventory 清理。`,
      );
    } else if (remaining.length > 0) {
      errors.push(
        `${file}: scripts/checks/query-legacy.json 包含 ${remaining.length} 处陈旧豁免条目，请运行 --inventory 收紧。`,
      );
    }
  }

  return errors;
}

export function runQueryBoundariesSelfTest(): void {
  const cases: ReadonlyArray<{ name: string; source: string; expectError: boolean }> = [
    {
      name: 'direct JSON.stringify in api body',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: JSON.stringify({ a: 1 }) });`,
      expectError: true,
    },
    {
      name: 'aliased api import with globalThis.JSON.stringify',
      source: `import { api as callApi } from '@/api/client'; callApi('/api/x', { method: 'POST', body: globalThis.JSON.stringify({ a: 1 }) });`,
      expectError: true,
    },
    {
      name: 'namespace import with conditional JSON.stringify',
      source: `import * as client from '@/api/client'; client.api('/api/x', { method: 'POST', body: cond ? JSON.stringify(a) : b });`,
      expectError: true,
    },
    {
      name: 'template literal wrapping JSON.stringify',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: \`\${JSON.stringify({ a: 1 })}\` });`,
      expectError: true,
    },
    {
      name: 'String() wrapping JSON.stringify',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: String(JSON.stringify({ a: 1 })) });`,
      expectError: true,
    },
    {
      name: 'plain object body passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: { a: 1 } });`,
      expectError: false,
    },
    {
      name: 'nested object field using JSON.stringify passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', body: { serialized: JSON.stringify({ a: 1 }) } });`,
      expectError: false,
    },
    {
      name: 'rawBody Blob passes',
      source: `import { api } from '@/api/client'; api('/api/x', { method: 'POST', rawBody: new Blob(['a']) });`,
      expectError: false,
    },
  ];
  for (const testCase of cases) {
    const tree = parse(testCase.source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
    const found = findApiStringifiedBodyErrors('self-test.ts', tree);
    assert.equal(
      found.length > 0,
      testCase.expectError,
      `self-test failed for "${testCase.name}": got ${JSON.stringify(found)}`,
    );
  }

  // Legacy budget stale entry checks
  assert.deepEqual(
    checkLegacyBudget({ 'features/a.tsx': ['fetch:1234'] }, { 'features/a.tsx': ['fetch:1234'] }),
    [],
  );
  const staleFileErrors = checkLegacyBudget({}, { 'features/removed.tsx': ['fetch:dead'] });
  assert.ok(
    staleFileErrors.some((e) => e.includes('query-legacy.json') && e.includes('removed.tsx')),
    `expected stale file error, got ${JSON.stringify(staleFileErrors)}`,
  );
  const shrunkSiteErrors = checkLegacyBudget(
    { 'features/a.tsx': ['fetch:1234'] },
    { 'features/a.tsx': ['fetch:1234', 'api:5678'] },
  );
  assert.ok(
    shrunkSiteErrors.some((e) => e.includes('query-legacy.json') && e.includes('features/a.tsx')),
    `expected shrunk site error, got ${JSON.stringify(shrunkSiteErrors)}`,
  );
  const emptyLegacyErrors = checkLegacyBudget({}, { 'features/empty.tsx': [] });
  assert.ok(
    emptyLegacyErrors.some((e) => e.includes('query-legacy.json') && e.includes('empty.tsx')),
    `expected empty entry error, got ${JSON.stringify(emptyLegacyErrors)}`,
  );

  console.log(`Query boundaries self-test passed (${cases.length + 4} cases).`);
}

export async function scanQueryBoundaries(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ oldSites: Record<string, string[]>; errors: string[] }> {
  const snapshot = snapshotOverride ?? createSourceSnapshot(repoRoot);
  const oldSites: Record<string, string[]> = {};
  const errors: string[] = [];

  const sourceFiles = await snapshot.listFiles(
    ['frontend/src'],
    (_rel, name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name),
  );

  for (const entry of sourceFiles) {
    const file = entry.relPath.slice('frontend/src/'.length);
    if (file === 'api/client.ts') continue;
    const source = entry.content;
    let tree: t.File;
    try {
      tree = snapshot.parseAst(entry.relPath, source);
    } catch (error) {
      if (error instanceof SourceParseError) {
        errors.push(error.message);
        continue;
      }
      throw error;
    }
    errors.push(...findApiStringifiedBodyErrors(file, tree));

    const hooks = new Map<string, string>();
    const namespaces = new Map<string, string>();
    for (const node of tree.program.body) {
      if (!t.isImportDeclaration(node) || node.importKind === 'type') continue;
      for (const spec of node.specifiers) {
        if (t.isImportNamespaceSpecifier(spec)) namespaces.set(spec.local.name, node.source.value);
        if (!t.isImportSpecifier(spec) || spec.importKind === 'type') continue;
        const name = t.isIdentifier(spec.imported) ? spec.imported.name : spec.imported.value;
        if (trackedMethod(node.source.value, name)) hooks.set(spec.local.name, name);
      }
    }
    let requests = 0;
    const inQuery = file.startsWith('use-query/');
    t.traverseFast(tree, (node) => {
      if (!t.isCallExpression(node)) return;
      const fn = node.callee;
      let operation: string | undefined;
      if (t.isIdentifier(fn)) operation = fn.name === 'fetch' ? 'fetch' : hooks.get(fn.name);
      if (t.isMemberExpression(fn) && t.isIdentifier(fn.object) && t.isIdentifier(fn.property)) {
        const mod = namespaces.get(fn.object.name);
        if (mod && trackedMethod(mod, fn.property.name)) operation = fn.property.name;
        if (['window', 'globalThis'].includes(fn.object.name) && fn.property.name === 'fetch')
          operation = 'fetch';
      }
      if (!operation) return;
      if (operation === 'api' || operation === 'apiAudio' || operation === 'fetch') requests++;
      if (inQuery) return;
      // Pin exact existing calls, including arguments. Adding a request in a legacy component must fail too.
      const hash = createHash('sha256')
        .update(source.slice(node.start ?? 0, node.end ?? 0))
        .digest('hex')
        .slice(0, 16);
      (oldSites[file] ??= []).push(`${operation}:${hash}`);
    });
    if (inQuery && requests) {
      if (!/^use-query\/[\w-]+\/use-[\w-]+\.ts$/.test(file) || requests > 1)
        errors.push(`${file}: 每个 API 操作应有独立的 use-query/<领域>/use-*.ts 文件。`);
    }
  }

  const sorted = Object.fromEntries(
    Object.entries(oldSites)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, sites]) => [file, sites.sort()]),
  );
  return { oldSites: sorted, errors };
}

export async function runQueryBoundariesCheck(
  repoRoot: string = defaultRepoRoot,
  snapshotOverride?: SourceSnapshot,
): Promise<{ errors: string[]; summary: string }> {
  const { oldSites, errors } = await scanQueryBoundaries(repoRoot, snapshotOverride);
  const legacy = budget.parse(
    JSON.parse(await readFile(join(repoRoot, 'scripts/checks/query-legacy.json'), 'utf8')),
  );
  errors.push(...checkLegacyBudget(oldSites, legacy));
  return {
    errors,
    summary: `Query boundaries checked; ${Object.keys(oldSites).length} legacy files tracked for migration.`,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runQueryBoundariesSelfTest();
  } else if (process.argv.includes('--inventory')) {
    const { oldSites } = await scanQueryBoundaries(defaultRepoRoot);
    console.log(JSON.stringify(oldSites, null, 2));
  } else {
    const { errors, summary } = await runQueryBoundariesCheck(defaultRepoRoot);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(summary);
  }
}

/**
 * @file 检查前端数据请求与查询层边界。
 * @implementation 解析源码识别请求及查询调用，对照遗留清单检查新增调用，并禁止向 api() 的 body 属性传入 JSON.stringify(...)。
 * @updated 2026-12-25T09:12:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { z } from 'zod';

const root = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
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
  (module.endsWith('/api/client') && ['api', 'bootstrap'].includes(name)) ||
  name === 'useResource';

function unwrapExpression(node: t.Node): t.Node {
  let current = node;
  while (
    t.isTSAsExpression(current) ||
    t.isTSSatisfiesExpression(current) ||
    t.isTSNonNullExpression(current) ||
    t.isParenthesizedExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function isJsonStringifyCall(node: t.Node): boolean {
  const expr = unwrapExpression(node);
  if (!t.isCallExpression(expr)) return false;
  const callee = unwrapExpression(expr.callee);
  if (!t.isMemberExpression(callee)) return false;
  if (!t.isIdentifier(callee.object, { name: 'JSON' })) return false;
  if (!callee.computed && t.isIdentifier(callee.property, { name: 'stringify' })) return true;
  if (callee.computed && t.isStringLiteral(callee.property, { value: 'stringify' })) return true;
  return false;
}

function isBodyProperty(prop: t.ObjectProperty): boolean {
  if (!prop.computed && t.isIdentifier(prop.key, { name: 'body' })) return true;
  if (t.isStringLiteral(prop.key, { value: 'body' })) return true;
  return false;
}

function checkApiCallDoubleStringify(node: t.CallExpression, file: string): string | null {
  const rawOptions = node.arguments[1];
  if (!rawOptions || t.isSpreadElement(rawOptions)) return null;
  const options = unwrapExpression(rawOptions);
  if (!t.isObjectExpression(options)) return null;
  for (const prop of options.properties) {
    if (!t.isObjectProperty(prop) || !isBodyProperty(prop)) continue;
    if (isJsonStringifyCall(prop.value)) {
      return `${file}: api() 会自动 JSON.stringify(body)，禁止向 body 传入 JSON.stringify(...)。`;
    }
  }
  return null;
}

function inspectFileSource(source: string, file: string): { sites: string[]; errors: string[] } {
  const sites: string[] = [];
  const fileErrors: string[] = [];
  const tree = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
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
    if (operation === 'api') {
      const doubleStringifyError = checkApiCallDoubleStringify(node, file);
      if (doubleStringifyError) fileErrors.push(doubleStringifyError);
    }
    if (operation === 'api' || operation === 'fetch') requests++;
    if (inQuery) return;
    // Pin exact existing calls, including arguments. Adding a request in a legacy component must fail too.
    const hash = createHash('sha256')
      .update(source.slice(node.start ?? 0, node.end ?? 0))
      .digest('hex')
      .slice(0, 16);
    sites.push(`${operation}:${hash}`);
  });
  if (inQuery && requests) {
    if (!/^use-query\/[\w-]+\/use-[\w-]+\.ts$/.test(file) || requests > 1)
      fileErrors.push(`${file}: 每个 API 操作应有独立的 use-query/<领域>/use-*.ts 文件。`);
  }
  return { sites, errors: fileErrors };
}

function runSelfTest(): void {
  const badDirect = inspectFileSource(
    `import { api } from '@/api/client';\nexport const run = () => api('/api/test', { method: 'POST', body: JSON.stringify({ a: 1 }) });\n`,
    'use-query/demo/use-bad.ts',
  );
  assert.equal(badDirect.errors.length, 1, 'Expected direct JSON.stringify in api body to fail');

  const badComputed = inspectFileSource(
    `import * as client from '@/api/client';\nexport const run = () => client.api('/api/test', { method: 'POST', 'body': JSON['stringify']({ a: 1 }) as unknown });\n`,
    'use-query/demo/use-bad-computed.ts',
  );
  assert.equal(
    badComputed.errors.length,
    1,
    'Expected computed JSON["stringify"] in namespace api body to fail',
  );

  const goodDirect = inspectFileSource(
    `import { api } from '@/api/client';\nexport const run = () => api('/api/test', { method: 'POST', body: { a: 1 } });\n`,
    'use-query/demo/use-good.ts',
  );
  assert.equal(goodDirect.errors.length, 0, 'Expected plain object in api body to pass');
  console.log('Query boundaries self-test passed.');
}

if (process.argv.includes('--self-test')) {
  runSelfTest();
} else {
  const oldSites: Record<string, string[]> = {};
  const errors: string[] = [];

  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name))
      continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(root, path).split('\\').join('/');
    if (file === 'api/client.ts') continue;
    const source = await readFile(path, 'utf8');
    const result = inspectFileSource(source, file);
    if (result.sites.length > 0) oldSites[file] = result.sites;
    errors.push(...result.errors);
  }

  const sorted = Object.fromEntries(
    Object.entries(oldSites)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, sites]) => [file, sites.sort()]),
  );
  if (process.argv.includes('--inventory')) {
    console.log(JSON.stringify(sorted, null, 2));
  } else {
    const legacy = budget.parse(
      JSON.parse(await readFile(new URL('./query-legacy.json', import.meta.url), 'utf8')),
    );
    for (const [file, sites] of Object.entries(oldSites)) {
      const allowed = [...(legacy[file] ?? [])];
      for (const site of sites) {
        const index = allowed.indexOf(site);
        if (index >= 0) allowed.splice(index, 1);
        else
          errors.push(
            `${file}: ${site.split(':')[0]} 应移入 frontend/src/use-query/<领域>/，业务编排放入功能 hook。`,
          );
      }
    }
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log(
      `Query boundaries checked; ${Object.keys(oldSites).length} legacy files tracked for migration.`,
    );
  }
}

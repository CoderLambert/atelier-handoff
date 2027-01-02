/**
 * @file 验证外部工具发现的检索、隔离、分页与大目录行为。
 * @implementation 核对上游路径与元数据场景；使用未知业务元数据与固定排序断言，独立测试整页序列化和万级目录。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareSearch } from '../../server/modules/runs/mcp-tools/discovery/search.js';
import { inlineOutputLimit } from '../../server/infra/tools/output-context.js';
const tool = (namespace: string, name: string, description = '', parameters: string[] = []) => ({
  namespace,
  name,
  description,
  parameters,
  namespaceDescription: '',
  toolName: `${namespace}_${name}`,
});
test('scope never leaks to prefix siblings; exact, prefix, multilingual and parameter names are searchable', () => {
  const search = prepareSearch([
    tool('a', 'listUsers'),
    tool('a', 'listUserGroups'),
    tool('aa', 'listUsers'),
    tool('a', 'terminal', '搜索记录', ['cursor']),
    tool('a-b', 'list'),
  ]);
  assert.deepEqual(
    search({ namespace: 'a', query: 'users' }).items.map((i) => i.path),
    ['tools.a.listUsers', 'tools.a.listUserGroups'],
  );
  assert.equal(
    search({ namespace: 'a', query: 'tools.aa.listUsers' }).items.some((i) =>
      i.path.includes('aa.'),
    ),
    false,
  );
  assert.equal(search({ query: 'tools["a-b"].list' }).items.length, 1);
  for (const query of ['term', '记录', 'cursor', 'tools.a.terminal'])
    assert.equal(search({ query }).items[0]?.path, 'tools.a.terminal');
  assert.deepEqual(search({ namespace: 'unknown' }), { items: [], remaining: 0, next: null });
  assert.deepEqual(search({ offset: 100 }), { items: [], remaining: 0, next: null });
});
// Adapted from anomalyco/opencode 7daf7e71 packages/codemode/test/tool-paths.test.ts.
// The MCP boundary always supplies a server and uses wire names instead of JS signatures.
test('OpenCode callable namespaces: exact child, parent, siblings and blocked member names', () => {
  const search = prepareSearch(
    ['issues', 'issues.list', 'issues.constructor', 'nested.__proto__', 'prototype'].map((name) =>
      tool('api', name),
    ),
  );
  const paths = (query: string, namespace?: string) =>
    search({ query, namespace }).items.map((i) => i.path);
  assert.deepEqual(paths('', 'api.issues'), [
    'tools.api.issues',
    'tools.api.issues.constructor',
    'tools.api.issues.list',
  ]);
  for (const name of [
    'issues',
    'issues.list',
    'issues.constructor',
    'nested.__proto__',
    'prototype',
  ])
    assert.deepEqual(paths(`tools.api.${name}`), [`tools.api.${name}`]);
});
test('OpenCode namespace metadata: wrapper does not add a path segment; plain tools stay out', () => {
  const search = prepareSearch([
    {
      ...tool('api', 'status', 'Read service status'),
      namespaceDescription: 'Manage the workspace',
    },
    {
      ...tool('api', 'users.list', 'List users'),
      namespaceDescription: 'Manage the workspace Directory and account administration',
    },
    tool('plain', 'read', 'Read plain data'),
  ]);
  const paths = (query: string) => search({ query }).items.map((i) => i.path);
  assert.deepEqual(paths('workspace'), ['tools.api.status', 'tools.api.users.list']);
  assert.deepEqual(paths('account administration'), ['tools.api.users.list']);
});
test('OpenCode object query and empty browse; native select identifier replaces signature', () => {
  const search = prepareSearch([
    tool('api', 'list', 'List things'),
    tool('notes', 'add', 'Add notes'),
  ]);
  assert.deepEqual(search({ query: '', namespace: 'api', limit: 1, offset: 0 }), {
    items: [{ path: 'tools.api.list', description: 'List things', toolName: 'api_list' }],
    remaining: 0,
    next: null,
  });
  assert.deepEqual(
    search({ query: 'notes' }).items.map((i) => i.path),
    ['tools.notes.add'],
  );
  assert.deepEqual(search({ query: '' }), search({}));
});
test('long escaped descriptions keep complete inline JSON pages with no duplicate or missing entries', () => {
  const search = prepareSearch(
    Array.from({ length: 31 }, (_, i) => tool('a', `x${i}`, '\u0001'.repeat(300))),
  );
  const seen = new Set<string>();
  let offset = 0;
  for (let i = 0; i < 31; i++) {
    const page = search({ limit: 30, offset });
    assert.ok(JSON.stringify(page).length <= inlineOutputLimit);
    for (const item of page.items) seen.add(item.path);
    assert.equal(page.remaining, 31 - seen.size);
    if (!page.next) break;
    assert.ok(page.next.offset > offset);
    offset = page.next.offset;
  }
  assert.equal(seen.size, 31);
});
test('200 namespaces / 10000 tools: scoped and global cold and warm lookup', (t) => {
  const entries = Array.from({ length: 10000 }, (_, i) =>
    tool(`n${Math.floor(i / 50)}`, `findAsset_${i % 50}`, 'Find inventory assets', ['assetId']),
  );
  const start = performance.now();
  const search = prepareSearch(entries);
  assert.equal(search({ query: 'asset', namespace: 'n199' }).remaining, 40);
  t.diagnostic(`cold ${Math.round(performance.now() - start)}ms`);
  const timings = Array.from({ length: 100 }, (_, i) => {
    const now = performance.now();
    const page = search({ query: 'asset', namespace: i % 2 ? 'n123' : undefined });
    assert.equal(page.remaining, i % 2 ? 40 : 9990);
    return performance.now() - now;
  });
  t.diagnostic(`mixed warm P95 ${timings.sort((a, b) => a - b)[94]?.toFixed(2)}ms`);
});

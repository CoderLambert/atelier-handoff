/**
 * @file 离线比对固定 OpenCode 发布物与 Atelier 检索结果。
 * @implementation 含嵌套服务范围与字段排序；仅接受已审核的 dist 文件摘要，运行纯搜索片段；不加载包依赖或执行工具。
 * @updated 2026-12-31T19:06:00+08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { prepareSearch } from '#server/modules/runs/mcp-tools/discovery/search.js';

// @opencode/codemode@2.7.0. The digest, NOT the VM, is the trust boundary.
const file = process.argv[2];
assert.ok(file, 'Pass the pinned dist/codemode/tool-runtime.js (see discovery ADR)');
const source = readFileSync(file, 'utf8');
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  '69702bb7db65f2e21b0cf59155aa00e782c8d0d3dd3cf11fd1df3e79aad2dba8',
  'Upstream drift: review search sources before updating the reference',
);
function section(start: string, end: string) {
  const i = source.indexOf(start),
    j = source.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return source.slice(i, j);
}
const reference = `
const identifierSegment=/^[A-Za-z_$][A-Za-z0-9_$]*$/;
const SearchInput={}, SearchOutput={}, Effect={sync:f=>f()};
const inputProperties=t=>t.parameters.map(name=>({name}));
const describeTool=v=>({path:v.path,description:v.tool.description});
${section('const defaultSearchLimit', 'const PositiveInt')}
${section('export const toolExpression', 'const toolTrie').replace('export ', '')}
${section('const fieldWeights', '/** Exact callable signature')}
${section('const toSearchEntry', 'export const prepare')}
${section('const compareText =', ';')};
const index=tools.map(t=>({path:t.namespace+'.'+t.name,tool:t,namespaces:[{description:t.namespaceDescription}]})).sort((a,b)=>compareText(a.path,b.path)).map(toSearchEntry);
const search=makeSearchTool(index);
JSON.stringify(requests.map(request=>search.execute(request)))`;
const tools = ['plane', 'plane2', 'other-app', '档案'].flatMap((namespace, i) =>
  [
    'listUsers',
    'list_user_groups',
    'project',
    'project_estimate',
    'workitem',
    'workitem_comment',
    'query',
    'terminal',
    'CronJob',
    'getStatuses',
    '记录',
  ].map((name, j) => ({
    namespace,
    name,
    namespaceDescription: ['planning', 'logistics', 'inventory', '文档'][i] ?? '',
    parameters: j % 3 ? ['ownerId'] : ['cursor', 'priority'],
    description: j % 2 ? '搜索记录 project group' : 'Manage issues and projects',
    toolName: `${i}_${j}`,
  })),
);
// OpenCode tool-paths.test.ts: service-local dotted paths must affect ranking and scoping.
tools.push(
  ...['admin', 'admin.invite', 'admin.users.list', 'administrator.list', 'read'].map((name) => ({
    namespace: 'slack',
    name,
    namespaceDescription: '',
    description: '',
    parameters: [],
    toolName: name,
  })),
);
const requests = [
  'slack',
  'slack.admin',
  'tools.slack.admin',
  undefined,
  'plane',
  'tools.plane',
  'plane2',
  'other-app',
  '档案',
  'missing',
  'tools',
].flatMap((namespace) =>
  [
    '',
    'admin',
    'invite',
    'admin users',
    'admin list',
    'tools.slack.admin.users.list',
    'users',
    'user group',
    'groups',
    'priority',
    'ownerId',
    'project',
    'plan',
    'planning',
    'projects',
    'term',
    'cronjob',
    'CronJob',
    'statuses',
    'tools.plane.project',
    'tools["other-app"].query',
    'plane.workitem',
    '搜索记录',
    '文档',
    '记录',
    'notfound',
    'project project priority',
  ].flatMap((query) => [0, 2, 99].map((offset) => ({ query, namespace, offset, limit: 4 }))),
);
const expected: unknown = JSON.parse(
  String(
    runInNewContext(
      reference,
      { tools, requests },
      { timeout: 10000, contextCodeGeneration: { strings: false, wasm: false } },
    ),
  ),
);
assert.ok(Array.isArray(expected));
const search = prepareSearch(tools);
requests.forEach((request, i) => {
  const result = search(request);
  assert.deepEqual(
    { ...result, items: result.items.map(({ path, description }) => ({ path, description })) },
    expected[i],
    JSON.stringify(request),
  );
});
console.log(`OpenCode 2.7.0: ${requests.length} matching searches`);

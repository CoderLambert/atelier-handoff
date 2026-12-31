/**
 * @file 验证多服务竞争下外部 MCP 工具召回质量。
 * @implementation 独立标注目标，分开统计原始查询和预设改写，拒绝将无匹配、歧义和重试混入首查成功率。
 * @updated 2026-12-31T19:15:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareSearch } from '../server/modules/runs/mcp-tools/discovery/search.js';

// Synthetic catalogs, not full service exports. No business terms are added to production.
const catalog = {
  plane: {
    project: 'Projects in a workspace',
    project_estimate: 'Estimates for a project',
    workitem: 'Work items -- issues, tasks and epics',
    workitem_comment: 'Comments on a work item',
    view: 'Saved views of work items',
    work_log: 'Time logged against a work item',
    state: 'Workflow states',
  },
  plane2: {
    project: 'Projects in another workspace',
    workitem: 'Tasks and issues',
    delete_issue: 'Remove an issue',
  },
  github: {
    list_issues: 'List repository issues',
    get_issue: 'Get one issue',
    delete_issue: 'Remove an issue',
    get_pull_request: 'Retrieve a merge proposal',
    search: 'Search repositories',
  },
  jira: {
    search: 'Search issues',
    delete_issue: 'Remove an issue',
    project: 'List projects',
    sprint: 'Sprint backlog',
  },
  notion: { search: 'Find pages and documents', page: 'Document contents' },
  factory: {
    list_defective_batches: 'Quality failures',
    list_production_orders: 'Manufacturing orders',
    get_machine_status: 'Machine telemetry',
  },
  archive: { search: '搜索档案记录', export_pdf: '导出报告' },
  memory: { search: 'Search memory' },
} as const;
const tools = Object.entries(catalog).flatMap(([namespace, entries]) =>
  Object.entries(entries).map(([name, description]) => ({
    namespace,
    name,
    description,
    namespaceDescription: '',
    parameters: [],
    toolName: `${namespace}_${name}`,
  })),
);
const search = prepareSearch(tools);
const cases: readonly [string | undefined, string, string][] = [
  ['plane', 'project', 'plane.project'],
  ['plane', 'workitem', 'plane.workitem'],
  ['plane', 'workitem comment', 'plane.workitem_comment'],
  ['plane', 'workflow', 'plane.state'],
  ['plane', 'issues tasks', 'plane.workitem'],
  ['plane', 'work item', 'plane.workitem'],
  ['plane2', 'project', 'plane2.project'],
  ['github', 'list issues', 'github.list_issues'],
  ['github', 'pull request', 'github.get_pull_request'],
  ['jira', 'backlog', 'jira.sprint'],
  ['notion', 'documents', 'notion.search'],
  ['factory', 'quality failures', 'factory.list_defective_batches'],
  ['memory', 'search', 'memory.search'],
  [undefined, 'machine telemetry', 'factory.get_machine_status'],
  [undefined, 'manufacturing orders', 'factory.list_production_orders'],
  [undefined, '搜索档案', 'archive.search'],
  [undefined, '导出报告', 'archive.export_pdf'],
  [undefined, 'repository issues', 'github.list_issues'],
  [undefined, 'plane project', 'plane.project'],
  [undefined, 'github pull request', 'github.get_pull_request'],
];
test('fixed relevance corpus: report first-hit and top-five separately, without retries', (t) => {
  const reversed = prepareSearch([...tools].reverse());
  const ranks = cases.map(([namespace, query, target]) => {
    const request = { namespace, query, limit: 5 };
    const page = search(request);
    assert.deepEqual(page, reversed(request));
    if (namespace)
      assert.ok(page.items.every((item) => item.path.startsWith(`tools.${namespace}.`)));
    const rank = page.items.findIndex((i) => i.path === `tools.${target}`) + 1;
    if (rank !== 1)
      t.diagnostic(`${namespace ?? '*'} / ${query}: ${target} rank ${rank || '>5 or absent'}`);
    return rank;
  });
  const first = ranks.filter((r) => r === 1).length,
    top5 = ranks.filter((r) => r > 0).length;
  t.diagnostic(`Top-1 ${first}/${cases.length}, Top-5 ${top5}/${cases.length}`);
  assert.ok(first >= 18);
  assert.equal(top5, cases.length);
});
for (const [namespace, raw, rewrite, target] of [
  ['plane', '工单', 'workitem', 'workitem'],
  ['plane', '查询项目', 'project', 'project'],
  ['factory', '不合格批次', 'defective batches', 'list_defective_batches'],
  ['github', '合并请求', 'pull request', 'get_pull_request'],
  ['archive', 'export report', '导出报告', 'export_pdf'],
] as const)
  test(`cross-language ${namespace}: ${raw} → ${rewrite} (scripted, not model-generated)`, () => {
    const initial = search({ namespace, query: raw }).items;
    // export_pdf already matches the English verb despite a Chinese description.
    if (namespace === 'archive') assert.equal(initial[0]?.path, 'tools.archive.export_pdf');
    else assert.deepEqual(initial, []);
    assert.equal(
      search({ namespace, query: rewrite }).items[0]?.path,
      `tools.${namespace}.${target}`,
    );
  });
test('same destructive operation remains ambiguous globally; explicit scope isolates each target', () => {
  const query = 'delete issue';
  const expected = ['github', 'jira', 'plane2'];
  const paths = search({ query }).items.map((i) => i.path);
  for (const namespace of expected) {
    const target = `tools.${namespace}.delete_issue`;
    assert.ok(paths.includes(target));
    assert.equal(search({ namespace, query }).items[0]?.path, target);
  }
  assert.deepEqual(search({ namespace: 'missing', query }).items, []);
  assert.deepEqual(search({ query: 'oceanography' }).items, []);
});

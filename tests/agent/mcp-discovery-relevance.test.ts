/**
 * @file 验证多服务竞争下外部 MCP 工具召回质量。
 * @implementation 独立标注单目标和多目标集合，逐语言计算首查宏平均 Recall@5，另测同预算分搜、无匹配、歧义和重试。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareSearch } from '../../server/modules/runs/mcp-tools/discovery/search.js';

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

// Separate catalog so extra distractors cannot change the original single-target baseline.
const multiTools = tools.concat(
  Object.entries({
    docs: {
      lookup: '检索档案记录',
      report: '生成报告',
      download: '下载报告',
      history: '变更历史',
      review: '审核记录',
      comment: '添加评论',
      summary: '汇总审核结果',
      export: '导出档案',
    },
    orders: {
      list: '查询订单列表',
      detail: '查看订单详情',
      refund: '退款申请',
      payment: '支付记录',
      delivery: '物流跟踪',
      report: '订单统计报告',
      cancel: '取消订单',
      history: '订单变更历史',
    },
    warehouse: {
      stock: '库存查询',
      move: '库存调拨',
      batch: '生产批次',
      inspection: '批次质检记录',
      report: '质检报告',
      search: '查询入库记录',
    },
  }).flatMap(([namespace, entries]) =>
    Object.entries(entries).map(([name, description]) => ({
      namespace,
      name,
      description,
      namespaceDescription: '',
      parameters: [],
      toolName: `${namespace}_${name}`,
    })),
  ),
);

type RecallCase = readonly [scope: string | undefined, query: string, targets: readonly string[]];
const corpus: Record<'en' | 'zh', RecallCase[]> = {
  en: [
    ['plane', 'project estimates', ['plane.project', 'plane.project_estimate']],
    [
      'plane',
      'workitem comments workflow',
      ['plane.workitem', 'plane.workitem_comment', 'plane.state'],
    ],
    ['plane', 'work item time views', ['plane.workitem', 'plane.work_log', 'plane.view']],
    ['github', 'list get issues', ['github.list_issues', 'github.get_issue']],
    [
      undefined,
      'machine telemetry production orders quality failures',
      [
        'factory.get_machine_status',
        'factory.list_production_orders',
        'factory.list_defective_batches',
      ],
    ],
    [
      undefined,
      'delete issue',
      ['github.delete_issue', 'jira.delete_issue', 'plane2.delete_issue'],
    ],
    [undefined, 'projects', ['plane.project', 'plane2.project', 'jira.project']],
    [
      undefined,
      'search repositories documents memory',
      ['github.search', 'notion.search', 'memory.search'],
    ],
    [undefined, 'pull request sprint backlog', ['github.get_pull_request', 'jira.sprint']],
    [
      undefined,
      'plane workitem github issues',
      ['plane.workitem', 'github.list_issues', 'github.get_issue'],
    ],
  ],
  zh: [
    ['docs', '报告 生成 下载', ['docs.report', 'docs.download']],
    ['docs', '档案 检索 导出', ['docs.lookup', 'docs.export']],
    ['docs', '审核 记录 汇总 评论', ['docs.review', 'docs.summary', 'docs.comment']],
    ['orders', '订单 列表 详情', ['orders.list', 'orders.detail']],
    ['orders', '退款 支付 物流', ['orders.refund', 'orders.payment', 'orders.delivery']],
    ['warehouse', '库存 查询 调拨', ['warehouse.stock', 'warehouse.move']],
    [
      undefined,
      '生产 批次 质检 报告',
      ['warehouse.batch', 'warehouse.inspection', 'warehouse.report'],
    ],
    [undefined, '档案 记录', ['archive.search', 'docs.lookup']],
    [undefined, '变更历史', ['docs.history', 'orders.history']],
    [
      undefined,
      '报告',
      ['archive.export_pdf', 'docs.report', 'docs.download', 'warehouse.report', 'orders.report'],
    ],
  ],
};
function recallAtFive(paths: string[], targets: readonly string[]) {
  const top = new Set(paths.slice(0, 5));
  const missing = targets.filter((target) => !top.has(target));
  return { score: (targets.length - missing.length) / targets.length, missing };
}
test('Recall@5 excludes rank six and counts duplicate hits once', () => {
  assert.deepEqual(recallAtFive(['a', 'a', 'b', 'd', 'e', 'c'], ['a', 'b', 'c']), {
    score: 2 / 3,
    missing: ['c'],
  });
});
for (const [language, samples] of Object.entries(corpus))
  test(`multi-target ${language} macro Recall@5 >= 95%`, (t) => {
    const lookup = prepareSearch(multiTools);
    const reversed = prepareSearch([...multiTools].reverse());
    const catalogPaths = new Set(multiTools.map((tool) => `${tool.namespace}.${tool.name}`));
    assert.equal(samples.length, 10);
    const scores = samples.map(([namespace, query, targets]) => {
      assert.ok(targets.length >= 2 && targets.length <= 5);
      assert.equal(new Set(targets).size, targets.length);
      for (const target of targets) assert.ok(catalogPaths.has(target), target);
      const request = { namespace, query, limit: 5 };
      const page = lookup(request);
      assert.deepEqual(page, reversed(request));
      assert.ok(page.items.length <= 5);
      const paths = page.items.map((i) => i.path.replace(/^tools\./u, ''));
      if (namespace) assert.ok(paths.every((p) => p.startsWith(`${namespace}.`)));
      const { score, missing } = recallAtFive(paths, targets);
      t.diagnostic(JSON.stringify({ namespace, query, paths, missing, score }));
      return score;
    });
    const mean = scores.reduce((sum, n) => sum + n, 0) / scores.length;
    t.diagnostic(
      `${language} macro Recall@5=${mean.toFixed(4)}; complete=${scores.filter((s) => s === 1).length}/${samples.length}`,
    );
    assert.ok(mean >= 0.95, `${language} macro Recall@5=${mean}`);
  });
test('scripted scoped discovery covers the Plane/GitHub targets with five total slots', (t) => {
  const sample = corpus.en.find(([, query]) => query === 'plane workitem github issues');
  assert.ok(sample);
  const [, query, targets] = sample;
  const lookup = prepareSearch(multiTools);
  const global = lookup({ query, limit: 5 });
  const scoped = [
    lookup({ namespace: 'plane', query: 'workitem', limit: 2 }),
    lookup({ namespace: 'github', query: 'list issues', limit: 3 }),
  ];
  const paths = scoped.flatMap((page) =>
    page.items.map((item) => item.path.slice('tools.'.length)),
  );
  assert.equal(paths.length, 5);
  assert.ok(paths.slice(0, 2).every((path) => path.startsWith('plane.')));
  assert.ok(paths.slice(2).every((path) => path.startsWith('github.')));
  const baseline = recallAtFive(
    global.items.map((item) => item.path.slice('tools.'.length)),
    targets,
  );
  const split = recallAtFive(paths, targets);
  t.diagnostic(JSON.stringify({ baseline, split, paths }));
  assert.deepEqual(split, { score: 1, missing: [] });
});

test('no targets and scoped recovery are not scored as first-query hits', () => {
  const lookup = prepareSearch(multiTools);
  for (const query of ['天体物理', 'oceanography']) assert.deepEqual(lookup({ query }).items, []);
  assert.deepEqual(lookup({ namespace: 'plane', query: '工单' }).items, []);
  const paths = [];
  let offset = 0;
  for (let i = 0; i < multiTools.length; i++) {
    const page = lookup({ namespace: 'plane', offset, limit: 2 });
    paths.push(...page.items.map((item) => item.path));
    if (!page.next) break;
    assert.ok(page.next.offset > offset);
    offset = page.next.offset;
  }
  assert.deepEqual(
    paths,
    Object.keys(catalog.plane)
      .sort()
      .map((name) => `tools.plane.${name}`),
  );
});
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

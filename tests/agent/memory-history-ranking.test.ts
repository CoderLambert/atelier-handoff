/**
 * @file 本地历史回忆的分词、相关性与原文定位回放。
 * @implementation 用中英混合对照、角色与否定反例、重复副本和受限大批次验证首条命中、误标和耗时。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { rankHistory } from '#server/modules/memory/history/rank.js';
import type { Message } from '#shared/types.js';

function msg(id: string, text: string, role: Message['role'] = 'user'): Message {
  return {
    id,
    role,
    text,
    sessionId: 'session-' + id,
    runId: 'run-' + id,
    createdAt: '2027-01-01T00:00:00Z',
  };
}

function replay(t: TestContext, corpus: Message[], cases: [string, string | null][]) {
  const failures = cases.flatMap(([query, expected]) => {
    const got = rankHistory(query, corpus)[0]?.message.id ?? null;
    return got === expected ? [] : [{ query, expected, got }];
  });
  t.diagnostic(
    JSON.stringify({ top1: cases.length - failures.length, total: cases.length, failures }),
  );
  assert.deepEqual(failures, []);
}

test('ADR SQLite 分词探针，完整中文词和两字词', (t) => {
  replay(
    t,
    [
      msg('zh', '我们最终决定采用工作树隔离。'),
      msg('en', 'Use workspace isolation for project security.'),
    ],
    [
      ['工作树', 'zh'],
      ['隔离', 'zh'],
      ['workspace', 'en'],
      ['security', 'en'],
    ],
  );
});

const corpus = [
  msg('scheme', '我们最终决定采用分层缓存技术方案，避免重复请求。'),
  msg('failure', '修复构建错误的方法是锁定依赖版本。', 'assistant'),
  msg('feature', '导出功能应支持选择输出文件夹。'),
  msg('reverse', 'Isolation workspace.'),
  msg('phrase', 'The project uses workspace isolation for the terminal.'),
  msg('permission', '重新授权后权限恢复正常。'),
  msg('tentative', 'SQLite 或许更好。'),
  msg('sqlite', '我们最终决定采用 SQLite，因为它支持本地事务。'),
  msg('question', '如何解决登录超时？'),
  msg('login', '修复登录超时的方法是刷新会话令牌。', 'assistant'),
  msg('keyboard', '请在产品设计中保留键盘导航。'),
  msg('design', '产品设计还没定。'),
  msg('editor', '之前的编辑器全屏切换会重置光标。'),
  msg('tree', '我们最终决定采用工作树隔离，避免文件冲突。'),
  msg('work', '上次的工作时间太长。'),
  msg('menu', 'The product must support keyboard navigation.'),
  msg('menu-idea', 'Keyboard navigation?'),
  msg('upload', 'Fixed the upload timeout by reusing the connection.', 'assistant'),
  msg('upload-ask', 'Upload timeout?'),
  msg('cache', 'We decided to use Redis for caching because of its expiration policy.'),
  msg('cache-maybe', 'Redis for caching?'),
  msg('shortcut', 'Use Ctrl+B to toggle the sidebar.'),
  msg('limit', '建议调整 AGENT_TOOL_LIMIT 的默认值。'),
  msg('rpc', 'memory.list 返回了空数组。'),
  msg('test', 'src/search.test.ts covers the ranking.'),
  msg('error', 'ERR_MODULE_NOT_FOUND 出现在插件安装后。', 'assistant'),
  msg('manager', 'Use pnpm to install dependencies.'),
  msg('module', '检查 memory.lists 的响应。'),
];

test('中文提问首条命中', (t) =>
  replay(t, corpus, [
    ['我们之前为什么选择这个技术方案？', 'scheme'],
    ['上次是怎么解决这个错误的？', 'failure'],
    ['哪次会话讨论过这个功能？', 'feature'],
    ['为什么选工作树隔离？', 'tree'],
    ['上次如何解决登录超时？', 'login'],
    ['我之前提出过哪些产品设计要求？', 'keyboard'],
    ['哪次会话讨论过编辑器全屏切换？', 'editor'],
    ['键盘导航', 'keyboard'],
    ['工作树', 'tree'],
    ['本地事务', 'sqlite'],
    ['刷新会话令牌', 'login'],
  ]));
test('English intent and mixed identifier top result', (t) =>
  replay(t, corpus, [
    ['Why did we choose SQLite?', 'sqlite'],
    ['Why did we choose Redis for caching?', 'cache'],
    ['How did we fix the upload timeout?', 'upload'],
    ['What are the keyboard navigation requirements?', 'menu'],
    ['Which session discussed workspace isolation?', 'phrase'],
    ['Which session discussed the sidebar?', 'shortcut'],
    ['Ctrl+B', 'shortcut'],
    ['src/search.test.ts', 'test'],
    ['为什么选SQLite？', 'sqlite'],
    ['之前讨论过 AGENT_TOOL_LIMIT 吗？', 'limit'],
    ['memory.list', 'rpc'],
    ['上次如何解决 err_module_not_found？', 'error'],
  ]));
test('无关内容、常用提问词和标识符子串不召回', (t) =>
  replay(t, corpus, [
    ['npm', null],
    ['memory.lis', null],
    ['AGENT_TOOL', null],
    ['哪次会话讨论过权限降级？', null],
    ['how did we fix DNS?', null],
    ['为什么选？', null],
    ['.*', null],
  ]));

test('只标注明确的用户决定和需求，不因否定、假设、引用、模型表述或隔段话题误标决定', (t) => {
  const decisions = [
    '我们最终决定采用 SQLite，因为它支持本地事务。',
    'Final decision: use SQLite.',
    'We decided to use SQLite.',
  ];
  const discussions = [
    'SQLite 支持本地事务。',
    '是否最终决定采用 SQLite？',
    '我们没有最终决定采用 SQLite。',
    '我们最终决定不用 SQLite。',
    '我们最终决定采用 SQLite 吗？',
    '如果最终决定采用 SQLite，需要迁移。',
    '我们最终决定采用 SQLite，但可能会改变。',
    '他提到“我们最终决定采用 SQLite”。',
    '我们最终决定采用其他方案。SQLite 仍在评估。',
    'We did not decide to use SQLite.',
    'If we decided to use SQLite, what would change?',
    'Final decision: do not use SQLite.',
    'Final decision: maybe SQLite.',
    'We decided to use SQLite?',
    'Final decision: SQLite was rejected.',
    '我们最终决定采用 SQLite 的话，才需要做迁移。',
    '我们最终决定采用 SQLite 只是举例。',
    '请问 SQLite 稳定吗？',
    'Final decision: use SQLite as an example.',
    'Final decision: SQLite is still under review.',
  ];
  const checks = [
    ...decisions.map((text) => [msg('d', text), 'decision'] as const),
    ...discussions.map((text) => [msg('n', text), 'discussion'] as const),
    ...decisions.map((text) => [msg('a', text, 'assistant'), 'discussion'] as const),
  ];
  const failures = checks.flatMap(([m, expected]) => {
    const got = rankHistory('SQLite', [m])[0]?.kind;
    return got === expected ? [] : [{ role: m.role, text: m.text, expected, got }];
  });
  t.diagnostic(
    JSON.stringify({ correct: checks.length - failures.length, total: checks.length, failures }),
  );
  assert.deepEqual(failures, []);
  for (const m of corpus.filter((m) => m.id === 'keyboard' || m.id === 'menu')) {
    assert.equal(
      rankHistory(m.id === 'keyboard' ? '键盘导航' : 'keyboard', [m])[0]?.kind,
      'requirement',
    );
  }
});

test('保留同角色的首个规范化副本，并限制返回数，不改输入', () => {
  const first = Object.freeze(msg('first', '  ＳＱＬｉｔｅ   migrations\nlock '));
  const source = Object.freeze([
    first,
    msg('copy', 'SQLite migrations lock'),
    msg('reply', 'SQLite migrations lock', 'assistant'),
  ]);
  const hits = rankHistory('sqlite', source);
  assert.equal(hits.length, 2);
  assert.ok(hits.some((hit) => hit.message === first));
  assert.ok(hits.some((hit) => hit.message.role === 'assistant'));
  assert.equal(
    rankHistory(
      'sqlite',
      Array.from({ length: 25 }, (_, i) => msg(String(i), 'sqlite fixture ' + i)),
    ).length,
    13,
  );
});

test('长消息取包含匹配的连续原文，兼容长度变化和代理对', () => {
  for (const lead of ['😄'.repeat(960), 'ﬃ'.repeat(1400), 'İ'.repeat(1500), 'ﬃ'.repeat(300)]) {
    const m = msg(
      'unicode',
      lead + '🔒ＦＴＳ５ 搜索成功。' + 'e\u0301'.repeat(600) + '🐣'.repeat(600),
    );
    const hit = rankHistory('FTS5', [m])[0];
    assert.ok(hit && hit.excerpt.length <= 440 && m.text.includes(hit.excerpt));
    assert.ok(hit.excerpt.includes('ＦＴＳ５'));
    assert.doesNotMatch(hit.excerpt, /\p{Cs}/u);
  }
});

test('离线单批纯排序耗时，首轮与后续重复分开记录', (t) => {
  const rows = Array.from({ length: 320 }, (_, i) =>
    msg(String(i), '项目说明 '.repeat(470) + i + (i === 315 ? ' 登录超时在新版中已经修复。' : '')),
  );
  for (const [query, expectedHits] of [
    ['上次如何解决登录超时？', 1],
    ['项目说明', 13],
  ] as const) {
    const elapsed: number[] = [];
    for (let i = 0; i <= 20; i++) {
      const start = performance.now();
      const result = rankHistory(query, rows);
      elapsed.push(performance.now() - start);
      assert.equal(result.length, expectedHits);
      if (expectedHits === 1) assert.equal(result[0]?.message.id, '315');
    }
    const firstMs = elapsed.shift();
    elapsed.sort((a, b) => a - b);
    t.diagnostic(
      JSON.stringify({
        query,
        messages: rows.length,
        utf8Bytes: rows.reduce((n, m) => n + Buffer.byteLength(m.text), 0),
        firstMs,
        repeats: elapsed.length,
        p95Ms: elapsed[Math.ceil(elapsed.length * 0.95) - 1],
      }),
    );
  }
});

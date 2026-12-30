/**
 * @file 验证专家顾问前端纯逻辑模型（过滤、本机模式冲突判定与项目级执行专家哈希信任记录）。
 * @implementation 使用内存 Storage stub 验证信任键按 projectId + advisorId + hash 隔离及变更重新触发。
 * @updated 2026-12-11T04:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeImportedAdvisorIntoCatalog,
  type AdvisorCatalogItem,
} from '../../../../../shared/advisors/index.js';
import {
  advisorTrustKey,
  filterAdvisorItems,
  formatAdvisorSnapshotTooltip,
  isAdvisorNativeConflict,
  parseAdvisorChecklistItem,
  parseAdvisorSlashCommand,
  readTrustedAdvisorKeys,
  requiresProjectAdvisorTrust,
  resolveCompositeMemberLabels,
  saveTrustedAdvisorKey,
} from '../advisor-ui-model';

function makeItem(overrides: Partial<AdvisorCatalogItem> = {}): AdvisorCatalogItem {
  return {
    id: 'code-reviewer',
    name: '代码审查顾问',
    domain: 'engineering',
    mode: 'advisory',
    summary: '聚焦正确性与边界条件',
    triggers: ['代码审查', 'PR Review'],
    source: 'builtin',
    hash: 'aaa111bbb222',
    estimatedTokens: 320,
    sections: {
      mission: '审查代码',
      criticalRules: ['指出具体位置'],
      checklist: ['检查边界条件'],
    },
    ...overrides,
  };
}

test('filterAdvisorItems filters by domain and keyword across name, summary, and triggers', () => {
  const items = [
    makeItem(),
    makeItem({
      id: 'security-auditor',
      name: '安全审计顾问',
      domain: 'security',
      summary: '鉴权与注入核查',
      triggers: ['漏洞排查'],
    }),
  ];
  assert.equal(filterAdvisorItems(items, '', 'all').length, 2);
  assert.equal(filterAdvisorItems(items, '', 'security').length, 1);
  assert.equal(filterAdvisorItems(items, 'pr review', 'all')[0]?.id, 'code-reviewer');
  assert.equal(filterAdvisorItems(items, '漏洞', 'all')[0]?.id, 'security-auditor');
});

test('isAdvisorNativeConflict flags only advisory experts in native mode', () => {
  assert.equal(isAdvisorNativeConflict(makeItem({ mode: 'advisory' }), 'native'), true);
  assert.equal(isAdvisorNativeConflict(makeItem({ mode: 'advisory' }), 'edit'), false);
  assert.equal(isAdvisorNativeConflict(makeItem({ mode: 'execution' }), 'native'), false);
  assert.equal(isAdvisorNativeConflict(undefined, 'native'), false);
});

test('requiresProjectAdvisorTrust gates project execution advisors by hash and re-prompts on hash change', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const builtinExec = makeItem({ source: 'builtin', mode: 'execution' });
  const projectAdvisory = makeItem({ source: 'project', mode: 'advisory' });
  const projectExec = makeItem({
    id: 'repo-fixer',
    source: 'project',
    mode: 'execution',
    hash: 'h1',
  });

  const initial = readTrustedAdvisorKeys(storage);
  assert.equal(requiresProjectAdvisorTrust(builtinExec, 'p1', initial), false);
  assert.equal(requiresProjectAdvisorTrust(projectAdvisory, 'p1', initial), false);
  assert.equal(requiresProjectAdvisorTrust(projectExec, 'p1', initial), true);

  const updated = saveTrustedAdvisorKey(
    advisorTrustKey('p1', projectExec.id, projectExec.hash),
    storage,
  );
  assert.equal(requiresProjectAdvisorTrust(projectExec, 'p1', updated), false);
  assert.equal(requiresProjectAdvisorTrust({ ...projectExec, hash: 'h2' }, 'p1', updated), true);
  assert.equal(requiresProjectAdvisorTrust(projectExec, 'p2', updated), true);
});

test('parseAdvisorSlashCommand matches leading /advisor with optional search query only', () => {
  assert.deepEqual(parseAdvisorSlashCommand('/advisor'), { query: '' });
  assert.deepEqual(parseAdvisorSlashCommand('  /advisor   安全审计  '), { query: '安全审计' });
  assert.deepEqual(parseAdvisorSlashCommand('/ADVISOR review'), { query: 'review' });
  assert.equal(parseAdvisorSlashCommand('hello /advisor'), null);
  assert.equal(parseAdvisorSlashCommand('/advisor\nsecond line'), null);
  assert.equal(parseAdvisorSlashCommand('/plan'), null);
});

test('parseAdvisorChecklistItem strips leading bullets and extracts bracketed category tags', () => {
  assert.deepEqual(parseAdvisorChecklistItem('• [信息层级] 主操作是否唯一突出'), {
    tag: '信息层级',
    text: '主操作是否唯一突出',
  });
  assert.deepEqual(parseAdvisorChecklistItem('- 【状态完备】边界字数是否优雅处理'), {
    tag: '状态完备',
    text: '边界字数是否优雅处理',
  });
  assert.deepEqual(parseAdvisorChecklistItem('• 普通检查项无标签'), {
    text: '普通检查项无标签',
  });
});

test('mergeImportedAdvisorIntoCatalog updates catalog cache synchronously and respects workspaceFree', () => {
  const existing = {
    items: [makeItem()],
    domains: [],
    issues: [],
  };
  const importedAdvisory = makeItem({ id: 'new-advisory', source: 'user', mode: 'advisory' });
  const updated = mergeImportedAdvisorIntoCatalog(existing, importedAdvisory, false);
  assert.equal(updated?.items.length, 2);
  assert.ok(updated?.items.some((i) => i.id === 'new-advisory'));

  const importedExec = makeItem({ id: 'new-exec', source: 'user', mode: 'execution' });
  const wfUnchanged = mergeImportedAdvisorIntoCatalog(existing, importedExec, true);
  assert.equal(wfUnchanged?.items.length, 1);
  assert.ok(!wfUnchanged?.items.some((i) => i.id === 'new-exec'));
});

test('resolveCompositeMemberLabels and formatAdvisorSnapshotTooltip handle composite reviews', () => {
  const catalog = [
    makeItem({ id: 'code-reviewer', name: '代码审查顾问' }),
    makeItem({ id: 'security-auditor', name: '安全审计顾问' }),
  ];
  assert.deepEqual(resolveCompositeMemberLabels(undefined, catalog), []);
  assert.deepEqual(
    resolveCompositeMemberLabels(['code-reviewer', 'security-auditor', 'missing-id'], catalog),
    [
      { id: 'code-reviewer', name: '代码审查顾问' },
      { id: 'security-auditor', name: '安全审计顾问' },
      { id: 'missing-id', name: 'missing-id' },
    ],
  );

  const tooltip = formatAdvisorSnapshotTooltip(
    {
      id: 'dual-code-security-review',
      name: '代码 + 安全双审',
      mode: 'advisory',
      hash: 'abcdef123456',
      members: [
        { id: 'code-reviewer', name: '代码审查顾问' },
        { id: 'security-auditor', name: '安全审计顾问' },
      ],
    },
    '只读',
  );
  assert.match(tooltip, /代码审查顾问 \+ 安全审计顾问/);
  assert.match(tooltip, /#abcdef123456/);
});

test('filterAdvisorItems matches composite advisor member IDs', () => {
  const combo = makeItem({
    id: 'dual-code-security-review',
    name: '代码 + 安全双审',
    members: ['code-reviewer', 'security-auditor'],
    triggers: ['双审'],
  });
  assert.equal(filterAdvisorItems([combo], 'security-auditor', 'all').length, 1);
});

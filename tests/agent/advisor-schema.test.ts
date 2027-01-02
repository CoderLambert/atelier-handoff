/**
 * @file 验证专家顾问共享 Schema 单源约束（frontmatter 编写校验、组合拒绝规则与传输层解析）。
 * @implementation 覆盖合法单专家/组合专家 frontmatter、非 advisory 模式/重复成员/自包含拒绝以及 advisorDefinitionSchema 宽松传输边界。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  advisorCatalogResponseSchema,
  advisorDefinitionSchema,
  advisorFrontmatterBaseObjectSchema,
  advisorFrontmatterSchema,
  isCompositeAdvisor,
} from '../../shared/advisors/schema.js';

const validSingleFrontmatter = {
  id: 'security-auditor',
  name: 'Security Auditor',
  domain: 'security',
  mode: 'execution' as const,
  summary: 'Reviews code and architecture for security flaws.',
  triggers: ['security', 'audit'],
};

test('advisorFrontmatterSchema accepts valid single and composite advisors', () => {
  const single = advisorFrontmatterSchema.parse(validSingleFrontmatter);
  assert.equal(single.id, 'security-auditor');
  assert.equal(isCompositeAdvisor(single), false);

  const composite = advisorFrontmatterSchema.parse({
    id: 'release-review',
    name: 'Release Review Panel',
    domain: 'engineering',
    mode: 'advisory',
    summary: 'Composite review across security and testing.',
    members: ['security-auditor', 'qa-lead'],
  });
  assert.deepEqual(composite.triggers, []);
  assert.equal(isCompositeAdvisor(composite), true);

  assert.equal(
    advisorFrontmatterBaseObjectSchema.safeParse({
      id: 'panel-a',
      name: 'Panel A',
      domain: 'engineering',
      mode: 'execution',
      summary: 'Base object omits superRefine rules.',
      members: ['panel-a', 'panel-a'],
    }).success,
    true,
  );
});

test('advisorFrontmatterSchema rejects composite advisor with non-advisory mode', () => {
  const result = advisorFrontmatterSchema.safeParse({
    ...validSingleFrontmatter,
    mode: 'execution',
    members: ['arch-reviewer', 'qa-lead'],
  });
  assert.equal(result.success, false);
  assert.ok(
    result.error.issues.some(
      (issue) =>
        issue.path[0] === 'mode' &&
        issue.message === 'Composite review advisors must use mode: advisory',
    ),
  );
});

test('advisorFrontmatterSchema rejects composite advisor with duplicate members', () => {
  const result = advisorFrontmatterSchema.safeParse({
    ...validSingleFrontmatter,
    mode: 'advisory',
    members: ['arch-reviewer', 'arch-reviewer'],
  });
  assert.equal(result.success, false);
  assert.ok(
    result.error.issues.some(
      (issue) =>
        issue.path[0] === 'members' &&
        issue.message === 'Composite review advisor members must be unique',
    ),
  );
});

test('advisorFrontmatterSchema rejects composite advisor self-inclusion', () => {
  const result = advisorFrontmatterSchema.safeParse({
    ...validSingleFrontmatter,
    id: 'panel-self',
    mode: 'advisory',
    members: ['panel-self', 'qa-lead'],
  });
  assert.equal(result.success, false);
  assert.ok(
    result.error.issues.some(
      (issue) =>
        issue.path[0] === 'members' &&
        issue.message === 'Composite review advisor cannot include itself as a member',
    ),
  );
});

test('advisorDefinitionSchema parses transport payloads with intentionally looser metadata bounds', () => {
  const longName = 'A'.repeat(120);
  const longSummary = 'S'.repeat(300);
  const parsed = advisorDefinitionSchema.parse({
    id: 'legacy-panel',
    name: longName,
    domain: 'Custom Domain',
    mode: 'execution',
    summary: longSummary,
    triggers: ['one'],
    members: ['legacy-panel', 'legacy-panel'],
    source: 'user',
    sourcePath: '/tmp/legacy-panel.md',
    hash: 'abc123',
    estimatedTokens: 420,
    sections: {
      mission: 'Review changes.',
      criticalRules: ['Rule 1'],
      checklist: ['Check 1'],
    },
  });

  assert.equal(parsed.name, longName);
  assert.equal(parsed.domain, 'Custom Domain');
  assert.equal(parsed.summary, longSummary);
  assert.equal(parsed.estimatedTokens, 420);

  const catalog = advisorCatalogResponseSchema.parse({
    items: [parsed],
    domains: [{ id: 'engineering', label: '工程', labelEn: 'Engineering' }],
    issues: [{ source: 'project', filePath: 'bad.md', message: 'Parse error' }],
  });
  assert.equal(catalog.items.length, 1);
});

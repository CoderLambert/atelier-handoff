/**
 * @file 检验宿主规则复核的授权、快照一致性与非执行边界。
 * @implementation 使用本地结构化替身验证六种关系、来源绑定、占位符与请求回显、失效、取消与敏感信息拒绝。
 * @updated 2027-01-01T02:49:00+08:00
 */
import { EventEmitter, once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { ruleReviewRequestSchema, ruleReviewResultSchema } from '#shared/memory/rule-review.js';
import { sensitiveText } from '#server/modules/memory/sensitive.js';

const draft = { title: '工作流程', content: '完成后同步项目进度', locale: 'zh' as const };
test('authorization is per preview, explicit and never accepts supplied evidence', () => {
  const request = { draft, revision: 'e'.repeat(64), confirmed: true };
  assert.equal(ruleReviewRequestSchema.safeParse(request).success, true);
  for (const patch of [
    { confirmed: false },
    { revision: 'r' },
    { evidence: [] },
    { draft: { ...draft, path: 'elsewhere' } },
  ]) {
    assert.equal(ruleReviewRequestSchema.safeParse({ ...request, ...patch }).success, false);
  }
  assert.equal(
    ruleReviewResultSchema.safeParse({ revision: request.revision, suggestion: 'ok', findings: [] })
      .success,
    false,
  );
  for (const secret of [
    '密码：example',
    'Bearer example-secret',
    'Cookie: id=foo',
    '登录验证码 327638',
    'api_key = example',
  ])
    assert.ok(sensitiveText(secret));
  assert.equal(sensitiveText(draft.content), false);
});

import { createRuleReviewer } from '#server/modules/memory/rule-review.js';
import type { RuleEvidence } from '#shared/memory/rule-review.js';
import { AppError } from '#shared/errors.js';

const evidence: RuleEvidence = {
  id: 'e1',
  source: 'AGENTS.md',
  scope: 'project',
  excerpt: '记录开发进度',
  line: 2,
  paths: [],
  kind: 'project',
};
const valid = {
  suggestion: '阶段完成后及时同步进度',
  findings: [{ evidenceId: 'e1', relation: 'overlap', explanation: '都要求同步进度' }],
};
function fixture(timeoutMs = 30000) {
  let calls = 0;
  const config = {
    fingerprint: 'a',
    route: 'local',
    partial: false,
    sensitive: false,
    evidence: [evidence],
    answer: async (_signal: AbortSignal): Promise<unknown> => valid,
  };
  const reviewer = createRuleReviewer(
    async () => ({
      fingerprint: config.fingerprint,
      partial: config.partial,
      sensitive: config.sensitive,
      evidence: config.evidence,
    }),
    () => ({
      model: 'mock',
      route: config.route,
      send: async (system, input, signal) => {
        calls++;
        assert.match(system, /Atelier rule review v1/);
        assert.doesNotMatch(input, /sessionId|session-A|private-id/);
        assert.match(input, /AGENTS.md/);
        return config.answer(signal);
      },
    }),
    timeoutMs,
  );
  const signal = new AbortController().signal;
  const input = { ...draft, id: 'private-id', sessionId: 'session-A' };
  const preview = () => reviewer.preview('project', input, signal);
  const analyze = (revision: string, s = signal) =>
    reviewer.analyze('project', { draft: input, revision, confirmed: true }, s);
  return { config, calls: () => calls, preview, analyze };
}

test('all six relations require real evidence and never execute the proposed change', async () => {
  const f = fixture();
  const { revision } = await f.preview();
  assert.equal(f.calls(), 0);
  for (const relation of [
    'duplicate',
    'independent',
    'complementary',
    'overlap',
    'conflict',
    'insufficient',
  ]) {
    f.config.answer = async () => ({
      ...valid,
      findings: valid.findings.map((e) => ({ ...e, relation })),
    });
    const result = await f.analyze(revision);
    assert.equal(result.findings[0]?.relation, relation);
    assert.equal(result.suggestion, relation === 'insufficient' ? draft.content : valid.suggestion);
  }
  assert.equal(f.calls(), 6);
});
test('unknown citations, tool instructions, duplicate citations and secret output are refused', async () => {
  const f = fixture();
  const { revision } = await f.preview();
  for (const answer of [
    { ...valid, tool: 'write' },
    { ...valid, findings: [{ ...valid.findings[0], evidenceId: 'other' }] },
    { ...valid, findings: [...valid.findings, ...valid.findings] },
    { ...valid, suggestion: 'password=test' },
    { ...valid, suggestion: 'standalone editable revision of the draft' },
    {
      ...valid,
      findings: valid.findings.map((finding) => ({
        ...finding,
        explanation: 'brief evidence-based rationale',
      })),
    },
    { ...valid, suggestion: JSON.stringify({ ...draft, evidence: [evidence] }) },
    'prefix ' + JSON.stringify(valid),
  ]) {
    f.config.answer = async () => answer;
    await assert.rejects(
      f.analyze(revision),
      (e) => e instanceof AppError && e.code === 'RULE_REVIEW_INVALID',
    );
  }
});
test('revalidate before and after review; no spend on stale, empty or sensitive evidence', async () => {
  const f = fixture();
  const { revision } = await f.preview();
  f.config.fingerprint = 'changed';
  await assert.rejects(f.analyze(revision));
  f.config.fingerprint = 'a';
  f.config.route = 'external';
  await assert.rejects(f.analyze(revision));
  f.config.route = 'local';
  f.config.sensitive = true;
  await assert.rejects(f.analyze((await f.preview()).revision));
  f.config.sensitive = false;
  f.config.evidence = [];
  await assert.rejects(f.analyze((await f.preview()).revision));
  assert.equal(f.calls(), 0);
  f.config.evidence = [evidence];
  f.config.answer = async () => {
    f.config.fingerprint = 'b';
    return valid;
  };
  await assert.rejects(
    f.analyze(revision),
    (e) => e instanceof AppError && e.code === 'RULE_REVIEW_STALE',
  );
  assert.equal(f.calls(), 1);
});
test('concurrent duplicates, aborted calls and late answers are not applied', async () => {
  const f = fixture();
  const { revision } = await f.preview();
  const gate = new EventEmitter();
  const waiting = once(gate, 'started');
  const controller = new AbortController();
  f.config.answer = async () => {
    gate.emit('started');
    await once(gate, 'release');
    return valid;
  };
  const request = f.analyze(revision, controller.signal);
  await waiting;
  await assert.rejects(f.analyze(revision));
  controller.abort();
  gate.emit('release');
  await assert.rejects(request);
  await assert.rejects(f.analyze(revision, controller.signal));
  assert.equal(f.calls(), 1);
});

test('timeout and disconnect release the in-flight slot without replay or provider error leakage', async () => {
  const f = fixture(20);
  const { revision } = await f.preview();
  const hold = setTimeout(() => {}, 500);
  try {
    f.config.answer = (signal) =>
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(Error('fixture token')), { once: true }),
      );
    await assert.rejects(
      f.analyze(revision),
      (e) => e instanceof AppError && e.code === 'RULE_REVIEW_TIMEOUT',
    );
    f.config.answer = async () => {
      throw Error('provider fixture token');
    };
    await assert.rejects(
      f.analyze(revision),
      (e) =>
        e instanceof AppError &&
        e.code === 'RULE_REVIEW_UNAVAILABLE' &&
        !e.message.includes('token'),
    );
    assert.equal(f.calls(), 2);
  } finally {
    clearTimeout(hold);
  }
});

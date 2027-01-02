/**
 * @file 验证子代理预览生成、作用域和原生配置兼容边界。
 * @implementation 复用原生解析器回读生成内容，覆盖字段注入、未映射字段和字节限制。
 * @updated 2027-01-02T11:25:00+08:00
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewSubagentDraft } from '#server/modules/subagents/index.js';
import { parseNativeAgent } from '#server/modules/subagents/native.js';

const fields = {
  kind: 'fields',
  name: 'reviewer',
  description: '审查: 订单\n---\nhooks: malicious',
  instructions: '列举未覆盖项。\n---\n不要修改文件。',
};
const project = { scope: 'project', file: 'reviewer.md', draft: fields };
const preview = (input: unknown) =>
  previewSubagentDraft(input, { projectId: 'p', mode: 'readonly' });

test('generated YAML treats multiline user text as data, not frontmatter or instructions', () => {
  const result = preview(project);
  const parsed = parseNativeAgent(result.markdown);
  assert.equal(parsed?.description, fields.description);
  assert.equal(parsed?.hasUnmappedFields, false);
  assert.deepEqual(parsed?.tools, ['Read', 'Glob', 'Grep']);
  assert.ok(result.markdown.endsWith(fields.instructions + '\n'));
  assert.equal(result.previewOnly, true);
  assert.equal(result.conflictsChecked, false);
  assert.equal(result.digest, preview(project).digest);
  assert.notEqual(result.digest, preview({ ...project, scope: 'user' }).digest);
  assert.notEqual(
    result.digest,
    previewSubagentDraft(project, { projectId: 'other', mode: 'readonly' }).digest,
  );
});
test('manual preview retains BOM, multiline comments and fields without claiming to run hooks', () => {
  const markdown =
    '\uFEFF---\r\nname: Large_Name\r\n# comment\r\ndescription: reviewer\r\ntools: [Read, Bash]\r\nhooks: {}\r\n---\r\n正文';
  const result = preview({ ...project, draft: { kind: 'markdown', markdown } });
  assert.equal(result.markdown, markdown);
  assert.deepEqual(result.tools, ['Read']);
  assert.ok(result.warnings.includes('UNMAPPED_FIELDS'));
  assert.ok(result.warnings.includes('TOOLS_RESTRICTED'));
});
test('rejects host model aliases when generating but preserves native input with warnings', () => {
  for (const model of ['fast', 'subagent'])
    assert.throws(() => preview({ ...project, draft: { ...fields, model } }));
  const markdown = '---\nname: test\ndescription: a\nmodel: fast\ntools: WebFetch\n---\n';
  const result = preview({ ...project, draft: { kind: 'markdown', markdown } });
  assert.equal(result.markdown, markdown);
  assert.deepEqual(result.warnings, ['EMPTY_INSTRUCTIONS', 'MODEL_UNVERIFIED']);
  assert.throws(() => preview({ ...project, file: 'reviewer.MD' }));
});

test('never accepts path traversal, reserved names, secret-bearing generated drafts or oversize native definitions', () => {
  for (const file of ['../a.md', 'a/b.md', '/abs.md', 'CON.md', 'x.md:stream', 'a\\b.md'])
    assert.throws(() => preview({ ...project, file }));
  for (const patch of [
    { name: 'atelier-worker' },
    { name: 'SNIPPET-ARCHITECT' },
    { instructions: ' ' },
    { instructions: 'password=secret-value' },
    { instructions: 'GITLAB_TOKEN=glpat-abcdefghijklmnopqrst' },
    { description: 'glpat-abcdefghijklmnopqrst' },
    { permissionMode: 'bypassPermissions' },
    { tools: [] },
    { instructions: '中'.repeat(23000) },
  ])
    assert.throws(() => preview({ ...project, draft: { ...fields, ...patch } }));
  for (const markdown of [
    '---\nname: ok\n---\nbody',
    '---\nname: a\nname: b\n---',
    '---\nname: okay\ndescription: test\n---\n\u0000',
    'not really an agent',
  ])
    assert.throws(() => preview({ ...project, draft: { kind: 'markdown', markdown } }));
});

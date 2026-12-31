/**
 * @file 验证项目子代理只读目录的真实 HTTP、文件与 Profile 隔离。
 * @implementation 临时用户目录和项目库覆盖四源、草稿冲突与错误输入；预览不落盘、不启动执行。
 * @updated 2026-12-31T21:49:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { createApp } from '#server/app.js';

test('project catalog previews four sources without leaking prompts or changing native files', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-w1-http-'));
  const personal = join(root, 'personal');
  const workspace = join(root, 'project');
  const local = join(workspace, '.claude', 'agents');
  const old = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
  process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = personal;
  t.after(async () => {
    if (old === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = old;
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(local, { recursive: true });
  await mkdir(personal);
  const path = join(local, 'other-name.md');
  const raw =
    '\uFEFF---\r\nname: api-reviewer\r\ndescription: 中文审查\r\ntools: Read, Edit, Bash, Agent\r\nhooks: {custom: hidden-hook}\r\n---\r\nprivate-prompt';
  await writeFile(path, raw);
  await writeFile(
    join(personal, 'user.md'),
    '---\nname: my-agent\ndescription: global\n---\nsecret-body',
  );
  const app = await createApp({ data: join(root, 'data'), root });
  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const address = app.server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/api`;
    const boot = z
      .object({ csrfToken: z.string() })
      .parse(await (await fetch(`${base}/bootstrap`)).json());
    const headers = { 'Content-Type': 'application/json', 'X-Atelier-Token': boot.csrfToken };
    const id = randomUUID();
    app.store.put('projects', {
      id,
      name: 'project',
      path: workspace,
      branch: 'main',
      available: true,
      createdAt: new Date().toISOString(),
    });
    const endpoint = `${base}/projects/${id}`;
    const created = await fetch(`${endpoint}/agents`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'reader',
        instructions: 'private-instructions',
        mode: 'readonly',
        capabilities: ['read'],
      }),
    });
    assert.equal(created.status, 201, await created.text());
    const url = `${endpoint}/subagents`;
    const res = await fetch(url, { headers });
    const body = await res.text();
    assert.equal(res.status, 200, body);
    assert.doesNotMatch(body, /private-|secret-body|hidden-hook|atelier-w1-http-/);
    const schema = z.object({
      mode: z.string(),
      items: z.array(
        z.object({ name: z.string(), source: z.string(), tools: z.array(z.string()) }),
      ),
    });
    const catalog = schema.parse(JSON.parse(body));
    assert.equal(catalog.mode, 'readonly');
    assert.deepEqual(
      new Set(catalog.items.map((i) => i.source)),
      new Set(['builtin', 'project_file', 'user_file', 'project_profile']),
    );
    assert.deepEqual(catalog.items.find((i) => i.name === 'api-reviewer')?.tools, ['Read']);
    const edit = schema.parse(await (await fetch(`${url}?mode=edit`, { headers })).json());
    assert.deepEqual(edit.items.find((i) => i.name === 'reader')?.tools, ['Read', 'Glob']);
    assert.deepEqual(edit.items.find((i) => i.name === 'api-reviewer')?.tools, [
      'Read',
      'Edit',
      'Bash',
    ]);
    for (const query of ['mode=admin', 'mode=readonly&mode=edit', 'root=/tmp']) {
      assert.equal((await fetch(`${url}?${query}`, { headers })).status, 400);
    }
    assert.equal(
      (await fetch(`${base}/projects/${randomUUID()}/subagents`, { headers })).status,
      404,
    );
    assert.equal((await fetch(url, { method: 'POST', headers, body: '{}' })).status, 404);
    const preview = (input: unknown) =>
      fetch(`${url}/preview`, { method: 'POST', headers, body: JSON.stringify(input) });
    const fields = {
      name: 'contract-reader',
      description: 'API: 兼容性',
      instructions: '只做只读核对。',
    };
    const input = {
      scope: 'project',
      file: 'contract-reader.md',
      draft: { kind: 'fields', ...fields },
    };
    const proposed = await preview(input);
    assert.equal(proposed.status, 200);
    const draft = z
      .object({
        markdown: z.string(),
        digest: z.string(),
        previewOnly: z.literal(true),
        tools: z.array(z.string()),
        target: z.string(),
      })
      .parse(await proposed.json());
    assert.equal(draft.target, '.claude/agents/contract-reader.md');
    assert.deepEqual(draft.tools, ['Read', 'Glob', 'Grep']);
    const revised = await preview({
      ...input,
      draft: { kind: 'markdown', markdown: draft.markdown.replace('核对', '审查') },
    });
    assert.equal(revised.status, 200);
    assert.notEqual(
      z.object({ digest: z.string() }).parse(await revised.json()).digest,
      draft.digest,
    );
    assert.equal((await preview({ ...input, file: 'other-name.md' })).status, 409);
    assert.equal(
      (await preview({ ...input, draft: { ...input.draft, name: 'reader' } })).status,
      409,
    );
    assert.equal((await preview({ ...input, file: '../escape.md' })).status, 400);
    assert.equal((await preview({ ...input, apply: true })).status, 400);
    assert.equal(
      (await preview({ ...input, draft: { kind: 'markdown', markdown: '---\\nname: missing' } }))
        .status,
      400,
    );
    assert.equal(
      (
        await fetch(`${base}/projects/${randomUUID()}/subagents/preview`, {
          method: 'POST',
          headers,
          body: JSON.stringify(input),
        })
      ).status,
      404,
    );
    for (const [scope, dir] of [
      ['project', local],
      ['user', personal],
    ] as const) {
      await writeFile(join(dir, 'notes.md'), 'ordinary document');
      await mkdir(join(dir, 'folder.md'));
      for (const file of ['notes.md', 'folder.md'])
        assert.equal((await preview({ ...input, scope, file })).status, 409);
    }
    await writeFile(join(local, 'long.md'), '---\nname: 中文审查\ndescription: local\n---\nbody');
    const aliases = z
      .object({ items: z.array(z.object({ name: z.string(), slug: z.string() })) })
      .parse(await (await fetch(url, { headers })).json());
    const alias = aliases.items.find((item) => item.name === '中文审查')?.slug;
    assert.ok(alias);
    assert.equal((await preview({ ...input, draft: { ...input.draft, name: alias } })).status, 409);
    for (const file of ['dup1.md', 'dup2.md'])
      await writeFile(join(local, file), '---\nname: legacy\ndescription: old\n---\nbody');
    assert.equal((await preview(input)).status, 200);
    assert.equal(
      (await preview({ ...input, draft: { ...input.draft, name: 'legacy' } })).status,
      409,
    );
    await assert.rejects(readFile(join(local, input.file)), { code: 'ENOENT' });
    assert.equal(await readFile(path, 'utf8'), raw);
    assert.equal(app.store.list('runs').length, 0);
  } finally {
    await app.close();
  }
});

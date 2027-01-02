/**
 * @file 编辑器扩展体系（M1–M4）端到端全链路自动化验收测试。
 * @implementation 启动真实 Atelier HTTP 服务与临时隔离 Git + TS + React + Prettier 项目，免人工点击自动验收扩展目录/推荐、全局与项目双层配置、Prettier 实时格式化、跨文件原子工作区编辑、安全路径拦截与行尾 Git Blame 接口。
 * @updated 2026-12-28T10:55:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createApp } from '../../server/app.js';

const execFileAsync = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

test('E2E acceptance: M1-M4 editor extensions catalog, settings, Prettier format, cross-file edit, and Git blame over live HTTP', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ext-e2e-data-'));
  const projectPath = await mkdtemp(join(tmpdir(), 'atelier-ext-e2e-proj-'));

  // 1. Seed a real Git + React + TS + Tailwind + Prettier workspace.
  await mkdir(join(projectPath, 'src'), { recursive: true });
  await mkdir(join(projectPath, 'node_modules', 'prettier', 'bin'), { recursive: true });
  await writeFile(
    join(projectPath, 'package.json'),
    JSON.stringify(
      {
        name: 'e2e-demo',
        private: true,
        dependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' },
        devDependencies: { typescript: '^5.8.0', prettier: '^3.5.0' },
      },
      null,
      2,
    ),
    'utf8',
  );
  await writeFile(
    join(projectPath, 'tsconfig.json'),
    '{"compilerOptions":{"strict":true}}\n',
    'utf8',
  );
  await writeFile(join(projectPath, '.prettierrc.json'), '{"singleQuote":true}\n', 'utf8');
  await writeFile(join(projectPath, 'src', 'App.tsx'), 'export const oldName = 1;\n', 'utf8');
  await writeFile(
    join(projectPath, 'src', 'consumer.ts'),
    "import { oldName } from './App';\nexport const doubled = oldName * 2;\n",
    'utf8',
  );

  // Install a lightweight workspace prettier package resolved via package.json bin JS entry.
  await writeFile(
    join(projectPath, 'node_modules', 'prettier', 'package.json'),
    JSON.stringify({ name: 'prettier', version: '3.5.0', bin: { prettier: './bin/prettier.mjs' } }),
    'utf8',
  );
  await writeFile(
    join(projectPath, 'node_modules', 'prettier', 'bin', 'prettier.mjs'),
    `const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('end', () => {
  const input = Buffer.concat(chunks).toString('utf8');
  const formatted = input.replace(/const\\s+x=1;/g, 'const x = 1;\\n');
  process.stdout.write(formatted);
});
`,
    'utf8',
  );

  await execFileAsync('git', ['init'], { cwd: projectPath });
  await execFileAsync('git', ['config', 'user.name', 'QA Bot'], { cwd: projectPath });
  await execFileAsync('git', ['config', 'user.email', 'qa@example.com'], { cwd: projectPath });
  await execFileAsync(
    'git',
    ['add', 'package.json', 'tsconfig.json', '.prettierrc.json', 'src/App.tsx', 'src/consumer.ts'],
    {
      cwd: projectPath,
    },
  );
  await execFileAsync('git', ['commit', '-m', 'feat: initial e2e fixture'], { cwd: projectPath });

  // Append an uncommitted line and create an untracked file for Git Blame verification.
  await writeFile(
    join(projectPath, 'src', 'App.tsx'),
    'export const oldName = 1;\nexport const extra = 2;\n',
    'utf8',
  );
  await writeFile(join(projectPath, 'src', 'untracked.ts'), 'export const draft = true;\n', 'utf8');

  const app = await createApp({ root: repoRoot, data: dataDir });
  await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;

  let token = '';
  async function api<T>(
    path: string,
    method = 'GET',
    payload?: unknown,
    expectedStatus = 200,
  ): Promise<T> {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Atelier-Token': token },
      ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
    });
    const body = (await res.json()) as T;
    assert.equal(
      res.status,
      expectedStatus,
      `Unexpected status for ${method} ${path}: ${JSON.stringify(body)}`,
    );
    return body;
  }

  try {
    const boot = await api<{ csrfToken: string }>('/api/bootstrap');
    token = boot.csrfToken;

    const created = await api<{ project: { id: string } }>(
      '/api/projects',
      'POST',
      { path: projectPath },
      201,
    );
    const projectId = created.project.id;

    // A. M1-M4 catalog & project recommendations
    const snapshot = await api<{
      items: Array<{
        manifest: { id: string };
        recommended: boolean;
        effectiveEnabled: boolean;
        effectiveSettings: Record<string, unknown>;
      }>;
    }>(`/api/editor-extensions?projectId=${encodeURIComponent(projectId)}`);
    const byId = new Map(snapshot.items.map((item) => [item.manifest.id, item]));
    for (const expectedId of [
      'lsp.typescript',
      'lsp.tailwindcss',
      'builtin.emmet',
      'builtin.jsx-auto-close',
      'builtin.react-snippets',
      'builtin.path-intellisense',
      'formatter.oxfmt',
      'formatter.prettier',
      'formatter.biome',
      'builtin.todo-highlight',
      'builtin.json-schemas',
      'builtin.inline-git-blame',
    ]) {
      assert.ok(byId.has(expectedId), `Expected extension ${expectedId} in catalog`);
    }
    assert.equal(byId.get('lsp.typescript')?.recommended, true);
    assert.equal(byId.get('lsp.tailwindcss')?.recommended, true);
    assert.equal(byId.get('formatter.oxfmt')?.effectiveEnabled, true);
    assert.equal(byId.get('formatter.prettier')?.recommended, true);
    assert.equal(byId.get('formatter.prettier')?.effectiveEnabled, false);
    assert.equal(byId.get('builtin.json-schemas')?.recommended, true);

    // B. Global & project scope override + settings persistence
    const toggledOff = await api<{ effectiveEnabled: boolean }>(
      '/api/editor-extensions/toggle',
      'POST',
      {
        extensionId: 'builtin.emmet',
        scope: 'global',
        enabled: false,
        projectId,
      },
    );
    assert.equal(toggledOff.effectiveEnabled, false);

    const projectOn = await api<{ effectiveEnabled: boolean }>(
      '/api/editor-extensions/toggle',
      'POST',
      {
        extensionId: 'builtin.emmet',
        scope: 'project',
        enabled: true,
        projectId,
      },
    );
    assert.equal(projectOn.effectiveEnabled, true);

    const updatedSetting = await api<{ effectiveSettings: Record<string, unknown> }>(
      '/api/editor-extensions/settings',
      'POST',
      {
        extensionId: 'formatter.prettier',
        scope: 'project',
        projectId,
        patch: { formatOnSave: false },
      },
    );
    assert.equal(updatedSetting.effectiveSettings.formatOnSave, false);

    // Enable opt-in Prettier for this .prettierrc project before verifying Prettier formatting.
    const prettierOn = await api<{ effectiveEnabled: boolean }>(
      '/api/editor-extensions/toggle',
      'POST',
      {
        extensionId: 'formatter.prettier',
        scope: 'project',
        enabled: true,
        projectId,
      },
    );
    assert.equal(prettierOn.effectiveEnabled, true);

    // C. M3 Prettier formatting endpoint over HTTP
    const formatted = await api<{
      formatted: boolean;
      formatterId?: string;
      edits: Array<{ newText: string }>;
    }>(`/api/projects/${encodeURIComponent(projectId)}/lsp/format`, 'POST', {
      path: 'src/App.tsx',
      content: 'const   x=1;',
    });
    assert.equal(formatted.formatted, true);
    assert.equal(formatted.formatterId, 'formatter.prettier');
    assert.equal(formatted.edits[0]?.newText, 'const x = 1;\n');

    // D. M3 Cross-file workspace edit over HTTP (skips open tab, updates closed file, blocks absolute paths)
    const wsEdit = await api<{ appliedPaths: string[]; skippedPaths: string[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/lsp/apply-workspace-edit`,
      'POST',
      {
        excludePaths: ['src/App.tsx'],
        changes: [
          {
            path: 'src/App.tsx',
            edits: [
              { range: { line: 1, column: 14, endLine: 1, endColumn: 21 }, newText: 'newName' },
            ],
          },
          {
            path: 'src/consumer.ts',
            edits: [
              { range: { line: 1, column: 10, endLine: 1, endColumn: 17 }, newText: 'newName' },
              { range: { line: 2, column: 24, endLine: 2, endColumn: 31 }, newText: 'newName' },
            ],
          },
        ],
      },
    );
    assert.deepEqual(wsEdit.appliedPaths, ['src/consumer.ts']);
    assert.deepEqual(wsEdit.skippedPaths, ['src/App.tsx']);
    assert.match(await readFile(join(projectPath, 'src', 'consumer.ts'), 'utf8'), /newName/);
    assert.match(await readFile(join(projectPath, 'src', 'App.tsx'), 'utf8'), /oldName/);

    await api(
      `/api/projects/${encodeURIComponent(projectId)}/lsp/apply-workspace-edit`,
      'POST',
      {
        changes: [
          {
            path: '/etc/passwd',
            edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'x' }],
          },
        ],
      },
      400,
    );

    // E. M4 Inline Git Blame endpoint over HTTP (committed, uncommitted, untracked, out-of-range, traversal)
    const blameCommitted = await api<{
      blame: { author: string; summary: string; uncommitted: boolean } | null;
    }>(`/api/projects/${encodeURIComponent(projectId)}/git/blame?path=src/App.tsx&line=1`);
    assert.ok(blameCommitted.blame);
    assert.equal(blameCommitted.blame.author, 'QA Bot');
    assert.equal(blameCommitted.blame.summary, 'feat: initial e2e fixture');
    assert.equal(blameCommitted.blame.uncommitted, false);

    const blameUncommitted = await api<{ blame: { uncommitted: boolean } | null }>(
      `/api/projects/${encodeURIComponent(projectId)}/git/blame?path=src/App.tsx&line=2`,
    );
    assert.ok(blameUncommitted.blame);
    assert.equal(blameUncommitted.blame.uncommitted, true);

    const blameUntracked = await api<{ blame: null }>(
      `/api/projects/${encodeURIComponent(projectId)}/git/blame?path=src/untracked.ts&line=1`,
    );
    assert.equal(blameUntracked.blame, null);

    const blameOutOfRange = await api<{ blame: null }>(
      `/api/projects/${encodeURIComponent(projectId)}/git/blame?path=src/App.tsx&line=999`,
    );
    assert.equal(blameOutOfRange.blame, null);

    await api(
      `/api/projects/${encodeURIComponent(projectId)}/git/blame?path=../escape.ts&line=1`,
      'GET',
      undefined,
      400,
    );
  } finally {
    await app.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(projectPath, { recursive: true, force: true });
  }
});

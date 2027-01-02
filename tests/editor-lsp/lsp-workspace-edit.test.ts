/**
 * @file 验证 LSP WorkspaceEdit/CodeAction 规范化与受控跨文件磁盘原子应用。
 * @implementation 覆盖 changes/documentChanges 规范化、越界 URI 拦截、逆序多区间编辑应用、已打开 Tab 排除与路径穿越拒绝。
 * @updated 2026-12-21T06:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import {
  applyTextEditsToContent,
  applyWorkspaceEditToDisk,
  normalizeProtocolCodeActions,
  normalizeProtocolPrepareRename,
  normalizeProtocolWorkspaceEdit,
} from '#server/modules/lsp/index.js';

test('normalizeProtocolWorkspaceEdit & CodeActions enforce project root boundary and 1-based ranges', () => {
  const projectRoot = '/tmp/atelier-proj-a';
  const insideUri = pathToFileURL('/tmp/atelier-proj-a/src/a.ts').href;
  const outsideUri = pathToFileURL('/tmp/other-proj/secret.ts').href;

  const edit = normalizeProtocolWorkspaceEdit(
    {
      changes: {
        [insideUri]: [
          {
            range: { start: { line: 0, character: 6 }, end: { line: 0, character: 9 } },
            newText: 'bar',
          },
        ],
        [outsideUri]: [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
            newText: 'x',
          },
        ],
      },
    },
    projectRoot,
  );

  assert.ok(edit);
  assert.equal(edit.changes.length, 1);
  assert.equal(edit.changes[0]?.path, 'src/a.ts');
  assert.deepEqual(edit.changes[0]?.edits[0], {
    range: { line: 1, column: 7, endLine: 1, endColumn: 10 },
    newText: 'bar',
  });

  const actions = normalizeProtocolCodeActions(
    [
      { title: 'No-edit command only' },
      {
        title: 'Add missing import',
        kind: 'quickfix',
        isPreferred: true,
        edit: {
          documentChanges: [
            {
              textDocument: { uri: insideUri },
              edits: [
                {
                  range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
                  newText: "import { x } from './x';\n",
                },
              ],
            },
          ],
        },
      },
    ],
    projectRoot,
    'typescript',
  );
  assert.equal(actions.length, 1);
  assert.equal(actions[0]?.title, 'Add missing import');
  assert.equal(actions[0]?.isPreferred, true);
  assert.equal(actions[0]?.serverId, 'typescript');

  const prepared = normalizeProtocolPrepareRename({
    range: { start: { line: 2, character: 4 }, end: { line: 2, character: 10 } },
    placeholder: 'myFunc',
  });
  assert.deepEqual(prepared, {
    range: { line: 3, column: 5, endLine: 3, endColumn: 11 },
    placeholder: 'myFunc',
  });
});

test('applyTextEditsToContent and applyWorkspaceEditToDisk apply multi-edit safely and skip excluded open tabs', async () => {
  const edited = applyTextEditsToContent('const foo = foo + 1;\n', [
    { range: { line: 1, column: 7, endLine: 1, endColumn: 10 }, newText: 'renamed' },
    { range: { line: 1, column: 13, endLine: 1, endColumn: 16 }, newText: 'renamed' },
  ]);
  assert.equal(edited, 'const renamed = renamed + 1;\n');

  const root = await mkdtemp(join(tmpdir(), 'atelier-wsedit-'));
  try {
    await writeFile(join(root, 'closed.ts'), 'export const oldName = 1;\n', 'utf8');
    await writeFile(join(root, 'open.ts'), 'export const oldName = 2;\n', 'utf8');

    const notified: string[] = [];
    const res = await applyWorkspaceEditToDisk({
      projectRoot: root,
      excludePaths: ['open.ts'],
      changes: [
        {
          path: 'closed.ts',
          edits: [
            { range: { line: 1, column: 14, endLine: 1, endColumn: 21 }, newText: 'newName' },
          ],
        },
        {
          path: 'open.ts',
          edits: [
            { range: { line: 1, column: 14, endLine: 1, endColumn: 21 }, newText: 'newName' },
          ],
        },
      ],
      notifySaved: async (p) => {
        notified.push(p);
      },
    });

    assert.deepEqual(res.appliedPaths, ['closed.ts']);
    assert.deepEqual(res.skippedPaths, ['open.ts']);
    assert.deepEqual(notified, ['closed.ts']);
    assert.equal(await readFile(join(root, 'closed.ts'), 'utf8'), 'export const newName = 1;\n');
    assert.equal(await readFile(join(root, 'open.ts'), 'utf8'), 'export const oldName = 2;\n');

    await assert.rejects(() =>
      applyWorkspaceEditToDisk({
        projectRoot: root,
        changes: [
          {
            path: '../outside.ts',
            edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'x' }],
          },
        ],
      }),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('applyWorkspaceEditToDisk rejects absolute paths and aborts before any write if a later file fails pre-flight', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-wsedit-preflight-'));
  try {
    await writeFile(join(root, 'first.ts'), 'export const a = 1;\n', 'utf8');

    // Absolute path must be rejected explicitly.
    await assert.rejects(() =>
      applyWorkspaceEditToDisk({
        projectRoot: root,
        changes: [
          {
            path: '/etc/passwd',
            edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'x' }],
          },
        ],
      }),
    );

    // Pre-flight failure on second missing file must leave first.ts untouched.
    await assert.rejects(() =>
      applyWorkspaceEditToDisk({
        projectRoot: root,
        changes: [
          {
            path: 'first.ts',
            edits: [{ range: { line: 1, column: 14, endLine: 1, endColumn: 15 }, newText: 'b' }],
          },
          {
            path: 'does-not-exist.ts',
            edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'y' }],
          },
        ],
      }),
    );
    assert.equal(await readFile(join(root, 'first.ts'), 'utf8'), 'export const a = 1;\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('applyWorkspaceEditToDisk merges duplicate normalized paths, deduplicates zero-len inserts, and rejects trailing slash', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-ws-edit-dedupe-'));
  try {
    await mkdir(join(root, 'src'), { recursive: true });
    await writeFile(join(root, 'src/a.ts'), 'const x = 1;\n', 'utf8');

    const result = await applyWorkspaceEditToDisk({
      projectRoot: root,
      changes: [
        {
          path: './src/a.ts',
          edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 1 }, newText: '// hdr\n' }],
        },
        {
          path: 'src/a.ts',
          edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 1 }, newText: '// hdr\n' }],
        },
      ],
    });
    assert.deepEqual(result.appliedPaths, ['src/a.ts']);
    assert.equal(await readFile(join(root, 'src/a.ts'), 'utf8'), '// hdr\nconst x = 1;\n');

    await assert.rejects(
      () =>
        applyWorkspaceEditToDisk({
          projectRoot: root,
          changes: [
            {
              path: 'src/a.ts/',
              edits: [{ range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'X' }],
            },
          ],
        }),
      /不允许对非法或绝对路径/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

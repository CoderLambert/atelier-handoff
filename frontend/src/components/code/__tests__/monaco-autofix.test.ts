/**
 * @file 验证当前文件全部自动修复（Auto Fix All）引擎与快捷操作注册。
 * @implementation 覆盖标准 LSP source.fixAll、preferred quickfix 兜底、重叠编辑去重、文档版本过期保护、空修复与默认快捷键绑定。
 * @updated 2026-12-30T05:30:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getDefaultEditorBinding } from '@shared/shortcuts';
import type { LspCodeAction, LspWorkspaceFileEdit } from '@shared/lsp/types';
import { runLspAutoFixAll, type AutoFixAllDependencies } from '../monaco-autofix';

function createMockModel(initialValue: string, versionId = 1) {
  let version = versionId;
  const lines = initialValue.split('\n');
  return {
    uri: { toString: () => 'atelier-lsp://p1/src/demo.ts' },
    isDisposed: () => false,
    getVersionId: () => version,
    bumpVersion: () => {
      version += 1;
    },
    getLineCount: () => lines.length,
    getLineMaxColumn: (lineNumber: number) => (lines[lineNumber - 1]?.length ?? 0) + 1,
  };
}

function createMockEditor(model: ReturnType<typeof createMockModel>) {
  const executed: Array<{
    readonly source: string;
    readonly edits: ReadonlyArray<{
      readonly range: {
        readonly startLineNumber: number;
        readonly startColumn: number;
        readonly endLineNumber: number;
        readonly endColumn: number;
      };
      readonly text: string;
    }>;
  }> = [];
  let undoStops = 0;
  return {
    editor: {
      getModel: () => model,
      pushUndoStop: () => {
        undoStops += 1;
      },
      executeEdits: (
        source: string,
        edits: ReadonlyArray<{
          readonly range: {
            readonly startLineNumber: number;
            readonly startColumn: number;
            readonly endLineNumber: number;
            readonly endColumn: number;
          };
          readonly text: string;
        }>,
      ) => {
        executed.push({ source, edits });
        return true;
      },
    },
    executed,
    getUndoStops: () => undoStops,
  };
}

test('default editor shortcuts register editor.quickFix (Mod+.) and editor.autoFixAll (Mod+Shift+.)', () => {
  assert.deepEqual(getDefaultEditorBinding('editor.quickFix', 'mac'), {
    code: 'Period',
    modifiers: ['Mod'],
  });
  assert.deepEqual(getDefaultEditorBinding('editor.quickFix', 'other'), {
    code: 'Period',
    modifiers: ['Mod'],
  });
  assert.deepEqual(getDefaultEditorBinding('editor.autoFixAll', 'mac'), {
    code: 'Period',
    modifiers: ['Mod', 'Shift'],
  });
  assert.deepEqual(getDefaultEditorBinding('editor.autoFixAll', 'other'), {
    code: 'Period',
    modifiers: ['Mod', 'Shift'],
  });
});

test('runLspAutoFixAll applies source.fixAll edits, closed-file edits, and commands atomically', async () => {
  const model = createMockModel('import { A } from "./types";\nconst x = 1;\n');
  const { editor, executed, getUndoStops } = createMockEditor(model);
  const requests: Array<{
    readonly only?: readonly string[];
    readonly line: number;
    readonly endLine: number;
  }> = [];
  const closedApplied: LspWorkspaceFileEdit[] = [];
  const commandsRun: string[] = [];

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: async (_projectId, req) => {
      requests.push({
        only: req.only,
        line: req.range.line,
        endLine: req.range.endLine,
      });
      const actions: LspCodeAction[] = [
        {
          title: 'Fix all auto-fixable problems',
          kind: 'source.fixAll.eslint',
          serverId: 'eslint',
          edit: {
            changes: [
              {
                path: 'src/demo.ts',
                edits: [
                  {
                    range: { line: 1, column: 1, endLine: 2, endColumn: 1 },
                    newText: '',
                  },
                ],
              },
              {
                path: 'src/other.ts',
                edits: [
                  {
                    range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
                    newText: '// fixed\n',
                  },
                ],
              },
            ],
          },
          command: {
            title: 'Post fix',
            command: 'eslint.postFix',
            arguments: ['src/demo.ts'],
          },
        },
      ];
      return actions;
    },
    applyClosedEdits: async (_projectId, changes) => {
      closedApplied.push(...changes);
    },
    executeCommand: async (_projectId, req) => {
      commandsRun.push(req.command);
    },
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
    },
    deps,
  );

  assert.equal(result.status, 'applied');
  assert.equal(result.appliedCount, 1);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], { only: ['source.fixAll'], line: 1, endLine: 3 });
  assert.equal(executed.length, 1);
  assert.equal(executed[0]?.source, 'atelier.autoFixAll');
  assert.equal(executed[0]?.edits.length, 1);
  assert.equal(getUndoStops(), 2);
  assert.equal(closedApplied.length, 1);
  assert.equal(closedApplied[0]?.path, 'src/other.ts');
  assert.deepEqual(commandsRun, ['eslint.postFix']);
});

test('runLspAutoFixAll falls back to preferred non-overlapping quickfix actions when source.fixAll returns empty', async () => {
  const model = createMockModel(
    'import { A } from "./types";\nimport { B } from "./b";\nconst y = 2;\n',
  );
  const { editor, executed } = createMockEditor(model);

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [
      { startLineNumber: 1, startColumn: 10, endLineNumber: 1, endColumn: 11 },
      { startLineNumber: 2, startColumn: 10, endLineNumber: 2, endColumn: 11 },
    ],
    getCodeActions: async (_projectId, req) => {
      if (req.only?.includes('source.fixAll')) return [];
      if (req.range.line === 1) {
        return [
          {
            title: 'Non-preferred refactor',
            kind: 'quickfix',
            isPreferred: false,
            edit: {
              changes: [
                {
                  path: 'src/demo.ts',
                  edits: [
                    { range: { line: 1, column: 1, endLine: 1, endColumn: 10 }, newText: 'NO' },
                  ],
                },
              ],
            },
          },
          {
            title: 'Remove unused import A',
            kind: 'quickfix',
            isPreferred: true,
            edit: {
              changes: [
                {
                  path: 'src/demo.ts',
                  edits: [{ range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: '' }],
                },
              ],
            },
          },
        ];
      }
      return [
        {
          title: 'Remove unused import B',
          kind: 'quickfix',
          isPreferred: true,
          edit: {
            changes: [
              {
                path: 'src/demo.ts',
                edits: [{ range: { line: 2, column: 1, endLine: 3, endColumn: 1 }, newText: '' }],
              },
            ],
          },
        },
      ];
    },
    applyClosedEdits: async () => undefined,
    executeCommand: async () => undefined,
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
    },
    deps,
  );

  assert.equal(result.status, 'applied');
  assert.equal(result.appliedCount, 2);
  assert.equal(executed.length, 1);
  assert.equal(executed[0]?.edits.length, 2);
});

test('runLspAutoFixAll aborts without mutating when model version changes during LSP request', async () => {
  const model = createMockModel('const a = 1;\n', 3);
  const { editor, executed } = createMockEditor(model);

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: async () => {
      model.bumpVersion();
      return [
        {
          title: 'Fix all',
          kind: 'source.fixAll',
          edit: {
            changes: [
              {
                path: 'src/demo.ts',
                edits: [
                  { range: { line: 1, column: 1, endLine: 1, endColumn: 2 }, newText: 'let' },
                ],
              },
            ],
          },
        },
      ];
    },
    applyClosedEdits: async () => undefined,
    executeCommand: async () => undefined,
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
    },
    deps,
  );

  assert.equal(result.status, 'stale');
  assert.equal(result.appliedCount, 0);
  assert.equal(executed.length, 0);
});

test('runLspAutoFixAll returns noop when no fixes are available', async () => {
  const model = createMockModel('const ok = 1;\n');
  const { editor, executed } = createMockEditor(model);

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: async () => [],
    applyClosedEdits: async () => undefined,
    executeCommand: async () => undefined,
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
    },
    deps,
  );

  assert.equal(result.status, 'noop');
  assert.equal(result.appliedCount, 0);
  assert.equal(executed.length, 0);
});

test('runLspAutoFixAll requests custom kinds (source.addMissingImports + source.fixAll) with custom editSource', async () => {
  const model = createMockModel('const x = useState(0);\n');
  const { editor, executed, getUndoStops } = createMockEditor(model);
  const seenOnly: Array<readonly string[] | undefined> = [];

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: async (_pid, req) => {
      seenOnly.push(req.only);
      return [
        {
          title: 'Add all missing imports',
          kind: 'source.addMissingImports',
          edit: {
            changes: [
              {
                path: 'src/demo.ts',
                edits: [
                  {
                    range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
                    newText: "import { useState } from 'react';\n",
                  },
                ],
              },
            ],
          },
        },
      ];
    },
    applyClosedEdits: async () => undefined,
    executeCommand: async () => undefined,
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
      kinds: ['source.addMissingImports', 'source.fixAll'],
      editSource: 'atelier.autoFixOnSave',
    },
    deps,
  );

  assert.equal(result.status, 'applied');
  assert.equal(result.appliedCount, 1);
  assert.deepEqual(seenOnly, [['source.addMissingImports', 'source.fixAll']]);
  assert.equal(executed[0]?.source, 'atelier.autoFixOnSave');
  assert.equal(getUndoStops(), 2);
});

test('runLspAutoFixAll degrades silently to timeout without mutating editor when timeoutMs elapses', async () => {
  const model = createMockModel('const x = 1;\n');
  const { editor, executed } = createMockEditor(model);

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: (_pid, _req, signal) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve([]), 500);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve([]);
          },
          { once: true },
        );
      }),
    applyClosedEdits: async () => undefined,
    executeCommand: async () => undefined,
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
      kinds: ['source.addMissingImports', 'source.fixAll'],
      timeoutMs: 25,
    },
    deps,
  );

  assert.equal(result.status, 'timeout');
  assert.equal(result.appliedCount, 0);
  assert.equal(executed.length, 0);
});

test('runLspAutoFixAll returns applied (not timeout) if timeout fires during executeCommand after editor.executeEdits', async () => {
  const model = createMockModel('const x = useState(0);\n');
  const { editor, executed } = createMockEditor(model);
  let commandCalls = 0;

  const deps: AutoFixAllDependencies = {
    flushSyncNow: async () => undefined,
    getModelMarkers: () => [],
    getCodeActions: async () => [
      {
        title: 'Add import and run slow post-command',
        kind: 'source.addMissingImports',
        edit: {
          changes: [
            {
              path: 'src/demo.ts',
              edits: [
                {
                  range: { line: 1, column: 1, endLine: 1, endColumn: 1 },
                  newText: "import { useState } from 'react';\n",
                },
              ],
            },
          ],
        },
        command: {
          title: 'Slow follow-up',
          command: 'ts.slowPostCommand',
        },
      },
    ],
    applyClosedEdits: async () => undefined,
    executeCommand: (_pid, _req, signal) => {
      commandCalls++;
      return new Promise((resolve) => {
        const t = setTimeout(resolve, 500);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve(undefined);
          },
          { once: true },
        );
      });
    },
  };

  const result = await runLspAutoFixAll(
    {
      projectId: 'p1',
      filePath: 'src/demo.ts',
      editor,
      model,
      kinds: ['source.addMissingImports', 'source.fixAll'],
      timeoutMs: 25,
    },
    deps,
  );

  assert.equal(result.status, 'applied');
  assert.equal(result.appliedCount, 1);
  assert.equal(executed.length, 1);
  assert.equal(commandCalls, 1);
});

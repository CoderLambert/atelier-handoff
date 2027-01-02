/**
 * @file 验证保存管线中的 Format on Save 与 Auto-Fix on Save 调度、版本护栏与降级策略。
 * @implementation 覆盖 MonacoModeCoordinator 内置格式化让位、runFormatOnSave 版本守卫/超时与错误回调、shfmt 系统格式化器放行及 runSavePipeline 先自动修复后格式化时序。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import {
  runFormatOnSave,
  runSavePipeline,
  shouldAutoFixOnSave,
  shouldFormatOnSave,
  syncMonacoBuiltinFormattingCoordination,
} from '@components/code/monaco-mode-coordinator';
import {
  BUILTIN_EDITOR_EXTENSIONS,
  type EditorExtensionsSnapshot,
} from '@shared/editor-extensions';

test('M3: MonacoModeCoordinator yields builtin formatting and runFormatOnSave enforces version guard & timeout fallback', async () => {
  const prettierManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.prettier');
  assert.ok(prettierManifest);

  const makeSnapshot = (enabled: boolean, formatOnSave = true): EditorExtensionsSnapshot => ({
    projectId: 'proj-1',
    updatedAt: '2026-12-21T06:15:00Z',
    items: [
      {
        manifest: prettierManifest,
        globalEnabled: enabled,
        projectOverride: null,
        effectiveEnabled: enabled,
        recommended: true,
        installState: 'workspace-local',
        effectiveSettings: { formatOnSave },
      },
    ],
  });

  // 1. Built-in CSS/HTML/JSON formatting yields when Prettier is enabled, restores when disabled.
  const cssConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const htmlConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const jsonConfig: Record<string, unknown> = {
    documentFormattingEdits: true,
    documentRangeFormattingEdits: true,
  };
  const fakeMonaco = {
    css: {
      cssDefaults: {
        modeConfiguration: cssConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(cssConfig, next),
      },
      scssDefaults: { modeConfiguration: { ...cssConfig }, setModeConfiguration: () => {} },
      lessDefaults: { modeConfiguration: { ...cssConfig }, setModeConfiguration: () => {} },
    },
    html: {
      htmlDefaults: {
        modeConfiguration: htmlConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(htmlConfig, next),
      },
    },
    json: {
      jsonDefaults: {
        modeConfiguration: jsonConfig,
        setModeConfiguration: (next: Record<string, unknown>) => Object.assign(jsonConfig, next),
      },
    },
  } as unknown as typeof Monaco;

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, makeSnapshot(true));
  assert.equal(cssConfig.documentFormattingEdits, false);
  assert.equal(htmlConfig.documentFormattingEdits, false);
  assert.equal(jsonConfig.documentFormattingEdits, false);

  syncMonacoBuiltinFormattingCoordination(fakeMonaco, makeSnapshot(false));
  assert.equal(cssConfig.documentFormattingEdits, true);
  assert.equal(htmlConfig.documentFormattingEdits, true);
  assert.equal(jsonConfig.documentFormattingEdits, true);

  assert.equal(shouldFormatOnSave(makeSnapshot(true, true), 'src/App.tsx', 'typescript'), true);
  assert.equal(shouldFormatOnSave(makeSnapshot(true, false), 'src/App.tsx', 'typescript'), false);

  // 2. runFormatOnSave happy path: flushes sync, applies edits via executeEdits, returns formatted value.
  let buffer = 'const a=1\n';
  let version = 1;
  let flushed = 0;
  let editSources: string[] = [];
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    executeEdits: (source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      editSources.push(source);
      if (typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const saved1 = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    flushSyncNow: async () => {
      flushed += 1;
    },
    formatRequest: async () => ({
      formatted: true,
      formatterId: 'formatter.prettier',
      edits: [
        { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const a = 1;\n' },
      ],
    }),
  });
  assert.equal(flushed, 1);
  assert.equal(saved1, 'const a = 1;\n');
  assert.deepEqual(editSources, ['atelier.formatOnSave']);

  // 3. Stale-response race protection: user edits while format is in flight -> edits discarded!
  buffer = 'const b=2\n';
  editSources = [];
  const savedStale = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    formatRequest: async () => {
      // Simulate user typing while request is in flight
      buffer = 'const b=200\n';
      version += 1;
      return {
        formatted: true,
        formatterId: 'formatter.prettier',
        edits: [
          { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const b = 2;\n' },
        ],
      };
    },
  });
  assert.equal(editSources.length, 0);
  assert.equal(savedStale, 'const b=200\n');

  // 4. Hard timeout fallback: never blocks save.
  buffer = 'const c=3\n';
  const savedTimeout = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
    snapshot: makeSnapshot(true, true),
    monacoLanguage: 'typescript',
    timeoutMs: 25,
    formatRequest: (_pid, _req, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
  });
  assert.equal(savedTimeout, 'const c=3\n');
});

test('runFormatOnSave formats .sh via shfmt without blocking on slow or hung LSP flushSyncNow', async () => {
  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.shfmt');
  assert.ok(shfmtManifest);

  const snapshot: EditorExtensionsSnapshot = {
    projectId: 'proj-sh',
    updatedAt: '2026-12-22T05:40:00Z',
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'installed',
        resolvedSource: 'system-path',
        effectiveSettings: { formatOnSave: true },
      },
    ],
  };

  assert.equal(
    shouldFormatOnSave(snapshot, '.agents/skills/agy-review/scripts/agy-review.sh', 'shell'),
    true,
  );

  let buffer = 'usage(  ) { echo hi; }\n';
  let version = 1;
  let flushCalled = 0;
  let formatCalled = 0;
  const fakeModel = {
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    executeEdits: (_source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      if (typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const saved = await runFormatOnSave({
    editor: fakeEditor,
    projectId: 'proj-sh',
    filePath: '.agents/skills/agy-review/scripts/agy-review.sh',
    snapshot,
    monacoLanguage: 'shell',
    timeoutMs: 80,
    // Simulate a cold-starting or hung bash-language-server sync that never resolves within timeoutMs.
    flushSyncNow: () => {
      flushCalled += 1;
      return new Promise<void>(() => {
        // intentionally pending longer than timeoutMs
      });
    },
    formatRequest: async (_pid, req) => {
      formatCalled += 1;
      assert.equal(req.path, '.agents/skills/agy-review/scripts/agy-review.sh');
      assert.equal(req.content, 'usage(  ) { echo hi; }\n');
      return {
        formatted: true,
        formatterId: 'formatter.shfmt',
        edits: [
          {
            range: { line: 1, column: 1, endLine: 2, endColumn: 1 },
            newText: 'usage() {\n  echo hi\n}\n',
          },
        ],
      };
    },
  });

  assert.equal(flushCalled, 1);
  assert.equal(formatCalled, 1);
  assert.equal(saved, 'usage() {\n  echo hi\n}\n');
});

test('shouldFormatOnSave allows enabled non-installable system formatters like shfmt even when cached installState is stale not-installed', () => {
  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((item) => item.id === 'formatter.shfmt');
  assert.ok(shfmtManifest, 'formatter.shfmt manifest must exist');
  assert.equal(shfmtManifest.installable, false);

  const makeShfmtSnapshot = (
    overrides: Partial<EditorExtensionsSnapshot['items'][number]>,
  ): EditorExtensionsSnapshot => ({
    projectId: 'proj-sh-stale',
    updatedAt: new Date().toISOString(),
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'not-installed',
        effectiveSettings: { formatOnSave: true },
        ...overrides,
      },
    ],
  });

  // Newly installed system CLI on PATH should not be blocked by stale not-installed cache.
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ installState: 'not-installed' }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    true,
  );
  // Respects explicit opt-out and failure states.
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ effectiveEnabled: false }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ effectiveSettings: { formatOnSave: false } }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
  assert.equal(
    shouldFormatOnSave(
      makeShfmtSnapshot({ installState: 'failed' }),
      '.agents/skills/agy-review/scripts/agy-review.sh',
      'shell',
    ),
    false,
  );
});

test('runFormatOnSave reports formatter error via onFormatError without blocking save', async () => {
  const original = 'MODEL   =   "x"\n';
  const model = {
    isDisposed: () => false,
    getVersionId: () => 1,
    getValue: () => original,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  };
  let editsApplied = 0;
  const editor = {
    getModel: () => model,
    getValue: () => original,
    executeEdits: () => {
      editsApplied += 1;
      return true;
    },
  } as unknown as import('monaco-editor').editor.IStandaloneCodeEditor;

  const shfmtManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.shfmt');
  assert.ok(shfmtManifest);
  const snapshot: EditorExtensionsSnapshot = {
    projectId: 'p-mise',
    updatedAt: '2026-12-22T00:00:00Z',
    items: [
      {
        manifest: shfmtManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: false,
        installState: 'installed',
        effectiveSettings: { formatOnSave: true },
      },
    ],
  };

  const reported: Array<{ formatterId?: string; message: string }> = [];
  const finalValue = await runFormatOnSave({
    editor,
    projectId: 'p-mise',
    filePath: '.agents/skills/agy-review/scripts/agy-review.sh',
    snapshot,
    monacoLanguage: 'shell',
    formatRequest: async () => ({
      formatted: false,
      formatterId: 'formatter.shfmt',
      edits: [],
      error: 'mise ERROR No version is set for shim: shfmt.',
    }),
    onFormatError: (info) => reported.push(info),
  });

  assert.equal(finalValue, original);
  assert.equal(editsApplied, 0);
  assert.deepEqual(reported, [
    {
      formatterId: 'formatter.shfmt',
      message: 'mise ERROR No version is set for shim: shfmt.',
    },
  ]);
});

test('Auto-Fix on Save: shouldAutoFixOnSave honors fixOnSave toggle and runSavePipeline executes Auto-Fix before Format on Save with timeout degradation', async () => {
  const tsLspManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'lsp.typescript');
  const prettierManifest = BUILTIN_EDITOR_EXTENSIONS.find((m) => m.id === 'formatter.prettier');
  assert.ok(tsLspManifest);
  assert.ok(prettierManifest);

  const makeCombinedSnapshot = (
    fixOnSave: boolean,
    formatOnSave = true,
  ): EditorExtensionsSnapshot => ({
    projectId: 'proj-save',
    updatedAt: '2026-12-30T05:30:00Z',
    items: [
      {
        manifest: tsLspManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'installed',
        effectiveSettings: { fixOnSave },
      },
      {
        manifest: prettierManifest,
        globalEnabled: true,
        projectOverride: null,
        effectiveEnabled: true,
        recommended: true,
        installState: 'workspace-local',
        effectiveSettings: { formatOnSave },
      },
    ],
  });

  assert.equal(shouldAutoFixOnSave(makeCombinedSnapshot(true), 'src/App.tsx', 'typescript'), true);
  assert.equal(
    shouldAutoFixOnSave(makeCombinedSnapshot(false), 'src/App.tsx', 'typescript'),
    false,
  );

  // 1. Strict order: Auto-Fix mutates buffer -> Format on Save receives mutated content & fresh versionId
  let buffer = 'const x=useState(0)\n';
  let version = 1;
  const order: string[] = [];
  let formattedInput = '';
  const fakeModel = {
    uri: { toString: () => 'atelier-lsp://proj-save/src/App.tsx' },
    isDisposed: () => false,
    getVersionId: () => version,
    getValue: () => buffer,
    getLineCount: () => buffer.split('\n').length,
    getLineMaxColumn: (ln: number) => (buffer.split('\n')[ln - 1]?.length ?? 0) + 1,
    getOptions: () => ({ tabSize: 2, insertSpaces: true }),
  } as unknown as Monaco.editor.ITextModel;
  const fakeEditor = {
    getModel: () => fakeModel,
    getValue: () => buffer,
    pushUndoStop: () => true,
    executeEdits: (source: string, edits: ReadonlyArray<{ readonly text: string | null }>) => {
      order.push(source);
      if (source === 'atelier.autoFixOnSave' && typeof edits[0]?.text === 'string') {
        buffer = edits[0].text + buffer;
        version += 1;
      } else if (source === 'atelier.formatOnSave' && typeof edits[0]?.text === 'string') {
        buffer = edits[0].text;
        version += 1;
      }
      return true;
    },
  };

  const finalSaved = await runSavePipeline({
    editor: fakeEditor,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, true),
    monacoLanguage: 'typescript',
    autoFixDeps: {
      flushSyncNow: async () => undefined,
      getModelMarkers: () => [],
      getCodeActions: async (_pid, req) => {
        order.push(`codeActions:${(req.only ?? []).join(',')}`);
        return [
          {
            title: 'Add missing import',
            kind: 'source.addMissingImports',
            edit: {
              changes: [
                {
                  path: 'src/App.tsx',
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
    },
    formatRequest: async (_pid, req) => {
      order.push('formatRequest');
      formattedInput = req.content;
      return {
        formatted: true,
        formatterId: 'formatter.prettier',
        edits: [
          {
            range: { line: 1, column: 1, endLine: 3, endColumn: 1 },
            newText: "import { useState } from 'react';\n\nconst x = useState(0);\n",
          },
        ],
      };
    },
  });

  assert.deepEqual(order, [
    'codeActions:source.addMissingImports,source.fixAll',
    'atelier.autoFixOnSave',
    'formatRequest',
    'atelier.formatOnSave',
  ]);
  assert.equal(formattedInput, "import { useState } from 'react';\nconst x=useState(0)\n");
  assert.equal(finalSaved, "import { useState } from 'react';\n\nconst x = useState(0);\n");

  // 2. Auto-Fix timeout degrades silently and still runs Format on Save + returns content
  buffer = 'const y=2\n';
  version = 10;
  const savedAfterTimeout = await runSavePipeline({
    editor: fakeEditor,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, true),
    monacoLanguage: 'typescript',
    autoFixTimeoutMs: 20,
    autoFixDeps: {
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
    },
    formatRequest: async () => ({
      formatted: true,
      formatterId: 'formatter.prettier',
      edits: [
        { range: { line: 1, column: 1, endLine: 2, endColumn: 1 }, newText: 'const y = 2;\n' },
      ],
    }),
  });
  assert.equal(savedAfterTimeout, 'const y = 2;\n');

  // 3. Auto-Fix on Save must NOT fall back to destructive quickfix actions (e.g. removing unused newly inserted snippets)
  //    and must cancel any active snippetController2 session before mutating the buffer.
  buffer = "import { useState } from 'react';\nconst [state, setState] = useState(0);\n";
  version = 20;
  let snippetSessionActive = true;
  let snippetCancelCount = 0;
  const requestedActionKinds: Array<readonly string[] | undefined> = [];
  const editorWithSnippetSession = {
    ...fakeEditor,
    getContribution: (id: string) =>
      id === 'snippetController2'
        ? {
            isInSnippet: () => snippetSessionActive,
            cancel: () => {
              snippetSessionActive = false;
              snippetCancelCount += 1;
            },
          }
        : null,
  };

  const savedWithoutDeletion = await runSavePipeline({
    editor: editorWithSnippetSession,
    projectId: 'proj-save',
    filePath: 'src/App.tsx',
    snapshot: makeCombinedSnapshot(true, false),
    monacoLanguage: 'typescript',
    autoFixDeps: {
      flushSyncNow: async () => undefined,
      getModelMarkers: () => [
        { startLineNumber: 2, startColumn: 8, endLineNumber: 2, endColumn: 13 },
      ],
      getCodeActions: async (_pid, req) => {
        requestedActionKinds.push(req.only);
        if (req.only?.includes('quickfix')) {
          return [
            {
              title: "Remove unused declaration for: 'state'",
              kind: 'quickfix',
              isPreferred: true,
              edit: {
                changes: [
                  {
                    path: 'src/App.tsx',
                    edits: [
                      {
                        range: { line: 2, column: 1, endLine: 3, endColumn: 1 },
                        newText: '',
                      },
                    ],
                  },
                ],
              },
            },
          ];
        }
        return [];
      },
      applyClosedEdits: async () => undefined,
      executeCommand: async () => undefined,
    },
  });

  assert.equal(snippetCancelCount, 1);
  assert.equal(snippetSessionActive, false);
  assert.deepEqual(requestedActionKinds, [['source.addMissingImports', 'source.fixAll']]);
  assert.equal(
    savedWithoutDeletion,
    "import { useState } from 'react';\nconst [state, setState] = useState(0);\n",
  );
});

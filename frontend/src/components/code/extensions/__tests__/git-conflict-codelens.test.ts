/**
 * @file 验证 Monaco Git 冲突 CodeLens 与装饰器扩展的纯函数和编辑器生命周期。
 * @implementation 覆盖 2-way 与 diff3 冲突块解析、四项 CodeLens 动作、current/base/incoming 装饰范围，以及 executeEdits 可撤销写入与 dispose 清理。
 * @updated 2026-12-29T21:15:00-06:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseConflictDocument } from '@shared/git/conflict-parser';
import {
  attachMonacoGitConflictCodeLens,
  buildConflictCodeLenses,
  buildConflictDecorations,
  type GitConflictCodeLensEditorLike,
  type GitConflictCodeLensMonacoLike,
  type GitConflictDecorationOptions,
} from '../git-conflict-codelens';

const TWO_WAY = [
  'const header = true;',
  '<<<<<<< HEAD',
  'const value = 1;',
  '=======',
  'const value = 2;',
  '>>>>>>> feature/x',
  'export { value };',
  '',
].join('\n');

const DIFF3 = [
  '<<<<<<< HEAD',
  'ours line',
  '||||||| base',
  'base line',
  '=======',
  'theirs line',
  '>>>>>>> incoming',
  '',
].join('\n');

describe('buildConflictCodeLenses', () => {
  it('emits 4 conflict actions anchored at the conflict start line', () => {
    const { blocks } = parseConflictDocument(TWO_WAY);
    const lenses = buildConflictCodeLenses(blocks, {
      acceptCurrent: 'cmd.current',
      acceptIncoming: 'cmd.incoming',
      acceptBoth: 'cmd.both',
      compare: 'cmd.compare',
    });

    assert.equal(lenses.length, 4);
    assert.deepEqual(
      lenses.map((lens) => [lens.range.startLineNumber, lens.command.id, lens.command.title]),
      [
        [2, 'cmd.current', 'Accept Current'],
        [2, 'cmd.incoming', 'Accept Incoming'],
        [2, 'cmd.both', 'Accept Both'],
        [2, 'cmd.compare', 'Compare'],
      ],
    );
  });

  it('supports custom i18n labels', () => {
    const { blocks } = parseConflictDocument(TWO_WAY);
    const lenses = buildConflictCodeLenses(
      blocks,
      {
        acceptCurrent: 'cmd.current',
        acceptIncoming: 'cmd.incoming',
        acceptBoth: 'cmd.both',
        compare: 'cmd.compare',
      },
      {
        acceptCurrent: '接受当前',
        acceptIncoming: '接受传入',
        acceptBoth: '保留两者',
        compare: '对比',
      },
    );
    assert.deepEqual(
      lenses.map((lens) => lens.command.title),
      ['接受当前', '接受传入', '保留两者', '对比'],
    );
  });
});

describe('buildConflictDecorations', () => {
  it('computes current and incoming ranges for 2-way conflict', () => {
    const { blocks } = parseConflictDocument(TWO_WAY);
    const decorations = buildConflictDecorations(blocks);

    assert.deepEqual(
      decorations.map((d) => [
        d.options.className,
        d.range.startLineNumber,
        d.range.endLineNumber,
        d.options.isWholeLine,
      ]),
      [
        ['git-conflict-current', 2, 3, true],
        ['git-conflict-incoming', 4, 6, true],
      ],
    );
  });

  it('computes current, ancestor, and incoming ranges for diff3 conflict', () => {
    const { blocks } = parseConflictDocument(DIFF3);
    const decorations = buildConflictDecorations(blocks);

    assert.deepEqual(
      decorations.map((d) => [d.options.className, d.range.startLineNumber, d.range.endLineNumber]),
      [
        ['git-conflict-current', 1, 2],
        ['git-conflict-ancestor', 3, 4],
        ['git-conflict-incoming', 5, 7],
      ],
    );
  });
});

describe('attachMonacoGitConflictCodeLens', () => {
  it('uses createDecorationsCollection, applies edits via executeEdits, and disposes cleanly', () => {
    let text = TWO_WAY;
    let changeListener: (() => void) | undefined;
    let disposedCommands = 0;
    let disposedProvider = 0;
    let clearedDecorations = 0;
    let comparedBlockIndex = -1;
    let resolvedCalls = 0;
    const registeredCommands = new Map<string, (_accessor: unknown, ...args: unknown[]) => void>();
    const editCalls: Array<{ source: string; text: string }> = [];
    const decorationHistory: GitConflictDecorationOptions[][] = [];
    let provideFn:
      | ((model: { readonly uri: { toString(): string } }) => {
          readonly lenses: readonly {
            readonly command: { readonly id: string; readonly arguments: readonly unknown[] };
          }[];
        } | null)
      | undefined;

    const model = {
      uri: { toString: () => 'file:///repo/conflict.ts' },
      getValue: () => text,
      getLanguageId: () => 'typescript',
      getFullModelRange: () => {
        const lines = text.split('\n');
        return {
          startLineNumber: 1,
          startColumn: 1,
          endLineNumber: lines.length,
          endColumn: (lines[lines.length - 1]?.length ?? 0) + 1,
        };
      },
      onDidChangeContent(listener: () => void) {
        changeListener = listener;
        return { dispose: () => {} };
      },
    };

    const editor: GitConflictCodeLensEditorLike = {
      getModel: () => model,
      createDecorationsCollection(initial) {
        decorationHistory.push([...(initial ?? [])]);
        return {
          set(next) {
            decorationHistory.push([...next]);
          },
          clear() {
            clearedDecorations += 1;
          },
        };
      },
      executeEdits(source, edits) {
        const first = edits[0];
        if (!first) return false;
        const nextText = first.text ?? '';
        editCalls.push({ source: source ?? '', text: nextText });
        text = nextText;
        changeListener?.();
        return true;
      },
    };

    const monaco: GitConflictCodeLensMonacoLike = {
      editor: {
        registerCommand(id, handler) {
          registeredCommands.set(id, handler);
          return {
            dispose() {
              disposedCommands += 1;
            },
          };
        },
      },
      languages: {
        registerCodeLensProvider(_language, provider) {
          provideFn = provider.provideCodeLenses;
          return {
            dispose() {
              disposedProvider += 1;
            },
          };
        },
      },
    };

    const handle = attachMonacoGitConflictCodeLens(editor, monaco, {
      onCompareBlock(block) {
        comparedBlockIndex = block.index;
      },
      onResolved() {
        resolvedCalls += 1;
      },
    });

    assert.equal(decorationHistory.length, 1);
    assert.equal(decorationHistory[0]?.length, 2);

    const lensResult = provideFn?.(model);
    assert.equal(lensResult?.lenses.length, 4);

    // Invoke Compare
    const compareLens = lensResult?.lenses[3];
    assert.ok(compareLens);
    registeredCommands.get(compareLens.command.id)?.(undefined, ...compareLens.command.arguments);
    assert.equal(comparedBlockIndex, 0);

    // Invoke Accept Incoming
    const incomingLens = lensResult?.lenses[1];
    assert.ok(incomingLens);
    registeredCommands.get(incomingLens.command.id)?.(undefined, ...incomingLens.command.arguments);
    assert.equal(editCalls.length, 1);
    assert.equal(editCalls[0]?.source, 'atelier.gitConflict');
    assert.equal(editCalls[0]?.text, 'const header = true;\nconst value = 2;\nexport { value };\n');
    assert.equal(resolvedCalls, 1);
    assert.equal(decorationHistory[decorationHistory.length - 1]?.length, 0);

    handle.dispose();
    assert.equal(disposedCommands, 4);
    assert.equal(disposedProvider, 1);
    assert.equal(clearedDecorations, 1);
  });
});

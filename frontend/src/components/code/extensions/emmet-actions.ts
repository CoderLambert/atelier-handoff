/**
 * @file 提供 Emmet Monaco 编辑器命令注册，并重导出 emmet-engine 纯算法以保持 100% 导出兼容。
 * @implementation 将纯算法与轻量浮层拆分到 emmet-engine.ts 与 emmet-popup.ts，本模块专注于注册结构化标签编辑、数学求值与数值微调命令并统一管理清理生命周期。
 * @updated 2026-12-27T04:36:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import {
  computeBalanceInward,
  computeBalanceOutward,
  computeIncrementNumberAtCursor,
  computeMatchTagPairOffset,
  computeRemoveTagResult,
  computeSplitJoinTagResult,
  evaluateSafeMathExpression,
  extractMathExpressionBeforeCursor,
} from './emmet-engine';
import { openInlineWrapInput } from './emmet-popup';

export {
  type ParsedTagNode,
  parseMatchedTags,
  findEnclosingTag,
  computeBalanceOutward,
  computeBalanceInward,
  computeMatchTagPairOffset,
  computeRemoveTagResult,
  computeSplitJoinTagResult,
  evaluateSafeMathExpression,
  extractMathExpressionBeforeCursor,
  computeIncrementNumberAtCursor,
} from './emmet-engine';

export interface RegisterEmmetActionsDeps {
  readonly monaco: PrunedMonaco;
  readonly editor: Monaco.editor.IStandaloneCodeEditor;
  readonly wrapSelection: (
    model: Monaco.editor.ITextModel,
    selection: Monaco.Selection,
    abbreviation: string,
  ) => string | null;
}

export function registerEmmetEditingActions(deps: RegisterEmmetActionsDeps): Monaco.IDisposable {
  const { monaco, editor, wrapSelection } = deps;
  const disposables: Monaco.IDisposable[] = [];
  let activeWrapCleanup: (() => void) | null = null;

  const disposeActiveWrap = () => {
    if (activeWrapCleanup) {
      const fn = activeWrapCleanup;
      activeWrapCleanup = null;
      fn();
    }
  };

  if (typeof editor.onDidDispose === 'function') {
    disposables.push(editor.onDidDispose(disposeActiveWrap));
  }

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.wrapWithAbbreviation',
      label: 'Emmet: Wrap with Abbreviation',
      run(ed) {
        const model = ed.getModel();
        const selection = ed.getSelection();
        if (!model || !selection) return;
        const targetSelection = selection.isEmpty()
          ? new monaco.Selection(
              selection.startLineNumber,
              1,
              selection.startLineNumber,
              model.getLineMaxColumn(selection.startLineNumber),
            )
          : selection;
        disposeActiveWrap();
        activeWrapCleanup = openInlineWrapInput(ed, (abbr) => {
          activeWrapCleanup = null;
          if (typeof model.isDisposed === 'function' && model.isDisposed()) return;
          const wrapped = wrapSelection(model, targetSelection, abbr);
          if (!wrapped) return;
          ed.executeEdits('atelier.emmet.wrap', [
            { range: targetSelection, text: wrapped, forceMoveMarkers: true },
          ]);
        });
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.balanceOutward',
      label: 'Emmet: Balance (outward)',
      run(ed) {
        const model = ed.getModel();
        const sel = ed.getSelection();
        if (!model || !sel) return;
        const next = computeBalanceOutward(
          model.getValue(),
          model.getOffsetAt(sel.getStartPosition()),
          model.getOffsetAt(sel.getEndPosition()),
        );
        if (!next) return;
        const startPos = model.getPositionAt(next.start);
        const endPos = model.getPositionAt(next.end);
        ed.setSelection(
          new monaco.Selection(
            startPos.lineNumber,
            startPos.column,
            endPos.lineNumber,
            endPos.column,
          ),
        );
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.balanceInward',
      label: 'Emmet: Balance (inward)',
      run(ed) {
        const model = ed.getModel();
        const sel = ed.getSelection();
        if (!model || !sel) return;
        const next = computeBalanceInward(
          model.getValue(),
          model.getOffsetAt(sel.getStartPosition()),
          model.getOffsetAt(sel.getEndPosition()),
        );
        if (!next) return;
        const startPos = model.getPositionAt(next.start);
        const endPos = model.getPositionAt(next.end);
        ed.setSelection(
          new monaco.Selection(
            startPos.lineNumber,
            startPos.column,
            endPos.lineNumber,
            endPos.column,
          ),
        );
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.matchTagPair',
      label: 'Emmet: Go to Matching Pair',
      run(ed) {
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!model || !pos) return;
        const targetOffset = computeMatchTagPairOffset(model.getValue(), model.getOffsetAt(pos));
        if (targetOffset === null) return;
        const nextPos = model.getPositionAt(targetOffset);
        ed.setPosition(nextPos);
        ed.revealPositionInCenterIfOutsideViewport(nextPos);
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.removeTag',
      label: 'Emmet: Remove Tag',
      run(ed) {
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!model || !pos) return;
        const res = computeRemoveTagResult(model.getValue(), model.getOffsetAt(pos));
        if (!res) return;
        const startPos = model.getPositionAt(res.start);
        const endPos = model.getPositionAt(res.end);
        ed.executeEdits('atelier.emmet.removeTag', [
          {
            range: new monaco.Range(
              startPos.lineNumber,
              startPos.column,
              endPos.lineNumber,
              endPos.column,
            ),
            text: res.replacement,
            forceMoveMarkers: true,
          },
        ]);
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.splitJoinTag',
      label: 'Emmet: Split/Join Tag',
      run(ed) {
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!model || !pos) return;
        const res = computeSplitJoinTagResult(model.getValue(), model.getOffsetAt(pos));
        if (!res) return;
        const startPos = model.getPositionAt(res.start);
        const endPos = model.getPositionAt(res.end);
        ed.executeEdits('atelier.emmet.splitJoinTag', [
          {
            range: new monaco.Range(
              startPos.lineNumber,
              startPos.column,
              endPos.lineNumber,
              endPos.column,
            ),
            text: res.replacement,
            forceMoveMarkers: true,
          },
        ]);
      },
    }),
  );

  disposables.push(
    editor.addAction({
      id: 'atelier.emmet.evaluateMath',
      label: 'Emmet: Evaluate Math Expression',
      run(ed) {
        const model = ed.getModel();
        const pos = ed.getPosition();
        if (!model || !pos) return;
        const lineText = model.getLineContent(pos.lineNumber);
        const extracted = extractMathExpressionBeforeCursor(lineText, pos.column);
        if (!extracted) return;
        const value = evaluateSafeMathExpression(extracted.expr);
        if (value === null) return;
        ed.executeEdits('atelier.emmet.math', [
          {
            range: new monaco.Range(
              pos.lineNumber,
              extracted.startColumn,
              pos.lineNumber,
              extracted.endColumn,
            ),
            text: String(value),
            forceMoveMarkers: true,
          },
        ]);
      },
    }),
  );

  const incrementSteps: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly delta: number;
  }> = [
    { id: 'atelier.emmet.incrementBy1', label: 'Emmet: Increment by 1', delta: 1 },
    { id: 'atelier.emmet.decrementBy1', label: 'Emmet: Decrement by 1', delta: -1 },
    { id: 'atelier.emmet.incrementBy01', label: 'Emmet: Increment by 0.1', delta: 0.1 },
    { id: 'atelier.emmet.decrementBy01', label: 'Emmet: Decrement by 0.1', delta: -0.1 },
    { id: 'atelier.emmet.incrementBy10', label: 'Emmet: Increment by 10', delta: 10 },
    { id: 'atelier.emmet.decrementBy10', label: 'Emmet: Decrement by 10', delta: -10 },
  ];

  for (const step of incrementSteps) {
    disposables.push(
      editor.addAction({
        id: step.id,
        label: step.label,
        run(ed) {
          const model = ed.getModel();
          const pos = ed.getPosition();
          if (!model || !pos) return;
          const lineText = model.getLineContent(pos.lineNumber);
          const edit = computeIncrementNumberAtCursor(lineText, pos.column, step.delta);
          if (!edit) return;
          ed.executeEdits(step.id, [
            {
              range: new monaco.Range(
                pos.lineNumber,
                edit.startColumn,
                pos.lineNumber,
                edit.endColumn,
              ),
              text: edit.replacement,
              forceMoveMarkers: true,
            },
          ]);
        },
      }),
    );
  }

  return {
    dispose() {
      disposeActiveWrap();
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}

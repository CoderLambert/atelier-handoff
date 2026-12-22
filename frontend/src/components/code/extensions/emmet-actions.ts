/**
 * @file 提供 Emmet 结构化标签编辑、Wrap with Abbreviation、数学求值与数值微调纯逻辑及 Monaco 编辑器命令注册。
 * @implementation 零外部原生弹窗（Wrap 命令使用编辑器内轻量浮层输入）、零 eval 的递归下降四则运算求值器，并基于 Emmet 官方 @emmetio/html-matcher 实现 HTML/JSX 配对标签扫描与结构化操作。
 * @updated 2026-12-21T08:39:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import { scan as scanHtmlTags, type ElementType } from '@emmetio/html-matcher';

const HTML_ELEMENT_OPEN: ElementType = 1;
const HTML_ELEMENT_CLOSE: ElementType = 2;
const HTML_ELEMENT_SELF_CLOSE: ElementType = 3;

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

export interface ParsedTagNode {
  readonly name: string;
  readonly openStart: number;
  readonly openEnd: number;
  readonly closeStart: number;
  readonly closeEnd: number;
  readonly selfClosing: boolean;
}

interface TagToken {
  readonly kind: 'open' | 'close' | 'self';
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

/**
 * Delegates HTML/JSX tag, comment, CDATA, attribute, and expression scanning to
 * Emmet's official `@emmetio/html-matcher` scanner while filtering TS generics
 * (e.g. `Record<string, number>`) and normalizing HTML void elements.
 */
function tokenizeMarkupTags(source: string): TagToken[] {
  const tokens: TagToken[] = [];
  scanHtmlTags(source, (name, type, start, end) => {
    if (type !== HTML_ELEMENT_CLOSE) {
      // Reject non-tag angle-bracket forms like `Record<string, number>` or `<a+b>`
      // where the char immediately after `<tagName` is not whitespace, `/`, or `>`.
      // Do NOT reject tags preceded by inline text or `)` (e.g. `<p>Hello<span>world</span></p>`
      // or `<div>item(1)<br /></div>`).
      const afterName = source[start + 1 + name.length] ?? '';
      if (afterName !== '>' && afterName !== '/' && !/\s/u.test(afterName)) {
        return;
      }
    }
    const isVoid = type === HTML_ELEMENT_OPEN && VOID_TAGS.has(name.toLowerCase());
    const kind: TagToken['kind'] =
      type === HTML_ELEMENT_CLOSE
        ? 'close'
        : type === HTML_ELEMENT_SELF_CLOSE || isVoid
          ? 'self'
          : 'open';
    tokens.push({ kind, name, start, end });
  });

  // Supplement nameless JSX fragments (`<>` / `</>`) not emitted by HTML-spec scanners.
  const isInsideTagRange = (pos: number): boolean =>
    tokens.some((tok) => pos >= tok.start && pos < tok.end);
  const fragRe = /<!--[\s\S]*?-->|<(\/?)>/gu;
  let match: RegExpExecArray | null = fragRe.exec(source);
  let hasFragments = false;
  while (match !== null) {
    if (match[0] === '<>' || match[0] === '</>') {
      const start = match.index;
      if (!isInsideTagRange(start)) {
        tokens.push({
          kind: match[1] === '/' ? 'close' : 'open',
          name: '',
          start,
          end: start + match[0].length,
        });
        hasFragments = true;
      }
    }
    match = fragRe.exec(source);
  }

  if (hasFragments) {
    tokens.sort((a, b) => a.start - b.start);
  }
  return tokens;
}

export function parseMatchedTags(source: string): ParsedTagNode[] {
  const tokens = tokenizeMarkupTags(source);
  const stack: TagToken[] = [];
  const nodes: ParsedTagNode[] = [];

  for (const tok of tokens) {
    if (tok.kind === 'self') {
      nodes.push({
        name: tok.name,
        openStart: tok.start,
        openEnd: tok.end,
        closeStart: tok.end,
        closeEnd: tok.end,
        selfClosing: true,
      });
      continue;
    }
    if (tok.kind === 'open') {
      stack.push(tok);
      continue;
    }
    // Close token: match nearest open tag with the same name.
    for (let idx = stack.length - 1; idx >= 0; idx -= 1) {
      const openTok = stack[idx];
      if (openTok && openTok.name === tok.name) {
        stack.splice(idx, 1);
        nodes.push({
          name: openTok.name,
          openStart: openTok.start,
          openEnd: openTok.end,
          closeStart: tok.start,
          closeEnd: tok.end,
          selfClosing: false,
        });
        break;
      }
    }
  }

  return nodes;
}

export function findEnclosingTag(
  source: string,
  startOffset: number,
  endOffset: number,
): ParsedTagNode | null {
  const nodes = parseMatchedTags(source);
  let best: ParsedTagNode | null = null;
  let bestSpan = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    if (node.openStart <= startOffset && node.closeEnd >= endOffset) {
      const span = node.closeEnd - node.openStart;
      if (span < bestSpan) {
        best = node;
        bestSpan = span;
      }
    }
  }
  return best;
}

export function computeBalanceOutward(
  source: string,
  startOffset: number,
  endOffset: number,
): { readonly start: number; readonly end: number } | null {
  const nodes = parseMatchedTags(source);
  const candidates: Array<{ readonly start: number; readonly end: number }> = [];

  for (const node of nodes) {
    if (!node.selfClosing && node.openEnd < node.closeStart) {
      if (
        node.openEnd <= startOffset &&
        node.closeStart >= endOffset &&
        (node.openEnd < startOffset || node.closeStart > endOffset)
      ) {
        candidates.push({ start: node.openEnd, end: node.closeStart });
      }
    }
    if (
      node.openStart <= startOffset &&
      node.closeEnd >= endOffset &&
      (node.openStart < startOffset || node.closeEnd > endOffset)
    ) {
      candidates.push({ start: node.openStart, end: node.closeEnd });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.end - a.start - (b.end - b.start));
  return candidates[0] ?? null;
}

export function computeBalanceInward(
  source: string,
  startOffset: number,
  endOffset: number,
): { readonly start: number; readonly end: number } | null {
  const nodes = parseMatchedTags(source);
  // If selection matches an entire tag's outer range, step inward to its inner content.
  const exactOuter = nodes.find(
    (node) => !node.selfClosing && node.openStart === startOffset && node.closeEnd === endOffset,
  );
  if (exactOuter && exactOuter.openEnd < exactOuter.closeStart) {
    return { start: exactOuter.openEnd, end: exactOuter.closeStart };
  }

  // Otherwise find the first child tag strictly inside the selection.
  const children = nodes.filter(
    (node) =>
      node.openStart >= startOffset &&
      node.closeEnd <= endOffset &&
      (node.openStart > startOffset || node.closeEnd < endOffset),
  );
  if (children.length === 0) return null;
  children.sort((a, b) => a.openStart - b.openStart || b.closeEnd - a.closeEnd);
  const firstChild = children[0];
  return firstChild ? { start: firstChild.openStart, end: firstChild.closeEnd } : null;
}

export function computeMatchTagPairOffset(source: string, offset: number): number | null {
  const node = findEnclosingTag(source, offset, offset);
  if (!node || node.selfClosing) return null;
  if (offset >= node.openStart && offset <= node.openEnd) {
    return node.closeStart;
  }
  return node.openStart;
}

export function computeRemoveTagResult(
  source: string,
  offset: number,
): { readonly start: number; readonly end: number; readonly replacement: string } | null {
  const node = findEnclosingTag(source, offset, offset);
  if (!node) return null;
  if (node.selfClosing) {
    return { start: node.openStart, end: node.closeEnd, replacement: '' };
  }
  const inner = source.slice(node.openEnd, node.closeStart);
  return { start: node.openStart, end: node.closeEnd, replacement: inner };
}

export function computeSplitJoinTagResult(
  source: string,
  offset: number,
): { readonly start: number; readonly end: number; readonly replacement: string } | null {
  const node = findEnclosingTag(source, offset, offset);
  if (!node || !node.name) return null;
  const openTag = source.slice(node.openStart, node.openEnd);
  if (node.selfClosing) {
    if (VOID_TAGS.has(node.name.toLowerCase())) return null;
    const expandedOpen = openTag.replace(/\s*\/\s*>$/u, '>');
    return {
      start: node.openStart,
      end: node.closeEnd,
      replacement: `${expandedOpen}</${node.name}>`,
    };
  }
  // Never silently delete inner content when joining a non-empty tag.
  if (source.slice(node.openEnd, node.closeStart).trim().length > 0) {
    return null;
  }
  const joined = openTag.replace(/>\s*$/u, ' />');
  return {
    start: node.openStart,
    end: node.closeEnd,
    replacement: joined,
  };
}

/**
 * Safe recursive-descent arithmetic evaluator (+, -, *, /, %, parentheses, unary +/-).
 * Never uses eval or new Function.
 */
export function evaluateSafeMathExpression(expr: string): number | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 120) return null;
  if (!/^[\d\s.+\-*/%()]+$/u.test(trimmed)) return null;
  if (!/[+\-*/%]/u.test(trimmed.replace(/^[+-]\s*/u, ''))) return null;

  let pos = 0;
  const skipWs = () => {
    while (pos < trimmed.length && /\s/u.test(trimmed[pos] ?? '')) pos += 1;
  };

  function parseExpression(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = trimmed[pos];
      if (op !== '+' && op !== '-') break;
      pos += 1;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseUnary();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = trimmed[pos];
      if (op !== '*' && op !== '/' && op !== '%') break;
      pos += 1;
      const right = parseUnary();
      if (right === null) return null;
      if ((op === '/' || op === '%') && right === 0) return null;
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parseUnary(): number | null {
    skipWs();
    const ch = trimmed[pos];
    if (ch === '+') {
      pos += 1;
      return parseUnary();
    }
    if (ch === '-') {
      pos += 1;
      const val = parseUnary();
      return val === null ? null : -val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number | null {
    skipWs();
    if (trimmed[pos] === '(') {
      pos += 1;
      const inner = parseExpression();
      skipWs();
      if (inner === null || trimmed[pos] !== ')') return null;
      pos += 1;
      return inner;
    }
    const start = pos;
    let sawDot = false;
    while (pos < trimmed.length) {
      const ch = trimmed[pos] ?? '';
      if (ch >= '0' && ch <= '9') {
        pos += 1;
      } else if (ch === '.' && !sawDot) {
        sawDot = true;
        pos += 1;
      } else {
        break;
      }
    }
    if (pos === start) return null;
    const num = Number(trimmed.slice(start, pos));
    return Number.isFinite(num) ? num : null;
  }

  const result = parseExpression();
  skipWs();
  if (result === null || pos !== trimmed.length || !Number.isFinite(result)) return null;
  return Math.round(result * 1e6) / 1e6;
}

export function extractMathExpressionBeforeCursor(
  lineText: string,
  column: number,
): { readonly expr: string; readonly startColumn: number; readonly endColumn: number } | null {
  const prefix = lineText.slice(0, Math.max(0, column - 1));
  const match = /(?:^|(?<=[\s=:(\[,{]))(-?[(\d][\d\s.+\-*/%()]*[\d)])\s*$/u.exec(prefix);
  if (!match || !match[1]) return null;
  const expr = match[1].trim();
  if (/^\d{4}-\d{2}-\d{2}$/u.test(expr)) return null;
  if (!/[+\-*/%]/u.test(expr.replace(/^[+-]\s*/u, ''))) return null;
  const startIdx = prefix.lastIndexOf(expr);
  if (startIdx < 0) return null;
  return {
    expr,
    startColumn: startIdx + 1,
    endColumn: startIdx + expr.length + 1,
  };
}

export function computeIncrementNumberAtCursor(
  lineText: string,
  column: number,
  delta: number,
): {
  readonly startColumn: number;
  readonly endColumn: number;
  readonly replacement: string;
} | null {
  const idx = Math.max(0, column - 1);
  const numRegex = /(?<![A-Za-z0-9_])-\d+(?:\.\d+)?|\d+(?:\.\d+)?/gu;
  let match: RegExpExecArray | null = numRegex.exec(lineText);
  while (match !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (idx >= start && idx <= end) {
      const raw = match[0];
      const value = Number(raw);
      if (!Number.isFinite(value)) return null;
      const decimals = Math.max(
        raw.includes('.') ? (raw.split('.')[1]?.length ?? 0) : 0,
        Math.abs(delta) < 1 ? 1 : 0,
      );
      const next = value + delta;
      const formatted =
        decimals > 0 ? Number(next.toFixed(decimals)).toString() : Math.round(next).toString();
      return {
        startColumn: start + 1,
        endColumn: end + 1,
        replacement: formatted,
      };
    }
    match = numRegex.exec(lineText);
  }
  return null;
}

function openInlineWrapInput(
  editor: Monaco.editor.ICodeEditor,
  onSubmit: (abbreviation: string) => void,
): () => void {
  const hostNode = editor.getDomNode();
  if (!hostNode || typeof document === 'undefined') return () => {};
  const existing = hostNode.querySelector<HTMLElement>('[data-emmet-wrap-input="true"]');
  existing?.remove();

  const bar = document.createElement('div');
  bar.setAttribute('data-emmet-wrap-input', 'true');
  bar.style.position = 'absolute';
  bar.style.top = '8px';
  bar.style.right = '16px';
  bar.style.zIndex = '40';
  bar.style.display = 'flex';
  bar.style.alignItems = 'center';
  bar.style.gap = '6px';
  bar.style.padding = '6px 10px';
  bar.style.borderRadius = '8px';
  bar.style.border = '1px solid var(--border, #d4d4d8)';
  bar.style.background = 'var(--popover, var(--background, #ffffff))';
  bar.style.color = 'var(--popover-foreground, var(--foreground, #18181b))';
  bar.style.boxShadow = '0 6px 20px rgba(0,0,0,0.16)';
  bar.style.fontSize = '12px';

  const label = document.createElement('span');
  label.textContent = 'Emmet Wrap:';
  label.style.opacity = '0.75';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'e.g. div.wrapper>section';
  input.style.width = '210px';
  input.style.padding = '3px 6px';
  input.style.borderRadius = '4px';
  input.style.border = '1px solid var(--border, #d4d4d8)';
  input.style.background = 'transparent';
  input.style.color = 'inherit';
  input.style.outline = 'none';
  input.style.fontFamily = 'monospace';
  input.style.fontSize = '12px';

  let closed = false;
  const cleanup = (refocus = true) => {
    if (closed) return;
    closed = true;
    bar.remove();
    if (refocus) editor.focus();
  };

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cleanup(true);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const abbr = input.value.trim();
      cleanup(true);
      if (abbr) onSubmit(abbr);
    }
  });
  input.addEventListener('blur', () => {
    cleanup(false);
  });

  bar.appendChild(label);
  bar.appendChild(input);
  hostNode.appendChild(bar);
  input.focus();

  return () => cleanup(false);
}

export interface RegisterEmmetActionsDeps {
  readonly monaco: typeof Monaco;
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

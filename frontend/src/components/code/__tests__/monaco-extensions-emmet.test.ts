/**
 * @file 验证 Emmet 缩写展开、JSX 自动闭合标签与 html-matcher 回归边界。
 * @implementation 覆盖 Emmet HTML/TSX/Vue SFC 展开、P0/P1/P2 行为与审计回归、JSX 自动闭合跳过规则及 @emmetio/html-matcher 行内标签解析。
 * @updated 2027-01-01T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as Monaco from 'monaco-editor';
import {
  detectEmbeddedBlockContext,
  detectHtmlEmbeddedMode,
  emmetExtension,
  expandEmmetAbbreviation,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
  isLikelyJsxTextContext,
  resolveModelIndent,
  wrapSelectionWithEmmet,
} from '@components/code/extensions/emmet';
import {
  computeBalanceInward,
  computeBalanceOutward,
  computeIncrementNumberAtCursor,
  computeMatchTagPairOffset,
  computeRemoveTagResult,
  computeSplitJoinTagResult,
  evaluateSafeMathExpression,
  extractMathExpressionBeforeCursor,
} from '@components/code/extensions/emmet-actions';
import { detectOpeningTagForAutoClose } from '@components/code/extensions/jsx-auto-close';
import { MonacoExtensionHost } from '@/app/editor-extensions/monaco-extension-host';
import { buildSnapshot, createFakeMonacoHarness } from './monaco-extensions-helpers';

test('emmet expands HTML and TSX abbreviations with className and ignores non-emmet tokens', () => {
  const htmlExpanded = expandEmmetAbbreviation('div.card>ul>li*2', {
    isJsx: false,
    isStyle: false,
  });
  assert.ok(htmlExpanded);
  assert.ok(htmlExpanded.includes('<div class="card">'));
  assert.ok(htmlExpanded.includes('<ul>'));
  assert.ok(htmlExpanded.includes('<li>'));

  const tsxExpanded = expandEmmetAbbreviation('div.hero#main>span.badge', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(tsxExpanded);
  assert.ok(tsxExpanded.includes('<div className="hero" id="main">'));
  const grouped = expandEmmetAbbreviation('div>(header>h1)+footer>p', {
    isJsx: false,
    isStyle: false,
  });
  assert.ok(grouped?.includes('<header>') && grouped.includes('<footer>'));
  const implicitList = expandEmmetAbbreviation('ul>.item$*3', { isJsx: true, isStyle: false });
  assert.ok(implicitList?.includes('<li className="item1">'));
  assert.ok(implicitList?.includes('<li className="item3">'));
  const customComp = expandEmmetAbbreviation('Card.p-4>Title', { isJsx: true, isStyle: false });
  assert.ok(customComp?.includes('<Card className="p-4">') && customComp.includes('<Title>'));
  assert.equal(
    expandEmmetAbbreviation('fz14', { isJsx: false, isStyle: true }),
    'font-size: 14px;',
  );
  assert.ok(tsxExpanded.includes('<span className="badge">'));

  const voidExpanded = expandEmmetAbbreviation('input.field', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(voidExpanded?.includes('className="field"') && voidExpanded.endsWith(' />'));

  assert.equal(expandEmmetAbbreviation('plainWord', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('./relative/path', { isJsx: true, isStyle: false }), null);
});

test('jsx auto close detects unclosed JSX tags while skipping void tags, arrows, and TS generics', () => {
  assert.equal(detectOpeningTagForAutoClose('<div className="box">'), 'div');
  assert.equal(detectOpeningTagForAutoClose('<Card.Header title="Hi">'), 'Card.Header');
  assert.equal(detectOpeningTagForAutoClose('<input type="text">'), null);
  assert.equal(detectOpeningTagForAutoClose('<Avatar />'), null);
  assert.equal(detectOpeningTagForAutoClose('const fn = (a) =>'), null);
  assert.equal(detectOpeningTagForAutoClose('const list: Array<string>'), null);
});

test('emmet expands h1>.css>li*3, includes digit triggerCharacters, and ignores JS globals like Math.floor', () => {
  const expanded = expandEmmetAbbreviation('h1>.css>li*3', { isJsx: true, isStyle: false });
  assert.ok(expanded);
  assert.ok(expanded.includes('<h1>'));
  assert.ok(
    expanded.includes('<span className="css">') || expanded.includes('<div className="css">'),
  );
  assert.equal((expanded.match(/<li>/gu) ?? []).length, 3);

  assert.equal(expandEmmetAbbreviation('Math.floor', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('Promise.all', { isJsx: true, isStyle: false }), null);
  assert.equal(expandEmmetAbbreviation('Object.keys', { isJsx: true, isStyle: false }), null);

  const { monaco, completionProviders } = createFakeMonacoHarness();
  const host = new MonacoExtensionHost([emmetExtension], () => ({
    projectId: 'proj-1',
    filePath: 'src/App.tsx',
  }));
  host.syncSnapshot(monaco, buildSnapshot({ [emmetExtension.id]: true }));
  const tsxProvider = completionProviders.find(
    (entry) => entry.language === 'typescript' && !entry.disposed,
  )?.provider;
  assert.ok(tsxProvider);
  assert.ok(tsxProvider.triggerCharacters?.includes('3'));
  assert.ok(tsxProvider.triggerCharacters?.includes('*'));
  host.disposeAll();
});

test('emmet P0: context guards, HTML embedded <style>/<script> routing, dynamic indent, and settings toggles', async () => {
  function makeMultilineModel(
    content: string,
    languageId: string,
    path: string,
    options: { insertSpaces: boolean; tabSize: number } = { insertSpaces: true, tabSize: 2 },
  ): Monaco.editor.ITextModel {
    const lines = content.split('\n');
    const stub = {
      getLanguageId: () => languageId,
      getOptions: () => options,
      getLineContent: (lineNumber: number) => lines[lineNumber - 1] ?? '',
      getValueInRange: (range: Monaco.IRange) => {
        const out: string[] = [];
        for (let ln = range.startLineNumber; ln <= range.endLineNumber; ln += 1) {
          const raw = lines[ln - 1] ?? '';
          const s = ln === range.startLineNumber ? Math.max(0, range.startColumn - 1) : 0;
          const e = ln === range.endLineNumber ? Math.max(0, range.endColumn - 1) : raw.length;
          out.push(raw.slice(s, e));
        }
        return out.join('\n');
      },
      uri: { toString: () => `atelier://proj-1${path}`, path },
    };
    return stub as unknown as Monaco.editor.ITextModel;
  }

  // 1. Lexical context guards: comments, strings, open tag attributes suppressed; JSX children allowed
  const tsxModel = makeMultilineModel(
    [
      'export function Demo() {',
      '  // ul>li*2',
      '  const s = "div.card";',
      '  return (',
      '    <div className="a.b">',
      '      h1>li*3',
      '    </div>',
      '  );',
      '}',
    ].join('\n'),
    'typescript',
    '/src/Demo.tsx',
  );
  assert.equal(isInSuppressedContext(tsxModel, 2, 6, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 3, 14, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 5, 21, { isJsx: true, isStyle: false }), true);
  assert.equal(isInSuppressedContext(tsxModel, 6, 7, { isJsx: true, isStyle: false }), false);

  // 2. CSS block guard ignores braces inside comments and strings
  const cssModel = makeMultilineModel(
    ['/* { fake open brace */', '.outside', '.card {', '  content: "}";', '  db!', '}'].join('\n'),
    'css',
    '/src/app.css',
  );
  assert.equal(
    isInsideCssDeclarationBlock(cssModel, { lineNumber: 2, column: 9 } as Monaco.Position),
    false,
  );
  assert.equal(
    isInsideCssDeclarationBlock(cssModel, { lineNumber: 5, column: 6 } as Monaco.Position),
    true,
  );
  assert.equal(
    expandEmmetAbbreviation('db!', { isJsx: false, isStyle: true, language: 'css' }),
    'display: block !important;',
  );
  assert.equal(
    expandEmmetAbbreviation('w100%', { isJsx: false, isStyle: true, language: 'css' }),
    'width: 100%;',
  );

  // 3. HTML embedded <style> / <script> detection
  const htmlModel = makeMultilineModel(
    [
      '<html>',
      '  <style>',
      '    .box { df }',
      '  </style>',
      '  <script>',
      '    const x = ul>li;',
      '  </script>',
      '  <body>',
      '    div.ok',
      '  </body>',
      '</html>',
    ].join('\n'),
    'html',
    '/index.html',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 3, column: 14 } as Monaco.Position),
    'style',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 6, column: 20 } as Monaco.Position),
    'script',
  );
  assert.equal(
    detectHtmlEmbeddedMode(htmlModel, { lineNumber: 9, column: 11 } as Monaco.Position),
    'markup',
  );

  // 4. Dynamic model indent (4 spaces & Tab)
  const fourSpaceModel = makeMultilineModel('div>span', 'html', '/a.html', {
    insertSpaces: true,
    tabSize: 4,
  });
  const tabModel = makeMultilineModel('div>span', 'html', '/b.html', {
    insertSpaces: false,
    tabSize: 2,
  });
  assert.equal(resolveModelIndent(fourSpaceModel), '    ');
  assert.equal(resolveModelIndent(tabModel), '\t');
  const expanded4 = expandEmmetAbbreviation('ul>li*2', {
    isJsx: false,
    isStyle: false,
    indent: resolveModelIndent(fourSpaceModel),
  });
  assert.ok(expanded4?.includes('\n    <li>'));

  // 5. showAbbreviationSuggestions setting toggle disables completion suggestions live
  const { monaco, completionProviders } = createFakeMonacoHarness();
  let currentSettings: Record<string, unknown> = {
    triggerExpansionOnTab: true,
    showAbbreviationSuggestions: true,
  };
  let settingsListener: ((next: Readonly<Record<string, unknown>>) => void) | undefined;
  const disposable = emmetExtension.activate({
    monaco,
    getActiveModelContext: () => undefined,
    getSettings: () => currentSettings,
    onDidChangeSettings: (fn) => {
      settingsListener = fn;
      return { dispose() {} };
    },
    onDidMountEditor: () => ({ dispose() {} }),
  });

  const tsProvider = completionProviders.find((p) => p.language === 'typescript')?.provider;
  assert.ok(tsProvider);
  const resOn = await tsProvider.provideCompletionItems(
    tsxModel,
    { lineNumber: 6, column: 14 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  );
  assert.equal(resOn?.suggestions.length, 1);

  currentSettings = { triggerExpansionOnTab: true, showAbbreviationSuggestions: false };
  settingsListener?.(currentSettings);
  const resOff = await tsProvider.provideCompletionItems(
    tsxModel,
    { lineNumber: 6, column: 14 } as Monaco.Position,
    {} as Monaco.languages.CompletionContext,
    {} as Monaco.CancellationToken,
  );
  assert.equal(resOff, null);

  disposable.dispose();
});

test('emmet P1: multi-cursor atomic Tab expansion, JSX bare tag Tab, wrapSelection, and JSX attribute normalization', () => {
  // P1-2: bare known tag allowed on explicit Tab (allowBareKnownTag: true), blocked in autocomplete
  assert.equal(
    expandEmmetAbbreviation('div', { isJsx: true, isStyle: false, allowBareKnownTag: false }),
    null,
  );
  const bareDiv = expandEmmetAbbreviation('div', {
    isJsx: true,
    isStyle: false,
    allowBareKnownTag: true,
  });
  assert.equal(bareDiv, '<div>${1}</div>');

  // P1-4: JSX attribute camelCasing + Fragment shorthand
  const jsxAttrs = expandEmmetAbbreviation('label[for=email]+input[tabindex=0 readonly]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(jsxAttrs?.includes('htmlFor="email"'));
  assert.ok(jsxAttrs?.includes('tabIndex="0"'));
  assert.ok(jsxAttrs?.includes('readOnly'));
  assert.equal(expandEmmetAbbreviation('frag', { isJsx: true, isStyle: false }), '<>${1}</>');

  // P1-3: wrapSelectionWithEmmet preserves indentation & JSX className
  const jsxSource = ['function App() {', '  return (', '    <span>Hi</span>', '  );', '}'].join(
    '\n',
  );
  const wrapModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => jsxSource.split('\n')[ln - 1] ?? '',
    getLineCount: () => jsxSource.split('\n').length,
    getValueInRange: (r: Monaco.IRange) => {
      const lines = jsxSource.split('\n');
      return (lines[r.startLineNumber - 1] ?? '').slice(r.startColumn - 1, r.endColumn - 1);
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  const wrapped = wrapSelectionWithEmmet(
    wrapModel,
    { startLineNumber: 3, startColumn: 5, endLineNumber: 3, endColumn: 20 } as Monaco.IRange,
    'section.card',
  );
  assert.ok(wrapped?.includes('<section className="card">'));
  assert.ok(wrapped?.includes('<span>Hi</span>'));

  // P1-1: multi-cursor Tab expansion issues a single atomic executeEdits call
  const { monaco } = createFakeMonacoHarness();
  const monacoWithRange = {
    ...monaco,
    KeyCode: { Tab: 2 },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
  } as unknown as typeof Monaco;

  const actions: Array<{ id: string; run: (ed: Monaco.editor.ICodeEditor) => void }> = [];
  let mountCb: ((ed: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable) | undefined;
  const disposable = emmetExtension.activate({
    monaco: monacoWithRange,
    getActiveModelContext: () => undefined,
    getSettings: () => ({ triggerExpansionOnTab: true, showAbbreviationSuggestions: true }),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });

  const multiLines = ['<ul>', '  li.a', '  li.b', '  li.c', '</ul>'];
  const multiModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => multiLines[ln - 1] ?? '',
    getLineCount: () => multiLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      multiLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/index.html', path: '/index.html' },
  } as unknown as Monaco.editor.ITextModel;

  const editBatches: Array<{
    source: string;
    edits: Monaco.editor.IIdentifiedSingleEditOperation[];
  }> = [];
  const fakeMultiEditor = {
    addAction: (desc: { id: string; run: (ed: Monaco.editor.ICodeEditor) => void }) => {
      actions.push(desc);
      return { dispose() {} };
    },
    getModel: () => multiModel,
    getSelections: () => [
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 2, column: 7 }) },
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 3, column: 7 }) },
      { isEmpty: () => true, getPosition: () => ({ lineNumber: 4, column: 7 }) },
    ],
    getSelection: () => null,
    getContribution: () => null,
    executeEdits: (source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      editBatches.push({ source, edits });
      return true;
    },
    trigger: () => {},
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const mounted = mountCb?.(fakeMultiEditor);
  const tabAction = actions.find((a) => a.id === 'atelier.emmet.expandAbbreviation');
  assert.ok(tabAction);
  tabAction.run(fakeMultiEditor);

  assert.equal(editBatches.length, 1);
  assert.equal(editBatches[0]?.source, 'atelier.emmet');
  assert.equal(editBatches[0]?.edits.length, 3);
  assert.equal(editBatches[0]?.edits[0]?.text, '<li class="a"></li>');
  assert.equal(editBatches[0]?.edits[1]?.text, '<li class="b"></li>');
  assert.equal(editBatches[0]?.edits[2]?.text, '<li class="c"></li>');

  mounted?.dispose();
  disposable.dispose();
});

test('emmet P2: structural tag actions, safe math & numeric increment, defaultLang, and Vue SFC routing', () => {
  // P2-1: Balance Outward / Inward, Match Tag Pair, Remove Tag, Split/Join Tag
  const markup = '<div class="card"><span>Hello</span></div>';
  const helloOffset = markup.indexOf('Hello') + 2;
  const out1 = computeBalanceOutward(markup, helloOffset, helloOffset);
  assert.ok(out1);
  assert.equal(markup.slice(out1.start, out1.end), 'Hello');
  const out2 = computeBalanceOutward(markup, out1.start, out1.end);
  assert.ok(out2);
  assert.equal(markup.slice(out2.start, out2.end), '<span>Hello</span>');
  const out3 = computeBalanceOutward(markup, out2.start, out2.end);
  assert.ok(out3);
  assert.equal(markup.slice(out3.start, out3.end), markup);

  const in1 = computeBalanceInward(markup, out3.start, out3.end);
  assert.ok(in1);
  assert.equal(markup.slice(in1.start, in1.end), '<span>Hello</span>');

  const pairOffset = computeMatchTagPairOffset(markup, 2);
  assert.equal(pairOffset, markup.indexOf('</div>'));

  const removed = computeRemoveTagResult(markup, helloOffset);
  assert.ok(removed);
  assert.equal(
    markup.slice(0, removed.start) + removed.replacement + markup.slice(removed.end),
    '<div class="card">Hello</div>',
  );

  // Non-empty tag must NOT be silently emptied by Split/Join; empty paired tag joins cleanly.
  assert.equal(computeSplitJoinTagResult(markup, helloOffset), null);
  const emptyJoined = computeSplitJoinTagResult('<div class="card"><span></span></div>', 22);
  assert.ok(emptyJoined);
  assert.equal(emptyJoined.replacement, '<span />');
  const split = computeSplitJoinTagResult('<Box className="a" />', 3);
  assert.ok(split);
  assert.equal(split.replacement, '<Box className="a"></Box>');

  // P2-2: Safe math evaluator & numeric increment/decrement
  assert.equal(evaluateSafeMathExpression('16*3+2'), 50);
  assert.equal(evaluateSafeMathExpression('(10 + 2) / 4'), 3);
  assert.equal(evaluateSafeMathExpression('10 / 0'), null);
  assert.equal(evaluateSafeMathExpression('alert(1)'), null);

  const extractedMath = extractMathExpressionBeforeCursor('width: 16*3', 12);
  assert.ok(extractedMath);
  assert.equal(extractedMath.expr, '16*3');

  const inc1 = computeIncrementNumberAtCursor('font-size: 14px;', 14, 1);
  assert.ok(inc1);
  assert.equal(inc1.replacement, '15');
  const dec01 = computeIncrementNumberAtCursor('opacity: 0.5;', 12, -0.1);
  assert.ok(dec01);
  assert.equal(dec01.replacement, '0.4');
  const inc10 = computeIncrementNumberAtCursor('width: 100px;', 10, 10);
  assert.ok(inc10);
  assert.equal(inc10.replacement, '110');

  // P2-3: defaultLang variable injected into ! boilerplate
  const zhDoc = expandEmmetAbbreviation('!', {
    isJsx: false,
    isStyle: false,
    defaultLang: 'zh-CN',
  });
  assert.ok(zhDoc?.includes('<html lang="zh-CN">'));

  // P2-4: Vue SFC multi-block routing (<template>, <style lang="scss">, <script lang="ts">)
  const vueLines = [
    '<template>',
    '  div.hero',
    '</template>',
    '<script setup lang="ts">',
    '  const x = ul>li;',
    '</script>',
    '<style scoped lang="scss">',
    '  .hero { df }',
    '</style>',
  ];
  const vueModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => vueLines[ln - 1] ?? '',
    getLineCount: () => vueLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      vueLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Hero.vue', path: '/src/Hero.vue' },
  } as unknown as Monaco.editor.ITextModel;

  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 2, column: 11 } as Monaco.Position),
    { mode: 'markup', styleLanguage: 'css' },
  );
  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 5, column: 18 } as Monaco.Position),
    { mode: 'script', styleLanguage: 'css' },
  );
  assert.deepEqual(
    detectEmbeddedBlockContext(vueModel, { lineNumber: 8, column: 13 } as Monaco.Position),
    { mode: 'style', styleLanguage: 'scss' },
  );
});

test('emmet audit regressions: split/join safety, JSX Tab context, JSX attrs, wrap sentinel, multi-cursor overlap, deep SFC, regex/template/generic guards, and math boundaries', () => {
  // 1. Critical #1: Split/Join rejects non-empty tags and JSX fragments.
  assert.equal(computeSplitJoinTagResult('<span>Keep me</span>', 8), null);
  assert.equal(computeSplitJoinTagResult('<></>', 2), null);
  const joinedEmpty = computeSplitJoinTagResult('<section className="x">   </section>', 10);
  assert.ok(joinedEmpty);
  assert.equal(joinedEmpty.replacement, '<section className="x" />');

  // 2. Critical #2: TSX bare-tag Tab guard (reject JS positions, allow JSX text positions).
  const tsxLines = [
    'const a = 1;',
    'return div',
    'function p() {}',
    'const fn = () => div;',
    'const ok = x > div;',
    'export function Demo() {',
    '  return (',
    '    <div>',
    '      p',
    '      <span>{ p }</span>',
    '    </div>',
    '  );',
    '}',
  ];
  const tsxModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => tsxLines[ln - 1] ?? '',
    getLineCount: () => tsxLines.length,
    getValueInRange: (r: Monaco.IRange) => {
      const slice = tsxLines.slice(r.startLineNumber - 1, r.endLineNumber);
      if (slice.length === 0) return '';
      const lastIdx = slice.length - 1;
      const last = slice[lastIdx] ?? '';
      slice[lastIdx] = last.slice(0, Math.max(0, r.endColumn - 1));
      if (r.startColumn > 1 && slice[0] !== undefined) {
        slice[0] = slice[0].slice(r.startColumn - 1);
      }
      return slice.join('\n');
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Demo.tsx', path: '/src/Demo.tsx' },
  } as unknown as Monaco.editor.ITextModel;

  // JS positions must be false (including arrow `=>` and comparison `>`)
  assert.equal(isLikelyJsxTextContext(tsxModel, 1, 7), false); // const |a
  assert.equal(isLikelyJsxTextContext(tsxModel, 2, 8), false); // return |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 3, 10), false); // function |p
  assert.equal(isLikelyJsxTextContext(tsxModel, 4, 18), false); // const fn = () => |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 5, 16), false); // const ok = x > |div
  assert.equal(isLikelyJsxTextContext(tsxModel, 10, 15), false); // <span>{ |p }</span>
  // JSX text position inside <div> must be true
  assert.equal(isLikelyJsxTextContext(tsxModel, 9, 7), true); // inside <div>: |p

  // 3. Important #3: normalizeJsxAttributes only rewrites exact attribute names, never data-* or quoted values.
  const dataReadonly = expandEmmetAbbreviation('div[data-readonly=true]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(dataReadonly?.includes('data-readonly="true"'));
  assert.ok(!dataReadonly?.includes('data-readOnly'));

  const classReadonly = expandEmmetAbbreviation('div.readonly[title="tabindex=1"][readonly]', {
    isJsx: true,
    isStyle: false,
  });
  assert.ok(classReadonly?.includes('className="readonly"'));
  assert.ok(classReadonly?.includes('title="tabindex=1"'));
  assert.ok(classReadonly?.includes('readOnly'));

  // 4. Important #4: wrapSelectionWithEmmet preserves user `${1:hi}` verbatim & refuses CSS/script.
  const wrapTsxLines = ['  const s = `${1:hi}`;'];
  const wrapTsxModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => wrapTsxLines[ln - 1] ?? '',
    getLineCount: () => 1,
    getValueInRange: () => wrapTsxLines[0] ?? '',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/App.tsx', path: '/src/App.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  const wrappedCode = wrapSelectionWithEmmet(
    wrapTsxModel,
    { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 23 },
    'div.box',
  );
  assert.ok(wrappedCode?.includes('const s = `${1:hi}`;'));

  const cssWrapModel = {
    getLanguageId: () => 'css',
    getLineContent: () => 'color: red;',
    getLineCount: () => 1,
    getValueInRange: () => 'color: red;',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/app.css', path: '/app.css' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(
    wrapSelectionWithEmmet(
      cssWrapModel,
      { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 12 },
      'div',
    ),
    null,
  );

  // 5. Important #5: Multi-cursor Tab deduplicates identical ranges & falls back on overlapping ranges.
  const actions: Array<{ id: string; run: (ed: Monaco.editor.ICodeEditor) => void }> = [];
  let mountCb:
    | ((editor: Monaco.editor.IStandaloneCodeEditor) => Monaco.IDisposable | void)
    | undefined;
  const mockMonaco = {
    KeyCode: { Tab: 2 },
    Range: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    Selection: class {
      constructor(
        public startLineNumber: number,
        public startColumn: number,
        public endLineNumber: number,
        public endColumn: number,
      ) {}
    },
    languages: {
      CompletionItemKind: { Snippet: 27 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      registerCompletionItemProvider: () => ({ dispose() {} }),
    },
  } as unknown as typeof Monaco;

  const extDisp = emmetExtension.activate({
    monaco: mockMonaco,
    getActiveModelContext: () => undefined,
    getSettings: () => ({ triggerExpansionOnTab: true, showAbbreviationSuggestions: true }),
    onDidChangeSettings: () => ({ dispose() {} }),
    onDidMountEditor: (cb) => {
      mountCb = cb;
      return { dispose() {} };
    },
  });

  const overlapLines = ['div>span'];
  const overlapModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => overlapLines[ln - 1] ?? '',
    getLineCount: () => 1,
    getValueInRange: () => '',
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/index.html', path: '/index.html' },
  } as unknown as Monaco.editor.ITextModel;

  let nativeTabCalls = 0;
  const multiEditBatches: Monaco.editor.IIdentifiedSingleEditOperation[][] = [];
  let activeSelections = [
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 4 }) }, // `div` (1..4)
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) }, // `div>span` (1..9) -> overlaps!
  ];
  const fakeOverlapEditor = {
    addAction: (desc: { id: string; run: (ed: Monaco.editor.ICodeEditor) => void }) => {
      actions.push(desc);
      return { dispose() {} };
    },
    getModel: () => overlapModel,
    getSelections: () => activeSelections,
    getSelection: () => null,
    getContribution: () => null,
    executeEdits: (_source: string, edits: Monaco.editor.IIdentifiedSingleEditOperation[]) => {
      multiEditBatches.push(edits);
      return true;
    },
    trigger: (_src: string, handlerId: string) => {
      if (handlerId === 'tab') nativeTabCalls += 1;
    },
  } as unknown as Monaco.editor.IStandaloneCodeEditor;

  const mounted = mountCb?.(fakeOverlapEditor);
  const tabAction = actions.find((a) => a.id === 'atelier.emmet.expandAbbreviation');
  assert.ok(tabAction);
  tabAction.run(fakeOverlapEditor);
  assert.equal(multiEditBatches.length, 0);
  assert.equal(nativeTabCalls, 1);

  // Duplicate identical cursors should deduplicate into 1 edit
  activeSelections = [
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) },
    { isEmpty: () => true, getPosition: () => ({ lineNumber: 1, column: 9 }) },
  ];
  tabAction.run(fakeOverlapEditor);
  assert.equal(multiEditBatches.length, 1);
  assert.equal(multiEditBatches[0]?.length, 1);
  mounted?.dispose();
  extDisp.dispose();

  // 6. Important #6: detectEmbeddedBlockContext handles >60 lines, HTML comments, and string literals in <script>.
  const deepLines = [
    '<!-- <script> -->',
    '<div>ok</div>',
    '<script>',
    "  const fakeClose = '</script>';",
    ...Array.from({ length: 80 }, (_, idx) => `  const line${idx} = ${idx};`),
    '  const x = ul>li;',
    '</script>',
  ];
  const deepModel = {
    getLanguageId: () => 'html',
    getLineContent: (ln: number) => deepLines[ln - 1] ?? '',
    getLineCount: () => deepLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      deepLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/deep.html', path: '/deep.html' },
  } as unknown as Monaco.editor.ITextModel;

  assert.equal(
    detectEmbeddedBlockContext(deepModel, { lineNumber: 2, column: 6 } as Monaco.Position).mode,
    'markup',
  );
  assert.equal(
    detectEmbeddedBlockContext(deepModel, { lineNumber: 85, column: 18 } as Monaco.Position).mode,
    'script',
  );

  // 7. Important #7: isInSuppressedContext handles nested template literals, regex with backtick, and TS generics.
  const complexTsx = [
    "const s = `a ${b ? `c` : 'd'}`;",
    'const re = /`/;',
    'const list: Array<string> = [];',
    'if (a < b && c > d) {}',
    'return (',
    '  div.ok',
    ');',
  ];
  const complexModel = {
    getLanguageId: () => 'typescript',
    getLineContent: (ln: number) => complexTsx[ln - 1] ?? '',
    getLineCount: () => complexTsx.length,
    getValueInRange: (r: Monaco.IRange) => {
      const slice = complexTsx.slice(r.startLineNumber - 1, r.endLineNumber);
      const lastIdx = slice.length - 1;
      if (lastIdx >= 0) {
        slice[lastIdx] = (slice[lastIdx] ?? '').slice(0, Math.max(0, r.endColumn - 1));
      }
      return slice.join('\n');
    },
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/src/Complex.tsx', path: '/src/Complex.tsx' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(isInSuppressedContext(complexModel, 6, 3, { isJsx: true, isStyle: false }), false);

  // 8. Important #8: SCSS/LESS // { line comments do not fool isInsideCssDeclarationBlock.
  const scssLines = ['// .fake {', '.real', '  df'];
  const scssModel = {
    getLanguageId: () => 'scss',
    getLineContent: (ln: number) => scssLines[ln - 1] ?? '',
    getLineCount: () => scssLines.length,
    getValueInRange: (r: Monaco.IRange) =>
      scssLines.slice(r.startLineNumber - 1, r.endLineNumber).join('\n'),
    getOptions: () => ({ insertSpaces: true, tabSize: 2 }),
    uri: { toString: () => 'atelier://proj-1/styles.scss', path: '/styles.scss' },
  } as unknown as Monaco.editor.ITextModel;
  assert.equal(
    isInsideCssDeclarationBlock(scssModel, { lineNumber: 3, column: 5 } as Monaco.Position, {
      allowLineComments: true,
    }),
    false,
  );

  // 9. Important #9: tokenizeMarkupTags handles JSX fragments and ignores TS generics/comparisons.
  const fragSource =
    'const m: Record<string, number> = {}; if (a < b && c > d) {} <><span>Hi</span></>';
  const hiOffset = fragSource.indexOf('Hi') + 1;
  const b1 = computeBalanceOutward(fragSource, hiOffset, hiOffset);
  assert.ok(b1);
  assert.equal(fragSource.slice(b1.start, b1.end), 'Hi');
  const b2 = computeBalanceOutward(fragSource, b1.start, b1.end);
  assert.ok(b2);
  assert.equal(fragSource.slice(b2.start, b2.end), '<span>Hi</span>');
  const b3 = computeBalanceOutward(fragSource, b2.start, b2.end);
  assert.ok(b3);
  assert.equal(fragSource.slice(b3.start, b3.end), '<><span>Hi</span></>');

  // 10. Important #10: Math extraction rejects ISO dates & identifiers, supports leading unary minus; increment ignores date hyphen.
  assert.equal(extractMathExpressionBeforeCursor('const d = 2026-12-21', 21), null);
  assert.equal(extractMathExpressionBeforeCursor('const v1-2', 11), null);
  const unaryMath = extractMathExpressionBeforeCursor('offset: -5+3', 13);
  assert.ok(unaryMath);
  assert.equal(unaryMath.expr, '-5+3');
  assert.equal(evaluateSafeMathExpression(unaryMath.expr), -2);
  assert.equal(evaluateSafeMathExpression('-5'), null);

  const dateInc = computeIncrementNumberAtCursor('2026-12-21', 7, 1);
  assert.ok(dateInc);
  assert.equal(dateInc.replacement, '13');
  const negInc = computeIncrementNumberAtCursor('margin: -10px;', 11, 1);
  assert.ok(negInc);
  assert.equal(negInc.replacement, '-9');
});

test('P0-4: @emmetio/html-matcher preserves inline tags preceded by text/parens while ignoring TS generics', async () => {
  const { parseMatchedTags } = await import('@components/code/extensions/emmet-actions');

  const inlineTags = parseMatchedTags('<p>Hello<span>world</span></p>');
  assert.deepEqual(
    inlineTags.map((n) => n.name),
    ['span', 'p'],
  );

  const parenSelfClose = parseMatchedTags('<div>item(1)<br /></div>');
  assert.deepEqual(
    parenSelfClose.map((n) => n.name),
    ['br', 'div'],
  );

  const tsGeneric = parseMatchedTags('const m: Record<string, number> = {}; return <div>ok</div>;');
  assert.deepEqual(
    tsGeneric.map((n) => n.name),
    ['div'],
  );
});

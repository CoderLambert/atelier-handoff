/**
 * @file 验证代码工作台 AST 搜索纯辅助函数（语言推断、正则误用检测、宽泛模式拦截、规则草稿转换与结果映射）。
 * @implementation 零 React/DOM 依赖，确保纯逻辑可独立单测并保持 WorkspaceSearchSurface 精简。
 * @updated 2026-12-27T20:25:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildAstRuleDraftFromSearch,
  detectRegexMisuseInAstPattern,
  inferAstSearchLanguageFromPath,
  isOverlyBroadAstPatternClient,
  mapAstSearchResponseToSearchResult,
} from './ast-search-helpers.js';

test('inferAstSearchLanguageFromPath maps file extensions to composite or concrete languages', () => {
  assert.equal(inferAstSearchLanguageFromPath('src/server/search.ts'), 'ts-tsx');
  assert.equal(inferAstSearchLanguageFromPath('src/client/App.tsx'), 'ts-tsx');
  assert.equal(inferAstSearchLanguageFromPath('scripts/build.mjs'), 'js-jsx');
  assert.equal(inferAstSearchLanguageFromPath('web/Button.jsx'), 'js-jsx');
  assert.equal(inferAstSearchLanguageFromPath('tools/check.py'), 'python');
  assert.equal(inferAstSearchLanguageFromPath('cmd/server.go'), 'go');
  assert.equal(inferAstSearchLanguageFromPath('crates/core/src/lib.rs'), 'rust');
  assert.equal(inferAstSearchLanguageFromPath('styles/main.css'), 'css');
  assert.equal(inferAstSearchLanguageFromPath('index.html'), 'html');
  assert.equal(inferAstSearchLanguageFromPath(null), 'ts-tsx');
  assert.equal(inferAstSearchLanguageFromPath('README.md'), 'ts-tsx');
});

test('detectRegexMisuseInAstPattern flags common regex tokens while allowing valid AST patterns', () => {
  assert.equal(detectRegexMisuseInAstPattern('console\\.debug\\(.*\\)'), true);
  assert.equal(detectRegexMisuseInAstPattern('user_\\d+'), true);
  assert.equal(detectRegexMisuseInAstPattern('^import '), true);
  assert.equal(detectRegexMisuseInAstPattern('foo.*bar'), true);
  assert.equal(detectRegexMisuseInAstPattern('console.debug($$$ARGS)'), false);
  assert.equal(detectRegexMisuseInAstPattern('JSON.parse($A)'), false);
  assert.equal(detectRegexMisuseInAstPattern('const x = a * b'), false);
});

test('isOverlyBroadAstPatternClient rejects bare metavariables', () => {
  assert.equal(isOverlyBroadAstPatternClient(''), true);
  assert.equal(isOverlyBroadAstPatternClient('$A'), true);
  assert.equal(isOverlyBroadAstPatternClient('$$$'), true);
  assert.equal(isOverlyBroadAstPatternClient('$$$ARGS'), true);
  assert.equal(isOverlyBroadAstPatternClient('$_'), true);
  assert.equal(isOverlyBroadAstPatternClient('console.debug($$$ARGS)'), false);
});

test('buildAstRuleDraftFromSearch prefills AstRuleBuilderDraft from active AST search', () => {
  const draft = buildAstRuleDraftFromSearch({
    pattern: 'console.debug($$$ARGS)',
    replaceQuery: 'logger.debug($$$ARGS)',
    language: 'ts-tsx',
    deleteMatch: false,
    firstMatch: {
      path: 'src/client/View.tsx',
      line: 4,
      column: 3,
      endLine: 4,
      endColumn: 27,
      matchText: 'console.debug("mounted")',
      preview: '  console.debug("mounted");',
      replacement: 'logger.debug("mounted")',
    },
  });

  assert.equal(draft.language, 'tsx');
  assert.equal(draft.beforeCode, 'console.debug($$$ARGS)');
  assert.equal(draft.afterCode, 'logger.debug($$$ARGS)');
  assert.equal(draft.removeMatch, false);
  assert.equal(draft.invalidExamplesText, 'console.debug("mounted")');
  assert.match(draft.id ?? '', /^[a-z0-9]+(?:-[a-z0-9]+)*$/u);

  const deleteDraft = buildAstRuleDraftFromSearch({
    pattern: 'debugger;',
    replaceQuery: '',
    language: 'ts-tsx',
    deleteMatch: true,
    firstMatch: null,
  });
  assert.equal(deleteDraft.language, 'typescript');
  assert.equal(deleteDraft.removeMatch, true);
  assert.equal(deleteDraft.afterCode, '');

  const longSlugDraft = buildAstRuleDraftFromSearch({
    pattern: 'veryLongIdentifierNameFooBar.baz($X)',
    replaceQuery: '',
    language: 'ts-tsx',
    deleteMatch: false,
    firstMatch: null,
  });
  assert.match(longSlugDraft.id ?? '', /^[a-z0-9]+(?:-[a-z0-9]+)*$/u);
});

test('mapAstSearchResponseToSearchResult converts server response into WorkspaceSearchSurface shape', () => {
  const mapped = mapAstSearchResponseToSearchResult({
    matches: [
      {
        path: 'src/a.ts',
        line: 2,
        column: 3,
        endLine: 2,
        endColumn: 25,
        matchText: 'console.debug("a")',
        preview: '  console.debug("a");',
        replacement: 'logger.debug("a")',
        language: 'typescript',
      },
    ],
    scannedFiles: 1,
    truncated: true,
    truncatedReason: 'maxMatches',
    binaryUnavailable: false,
    durationMs: 12,
  });

  assert.ok(mapped.matches);
  assert.equal(mapped.matches.length, 1);
  assert.equal(mapped.matches[0]?.replacement, 'logger.debug("a")');
  assert.equal(mapped.matches[0]?.endLine, 2);
  assert.equal(mapped.truncated, true);
  assert.equal(mapped.truncatedReason, 'maxMatches');

  const timeoutMapped = mapAstSearchResponseToSearchResult({
    matches: [],
    scannedFiles: 0,
    truncated: true,
    truncatedReason: 'timeout',
    binaryUnavailable: false,
    durationMs: 15000,
  });
  assert.equal(timeoutMapped.truncatedReason, 'timeout');
});

test('AST_SEARCH_LANGUAGE_OPTIONS provides bundle/single groups and short labels for narrow sidebars', async () => {
  const mod = (await import('./ast-search-helpers.js')) as Record<string, unknown>;
  const opts = mod.AST_SEARCH_LANGUAGE_OPTIONS as Array<{
    value: string;
    shortLabel?: string;
    group?: string;
  }>;
  assert.ok(opts.length >= 11);
  const tsBundle = opts.find((o) => o.value === 'ts-tsx');
  const jsBundle = opts.find((o) => o.value === 'js-jsx');
  const tsSingle = opts.find((o) => o.value === 'typescript');
  assert.equal(tsBundle?.group, 'bundle');
  assert.equal(tsBundle?.shortLabel, 'TS+TSX');
  assert.equal(jsBundle?.group, 'bundle');
  assert.equal(jsBundle?.shortLabel, 'JS+JSX');
  assert.equal(tsSingle?.group, 'single');
  assert.equal(tsSingle?.shortLabel, 'TS');
  assert.ok(
    opts.every((o) => Boolean(o.shortLabel && (o.group === 'bundle' || o.group === 'single'))),
  );
});

test('computePopoverPosition flips upward when bottom space is tight and clamps horizontal bounds', async () => {
  const mod = (await import('./ast-search-helpers.js')) as Record<string, unknown>;
  const computePopoverPosition = mod.computePopoverPosition as (
    trigger: { top: number; bottom: number; left: number; right: number },
    viewport: { width: number; height: number },
    menu: { minWidth: number; preferredHeight: number; align?: 'left' | 'right' },
  ) => {
    top?: number;
    bottom?: number;
    left: number;
    maxHeight: number;
    placement: 'bottom' | 'top';
  };

  assert.equal(typeof computePopoverPosition, 'function');

  // Normal downward placement
  const down = computePopoverPosition(
    { top: 120, bottom: 144, left: 40, right: 200 },
    { width: 1280, height: 800 },
    { minWidth: 236, preferredHeight: 260 },
  );
  assert.equal(down.placement, 'bottom');
  assert.equal(down.top, 148);
  assert.equal(down.left, 40);

  // Flips upward near bottom of viewport
  const up = computePopoverPosition(
    { top: 680, bottom: 704, left: 40, right: 200 },
    { width: 1280, height: 760 },
    { minWidth: 236, preferredHeight: 260 },
  );
  assert.equal(up.placement, 'top');
  assert.equal(up.bottom, 760 - 680 + 4);
  assert.ok(up.maxHeight >= 260);

  // Clamps right-aligned menu inside viewport
  const clamped = computePopoverPosition(
    { top: 100, bottom: 124, left: 10, right: 34 },
    { width: 320, height: 700 },
    { minWidth: 250, preferredHeight: 220, align: 'right' },
  );
  assert.equal(clamped.left, 12);
});

test('getNextListboxIndex wraps ArrowDown/ArrowUp and jumps on Home/End', async () => {
  const mod = (await import('./ast-search-helpers.js')) as Record<string, unknown>;
  const getNextListboxIndex = mod.getNextListboxIndex as (
    current: number,
    key: string,
    total: number,
  ) => number | null;

  assert.equal(typeof getNextListboxIndex, 'function');
  assert.equal(getNextListboxIndex(0, 'ArrowDown', 5), 1);
  assert.equal(getNextListboxIndex(4, 'ArrowDown', 5), 0);
  assert.equal(getNextListboxIndex(0, 'ArrowUp', 5), 4);
  assert.equal(getNextListboxIndex(2, 'Home', 5), 0);
  assert.equal(getNextListboxIndex(2, 'End', 5), 4);
  assert.equal(getNextListboxIndex(2, 'KeyA', 5), null);
});

test('switchSearchEngineState isolates query, replaceQuery, and results per engine and supports carryQuery', async () => {
  const mod = (await import('./ast-search-helpers.js')) as Record<string, unknown>;
  const switchSearchEngineState = mod.switchSearchEngineState as
    | ((
        prev: Record<string, unknown>,
        nextEngine: 'text' | 'ast',
        options?: { carryQuery?: string; enableRegex?: boolean },
      ) => Record<string, unknown>)
    | undefined;

  assert.equal(typeof switchSearchEngineState, 'function');

  const textResult = {
    matches: [{ path: 'a.ts', line: 1, column: 1, preview: 'foo' }],
    scannedFiles: 1,
    truncated: false,
  };
  const astResult = {
    matches: [{ path: 'b.ts', line: 2, column: 1, preview: 'console.log(x)' }],
    scannedFiles: 1,
    truncated: false,
  };

  const initialText = {
    engine: 'text',
    query: 'foo',
    replaceQuery: 'bar',
    useRegex: false,
    result: textResult,
    executedParams: { engine: 'text', query: 'foo' },
    error: '',
  };

  // Switch text -> ast: AST starts clean with zero leakage from text
  const inAst = switchSearchEngineState!(initialText, 'ast');
  assert.equal(inAst.engine, 'ast');
  assert.equal(inAst.query, '');
  assert.equal(inAst.replaceQuery, '');
  assert.equal(inAst.result, null);
  assert.equal(inAst.executedParams, null);

  // User searches in AST mode, then switches back to text: text query & replace restored, AST results isolated
  const astSearched = {
    ...inAst,
    query: 'console.log($$$ARGS)',
    replaceQuery: 'logger.info($$$ARGS)',
    result: astResult,
    executedParams: { engine: 'ast', query: 'console.log($$$ARGS)' },
  };
  const backToText = switchSearchEngineState!(astSearched, 'text');
  assert.equal(backToText.engine, 'text');
  assert.equal(backToText.query, 'foo');
  assert.equal(backToText.replaceQuery, 'bar');
  assert.equal(backToText.result, textResult);

  // Switch back to AST: AST query & replace restored
  const backToAst = switchSearchEngineState!(backToText, 'ast');
  assert.equal(backToAst.engine, 'ast');
  assert.equal(backToAst.query, 'console.log($$$ARGS)');
  assert.equal(backToAst.replaceQuery, 'logger.info($$$ARGS)');
  assert.equal(backToAst.result, astResult);

  // Explicit carryQuery (e.g. "Switch to Text Regex") transfers pattern and enables regex
  const carriedToText = switchSearchEngineState!(backToAst, 'text', {
    carryQuery: 'foo.*bar',
    enableRegex: true,
  });
  assert.equal(carriedToText.engine, 'text');
  assert.equal(carriedToText.query, 'foo.*bar');
  assert.equal(carriedToText.useRegex, true);
  assert.equal(carriedToText.result, null);
});

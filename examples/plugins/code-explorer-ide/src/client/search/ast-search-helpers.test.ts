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

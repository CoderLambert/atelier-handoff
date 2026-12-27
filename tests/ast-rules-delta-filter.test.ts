/**
 * @file 验证基于 diff 包的变更行区间计算与 AST 命中增量过滤器。
 * @implementation 覆盖新增行命中、旧行老债/删除行/重复片段隔离、新建文件全量命中与非 error 级别过滤。
 * @updated 2026-12-27T09:14:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AstScanMatch } from '#shared/ast-rules/types.js';
import {
  computeChangedLineSpans,
  filterMatchesByChangedSpans,
} from '#server/modules/ast-rules/index.js';

function makeMatch(
  line: number,
  endLine = line,
  severity: 'error' | 'warning' | 'info' | 'hint' = 'error',
  ruleId = 'no-debugger-statement',
): AstScanMatch {
  return {
    ruleId,
    canonicalRuleId: ruleId,
    diagnostic: {
      path: 'src/sample.ts',
      line,
      column: 1,
      endLine,
      endColumn: 10,
      severity,
      code: ruleId,
      source: 'ast-grep',
      message: 'Violation',
    },
    fixStrategy: 'deterministic',
    referenceFiles: [],
  };
}

test('computeChangedLineSpans and filterMatchesByChangedSpans report only newly changed error lines', () => {
  const before = ['const a = 1;', 'debugger;', 'const b = 2;', 'const c = 3;'].join('\n') + '\n';
  const after =
    ['const a = 1;', 'debugger;', 'const b = 2;', 'eval("boom");', 'const c = 3;'].join('\n') +
    '\n';

  const spans = computeChangedLineSpans(before, after);
  assert.deepEqual(spans, [{ startLine: 4, endLine: 4 }]);

  const filtered = filterMatchesByChangedSpans(
    [
      makeMatch(2, 2, 'error', 'no-debugger-statement'),
      makeMatch(4, 4, 'error', 'no-dynamic-code-eval'),
    ],
    spans,
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.ruleId, 'no-dynamic-code-eval');
  assert.equal(filtered[0]?.diagnostic.line, 4);
});

test('pure deletions and duplicate unchanged snippets do not trigger false positives', () => {
  const before = ['debugger;', 'const keep = 1;', 'const drop = 2;', 'debugger;'].join('\n') + '\n';
  const after = ['debugger;', 'const keep = 1;', 'debugger;'].join('\n') + '\n';

  const spans = computeChangedLineSpans(before, after);
  assert.deepEqual(spans, []);

  const filtered = filterMatchesByChangedSpans([makeMatch(1), makeMatch(3)], spans);
  assert.deepEqual(filtered, []);
});

test('new file (beforeText === undefined) treats entire file as changed and filters out warning/info/hint', () => {
  const after = ['debugger;', 'try { run(); } catch {}', 'console.debug("x");'].join('\n') + '\n';
  const spans = computeChangedLineSpans(undefined, after);
  assert.deepEqual(spans, [{ startLine: 1, endLine: 3 }]);

  const filtered = filterMatchesByChangedSpans(
    [
      makeMatch(1, 1, 'error', 'no-debugger-statement'),
      makeMatch(2, 2, 'warning', 'no-empty-catch-block'),
      makeMatch(3, 3, 'info', 'no-console-debug-in-runtime'),
      makeMatch(3, 3, 'hint', 'no-console-debug-in-runtime'),
    ],
    spans,
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.ruleId, 'no-debugger-statement');
});

/**
 * @file AST 规则客户端纯函数单元测试：覆盖 SSE 分片解析、InlineDiffPreview 归约、偏好合并与 Before/After 校验。
 * @implementation 使用 Node 内置 test/assert 运行，零 DOM 与外部网络依赖。
 * @updated 2026-12-27T13:18:00-08:00
 */
import assert from 'node:assert/strict';
import { classifyTestOutputLine, tokenizeAstSnippet } from './ast-syntax-highlight.js';
import { describe, it } from 'node:test';
import type { LspDiagnostic } from '@atelier/plugin-sdk';
import {
  parseSseFrames,
  previewAstRule,
  resetAstFixClientCsrfCache,
} from '../runtime/ast-fix-client.js';
import {
  buildInitialInlineDiffPreview,
  buildInlineDiffPreviewFromEvent,
  createEmptyRuleBuilderDraft,
  formatEscalatedFixQuote,
  mergeRulesWithPreferences,
  splitExamples,
  validateAstRuleBuilderInput,
} from './ast-rules-state.js';
import { lineColToOffset } from '../code-viewer/useAstInlineFix.js';

const SAMPLE_DIAG: LspDiagnostic = {
  path: 'src/app.ts',
  line: 12,
  column: 5,
  endLine: 14,
  endColumn: 10,
  severity: 'warning',
  message: 'Avoid raw eval call',
  source: 'ast-grep',
  code: 'no-raw-eval',
};

describe('parseSseFrames', () => {
  it('buffers partial chunks and emits complete JSON frames across CRLF/LF', () => {
    const first = parseSseFrames(
      'data: {"type":"status","stage":"context","message":"Gathering context"}\r\n\r\ndata: {"type":"st',
    );
    assert.equal(first.events.length, 1);
    assert.equal(first.events[0]?.type, 'status');
    assert.equal(first.rest, 'data: {"type":"st');

    const second = parseSseFrames(
      `${first.rest}ep","step":{"id":"ctx","label":"Context","durationMs":12,"status":"ok"}}\n\ndata: {"type":"done"}\n\n`,
    );
    assert.equal(second.events.length, 2);
    assert.equal(second.events[0]?.type, 'step');
    assert.equal(second.events[1]?.type, 'done');
    assert.equal(second.rest, '');
  });

  it('ignores empty heartbeats and malformed JSON frames', () => {
    const res = parseSseFrames(': ping\n\ndata: {bad-json}\n\ndata: {"type":"done"}\n\n');
    assert.equal(res.events.length, 1);
    assert.equal(res.events[0]?.type, 'done');
  });
});

describe('buildInlineDiffPreviewFromEvent', () => {
  it('transitions cleanly through status -> step -> proposal -> conflict detection', () => {
    let preview = buildInitialInlineDiffPreview(SAMPLE_DIAG, 3);
    assert.equal(preview.conflict, false);
    assert.equal(preview.documentVersion, 3);

    preview = buildInlineDiffPreviewFromEvent(
      preview,
      { type: 'status', stage: 'generate', message: 'Generating fix...' },
      SAMPLE_DIAG,
      3,
    )!;
    assert.equal(preview.statusMessage, 'Generating fix...');

    preview = buildInlineDiffPreviewFromEvent(
      preview,
      {
        type: 'step',
        step: { id: 'gen', label: 'Generate', durationMs: 420, status: 'ok' },
      },
      SAMPLE_DIAG,
      3,
    )!;
    assert.equal(preview.steps.length, 1);

    preview = buildInlineDiffPreviewFromEvent(
      preview,
      {
        type: 'proposal',
        documentVersion: 3,
        refineRound: 0,
        edits: [
          {
            range: {
              line: 12,
              column: 5,
              endLine: 12,
              endColumn: 14,
            },
            newText: 'safeParse(input)',
          },
        ],
        previewBefore: 'eval(input)',
        previewAfter: 'safeParse(input)',
        dryRun: { astRemaining: 0, newTsErrors: 0 },
        steps: [{ id: 'dry', label: 'Dry-run', durationMs: 110, status: 'ok' }],
      },
      SAMPLE_DIAG,
      3,
    )!;
    assert.equal(preview.previewBefore, 'eval(input)');
    assert.equal(preview.previewAfter, 'safeParse(input)');
    assert.equal(preview.conflict, false);
    assert.equal(preview.statusMessage, undefined);

    // Version mismatch marks conflict=true
    const conflicted = buildInlineDiffPreviewFromEvent(
      preview,
      {
        type: 'proposal',
        documentVersion: 3,
        refineRound: 1,
        edits: [...preview.edits],
        previewBefore: 'eval(input)',
        previewAfter: 'safeParseStrict(input)',
        dryRun: { astRemaining: 0, newTsErrors: 0 },
        steps: [],
      },
      SAMPLE_DIAG,
      4,
    )!;
    assert.equal(conflicted.conflict, true);
    assert.equal(conflicted.refineRound, 1);
  });

  it('captures degraded fallback message and candidate edits', () => {
    const preview = buildInlineDiffPreviewFromEvent(
      null,
      {
        type: 'degraded',
        reason: 'DRY_RUN_FAILED',
        message: 'Dry-run check failed',
        remainingErrors: ['TS2322: Type mismatch'],
      },
      SAMPLE_DIAG,
      1,
    )!;
    assert.equal(preview.statusMessage, 'Dry-run check failed (TS2322: Type mismatch)');
  });
});

describe('mergeRulesWithPreferences', () => {
  it('merges SQLite preferences and defaults unmatched rules to enabled', () => {
    const merged = mergeRulesWithPreferences(
      [
        {
          id: 'no-raw-eval',
          canonicalId: 'no-raw-eval',
          language: 'typescript',
          severity: 'error',
          message: 'Avoid eval',
          fixStrategy: 'ai-assisted',
          referenceFiles: [],
          ignores: [],
          sourcePath: '.atelier/ast-rules/no-raw-eval.yml',
        },
        {
          id: 'prefer-const-ref',
          canonicalId: 'prefer-const-ref',
          language: 'typescript',
          severity: 'warning',
          message: 'Use const',
          fixStrategy: 'deterministic',
          referenceFiles: [],
          ignores: [],
          sourcePath: '.atelier/ast-rules/prefer-const-ref.yml',
        },
      ],
      [
        {
          projectId: 'p1',
          ruleId: 'no-raw-eval',
          enabled: false,
          localNote: 'Legacy parser only',
          updatedAt: '2026-12-27T10:00:00Z',
        },
      ],
    );

    assert.equal(merged.length, 2);
    assert.equal(merged[0]?.enabled, false);
    assert.equal(merged[0]?.localNote, 'Legacy parser only');
    assert.equal(merged[0]?.hasLocalPreference, true);
    assert.equal(merged[1]?.enabled, true);
    assert.equal(merged[1]?.localNote, '');
    assert.equal(merged[1]?.hasLocalPreference, false);
  });
});

describe('validateAstRuleBuilderInput', () => {
  it('rejects non-kebab-case rule IDs and empty required fields', () => {
    const badId = validateAstRuleBuilderInput({
      ...createEmptyRuleBuilderDraft(),
      id: 'No_Camel_Case',
      message: 'Bad',
      beforeCode: 'foo()',
    });
    assert.equal(badId.ok, false);
    if (!badId.ok) assert.equal(badId.error, 'invalidId');

    const valid = validateAstRuleBuilderInput({
      ...createEmptyRuleBuilderDraft(),
      id: 'no-console-debug',
      language: 'tsx',
      severity: 'warning',
      message: 'Remove debug logs',
      beforeCode: 'console.debug(x)',
      afterCode: 'logger.debug(x)',
      validExamplesText: 'logger.info(1)\n\nlogger.warn(2)',
      invalidExamplesText: 'console.debug("a")',
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.payload.id, 'no-console-debug');
      assert.deepEqual(valid.payload.validExamples, ['logger.info(1)', 'logger.warn(2)']);
      assert.deepEqual(valid.payload.invalidExamples, ['console.debug("a")']);
      assert.equal(valid.payload.removeMatch, undefined);
    }

    const deletion = validateAstRuleBuilderInput({
      ...createEmptyRuleBuilderDraft(),
      id: 'no-debugger-custom',
      language: 'tsx',
      severity: 'error',
      message: 'Remove debugger',
      beforeCode: 'debugger;',
      afterCode: 'retainedReplacement()',
      removeMatch: true,
      invalidExamplesText: 'debugger;',
    });
    assert.equal(deletion.ok, true);
    if (deletion.ok) {
      assert.equal(deletion.payload.removeMatch, true);
      assert.equal(deletion.payload.afterCode, undefined);
    }
  });
});

describe('formatEscalatedFixQuote', () => {
  it('formats diagnostic header, code location, and optional patch', () => {
    const text = formatEscalatedFixQuote('src/app.ts', SAMPLE_DIAG, {
      ...buildInitialInlineDiffPreview(SAMPLE_DIAG, 1),
      previewBefore: 'eval(raw)',
      previewAfter: 'JSON.parse(raw)',
    });
    assert.match(text, /\[ast-grep no-raw-eval\] Avoid raw eval call/u);
    assert.match(text, /`@src\/app\.ts:L12-L14`/u);
    assert.match(text, /JSON\.parse\(raw\)/u);
  });
});

it('lineColToOffset clamps out-of-range column to end of target line for LF and CRLF', () => {
  const lf = 'abc\ndef\n';
  assert.equal(lineColToOffset(lf, 1, 99), 3);
  assert.equal(lineColToOffset(lf, 2, 1), 4);
  assert.equal(lineColToOffset(lf, 2, 50), 7);

  const crlf = 'abc\r\ndef\r\n';
  assert.equal(lineColToOffset(crlf, 1, 99), 3);
  assert.equal(lineColToOffset(crlf, 2, 1), 5);
  assert.equal(lineColToOffset(crlf, 2, 50), 8);
});

it('previewAstRule injects X-Atelier-Token from /api/bootstrap, retries on 403 TOKEN_REQUIRED, and surfaces nested error messages', async () => {
  resetAstFixClientCsrfCache();
  const originalFetch = globalThis.fetch;
  let bootstrapCalls = 0;
  let previewCalls = 0;
  const seenTokens: Array<string | null> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/bootstrap') {
      bootstrapCalls += 1;
      return new Response(JSON.stringify({ csrfToken: `tok-${bootstrapCalls}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/ast-rules/preview-rule')) {
      previewCalls += 1;
      const headers = new Headers(init?.headers);
      seenTokens.push(headers.get('X-Atelier-Token'));
      if (previewCalls === 1) {
        return new Response(
          JSON.stringify({
            error: { code: 'TOKEN_REQUIRED', message: '本机应用令牌已更新，请刷新页面后重试。' },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          yaml: 'id: demo-rule',
          testPassed: true,
          testOutput: 'ok',
          blastRadiusCount: 0,
          blastRadiusWarning: false,
          sampleMatches: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  }) as typeof fetch;

  try {
    const result = await previewAstRule('proj-1', {
      id: 'demo-rule',
      language: 'typescript',
      severity: 'warning',
      message: 'msg',
      beforeCode: 'eval(x)',
      validExamples: [],
      invalidExamples: [],
    });
    assert.equal(result.testPassed, true);
    assert.deepEqual(seenTokens, ['tok-1', 'tok-2']);

    // Verify nested error.message is surfaced verbatim on 400
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: { code: 'AST_RULES_CONFIG_INVALID', message: '自定义规则语法错误' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;
    await assert.rejects(
      () =>
        previewAstRule('proj-1', {
          id: 'demo-rule',
          language: 'typescript',
          severity: 'warning',
          message: 'msg',
          beforeCode: 'eval(x)',
          validExamples: [],
          invalidExamples: [],
        }),
      /自定义规则语法错误/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    resetAstFixClientCsrfCache();
  }
});

it('tokenizeAstSnippet highlights keywords, strings, functions, YAML keys, and ast-grep metavariables', () => {
  const tsTokens = tokenizeAstSnippet('const x = console.debug($$$ARGS); // note', 'typescript');
  assert.ok(tsTokens.some((tok) => tok.kind === 'keyword' && tok.text === 'const'));
  assert.ok(tsTokens.some((tok) => tok.kind === 'func' && tok.text === 'debug'));
  assert.ok(tsTokens.some((tok) => tok.kind === 'metavar' && tok.text === '$$$ARGS'));
  assert.ok(tsTokens.some((tok) => tok.kind === 'comment' && tok.text.includes('note')));

  const yamlTokens = tokenizeAstSnippet('id: demo\nrule:\n  pattern: eval($ARG)', 'yaml');
  assert.ok(yamlTokens.some((tok) => tok.kind === 'key' && tok.text === 'pattern'));
  assert.ok(yamlTokens.some((tok) => tok.kind === 'metavar' && tok.text === '$ARG'));
});

it('classifyTestOutputLine classifies ast-grep test pass/fail/meta lines and YAML patterns highlight inline calls', () => {
  assert.equal(classifyTestOutputLine('[Noisy] Expect rule to report no issue'), 'fail');
  assert.equal(classifyTestOutputLine('FAIL no-console-debug ....N'), 'fail');
  assert.equal(classifyTestOutputLine('PASS no-console-debug'), 'pass');
  assert.equal(classifyTestOutputLine('See also: https://ast-grep.github.io/'), 'meta');

  const yamlTokens = tokenizeAstSnippet('  pattern: console.debug($$$A)', 'yaml');
  assert.ok(yamlTokens.some((tok) => tok.kind === 'key' && tok.text === 'pattern'));
  assert.ok(yamlTokens.some((tok) => tok.kind === 'func' && tok.text === 'debug'));
  assert.ok(yamlTokens.some((tok) => tok.kind === 'metavar' && tok.text === '$$$A'));
});

it('splitExamples handles CRLF, whitespace blank lines, --- separators, and clamps to 5', () => {
  const input = 'a()\r\n   \r\nb()\r\n---\r\nc()\n\nd()\n\ne()\n\nf()';
  assert.deepEqual(splitExamples(input), ['a()', 'b()', 'c()', 'd()', 'e()']);
});

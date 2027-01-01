/**
 * @file 验证共享 CodeViewer 语法词法高亮、JSON 自动格式化与结构树渲染行为。
 * @implementation 覆盖 JSON/HTTP Headers/YAML/HTML/TS 词法分类、minified JSON 自动格式化、语言推断以及 CodeViewer / JsonTreeView 服务端静态渲染回归。
 * @updated 2026-12-18T20:46:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TooltipProvider } from '@components/ui/tooltip';
import { resolveCodeLanguage, tokenizeLine, tryParseJson } from '../code-highlighter';
import { CodeViewer } from '../code-viewer';
import { JsonTreeView } from '../json-tree-view';

test('resolveCodeLanguage normalizes MIME types, aliases, and file extensions', () => {
  assert.equal(resolveCodeLanguage('application/json'), 'json');
  assert.equal(resolveCodeLanguage('application/problem+json'), 'json');
  assert.equal(resolveCodeLanguage('headers'), 'http-headers');
  assert.equal(resolveCodeLanguage(undefined, 'openapi.yaml'), 'yaml');
  assert.equal(resolveCodeLanguage(undefined, 'src/app.tsx'), 'ts');
  assert.equal(resolveCodeLanguage(undefined, undefined), 'text');
});

test('tryParseJson formats valid minified JSON and rejects invalid input', () => {
  const parsed = tryParseJson('{"ok":true,"count":3,"items":[null,"a"]}');
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.ok(parsed.formatted.includes('\n  "ok": true,'));
    assert.deepEqual(parsed.value, { ok: true, count: 3, items: [null, 'a'] });
  }
  assert.equal(tryParseJson('{broken json').ok, false);
  assert.equal(tryParseJson('plain text').ok, false);
});

test('tokenizeLine classifies JSON, HTTP headers, YAML, HTML, and TS tokens', () => {
  const jsonTokens = tokenizeLine('  "active": true, "score": 42, "note": null', 'json');
  assert.ok(jsonTokens.some((t) => t.kind === 'key' && t.text === '"active"'));
  assert.ok(jsonTokens.some((t) => t.kind === 'boolean' && t.text === 'true'));
  assert.ok(jsonTokens.some((t) => t.kind === 'number' && t.text === '42'));
  assert.ok(jsonTokens.some((t) => t.kind === 'null' && t.text === 'null'));

  const headerTokens = tokenizeLine('Content-Type: application/json', 'http-headers');
  assert.deepEqual(headerTokens, [
    { kind: 'key', text: 'Content-Type' },
    { kind: 'punctuation', text: ':' },
    { kind: 'string', text: ' application/json' },
  ]);

  const yamlTokens = tokenizeLine('  enabled: true', 'yaml');
  assert.ok(yamlTokens.some((t) => t.kind === 'key' && t.text === 'enabled'));
  assert.ok(yamlTokens.some((t) => t.kind === 'boolean' && t.text === 'true'));

  const htmlTokens = tokenizeLine('<div class="card">ok</div>', 'html');
  assert.ok(htmlTokens.some((t) => t.kind === 'tag' && t.text === '<div'));
  assert.ok(htmlTokens.some((t) => t.kind === 'attr' && t.text.trim() === 'class'));
  assert.ok(htmlTokens.some((t) => t.kind === 'string' && t.text === '"card"'));

  const tsTokens = tokenizeLine('export const count = 7; // total', 'ts');
  assert.ok(tsTokens.some((t) => t.kind === 'keyword' && t.text === 'export'));
  assert.ok(tsTokens.some((t) => t.kind === 'number' && t.text === '7'));
  assert.ok(tsTokens.some((t) => t.kind === 'comment' && t.text === '// total'));
});

test('CodeViewer renders highlighted formatted JSON with Tree/Pretty controls and JsonTreeView renders collapsible nodes', () => {
  const codeHtml = renderToStaticMarkup(
    React.createElement(
      TooltipProvider,
      null,
      React.createElement(CodeViewer, {
        code: '{"type":"object","count":2,"ok":true,"empty":null}',
        language: 'json',
      }),
    ),
  );
  assert.ok(codeHtml.includes('text-sky-700'));
  assert.ok(codeHtml.includes('text-emerald-700'));
  assert.ok(codeHtml.includes('text-amber-700'));
  assert.ok(codeHtml.includes('text-violet-700'));
  assert.ok(codeHtml.includes('text-rose-600'));
  // Auto-formatted across multiple lines
  assert.ok(codeHtml.includes('>6<'));

  const treeHtml = renderToStaticMarkup(
    React.createElement(JsonTreeView, {
      value: { pet: { id: 1, name: 'doggie', tags: ['cute'] } },
    }),
  );
  assert.ok(treeHtml.includes('data-code-viewer-tree="true"'));
  assert.ok(treeHtml.includes('aria-expanded="true"'));
  assert.ok(treeHtml.includes('&quot;doggie&quot;'));
});

test('tokenizeLine preserves TS private fields, highlights shell comments, and caps ultra-long lines', () => {
  const tsPrivate = tokenizeLine('this.#count = 1;', 'ts');
  assert.equal(
    tsPrivate.some((t) => t.kind === 'comment'),
    false,
  );
  assert.ok(tsPrivate.some((t) => t.kind === 'number' && t.text === '1'));

  const shComment = tokenizeLine('export FOO=1 # shell comment', 'bash');
  assert.ok(shComment.some((t) => t.kind === 'comment' && t.text === '# shell comment'));

  const longLine = '<!--'.repeat(1500);
  const capped = tokenizeLine(longLine, 'html');
  assert.deepEqual(capped, [{ kind: 'plain', text: longLine }]);
});

test('CodeViewer hides JSON tree controls for scalar JSON and JsonTreeView caps huge arrays', () => {
  const scalarHtml = renderToStaticMarkup(
    React.createElement(
      TooltipProvider,
      null,
      React.createElement(CodeViewer, {
        code: '42',
        language: 'json',
      }),
    ),
  );
  assert.equal(scalarHtml.includes('role="group"'), false);

  const bigArrayHtml = renderToStaticMarkup(
    React.createElement(JsonTreeView, {
      value: Array.from({ length: 205 }, (_, i) => i),
    }),
  );
  assert.ok(bigArrayHtml.includes('5'));
});

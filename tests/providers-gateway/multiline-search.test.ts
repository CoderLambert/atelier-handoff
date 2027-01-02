/**
 * @file 回归测试：验证工作区多行搜索与多行替换在 Ripgrep、Worker 回退搜索、替换引擎与前端多行输入控件四层的端到端行为。
 * @implementation 覆盖 buildRipgrepArgs(--multiline/--crlf)、parseRipgrepJsonLine 多行预览提取、search-utils.mjs 多行查找/替换（LF+CRLF）以及 WorkspaceSearchSurface textarea 静态契约。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { buildRipgrepArgs, parseRipgrepJsonLine } from '#server/infra/search/ripgrep-search.js';
import {
  buildSearchRegex,
  findAllContentMatches,
  isMultilineQuery,
  replaceInContent,
} from '../../examples/plugins/code-explorer-ide/src/worker/search-utils.js';

const SEARCH_SURFACE_PATH = resolve(
  process.cwd(),
  'examples/plugins/code-explorer-ide/src/client/WorkspaceSearchSurface.tsx',
);
const SEARCH_FORM_PATH = resolve(
  process.cwd(),
  'examples/plugins/code-explorer-ide/src/client/workspace-search/WorkspaceSearchForm.tsx',
);
const SEARCH_INPUT_CONTROLS_PATH = resolve(
  process.cwd(),
  'examples/plugins/code-explorer-ide/src/client/search/SearchInputControls.tsx',
);

test('buildRipgrepArgs enables --multiline and --crlf only for literal or regex multiline queries', () => {
  const singleArgs = buildRipgrepArgs({ query: 'export const stepSchema', regex: false });
  assert.equal(singleArgs.includes('--multiline'), false);

  const literalMultiArgs = buildRipgrepArgs({
    query: 'export const stepSchema = z.object({\r\n  id: z.string(),\r\n});',
    regex: false,
  });
  assert.ok(literalMultiArgs.includes('--multiline'));
  assert.ok(literalMultiArgs.includes('--crlf'));
  const sepIdx = literalMultiArgs.indexOf('--');
  assert.equal(
    literalMultiArgs[sepIdx + 1],
    'export const stepSchema = z.object({\n  id: z.string(),\n});',
  );

  const regexMultiArgs = buildRipgrepArgs({
    query: 'stepSchema.*\\n\\s+id:',
    regex: true,
  });
  assert.ok(regexMultiArgs.includes('--multiline'));
  assert.ok(regexMultiArgs.includes('--crlf'));
});

test('parseRipgrepJsonLine extracts clean first-line preview while preserving multiline matchText and column', () => {
  const multilineBlock =
    'export const stepSchema = z.object({\n  id: z.string().optional(),\n});\n';
  const matchText = 'export const stepSchema = z.object({\n  id: z.string().optional(),';
  const jsonLine = JSON.stringify({
    type: 'match',
    data: {
      path: { text: './frontend/src/api/schemas.ts' },
      lines: { text: multilineBlock },
      line_number: 69,
      submatches: [
        {
          match: { text: matchText },
          start: 0,
          end: Buffer.byteLength(matchText, 'utf8'),
        },
      ],
    },
  });

  const parsed = parseRipgrepJsonLine(jsonLine, '/tmp/project');
  assert.ok(parsed);
  assert.equal(parsed.matches.length, 1);
  assert.equal(parsed.matches[0]?.line, 69);
  assert.equal(parsed.matches[0]?.column, 1);
  assert.equal(parsed.matches[0]?.matchText, matchText);
  assert.equal(parsed.matches[0]?.preview, 'export const stepSchema = z.object({');
});

test('search-utils supports multiline search and replace across LF and CRLF files', () => {
  assert.equal(isMultilineQuery('single line', false), false);
  assert.equal(isMultilineQuery('line1\nline2', false), true);
  assert.equal(isMultilineQuery('line1\\nline2', true), true);
  assert.equal(isMultilineQuery('line1\\nline2', false), false);

  const lfContent = [
    'const before = 1;',
    'export const stepSchema = z.object({',
    '  id: z.string().optional(),',
    '  content: z.string(),',
    '});',
    'const after = 2;',
  ].join('\n');

  const query = 'export const stepSchema = z.object({\n  id: z.string().optional(),';
  const matcher = buildSearchRegex({ query, caseSensitive: true, regex: false });
  const lfHits = findAllContentMatches(lfContent, matcher, 10);
  assert.equal(lfHits.length, 1);
  assert.equal(lfHits[0]?.line, 2);
  assert.equal(lfHits[0]?.column, 1);
  assert.equal(lfHits[0]?.preview, 'export const stepSchema = z.object({');

  // CRLF file matched by LF query
  const crlfContent = lfContent.replace(/\n/gu, '\r\n');
  const crlfHits = findAllContentMatches(crlfContent, matcher, 10);
  assert.equal(crlfHits.length, 1);
  assert.equal(crlfHits[0]?.line, 2);
  assert.equal(crlfHits[0]?.column, 1);

  // Multiline full-file replacement
  const replaced = replaceInContent(crlfContent, {
    query,
    replacement: 'export const stepSchema = z.strictObject({\r\n  id: z.string(),',
    caseSensitive: true,
    regex: false,
  });
  assert.equal(replaced.changed, true);
  assert.equal(replaced.replacements, 1);
  assert.ok(
    replaced.content.includes('export const stepSchema = z.strictObject({\r\n  id: z.string(),'),
  );

  // Multiline singleMatch replacement
  const dupContent = 'foo()\n  bar()\n\nfoo()\n  bar()\n';
  const singleReplaced = replaceInContent(dupContent, {
    query: 'foo()\n  bar()',
    replacement: 'baz()\n  qux()',
    singleMatch: { line: 4, column: 1, expectedText: 'foo()\n  bar()' },
  });
  assert.equal(singleReplaced.changed, true);
  assert.equal(singleReplaced.replacements, 1);
  assert.equal(singleReplaced.content, 'foo()\n  bar()\n\nbaz()\n  qux()\n');
});

test('WorkspaceSearchSurface uses textarea for search and replace inputs so multiline paste is preserved', () => {
  const surfaceSrc =
    readFileSync(SEARCH_SURFACE_PATH, 'utf8') + '\n' + readFileSync(SEARCH_FORM_PATH, 'utf8');
  assert.match(surfaceSrc, /<ClearableCodeInput[\s\S]*?inputRef=\{searchInputRef\}/);
  assert.match(surfaceSrc, /<ClearableCodeInput[\s\S]*?inputRef=\{replaceInputRef\}/);
  const controlsSrc = readFileSync(SEARCH_INPUT_CONTROLS_PATH, 'utf8');
  assert.match(controlsSrc, /<(?:textarea|HostTextarea)[\s\S]*?ref=\{inputRef\}/);
});

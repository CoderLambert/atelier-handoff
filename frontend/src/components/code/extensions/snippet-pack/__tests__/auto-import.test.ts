/**
 * @file 覆盖 TS/TSX/JS/JSX、Vue SFC 与 Python 声明式自动导入合并引擎与选区反向提取的单测。
 * @implementation 验证空文件、@file 头注释与 'use client' 跳过、已导入跳过、单/多行原地合并、import type 隔离、引号/分号风格继承、Vue <script setup> 偏移、Python docstring 与选区反向提取。
 * @updated 2026-12-30T05:18:00-08:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractImportsForSelection,
  formatImportSpecPreview,
  planSnippetAutoImports,
  type AutoImportTextEdit,
} from '../auto-import.js';

function applyTextEdits(source: string, edits: readonly AutoImportTextEdit[]): string {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const lines = source.replace(/\r\n/gu, '\n').split('\n');
  const lineOffsets: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineOffsets.push(offset);
    offset += line.length + 1;
  }
  const normalized = lines.join('\n');
  const toOffset = (lineNum: number, col: number): number => {
    const base = lineOffsets[lineNum - 1] ?? normalized.length;
    return base + (col - 1);
  };
  const sorted = [...edits].sort((a, b) => {
    const ao = toOffset(a.range.startLineNumber, a.range.startColumn);
    const bo = toOffset(b.range.startLineNumber, b.range.startColumn);
    return bo - ao;
  });
  let out = normalized;
  for (const edit of sorted) {
    const start = toOffset(edit.range.startLineNumber, edit.range.startColumn);
    const end = toOffset(edit.range.endLineNumber, edit.range.endColumn);
    out = out.slice(0, start) + edit.text.replace(/\r\n/gu, '\n') + out.slice(end);
  }
  return eol === '\r\n' ? out.replace(/\n/gu, '\r\n') : out;
}

describe('planSnippetAutoImports — JS/TS', () => {
  it('inserts import at top of empty file', () => {
    const plan = planSnippetAutoImports('', 'typescriptreact', [
      { module: 'react', named: ['useState'] },
    ]);
    assert.equal(plan.missing.length, 1);
    assert.equal(plan.edits.length, 1);
    const result = applyTextEdits('', plan.edits);
    assert.equal(result, "import { useState } from 'react';\n");
  });

  it('skips shebang, /** @file ... */ header comment, and "use client" directive', () => {
    const src = [
      '#!/usr/bin/env tsx',
      '/**',
      ' * @file Demo component',
      ' */',
      "'use client';",
      '',
      'export function Demo() {',
      '  return <div />;',
      '}',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState'] },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        '#!/usr/bin/env tsx',
        '/**',
        ' * @file Demo component',
        ' */',
        "'use client';",
        '',
        "import { useState } from 'react';",
        '',
        'export function Demo() {',
        '  return <div />;',
        '}',
      ].join('\n'),
    );
  });

  it('skips symbols that are already imported (including aliases)', () => {
    const src = "import { useState, useRef as myRef } from 'react';\n";
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState'] },
      { module: 'other', named: ['foo as myRef'] },
    ]);
    assert.equal(plan.edits.length, 0);
    assert.equal(plan.missing.length, 0);
  });

  it('merges into existing single-line import in place and preserves double quotes & no-semi', () => {
    const src = 'import { useEffect } from "react"\n\nexport function App() {}\n';
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState'] },
    ]);
    assert.equal(plan.edits.length, 1);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      'import { useEffect, useState } from "react"\n\nexport function App() {}\n',
    );
  });

  it('merges into existing multi-line import preserving indentation and trailing comma', () => {
    const src = [
      'import {',
      '  useCallback,',
      '  useEffect,',
      "} from 'react';",
      '',
      'export function App() {}',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState', 'useMemo'] },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        'import {',
        '  useCallback,',
        '  useEffect,',
        '  useState,',
        '  useMemo,',
        "} from 'react';",
        '',
        'export function App() {}',
      ].join('\n'),
    );
  });

  it('never mixes value imports into existing import type statement', () => {
    const src = "import type { FC } from 'react';\n\nexport const App: FC = () => null;\n";
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState'] },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        "import type { FC } from 'react';",
        "import { useState } from 'react';",
        '',
        'export const App: FC = () => null;',
        '',
      ].join('\n'),
    );
  });

  it('merges type-only spec into existing import type statement', () => {
    const src = "import type { FC } from 'react';\n";
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['ReactNode'], isTypeOnly: true },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(result, "import type { FC, ReactNode } from 'react';\n");
  });

  it('supports default + named and sideEffect imports', () => {
    const src = "import { useEffect } from 'react';\n";
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'clsx', default: 'clsx' },
      { module: './styles.css', sideEffect: true },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        "import { useEffect } from 'react';",
        "import clsx from 'clsx';",
        "import './styles.css';",
        '',
      ].join('\n'),
    );
  });
});

describe('planSnippetAutoImports — Vue SFC', () => {
  it('merges inside <script setup> with accurate line offsets', () => {
    const src = [
      '<template>',
      '  <div>{{ count }}</div>',
      '</template>',
      '',
      '<script setup lang="ts">',
      "import { ref } from 'vue';",
      '',
      'const count = ref(0);',
      '</script>',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'vue', [{ module: 'vue', named: ['watch'] }]);
    assert.equal(plan.edits.length, 1);
    assert.equal(plan.edits[0]?.range.startLineNumber, 6);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        '<template>',
        '  <div>{{ count }}</div>',
        '</template>',
        '',
        '<script setup lang="ts">',
        "import { ref, watch } from 'vue';",
        '',
        'const count = ref(0);',
        '</script>',
      ].join('\n'),
    );
  });
});

describe('planSnippetAutoImports — Python', () => {
  it('skips shebang, encoding comment, module docstring, and from __future__ import', () => {
    const src = [
      '#!/usr/bin/env python3',
      '# -*- coding: utf-8 -*-',
      '"""Module docstring',
      'spanning two lines."""',
      'from __future__ import annotations',
      '',
      'async def run():',
      '    pass',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'python', [
      { module: 'collections.abc', named: ['AsyncIterator'] },
      { module: 'contextlib', named: ['asynccontextmanager'] },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        '#!/usr/bin/env python3',
        '# -*- coding: utf-8 -*-',
        '"""Module docstring',
        'spanning two lines."""',
        'from __future__ import annotations',
        '',
        'from collections.abc import AsyncIterator',
        'from contextlib import asynccontextmanager',
        '',
        'async def run():',
        '    pass',
      ].join('\n'),
    );
  });

  it('merges into existing from-import and deduplicates existing symbols', () => {
    const src = 'from contextlib import suppress\n\nprint(suppress)\n';
    const plan = planSnippetAutoImports(src, 'python', [
      { module: 'contextlib', named: ['suppress', 'asynccontextmanager'] },
      { module: 'asyncio', default: 'asyncio' },
    ]);
    const result = applyTextEdits(src, plan.edits);
    assert.equal(
      result,
      [
        'from contextlib import suppress, asynccontextmanager',
        'import asyncio',
        '',
        'print(suppress)',
        '',
      ].join('\n'),
    );
  });
});

describe('extractImportsForSelection', () => {
  it('extracts only top-level imports referenced in TS/TSX selection', () => {
    const src = [
      "import React, { useState, useEffect, useMemo } from 'react';",
      "import type { ButtonProps } from './button';",
      "import * as path from 'node:path';",
      "import './global.css';",
      '',
      'export function Demo(props: ButtonProps) {',
      '  const [count, setCount] = useState(0);',
      '  return <button onClick={() => setCount(count + 1)}>{props.label}</button>;',
      '}',
    ].join('\n');
    const selection = 'const [count, setCount] = useState(0);\nconst x: ButtonProps = props;';
    const extracted = extractImportsForSelection(src, selection, 'typescriptreact');
    assert.deepEqual(extracted, [
      { module: 'react', named: ['useState'] },
      { module: './button', named: ['ButtonProps'], isTypeOnly: true },
    ]);
  });

  it('extracts referenced imports from Vue <script setup> and Python files', () => {
    const vueSrc = [
      '<script setup lang="ts">',
      "import { ref, watch, computed } from 'vue';",
      'const a = ref(1);',
      '</script>',
    ].join('\n');
    assert.deepEqual(extractImportsForSelection(vueSrc, 'watch(() => a.value, () => {})', 'vue'), [
      { module: 'vue', named: ['watch'] },
    ]);

    const pySrc = [
      'from contextlib import asynccontextmanager, suppress',
      'import asyncio as aio',
      'import os',
    ].join('\n');
    assert.deepEqual(
      extractImportsForSelection(pySrc, '@asynccontextmanager\nawait aio.sleep(1)', 'python'),
      [
        { module: 'contextlib', named: ['asynccontextmanager'] },
        { module: 'asyncio', namespace: 'aio' },
      ],
    );
  });

  it('formats import previews for TS and Python', () => {
    assert.equal(
      formatImportSpecPreview({ module: 'react', named: ['useState'] }, 'typescriptreact'),
      "import { useState } from 'react';",
    );
    assert.equal(
      formatImportSpecPreview({ module: 'contextlib', named: ['asynccontextmanager'] }, 'python'),
      'from contextlib import asynccontextmanager',
    );
  });

  it('stops scanning JS imports at first non-import statement and ignores fake imports inside template literals', () => {
    const src = [
      "import { useEffect } from 'react';",
      '',
      'const docExample = `',
      "import { useState } from 'react';",
      '`;',
      'export function Demo() {}',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'typescriptreact', [
      { module: 'react', named: ['useState'] },
    ]);
    assert.equal(plan.edits.length, 1);
    const merged = applyTextEdits(src, plan.edits);
    assert.ok(merged.startsWith("import { useEffect, useState } from 'react';"));
    assert.ok(merged.includes('const docExample = `\nimport { useState }'));
  });

  it('skips multi-line parenthesized from __future__ import blocks in Python', () => {
    const src = [
      '"""Module doc."""',
      'from __future__ import (',
      '    annotations,',
      '    division,',
      ')',
      '',
      'x: int = 1',
    ].join('\n');
    const plan = planSnippetAutoImports(src, 'python', [{ module: 'typing', named: ['Optional'] }]);
    const result = applyTextEdits(src, plan.edits);
    const lines = result.split('\n');
    assert.equal(lines[4], ')');
    assert.equal(lines[6], 'from typing import Optional');
  });

  it('preserves CRLF EOL in Vue SFC even when <script setup> has a single line', () => {
    const src = [
      '<template><div /></template>',
      '<script setup lang="ts">',
      'const count = 0;',
      '</script>',
    ].join('\r\n');
    const plan = planSnippetAutoImports(src, 'vue', [{ module: 'vue', named: ['ref'] }]);
    assert.equal(plan.edits.length, 1);
    assert.ok(plan.edits[0]?.text.endsWith('\r\n'));
  });
});

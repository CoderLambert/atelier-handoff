/**
 * @file 校验前端生产构建首屏产物预算与重依赖隔离边界。
 * @implementation 解析 dist/client/index.html 入口脚本与 modulepreload 链接，借助 Babel AST 递归遍历静态 import/re-export 依赖图，断言首屏入口零引用 monaco/shiki/xterm/oniguruma 实现 chunk 且主入口 gzip 体积不超预算，支持 --self-test 回归自测。
 * @updated 2026-12-29T04:35:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { parse } from '@babel/parser';
import * as t from '@babel/types';

export const DEFAULT_MAX_ENTRY_GZIP_BYTES = 60 * 1024;
export const DEFAULT_MAX_INITIAL_GRAPH_GZIP_BYTES = 420 * 1024;

export const FORBIDDEN_ENTRY_CHUNK_PATTERNS: readonly RegExp[] = [
  /monaco/i,
  /shiki/i,
  /xterm/i,
  /oniguruma/i,
];

export interface EntryAssets {
  readonly entryScripts: string[];
  readonly modulePreloads: string[];
}

export interface BundleBudgetOptions {
  readonly distDir: string;
  readonly maxEntryGzipBytes?: number;
  readonly maxInitialGraphGzipBytes?: number;
  readonly forbiddenPatterns?: readonly RegExp[];
}

export interface BundleBudgetResult {
  readonly entryScripts: string[];
  readonly visitedChunks: string[];
  readonly entryGzipBytes: number;
  readonly maxEntryGzipBytes: number;
  readonly initialGraphGzipBytes: number;
  readonly maxInitialGraphGzipBytes: number;
  readonly errors: string[];
}

function normalizeAssetPath(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/[?#].*$/, '');
  if (!cleaned || /^(?:https?:)?\/\//i.test(cleaned) || cleaned.startsWith('data:')) {
    return undefined;
  }
  const withoutLeading = cleaned.replace(/^\.?\//, '');
  return withoutLeading || undefined;
}

export function extractEntryAssets(html: string): EntryAssets {
  const strippedHtml = html.replace(/<!--[\s\S]*?-->/g, '');
  const entryScripts: string[] = [];
  const modulePreloads: string[] = [];

  for (const match of strippedHtml.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const normalized = srcMatch?.[1] ? normalizeAssetPath(srcMatch[1]) : undefined;
    if (normalized) {
      entryScripts.push(normalized);
    }
  }

  for (const match of strippedHtml.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const relMatch = /\brel\s*=\s*["']([^"']+)["']/i.exec(attrs);
    if (!relMatch?.[1] || !/\bmodulepreload\b/i.test(relMatch[1])) continue;
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attrs);
    const normalized = hrefMatch?.[1] ? normalizeAssetPath(hrefMatch[1]) : undefined;
    if (normalized) {
      modulePreloads.push(normalized);
    }
  }

  return { entryScripts, modulePreloads };
}

export function extractStaticImportSpecifiers(jsSource: string, filename = 'chunk.js'): string[] {
  const tree = parse(jsSource, {
    sourceFilename: filename,
    sourceType: 'module',
  });
  const specifiers: string[] = [];
  for (const stmt of tree.program.body) {
    if (t.isImportDeclaration(stmt)) {
      specifiers.push(stmt.source.value);
    } else if (t.isExportNamedDeclaration(stmt) && stmt.source) {
      specifiers.push(stmt.source.value);
    } else if (t.isExportAllDeclaration(stmt)) {
      specifiers.push(stmt.source.value);
    }
  }
  return specifiers;
}

function resolveRelativeChunk(fromAsset: string, specifier: string): string | undefined {
  const cleaned = specifier.replace(/[?#].*$/, '');
  if (!cleaned.startsWith('.')) return undefined;
  const fromDir = posix.dirname(fromAsset);
  const joined = posix.normalize(posix.join(fromDir === '.' ? '' : fromDir, cleaned));
  if (joined.startsWith('..')) return undefined;
  return joined;
}

export function evaluateBundleBudget(options: BundleBudgetOptions): BundleBudgetResult {
  const maxEntryGzipBytes = options.maxEntryGzipBytes ?? DEFAULT_MAX_ENTRY_GZIP_BYTES;
  const maxInitialGraphGzipBytes =
    options.maxInitialGraphGzipBytes ?? DEFAULT_MAX_INITIAL_GRAPH_GZIP_BYTES;
  const forbiddenPatterns = options.forbiddenPatterns ?? FORBIDDEN_ENTRY_CHUNK_PATTERNS;
  const errors: string[] = [];
  const indexHtmlPath = join(options.distDir, 'index.html');

  if (!existsSync(indexHtmlPath)) {
    return {
      entryScripts: [],
      visitedChunks: [],
      entryGzipBytes: 0,
      maxEntryGzipBytes,
      initialGraphGzipBytes: 0,
      maxInitialGraphGzipBytes,
      errors: [
        `Missing ${indexHtmlPath}. Run "npm run build:frontend" before "npm run check:bundle".`,
      ],
    };
  }

  const html = readFileSync(indexHtmlPath, 'utf8');
  const { entryScripts, modulePreloads } = extractEntryAssets(html);

  if (entryScripts.length === 0) {
    errors.push('dist/client/index.html has no <script src="..."> entry script.');
  }

  const visited = new Set<string>();
  const queue: Array<{ asset: string; via: string }> = [
    ...entryScripts.map((asset) => ({ asset, via: 'index.html <script>' })),
    ...modulePreloads.map((asset) => ({ asset, via: 'index.html <link rel="modulepreload">' })),
  ];

  let entryGzipBytes = 0;
  let initialGraphGzipBytes = 0;
  const entrySet = new Set(entryScripts);

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current.asset)) continue;
    visited.add(current.asset);

    for (const pattern of forbiddenPatterns) {
      if (pattern.test(current.asset)) {
        errors.push(
          `Forbidden heavy chunk "${current.asset}" leaked into initial entry graph (via ${current.via}, matched ${pattern}).`,
        );
      }
    }

    const absPath = resolve(options.distDir, current.asset);
    if (!existsSync(absPath)) {
      errors.push(`Referenced entry asset "${current.asset}" not found at ${absPath}.`);
      continue;
    }

    const content = readFileSync(absPath);
    const gzipBytes = /\.[cm]?js$/i.test(current.asset)
      ? gzipSync(content, { level: 9 }).byteLength
      : 0;
    initialGraphGzipBytes += gzipBytes;
    if (entrySet.has(current.asset)) {
      entryGzipBytes += gzipBytes;
    }

    if (/\.[cm]?js$/i.test(current.asset)) {
      const specifiers = extractStaticImportSpecifiers(content.toString('utf8'), current.asset);
      for (const specifier of specifiers) {
        const nextAsset = resolveRelativeChunk(current.asset, specifier);
        if (nextAsset && !visited.has(nextAsset)) {
          queue.push({ asset: nextAsset, via: current.asset });
        }
      }
    }
  }

  if (entryGzipBytes > maxEntryGzipBytes) {
    const actualKb = (entryGzipBytes / 1024).toFixed(2);
    const limitKb = (maxEntryGzipBytes / 1024).toFixed(2);
    errors.push(
      `Entry JS gzip size ${actualKb} KiB (${entryGzipBytes} B) exceeds budget ${limitKb} KiB (${maxEntryGzipBytes} B).`,
    );
  }
  if (initialGraphGzipBytes > maxInitialGraphGzipBytes) {
    const actualKb = (initialGraphGzipBytes / 1024).toFixed(2);
    const limitKb = (maxInitialGraphGzipBytes / 1024).toFixed(2);
    errors.push(
      `Initial static JS graph gzip size ${actualKb} KiB (${initialGraphGzipBytes} B) exceeds budget ${limitKb} KiB (${maxInitialGraphGzipBytes} B).`,
    );
  }

  return {
    entryScripts,
    visitedChunks: Array.from(visited).sort(),
    entryGzipBytes,
    maxEntryGzipBytes,
    initialGraphGzipBytes,
    maxInitialGraphGzipBytes,
    errors,
  };
}

export function runBundleBudgetSelfTest(): void {
  const scratch = mkdtempSync(join(tmpdir(), 'atelier-bundle-budget-test-'));
  try {
    const writeFixture = (name: string, files: Record<string, string | Buffer>) => {
      const dir = join(scratch, name);
      for (const [relPath, content] of Object.entries(files)) {
        const abs = join(dir, relPath);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, content);
      }
      return dir;
    };

    // 1. Clean bundle with lazy dynamic import of monaco must pass
    const cleanDir = writeFixture('clean', {
      'index.html':
        '<!doctype html><html><head><script type="module" src="/assets/index-ok.js"></script><link rel="modulepreload" href="/assets/vendor-react.js"></head></html>',
      'assets/index-ok.js':
        'import { r } from "./vendor-react.js"; export const boot = () => import("./monaco-editor-lazy.js").then(() => r);',
      'assets/vendor-react.js': 'export const r = 1;',
      'assets/monaco-editor-lazy.js': 'export const monaco = true;',
    });
    const cleanResult = evaluateBundleBudget({ distDir: cleanDir });
    assert.deepEqual(cleanResult.errors, []);
    assert.deepEqual(cleanResult.visitedChunks, ['assets/index-ok.js', 'assets/vendor-react.js']);

    // 2. Modulepreload leak must fail
    const preloadLeakDir = writeFixture('preload-leak', {
      'index.html':
        '<!doctype html><html><head><script type="module" src="/assets/index-ok.js"></script><link rel="modulepreload" href="/assets/monaco-core.js"></head></html>',
      'assets/index-ok.js': 'export const ok = 1;',
      'assets/monaco-core.js': 'export const m = 1;',
    });
    const preloadLeakResult = evaluateBundleBudget({ distDir: preloadLeakDir });
    assert.ok(
      preloadLeakResult.errors.some((err) => err.includes('monaco-core.js')),
      'expected modulepreload leak to fail',
    );

    // 3. Transitive static import leak must fail
    const transitiveLeakDir = writeFixture('transitive-leak', {
      'index.html':
        '<!doctype html><html><head><script type="module" src="/assets/index-ok.js"></script></head></html>',
      'assets/index-ok.js': 'import "./shared-chunk.js";',
      'assets/shared-chunk.js': 'export * from "./shiki-highlighter.js";',
      'assets/shiki-highlighter.js': 'export const h = 1;',
    });
    const transitiveLeakResult = evaluateBundleBudget({ distDir: transitiveLeakDir });
    assert.ok(
      transitiveLeakResult.errors.some((err) => err.includes('shiki-highlighter.js')),
      'expected transitive static import leak to fail',
    );

    // 4. Oversized entry gzip must fail
    const oversizedDir = writeFixture('oversized', {
      'index.html':
        '<!doctype html><html><head><script type="module" src="/assets/index-big.js"></script></head></html>',
      'assets/index-big.js': `export const payload = ${JSON.stringify('a'.repeat(5000))};`,
    });
    const oversizedResult = evaluateBundleBudget({
      distDir: oversizedDir,
      maxEntryGzipBytes: 20,
    });
    assert.ok(
      oversizedResult.errors.some((err) => err.includes('exceeds budget')),
      'expected gzip budget overflow to fail',
    );

    // 5. Oversized static shared chunk in initial graph must fail
    const oversizedGraphDir = writeFixture('oversized-graph', {
      'index.html':
        '<!doctype html><html><head><script type="module" src="/assets/index-small.js"></script></head></html>',
      'assets/index-small.js': 'import "./vendor-huge.js"; export const ok = 1;',
      'assets/vendor-huge.js': `export const blob = ${JSON.stringify('b'.repeat(6000))};`,
    });
    const oversizedGraphResult = evaluateBundleBudget({
      distDir: oversizedGraphDir,
      maxInitialGraphGzipBytes: 80,
    });
    assert.ok(
      oversizedGraphResult.errors.some((err) => err.includes('Initial static JS graph gzip size')),
      'expected initial graph gzip budget overflow to fail',
    );

    console.log('Bundle budget self-test passed.');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    runBundleBudgetSelfTest();
  } else {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
    const result = evaluateBundleBudget({ distDir: join(repoRoot, 'dist', 'client') });
    if (result.errors.length > 0) {
      for (const err of result.errors) {
        console.error(`[bundle-budget] ${err}`);
      }
      process.exitCode = 1;
    } else {
      const kb = (result.entryGzipBytes / 1024).toFixed(2);
      const limitKb = (result.maxEntryGzipBytes / 1024).toFixed(2);
      const graphKb = (result.initialGraphGzipBytes / 1024).toFixed(2);
      const graphLimitKb = (result.maxInitialGraphGzipBytes / 1024).toFixed(2);
      console.log(
        `Bundle budget check passed: entry gzip ${kb} KiB / ${limitKb} KiB, initial graph ${graphKb} KiB / ${graphLimitKb} KiB (${result.visitedChunks.length} initial chunks, 0 forbidden heavy chunks).`,
      );
    }
  }
}

/**
 * @file 校验 README 与 docs/features/ 中所有相对链接、内部锚点与截图体积上限。
 * @implementation 扫描 README.md、README.en.md 与 docs/features/*.md（忽略代码块内文本），校验相对路径目标存在性、GitHub 风格 Markdown 锚点有效性以及 docs/assets/showcase/ 截图体积（默认 <= 300 KB），内置 --self-test 供门禁与快速验收复用。
 * @updated 2026-12-30T21:40:00-06:00
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_MAX_IMAGE_KB = 300;

export interface DocsCheckResult {
  readonly filesChecked: number;
  readonly relativeLinksChecked: number;
  readonly localImagesChecked: number;
  readonly errors: readonly string[];
}

export function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/ /g, '-');
}

export function extractMarkdownAnchors(content: string): ReadonlySet<string> {
  const anchors = new Set<string>();
  const counts = new Map<string, number>();
  let inCode = false;
  for (const line of content.split(/\r?\n/)) {
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      continue;
    }
    const match = /^#{1,6}\s+(.+)$/.exec(line);
    if (!match) {
      continue;
    }
    const base = githubSlug(match[1] ?? '');
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  return anchors;
}

export function collectDefaultDocFiles(repoRoot: string): string[] {
  const files: string[] = [];
  for (const top of ['README.md', 'README.en.md']) {
    const abs = join(repoRoot, top);
    if (existsSync(abs)) {
      files.push(abs);
    }
  }
  const featuresDir = join(repoRoot, 'docs', 'features');
  if (existsSync(featuresDir)) {
    const featureFiles = readdirSync(featuresDir)
      .filter((name) => name.endsWith('.md'))
      .sort()
      .map((name) => join(featuresDir, name));
    files.push(...featureFiles);
  }
  return files;
}

export function checkMarkdownFiles(
  repoRoot: string,
  filePaths: readonly string[],
  maxImageKb = DEFAULT_MAX_IMAGE_KB,
): DocsCheckResult {
  const errors: string[] = [];
  const anchorCache = new Map<string, ReadonlySet<string>>();
  let relativeLinksChecked = 0;
  let localImagesChecked = 0;

  const getAnchors = (absPath: string): ReadonlySet<string> => {
    const cached = anchorCache.get(absPath);
    if (cached) {
      return cached;
    }
    const parsed = extractMarkdownAnchors(readFileSync(absPath, 'utf8'));
    anchorCache.set(absPath, parsed);
    return parsed;
  };

  for (const absPath of filePaths) {
    const relLabel = relative(repoRoot, absPath);
    const baseDir = dirname(absPath);
    const raw = readFileSync(absPath, 'utf8');
    const stripped = raw.replace(/```[\s\S]*?```/g, '');
    const linkPattern = /(!?)\[([^\]]*)\]\(([^)]+)\)/g;

    for (const match of stripped.matchAll(linkPattern)) {
      const isImage = match[1] === '!';
      const rawTarget = (match[3] ?? '').trim().split(/\s+/)[0] ?? '';
      if (
        !rawTarget ||
        rawTarget.startsWith('http://') ||
        rawTarget.startsWith('https://') ||
        rawTarget.startsWith('mailto:')
      ) {
        continue;
      }

      if (isImage) {
        localImagesChecked += 1;
      } else {
        relativeLinksChecked += 1;
      }

      const hashIndex = rawTarget.indexOf('#');
      const pathPart = decodeURIComponent(
        hashIndex >= 0 ? rawTarget.slice(0, hashIndex) : rawTarget,
      );
      const anchorPart = hashIndex >= 0 ? decodeURIComponent(rawTarget.slice(hashIndex + 1)) : '';
      const resolved = pathPart === '' ? absPath : resolve(baseDir, pathPart);

      if (!existsSync(resolved)) {
        errors.push(`${relLabel}: missing target "${rawTarget}"`);
        continue;
      }

      if (isImage) {
        const sizeKb = statSync(resolved).size / 1024;
        if (sizeKb > maxImageKb) {
          errors.push(
            `${relLabel}: image "${rawTarget}" is ${sizeKb.toFixed(1)} KB (limit ${maxImageKb} KB)`,
          );
        }
      }

      if (anchorPart && resolved.endsWith('.md')) {
        const anchors = getAnchors(resolved);
        if (!anchors.has(anchorPart.toLowerCase())) {
          errors.push(
            `${relLabel}: broken anchor "#${anchorPart}" in ${relative(repoRoot, resolved)}`,
          );
        }
      }
    }
  }

  return {
    filesChecked: filePaths.length,
    relativeLinksChecked,
    localImagesChecked,
    errors,
  };
}

function runSelfTest(): void {
  assert.equal(githubSlug('1. 对话引擎、四档权限与交付物'), '1-对话引擎四档权限与交付物');
  assert.equal(githubSlug('Quick Start & Setup'), 'quick-start--setup');

  const tmp = mkdtempSync(join(tmpdir(), 'atelier-check-docs-'));
  try {
    writeFileSync(join(tmp, 'guide.md'), '# Guide\n\n## Details\n', 'utf8');
    writeFileSync(join(tmp, 'ok.jpg'), Buffer.alloc(1024));
    writeFileSync(join(tmp, 'huge.jpg'), Buffer.alloc(310 * 1024));
    writeFileSync(
      join(tmp, 'README.md'),
      [
        '[ok](guide.md#details)',
        '[bad-link](missing.md)',
        '[bad-anchor](guide.md#nope)',
        '![ok](ok.jpg)',
        '![huge](huge.jpg)',
      ].join('\n'),
      'utf8',
    );

    const res = checkMarkdownFiles(tmp, [join(tmp, 'README.md')], 300);
    assert.equal(res.errors.length, 3, `Expected 3 errors, got: ${res.errors.join('; ')}`);
    assert.ok(res.errors.some((e) => e.includes('missing target "missing.md"')));
    assert.ok(res.errors.some((e) => e.includes('broken anchor "#nope"')));
    assert.ok(res.errors.some((e) => e.includes('image "huge.jpg"')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    runSelfTest();
    console.log('Docs link & image check self-test passed.');
    return;
  }

  const files = collectDefaultDocFiles(REPO_ROOT);
  const result = checkMarkdownFiles(REPO_ROOT, files, DEFAULT_MAX_IMAGE_KB);
  if (result.errors.length > 0) {
    console.error(`Docs check failed (${result.errors.length} issue(s)):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `Docs links verified: ${result.filesChecked} files, ${result.relativeLinksChecked} relative links, ${result.localImagesChecked} local images (<= ${DEFAULT_MAX_IMAGE_KB} KB).`,
  );
}

const isEntrypoint =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main();
}

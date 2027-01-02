/**
 * @file 文档截图 CLI 参数解析、文档链接校验脚本与 pre-push 纯文档快路径的单元测试。
 * @implementation 验证 screenshot-cli.mts 全部参数与错误分支、check-docs-links.mts 的正反向解析与安全边界（行内代码、非法 URI、目录图片、断链/坏锚点/超限图片）以及 .githooks/pre-push 纯文档快路径匹配契约。
 * @updated 2027-01-02T00:14:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkMarkdownFiles,
  collectDefaultDocFiles,
  githubSlug,
} from '../../scripts/docs/check-docs-links.mjs';
import { parseScreenshotCliArgs, SHOWCASE_SHOTS } from '../../scripts/docs/screenshot-cli.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('screenshot-cli', () => {
  it('defaults to all showcase shots when no --only flag is provided', () => {
    const parsed = parseScreenshotCliArgs([]);
    assert.equal(parsed.listOnly, false);
    assert.equal(parsed.skipCompress, false);
    assert.equal(parsed.selectedIds.size, SHOWCASE_SHOTS.length);
  });

  it('supports --list, --help, and --skip-compress flags', () => {
    assert.equal(parseScreenshotCliArgs(['--list', '--skip-compress']).listOnly, true);
    assert.equal(parseScreenshotCliArgs(['--list', '--skip-compress']).skipCompress, true);
    assert.equal(parseScreenshotCliArgs(['--help']).listOnly, true);
    assert.equal(parseScreenshotCliArgs(['-h']).listOnly, true);
  });

  it('supports comma-separated, repeated, and .jpg/.png-suffixed --only arguments', () => {
    const parsed = parseScreenshotCliArgs([
      '--only=hero-workbench.jpg,plugins-api-studio.png',
      '--only',
      'quick-actions-palette',
    ]);
    assert.deepEqual([...parsed.selectedIds].sort(), [
      'hero-workbench',
      'plugins-api-studio',
      'quick-actions-palette',
    ]);
  });

  it('rejects unknown shot IDs, missing --only values, and unknown flags', () => {
    assert.throws(() => parseScreenshotCliArgs(['--only', 'nonexistent-shot']), /Unknown shot ID/);
    assert.throws(() => parseScreenshotCliArgs(['--only']), /Missing value for --only/);
    assert.throws(
      () => parseScreenshotCliArgs(['--only', '--skip-compress']),
      /Missing value for --only/,
    );
    assert.throws(() => parseScreenshotCliArgs(['--bogus']), /Unknown CLI argument/);
  });
});

describe('check-docs-links', () => {
  it('generates GitHub-compatible Chinese and English heading slugs', () => {
    assert.equal(githubSlug('核心模块导览'), '核心模块导览');
    assert.equal(
      githubSlug('1. Agent Chat, Four-Tier Permissions'),
      '1-agent-chat-four-tier-permissions',
    );
  });

  it('passes against real repository README and docs/features markdown files', () => {
    const files = collectDefaultDocFiles(REPO_ROOT);
    assert.ok(files.length >= 9, `Expected >= 9 doc files, found ${files.length}`);
    const result = checkMarkdownFiles(REPO_ROOT, files, 300);
    assert.deepEqual(result.errors, []);
    assert.ok(result.relativeLinksChecked > 0);
    assert.ok(result.localImagesChecked > 0);
  });

  it('handles inline code spans, malformed URI encodings, directory image targets, and duplicate headings', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'atelier-docs-unit-'));
    try {
      mkdirSync(join(tmp, 'folder'));
      writeFileSync(join(tmp, 'doc.md'), '# Section\n\n## Intro\n\n## Intro\n', 'utf8');
      writeFileSync(join(tmp, 'ok.jpg'), Buffer.alloc(512));
      writeFileSync(join(tmp, 'big.jpg'), Buffer.alloc(305 * 1024));
      writeFileSync(
        join(tmp, 'README.md'),
        [
          'Ignore inline `[fake](no-file.md)` and ~~~\n[fenced](no-file.md)\n~~~',
          '[dup-ok](doc.md#intro-1)',
          '[bad-uri](100%ZZ.md)',
          '[missing](nope.md)',
          '[bad-anchor](doc.md#missing-anchor)',
          '![ok](ok.jpg)',
          '![big](big.jpg)',
          '![dir](folder)',
        ].join('\n'),
        'utf8',
      );

      const res = checkMarkdownFiles(tmp, [join(tmp, 'README.md')], 300);
      assert.equal(res.errors.length, 5, `Unexpected errors: ${res.errors.join('; ')}`);
      assert.ok(res.errors.some((e) => e.includes('invalid URI encoding')));
      assert.ok(res.errors.some((e) => e.includes('missing target "nope.md"')));
      assert.ok(res.errors.some((e) => e.includes('broken anchor "#missing-anchor"')));
      assert.ok(res.errors.some((e) => e.includes('image "big.jpg"')));
      assert.ok(res.errors.some((e) => e.includes('image target "folder" is not a file')));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('pre-push docs-only fast path contract', () => {
  const hookSrc = readFileSync(join(REPO_ROOT, '.githooks', 'pre-push'), 'utf8');
  const regexMatch = /grep -Eqv '([^']+)'/.exec(hookSrc);

  it('matches only README*.md, docs/features/*.md, and docs/assets/showcase/* images', () => {
    assert.ok(regexMatch?.[1], 'Expected grep -Eqv docs-only regex in .githooks/pre-push');
    const pattern = regexMatch[1];

    const isDocsOnly = (files: readonly string[]): boolean => {
      try {
        execFileSync('grep', ['-Eqv', pattern], {
          input: `${files.join('\n')}\n`,
          stdio: ['pipe', 'ignore', 'ignore'],
        });
        return false; // exit 0 => found non-doc file
      } catch (err) {
        const status = (err as { status?: number }).status;
        return status === 1; // exit 1 => all lines matched docs-only pattern
      }
    };

    assert.equal(
      isDocsOnly([
        'README.md',
        'README.en.md',
        'docs/features/README.md',
        'docs/assets/showcase/hero.jpg',
      ]),
      true,
    );
    assert.equal(isDocsOnly(['docs/decisions/2026-12-06-foo.md']), false);
    assert.equal(isDocsOnly(['docs/development-guide.html']), false);
    assert.equal(isDocsOnly(['README.md', 'scripts/docs/check-docs-links.mts']), false);
    assert.equal(isDocsOnly(['docs/features/nested/sub.md']), false);
  });
});

describe('pre-push branch-tiered gate and GitHub CI main PR gate contract', () => {
  const hookSrc = readFileSync(join(REPO_ROOT, '.githooks', 'pre-push'), 'utf8');
  const ciSrc = readFileSync(
    join(REPO_ROOT, '.github', 'workflows', 'dependency-checks.yml'),
    'utf8',
  );

  it('runs lightweight changed-file checks on sub-branches and reserves full check for main pushes', () => {
    assert.match(hookSrc, /refs\/heads\/main/);
    assert.match(hookSrc, /oxfmt.*--check/);
    assert.match(hookSrc, /oxlint/);
    assert.match(hookSrc, /check:headers/);
  });

  it('triggers Linux x64 full checks on self-hosted runner for same-repo PRs to main with warm caches', () => {
    assert.match(ciSrc, /pull_request:\s*\n\s*branches:\s*\[main\]/);
    assert.match(ciSrc, /runs-on:\s*\[self-hosted,\s*atelier-local\]/);
    assert.match(ciSrc, /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
    assert.match(ciSrc, /command -v bwrap/);
    assert.match(ciSrc, /\.atelier-lock-sha256/);
    assert.match(ciSrc, /node_modules\/electron\/dist\/electron/);
    assert.match(
      ciSrc,
      /cross-platform-checks:[\s\S]*?if:\s*\$\{\{\s*github\.event_name == 'workflow_dispatch'\s*\}\}/,
    );
    assert.doesNotMatch(ciSrc, /npm run check:lint:type-aware/);
  });
});

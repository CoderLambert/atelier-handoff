/**
 * @file 文档截图 CLI 参数解析与文档链接校验脚本的单元测试。
 * @implementation 验证 screenshot-cli.mts 的 --list、--only（单选/多选/后缀归一化/非法 ID 拒绝）与 --skip-compress 行为，以及 check-docs-links.mts 对仓库真实 README 与 docs/features/*.md 的链接、锚点与截图体积校验。
 * @updated 2026-12-30T21:42:00-06:00
 */
import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkMarkdownFiles,
  collectDefaultDocFiles,
  githubSlug,
} from '../scripts/docs/check-docs-links.mjs';
import { parseScreenshotCliArgs, SHOWCASE_SHOTS } from '../scripts/docs/screenshot-cli.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('screenshot-cli', () => {
  it('defaults to all showcase shots when no --only flag is provided', () => {
    const parsed = parseScreenshotCliArgs([]);
    assert.equal(parsed.listOnly, false);
    assert.equal(parsed.skipCompress, false);
    assert.equal(parsed.selectedIds.size, SHOWCASE_SHOTS.length);
  });

  it('supports --list and --skip-compress flags', () => {
    const parsed = parseScreenshotCliArgs(['--list', '--skip-compress']);
    assert.equal(parsed.listOnly, true);
    assert.equal(parsed.skipCompress, true);
  });

  it('supports comma-separated, repeated, and .jpg-suffixed --only arguments', () => {
    const parsed = parseScreenshotCliArgs([
      '--only=hero-workbench.jpg,plugins-api-studio',
      '--only',
      'quick-actions-palette',
    ]);
    assert.deepEqual([...parsed.selectedIds].sort(), [
      'hero-workbench',
      'plugins-api-studio',
      'quick-actions-palette',
    ]);
  });

  it('rejects unknown shot IDs and missing --only values', () => {
    assert.throws(() => parseScreenshotCliArgs(['--only', 'nonexistent-shot']), /Unknown shot ID/);
    assert.throws(() => parseScreenshotCliArgs(['--only']), /Missing value for --only/);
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
});

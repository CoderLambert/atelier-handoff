/**
 * @file 验证代码工作台 Markdown 分屏实时预览纯逻辑（大文件手动刷新阈值与快捷键三态切换）。
 * @implementation 覆盖 512 KiB（含 UTF-8 多字节中文）大文件降级阈值判定与源码/分屏/预览快捷键状态迁移，避免卡顿与状态反转异常。
 * @updated 2026-12-30T08:16:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MARKDOWN_SPLIT,
} from '../media-preview-utils';
import {
  MARKDOWN_SPLIT_DEBOUNCE_MS,
  MARKDOWN_SPLIT_LARGE_FILE_BYTES,
  resolveMarkdownToggleTarget,
  shouldUseManualMarkdownPreview,
} from './markdown-split-utils';

test('shouldUseManualMarkdownPreview flags oversized markdown content above 512 KiB UTF-8 bytes', () => {
  assert.equal(MARKDOWN_SPLIT_LARGE_FILE_BYTES, 512 * 1024);
  assert.equal(MARKDOWN_SPLIT_DEBOUNCE_MS, 180);
  assert.equal(shouldUseManualMarkdownPreview('# Small doc'), false);
  assert.equal(shouldUseManualMarkdownPreview('a'.repeat(MARKDOWN_SPLIT_LARGE_FILE_BYTES)), false);
  assert.equal(
    shouldUseManualMarkdownPreview('a'.repeat(MARKDOWN_SPLIT_LARGE_FILE_BYTES + 1)),
    true,
  );
  // Multi-byte CJK: 200,000 chars = 600,000 UTF-8 bytes (> 512 KiB) despite length < 524,288.
  assert.equal(shouldUseManualMarkdownPreview('中'.repeat(200_000)), true);
});

test('resolveMarkdownToggleTarget cycles cleanly between code, split, and preview', () => {
  assert.equal(
    resolveMarkdownToggleTarget(BUILTIN_VIEWER_CODE, 'split'),
    BUILTIN_VIEWER_MARKDOWN_SPLIT,
  );
  assert.equal(
    resolveMarkdownToggleTarget(BUILTIN_VIEWER_MARKDOWN_SPLIT, 'split'),
    BUILTIN_VIEWER_CODE,
  );
  assert.equal(
    resolveMarkdownToggleTarget(BUILTIN_VIEWER_MARKDOWN, 'split'),
    BUILTIN_VIEWER_MARKDOWN_SPLIT,
  );
  assert.equal(
    resolveMarkdownToggleTarget(BUILTIN_VIEWER_CODE, 'preview'),
    BUILTIN_VIEWER_MARKDOWN,
  );
  assert.equal(
    resolveMarkdownToggleTarget(BUILTIN_VIEWER_MARKDOWN, 'preview'),
    BUILTIN_VIEWER_CODE,
  );
});

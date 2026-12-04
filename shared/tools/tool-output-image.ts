/**
 * @file 识别已记录的 Read 图片回执。
 * @implementation 仅查看结构化回执开头，在完整 base64 被截断时仍可选择图片展示。
 * @updated 2026-11-29T04:17:00+08:00
 */
import type { ToolCall } from '../types.js';

export function isReadImageOutput(tool: Pick<ToolCall, 'name' | 'status' | 'output'>): boolean {
  return (
    tool.name === 'Read' &&
    tool.status === 'succeeded' &&
    /^\s*\{\s*"type"\s*:\s*"image"\s*,\s*"file"\s*:\s*\{/u.test(tool.output.slice(0, 512))
  );
}

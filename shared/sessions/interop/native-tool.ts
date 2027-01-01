/**
 * @file 识别原生工具的展示元数据。
 * @implementation 同时核验工具名称和宿主写入的标志。仅用于展示，不作为授权依据。
 * @updated 2027-01-01T20:35:00+08:00
 */
import { z } from 'zod';

const names = new Set([
  'commandExecution',
  'collabAgentToolCall',
  'subAgentActivity',
  'fileChange',
  'mcpToolCall',
  'webSearch',
  'dynamicToolCall',
  'imageView',
]);
const preview = z.strictObject({ native: z.literal('codex'), summary: z.string().max(4000) });
export function parseNativeTool(name: string, inputSummary: string) {
  if (!names.has(name) || inputSummary.length > 4000) return;
  try {
    return preview.safeParse(JSON.parse(inputSummary)).data;
  } catch {
    return;
  }
}

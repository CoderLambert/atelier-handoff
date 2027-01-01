/**
 * @file 定义长会话读取的行数、单项和完整响应预算。
 * @implementation UTF-8 预算使用实际 JSON 编码，包含转义、游标和未来透传字段。
 * @updated 2027-01-01T03:07:24+08:00
 */
export const transcriptLimits = {
  page: { entries: 96, bytes: 256 * 1024 },
  changes: { entries: 64, bytes: 128 * 1024 },
  entryBytes: 16 * 1024,
  changeBytes: 20 * 1024,
  toolDetail: { sections: 8, bytes: 16 * 1024 },
  contentBytes: 64 * 1024,
  cursorCharacters: 2048,
} as const;

const encoder = new TextEncoder();

export function transcriptJsonBytes(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).byteLength;
}

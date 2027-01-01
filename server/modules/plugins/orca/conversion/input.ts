/**
 * @file Validates bounded local Orca conversion inputs.
 * @implementation Reads declared relative UTF-8 entries and checks package metadata before any projection.
 * @updated 2027-01-01T03:05:03+08:00
 */
import { z } from 'zod';
import { assertSafePluginRelativePath } from '#server/modules/plugins/external/package-validator.js';
export const spec = z.object({
  manifestVersion: z.literal(2),
  id: z.string().trim().min(1).max(128),
  name: z.string().trim().min(1).max(80),
  description: z.string().optional(),
  version: z.string().max(80),
  execution: z.enum(['sandboxed-ui', 'declarative', 'data']),
  main: z.never().optional(),
  native: z.never().optional(),
  nativeDirectory: z.never().optional(),
  env: z.never().optional(),
  capabilities: z.array(z.never()).length(0).optional(),
  contributes: z.record(z.string(), z.unknown()),
});
export function readText(files: ReadonlyMap<string, Buffer>, path: string, limit: number) {
  const key = path.replace(/^\.\//u, '');
  assertSafePluginRelativePath(key);
  const bytes = files.get(key);
  if (!bytes || bytes.length > limit) throw new Error('source_unavailable');
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
export function readJson(files: ReadonlyMap<string, Buffer>, path: string, limit: number): unknown {
  return JSON.parse(readText(files, path, limit));
}

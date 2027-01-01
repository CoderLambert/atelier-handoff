/**
 * @file Orca 市场目录及锁定源码分析的共享响应契约。
 * @implementation Defines pinned market releases, reviewed editor projections and installation feedback.
 * @updated 2027-01-01T16:51:18+08:00
 */
import { z } from 'zod';
import { orcaEditorKindSchema } from './orca-conversion.js';
import { orcaAnalysisSchema } from './orca-analysis.js';
const source = z.enum(['official', 'community']);
const pinnedUrl = z
  .string()
  .regex(/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/tree\/[a-f0-9]{40}(?:\/[^?#\\]+)?$/u);
const commit = z.string().regex(/^[a-f0-9]{40}$/u);
export const orcaMarketEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  execution: z.string(),
  url: pinnedUrl,
  source,
  categories: z.array(z.string()),
  contributes: z.array(z.string()),
  commit,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/u),
});
export const orcaMarketSchema = z.object({
  entries: z.array(orcaMarketEntrySchema),
  sources: z.array(
    z.object({
      source,
      updatedAt: z.string().nullable(),
      stale: z.boolean(),
      error: z.string().nullable(),
    }),
  ),
});
const conversion = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('editor'), editor: orcaEditorKindSchema }),
  z.object({ kind: z.literal('theme') }),
  z.object({ kind: z.literal('panel') }),
  z.object({ kind: z.literal('mcp'), text: z.string() }),
  z.object({ kind: z.literal('unsupported'), reason: z.string() }),
]);
export const orcaReportSchema = z.object({
  analysis: orcaAnalysisSchema,
  url: pinnedUrl,
  commit,
  conversion,
  warnings: z.array(z.string()),
});
export type OrcaMarketEntry = z.infer<typeof orcaMarketEntrySchema>;
export type OrcaMarket = z.infer<typeof orcaMarketSchema>;
export type OrcaReport = z.infer<typeof orcaReportSchema>;

/**
 * @file Orca 静态兼容性分析结果。
 * @implementation 统一入口证据、去重覆盖率、保守适配建议和可翻译的诊断码。
 * @updated 2027-01-01T16:51:18+08:00
 */
import { z } from 'zod';
export const orcaAnalysisSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  execution: z.string(),
  capabilities: z.array(z.string()),
  contributes: z.array(z.string()),
  requirements: z.array(
    z.object({
      method: z.string(),
      status: z.enum(['covered', 'conditional', 'missing', 'review']),
      file: z.string(),
      line: z.number().int().positive(),
    }),
  ),
  warnings: z.array(z.string()),
  coverage: z.number().min(0).max(100).nullable(),
  cost: z.enum(['low', 'medium', 'high']),
  strategy: z.enum(['convert', 'extend', 'custom']),
});
export type OrcaAnalysis = z.infer<typeof orcaAnalysisSchema>;

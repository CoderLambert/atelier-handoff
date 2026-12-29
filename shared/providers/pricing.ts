/**
 * @file 定义模型单价阶梯与计费来源的共享 Schema 与类型。
 * @implementation 供 ProviderEndpoint 自定义单价覆盖、models.dev 目录能力与运行费用计算共享，避免模块循环依赖。
 * @updated 2026-12-29T00:50:00-08:00
 */
import { z } from 'zod';

export const modelPricingTierSchema = z.object({
  inputPerMillionUsd: z.number().nonnegative(),
  outputPerMillionUsd: z.number().nonnegative(),
  cacheReadPerMillionUsd: z.number().nonnegative().optional(),
  cacheWritePerMillionUsd: z.number().nonnegative().optional(),
});

export const modelPricingSchema = modelPricingTierSchema.extend({
  contextOver200k: modelPricingTierSchema.optional(),
});

export type ModelPricingTier = z.infer<typeof modelPricingTierSchema>;
export type ModelPricing = z.infer<typeof modelPricingSchema>;

export const pricingBases = ['unknown', 'models-dev', 'config'] as const;
export type PricingBasis = (typeof pricingBases)[number];

export interface ResolvedModelPricing {
  pricing: ModelPricing;
  basis: Exclude<PricingBasis, 'unknown'>;
}

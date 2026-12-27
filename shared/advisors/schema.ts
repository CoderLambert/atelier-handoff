/**
 * @file 定义专家顾问的共享类型契约、领域元信息与校验 Schema。
 * @implementation 零 I/O 纯模块，供前后端共享前后台目录响应、异常诊断、只读组合审查与单轮专家元数据结构。
 * @updated 2026-12-27T00:30:00-06:00
 */
import { z } from 'zod';

export const advisorSourceSchema = z.enum(['builtin', 'user', 'project']);
export type AdvisorSource = z.infer<typeof advisorSourceSchema>;

export const advisorModeSchema = z.enum(['advisory', 'execution']);
export type AdvisorMode = z.infer<typeof advisorModeSchema>;

export const advisorIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Advisor id must be lowercase alphanumeric kebab-case');

export const advisorFrontmatterBaseObjectSchema = z.object({
  id: advisorIdSchema,
  name: z.string().trim().min(1).max(80),
  domain: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  mode: advisorModeSchema,
  summary: z.string().trim().min(1).max(240),
  triggers: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  members: z.array(advisorIdSchema).min(2).max(4).optional(),
  uiTemplate: z.string().trim().min(1).max(80).optional(),
});

export const advisorFrontmatterSchema = advisorFrontmatterBaseObjectSchema.superRefine(
  (data, ctx) => {
    if (!data.members) return;
    if (data.mode !== 'advisory') {
      ctx.addIssue({
        code: 'custom',
        path: ['mode'],
        message: 'Composite review advisors must use mode: advisory',
      });
    }
    if (new Set(data.members).size !== data.members.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['members'],
        message: 'Composite review advisor members must be unique',
      });
    }
    if (data.members.includes(data.id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['members'],
        message: 'Composite review advisor cannot include itself as a member',
      });
    }
  },
);

export type AdvisorFrontmatter = z.infer<typeof advisorFrontmatterSchema>;

export const advisorSectionsSchema = z.object({
  mission: z.string(),
  criticalRules: z.array(z.string()),
  checklist: z.array(z.string()),
  extraBody: z.string().optional(),
});

export type AdvisorSections = z.infer<typeof advisorSectionsSchema>;

/**
 * API / catalog transport schema for loaded advisor definitions.
 * Intentionally looser than {@link advisorFrontmatterSchema} (authoring validation):
 * it reuses shared `id`, `mode`, and `members` element primitives from
 * {@link advisorFrontmatterBaseObjectSchema} while relaxing string length/regex bounds
 * and omitting composite `superRefine` rules so wire/catalog payloads remain resilient.
 */
export const advisorDefinitionSchema = z.object({
  id: advisorFrontmatterBaseObjectSchema.shape.id,
  name: z.string(),
  domain: z.string(),
  mode: advisorFrontmatterBaseObjectSchema.shape.mode,
  summary: z.string(),
  triggers: z.array(z.string()),
  members: z.array(advisorIdSchema).optional(),
  uiTemplate: z.string().optional(),
  source: advisorSourceSchema,
  sourcePath: z.string().optional(),
  hash: z.string(),
  estimatedTokens: z.number(),
  sections: advisorSectionsSchema,
});

export type AdvisorDefinition = z.infer<typeof advisorDefinitionSchema>;

export const advisorLoadIssueSchema = z.object({
  source: advisorSourceSchema,
  filePath: z.string(),
  message: z.string(),
});

export type AdvisorLoadIssue = z.infer<typeof advisorLoadIssueSchema>;

export const advisorDomainMetaSchema = z.object({
  id: z.string(),
  label: z.string(),
  labelEn: z.string(),
});

export type AdvisorDomainMeta = z.infer<typeof advisorDomainMetaSchema>;

export const builtinAdvisorDomains: readonly AdvisorDomainMeta[] = [
  { id: 'engineering', label: '工程与架构', labelEn: 'Engineering' },
  { id: 'security', label: '安全审计', labelEn: 'Security' },
  { id: 'design', label: '交互与视觉', labelEn: 'Design' },
  { id: 'product', label: '产品方案', labelEn: 'Product' },
  { id: 'analytics', label: '数据分析', labelEn: 'Analytics' },
  { id: 'testing', label: '测试质量', labelEn: 'Testing' },
];

export type AdvisorCatalogItem = AdvisorDefinition;

export const advisorCatalogResponseSchema = z.object({
  items: z.array(advisorDefinitionSchema),
  domains: z.array(advisorDomainMetaSchema),
  issues: z.array(advisorLoadIssueSchema),
});

export type AdvisorCatalogResponse = z.infer<typeof advisorCatalogResponseSchema>;

export const runAdvisorMemberSnapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export type RunAdvisorMemberSnapshot = z.infer<typeof runAdvisorMemberSnapshotSchema>;

export const runAdvisorSnapshotSchema = z.object({
  id: z.string(),
  name: z.string(),
  mode: advisorModeSchema,
  hash: z.string(),
  members: z.array(runAdvisorMemberSnapshotSchema).optional(),
});

export type RunAdvisorSnapshot = z.infer<typeof runAdvisorSnapshotSchema>;

export function isCompositeAdvisor(advisor: Pick<AdvisorFrontmatter, 'members'>): boolean {
  return Boolean(advisor.members && advisor.members.length >= 2);
}

export const ADVISOR_TOKEN_WARN_THRESHOLD = 1200;

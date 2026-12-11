/**
 * @file 定义专家顾问的共享类型契约、领域元信息与校验 Schema。
 * @implementation 零 I/O 纯模块，供前后端共享前后台目录响应、异常诊断与单轮专家元数据结构。
 * @updated 2026-12-11T04:42:00-08:00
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

export const advisorFrontmatterSchema = z.object({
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
  uiTemplate: z.string().trim().min(1).max(80).optional(),
});

export type AdvisorFrontmatter = z.infer<typeof advisorFrontmatterSchema>;

export interface AdvisorSections {
  mission: string;
  criticalRules: string[];
  checklist: string[];
  extraBody?: string;
}

export interface AdvisorDefinition extends AdvisorFrontmatter {
  source: AdvisorSource;
  sourcePath?: string;
  hash: string;
  estimatedTokens: number;
  sections: AdvisorSections;
}

export interface AdvisorLoadIssue {
  source: AdvisorSource;
  filePath: string;
  message: string;
}

export interface AdvisorDomainMeta {
  id: string;
  label: string;
  labelEn: string;
}

export const builtinAdvisorDomains: readonly AdvisorDomainMeta[] = [
  { id: 'engineering', label: '工程与架构', labelEn: 'Engineering' },
  { id: 'security', label: '安全审计', labelEn: 'Security' },
  { id: 'design', label: '交互与视觉', labelEn: 'Design' },
  { id: 'product', label: '产品方案', labelEn: 'Product' },
  { id: 'analytics', label: '数据分析', labelEn: 'Analytics' },
  { id: 'testing', label: '测试质量', labelEn: 'Testing' },
];

export type AdvisorCatalogItem = AdvisorDefinition;

export interface AdvisorCatalogResponse {
  items: AdvisorCatalogItem[];
  domains: AdvisorDomainMeta[];
  issues: AdvisorLoadIssue[];
}

export interface RunAdvisorSnapshot {
  id: string;
  name: string;
  mode: AdvisorMode;
  hash: string;
}

export const ADVISOR_TOKEN_WARN_THRESHOLD = 1200;

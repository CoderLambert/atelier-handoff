/**
 * @file 定义服务端技能基础设施共享契约类型。
 * @implementation 隔离 LocalSkill、PublicEntry、PublicEntryWithPackage 与 RunSkill 纯类型，打破 skills 子模块间的循环依赖。
 * @updated 2026-12-27T19:00:00-08:00
 */
import type { PublicEntry as SharedPublicEntry } from '#shared/extensions/public-extensions.js';
import type { SkillInheritanceItem } from '#shared/extensions/skill-inheritance.js';
import type { SkillPackage, UsedExtension } from '#shared/types.js';

export type LocalSkill = Pick<
  SkillInheritanceItem,
  'id' | 'name' | 'description' | 'version' | 'manual' | 'auto'
> & {
  source: 'host' | 'workspace' | 'builtin';
  directory: string;
  slug: string;
  document: string;
  text: string;
  whenToUse?: string;
  argumentHint?: string;
  paths?: string | string[];
  singleFile?: boolean;
};

export type PublicEntryWithPackage = SharedPublicEntry & { package?: SkillPackage };
export type SkillPublicEntry = PublicEntryWithPackage;

export type RunSkill = UsedExtension & {
  kind: 'skill';
  description: string;
  text: string;
  package?: SkillPackage;
  manual?: boolean;
  nativePackage?: boolean;
  global?: true;
  local?: LocalSkill;
};

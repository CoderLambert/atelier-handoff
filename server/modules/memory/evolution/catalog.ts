/**
 * @file 对照可用 Skill 和受管生成记录。
 * @implementation 复核版本、完整正文和权限来源；固定或任何手工改版均撤销自动写入资格，不读取未授权本机正文。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { createHash } from 'node:crypto';
import {
  isGlobalSkill,
  inspectMarkdown,
  type ProjectExtensions,
} from '#server/infra/skills/extensions.js';
import type { SkillInheritance } from '#server/infra/skills/inheritance.js';
import type { SkillScope } from '#server/modules/skills/index.js';
import type { SkillLedger, WorkflowSkill } from '#shared/memory/skill-evolution.js';
import type { Extension } from '#shared/types.js';
import { sensitiveText } from '../sensitive.js';

export const generatedSource = 'Atelier Memory';
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function skillSignature(item: Extension) {
  if (
    item.kind !== 'skill' ||
    !isGlobalSkill(item) ||
    item.source !== generatedSource ||
    item.autoInvoke ||
    item.modelInvocable ||
    !item.userInvocable ||
    !item.supported ||
    item.package ||
    item.origin ||
    item.copiedFrom
  )
    return;
  return digest([
    item.id,
    item.name,
    item.version,
    item.description,
    item.enabled,
    item.body,
    item.source,
  ]);
}
export function managedSkill(record: SkillLedger['records'][number], item: Extension | undefined) {
  if (
    !item ||
    item.kind !== 'skill' ||
    item.version !== record.version ||
    item.name !== record.name ||
    item.id !== record.id ||
    item.enabled === record.archived ||
    skillSignature(item) !== record.fingerprint
  )
    return;
  return item;
}
export type CatalogDeps = {
  extensions: Pick<ProjectExtensions, 'listGlobalSkills' | 'saveGlobalSkill'>;
  skills: Pick<SkillScope, 'context'>;
  inheritance: Pick<SkillInheritance, 'snapshot'>;
};
export function workflowCatalog(deps: CatalogDeps, project: string, ledger: SkillLedger) {
  const context = deps.skills.context(project, undefined, true);
  const { view } = deps.inheritance.snapshot(context, true);
  const global = new Map(deps.extensions.listGlobalSkills().map((item) => [item.id, item]));
  const catalog: WorkflowSkill[] = [];
  for (const item of view.items) {
    if (item.effective === 'off' && item.source === 'host') continue;
    const library = global.get(item.id);
    const record = ledger.records.find((e) => e.id === item.id);
    const current = record && managedSkill(record, library);
    const editable = Boolean(
      current && !record?.archived && !record?.pinned && item.effective === 'manual',
    );
    const installed = context.installed?.find((e) => e.id === item.id);
    const source =
      item.source !== 'atelier'
        ? item.source
        : current
          ? 'generated'
          : installed?.origin || (installed?.kind === 'skill' && installed.package)
            ? 'external'
            : 'manual';
    if (sensitiveText(item.name)) continue;
    catalog.push({
      id: item.id,
      source,
      name: item.name,
      version: item.version,
      description: sensitiveText(item.description) ? '' : item.description.slice(0, 500),
      editable,
      available: item.effective !== 'off',
      ...(current && editable ? { body: inspectMarkdown(current.body).text } : {}),
    });
  }
  return { catalog, global };
}

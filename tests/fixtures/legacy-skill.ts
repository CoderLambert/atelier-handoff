/**
 * @file 为测试构造旧数据库中的项目 Skill 记录。
 * @implementation 解析 Markdown 元数据并直接写入带项目归属和固定初始版本的旧记录。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { inspectMarkdown } from '../../server/infra/skills/extensions.js';
import type { Store } from '../../server/store.js';

/** Seed the persisted row an existing database already contains, not a new project install. */
export function seedLegacySkill(
  store: Pick<Store, 'put'>,
  projectId: string,
  input: {
    name: string;
    body: string;
    description?: string;
    enabled?: boolean;
    autoInvoke?: boolean;
  },
) {
  const metadata = inspectMarkdown(input.body);
  const row = {
    ...input,
    id: randomUUID(),
    projectId,
    kind: 'skill' as const,
    source: 'legacy test fixture',
    version: 1,
    description: input.description || metadata.description,
    enabled: metadata.supported && (input.enabled ?? true),
    supported: metadata.supported,
    userInvocable: metadata.userInvocable,
    modelInvocable: metadata.modelInvocable,
  };
  store.put('extensions', row);
  return row;
}

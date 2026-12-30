/**
 * @file 验证应用 Skill 目录修改刷新各项目会话的 Skill 查询。
 * @implementation 模拟修改时仍未完成的首次查询，防止旧快照覆盖界面。
 * @updated 2026-11-30T02:19:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { skillInheritanceKeys } from '@/use-query/skill-inheritance/keys';
import { extensionKeys, globalSkillScope } from '@/use-query/extensions/keys';
import { extensionMutationOptions } from '@/use-query/extensions/use-extension-mutation';

test('global writes invalidate session Skill catalogs in every project, but not project extension lists', async (context) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  context.after(() => client.clear());
  const active = skillInheritanceKeys.view({
    type: 'draft',
    projectId: 'alpha',
    mode: 'controlled',
  });
  const other = skillInheritanceKeys.view({ type: 'draft', projectId: 'beta', mode: 'controlled' });
  const project = extensionKeys.list('beta');
  let releaseStale: ((items: string[]) => void) | undefined;
  const stale = new Promise<string[]>((resolve) => {
    releaseStale = resolve;
  });
  client.setQueryData(other, ['removed-skill']);
  client.setQueryData(project, ['project-command']);
  let requests = 0;
  let firstSignal: AbortSignal | undefined;
  const observer = new QueryObserver(client, {
    queryKey: active,
    queryFn: ({ signal }) => {
      if (++requests !== 1) return Promise.resolve([]);
      firstSignal = signal;
      return stale;
    },
  });
  context.after(observer.subscribe(() => {}));
  assert.equal(requests, 1);

  const settling = extensionMutationOptions(client, globalSkillScope).onSettled();
  assert.equal(firstSignal?.aborted, true);
  await settling;
  assert.equal(requests, 2);
  assert.ok(releaseStale);
  releaseStale(['removed-skill']);
  await stale;
  assert.deepEqual(client.getQueryData(active), []);
  assert.equal(client.getQueryState(other)?.isInvalidated, true);
  assert.equal(client.getQueryState(project)?.isInvalidated, false);
});

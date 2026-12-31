/**
 * @file 管理当前本机用户的偏好和项目启用状态。
 * @implementation 在同步写事务中校验双版本，仅递增变化项版本，相同集合和开关允许幂等重放。
 * @updated 2027-01-01T01:21:00+08:00
 */
import type { Store } from '#server/store.js';
import { AppError } from '#shared/errors.js';
import {
  savePersonalMemorySchema,
  type PersonalMemory,
  type SavePersonalMemory,
} from '#shared/memory/personal.js';

interface PersonalStore {
  repos: Pick<Store['repos'], 'personalMemory'>;
  transaction: Store['transaction'];
}

function conflict(): never {
  throw new AppError('PERSONAL_MEMORY_CONFLICT', '个人偏好或项目开关已更新，请刷新后重试。', 409);
}

export function createPersonalMemoryService(store: PersonalStore) {
  const repository = store.repos.personalMemory;
  function read(projectId: string): PersonalMemory {
    const memory = repository.read(projectId);
    if (!memory) throw new AppError('NOT_FOUND', '项目不存在或已删除。', 404);
    return memory;
  }
  function save(projectId: string, input: SavePersonalMemory): PersonalMemory {
    const next = savePersonalMemorySchema.parse(input);
    return store.transaction(() => {
      const current = read(projectId);
      const choicesChanged =
        current.choices.length !== next.choices.length ||
        !current.choices.every((choice) => next.choices.includes(choice));
      const projectChanged = current.enabled !== next.enabled;
      if (!choicesChanged && !projectChanged) return current;
      if (current.revision !== next.revision || current.projectRevision !== next.projectRevision)
        conflict();
      if (choicesChanged && !repository.changeChoices(current.revision, next.choices)) conflict();
      if (
        projectChanged &&
        !repository.changeProject(projectId, current.projectRevision, next.enabled)
      )
        conflict();
      return read(projectId);
    });
  }
  return { read, save };
}

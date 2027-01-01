/**
 * @file 为经过宿主认证的手动 HTTP 请求管理项目子代理新建确认。
 * @implementation 服务实例持有有界一次性摘要；锁内重算草稿和目录冲突，发布后仅重读同源同版本，不重试写入。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { fingerprint } from '#server/infra/attachments/path-policy.js';
import type { AgentCard, Mode } from '#shared/agents.js';
import { AppError } from '#shared/errors.js';
import {
  subagentApplyRequestSchema,
  subagentApplyResponseSchema,
} from '#shared/subagents/creation.js';
import { draftRequestSchema } from '#shared/subagents/draft.js';
import { previewNewSubagent, previewSubagentDraft, supportsProjectCreation } from '../draft.js';
import { listSubagents } from '../registry.js';
import { createSubagentManager } from './manage.js';
import { inspectDestination, publishDefinition } from './publication.js';

const ttl = 5 * 60_000;
const capacity = 128;
const expired = () =>
  new AppError('SUBAGENT_CONFIRMATION_INVALID', '新建确认已失效，请重新预览。', 409);

type Ticket = {
  expires: number;
  projectId: string;
  projectRoot: string;
  baseline: readonly string[];
  inputHash: string;
  digest: string;
  target: string;
  version: string;
};
type Context = { projectId: string; mode: Mode; signal?: AbortSignal };

// Hash the validated wire input before Zod trims fields. A fields draft and a
// verbatim Markdown draft can render the same bytes but are different requests.
function inputHash(raw: unknown) {
  return fingerprint(
    JSON.stringify(raw, (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
        : value,
    ),
  );
}

export function createSubagentCreationService(host: {
  resolveProjectRoot(projectId: string): string | null;
  listProfiles(projectId: string): readonly AgentCard[];
  now?: () => number;
}) {
  const tickets = new Map<string, Ticket>();
  const reviewing = new Map<string, string>();
  const busy = new Set<string>();
  const manager = createSubagentManager(host, busy);
  const now = host.now ?? (() => performance.now());
  function context({ projectId, mode }: Context) {
    const projectRoot = host.resolveProjectRoot(projectId);
    if (!projectRoot) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    return { projectId, mode, projectRoot, profiles: host.listProfiles(projectId) };
  }

  async function preview(raw: unknown, request: Context) {
    const input = draftRequestSchema.parse(raw);
    const current = context(request);
    if (request.mode !== 'edit' || input.scope !== 'project')
      return previewNewSubagent(input, current);
    const target = `.claude/agents/${input.file}`;
    // Supersede the old review even when the revised draft is copy-only or conflicts.
    for (const [id, previous] of tickets) {
      if (
        previous.expires <= now() ||
        (previous.projectId === current.projectId && previous.target === target)
      )
        tickets.delete(id);
    }
    const key = JSON.stringify([request.projectId, target]);
    if (reviewing.size >= capacity)
      throw new AppError('SUBAGENT_BUSY', '预览请求过多，请稍后重试。', 429);
    const confirmationId = randomUUID();
    reviewing.set(key, confirmationId);
    try {
      const baseline = await inspectDestination(current.projectRoot).catch(() => undefined);
      const result = await previewNewSubagent(input, current);
      if (reviewing.get(key) !== confirmationId || !supportsProjectCreation(result.markdown))
        return result;
      if (
        !baseline ||
        request.signal?.aborted ||
        host.resolveProjectRoot(request.projectId) !== current.projectRoot
      )
        return result;
      if (tickets.size >= capacity) {
        const oldest = tickets.keys().next();
        if (!oldest.done) tickets.delete(oldest.value);
      }
      tickets.set(confirmationId, {
        expires: now() + ttl,
        projectId: current.projectId,
        projectRoot: current.projectRoot,
        baseline,
        inputHash: inputHash(raw),
        digest: result.digest,
        target: result.target,
        version: fingerprint(result.markdown),
      });
      return { ...result, confirmationId };
    } finally {
      if (reviewing.get(key) === confirmationId) reviewing.delete(key);
    }
  }

  async function apply(raw: unknown, request: Context) {
    if (request.mode !== 'edit')
      throw new AppError('FORBIDDEN', '仅可在编辑模式手动确认新建。', 403);
    const { input, digest, confirmationId } = subagentApplyRequestSchema.parse(raw);
    const ticket = tickets.get(confirmationId);
    tickets.delete(confirmationId);
    if (
      !ticket ||
      input.scope !== 'project' ||
      request.projectId !== ticket.projectId ||
      digest !== ticket.digest ||
      inputHash(z.object({ input: z.unknown() }).parse(raw).input) !== ticket.inputHash
    )
      throw expired();
    const { projectId, projectRoot, target, version, baseline, expires } = ticket;
    function guard() {
      if (
        request.signal?.aborted ||
        now() >= expires ||
        host.resolveProjectRoot(projectId) !== projectRoot
      )
        throw expired();
    }
    guard();
    const result = previewSubagentDraft(input, request);
    if (
      result.digest !== digest ||
      result.target !== target ||
      fingerprint(result.markdown) !== version ||
      !supportsProjectCreation(result.markdown)
    )
      throw expired();
    if (busy.has(projectRoot))
      throw new AppError('SUBAGENT_CONFLICT', '项目正在保存其他定义，请重新预览。', 409);
    busy.add(projectRoot);
    try {
      const revalidate = async () => {
        guard();
        await previewNewSubagent(input, context(request));
        guard();
      };
      await revalidate();
      const verified = await publishDefinition({
        root: projectRoot,
        baseline,
        file: input.file,
        markdown: result.markdown,
        guard,
        revalidate,
        record: (directories, info) =>
          manager.remember(projectId, target, directories, info, result.markdown, null),
      });
      let reloaded = false;
      try {
        if (verified && host.resolveProjectRoot(projectId) === projectRoot) {
          const catalog = await listSubagents(context(request));
          reloaded =
            catalog.complete &&
            host.resolveProjectRoot(projectId) === projectRoot &&
            catalog.items.some(
              (item) =>
                item.source === 'project_file' &&
                item.location === target &&
                item.version === version &&
                item.name === result.name,
            );
        }
      } catch {
        // The file is committed. Only the catalog may be retried by the caller.
      }
      return subagentApplyResponseSchema.parse({ saved: true, target, reloaded });
    } finally {
      busy.delete(projectRoot);
    }
  }
  return { preview, apply, manage: manager.manage };
}

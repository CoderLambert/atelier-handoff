/**
 * @file 管理当前项目已登记的原生角色定义。
 * @implementation 编辑版本绑定目录、文件和字节；HTTP 与宿主审批共用原子描述更新。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { unlinkSync, type BigIntStats } from 'node:fs';
import { join } from 'node:path';
import { fingerprint, sensitiveProjectPath } from '#server/infra/attachments/path-policy.js';
import type { AgentCard, Mode } from '#shared/agents.js';
import { AppError } from '#shared/errors.js';
import {
  readSubagentDescription,
  replaceSubagentDescription,
} from '#shared/subagents/description.js';
import {
  subagentManageRequestSchema,
  subagentMarkdownLimit,
  type SubagentManageRequest,
} from '#shared/subagents/manage.js';
import { assertSafeRoleText } from '../draft.js';
import { withDirectory, type Directory } from '../file-loader.js';
import { parseNativeAgent } from '../native.js';
import { listSubagents } from '../registry.js';
import {
  checkPersonalOverlap,
  components,
  conflict,
  verifyPinned,
  withProject,
} from './destination.js';
import { editVersion, replaceRoleFile, withRoleFile } from './manage-file.js';

type Host = {
  resolveProjectRoot(projectId: string): string | null;
  listProfiles(projectId: string): readonly AgentCard[];
};
type Context = { projectId: string; mode: Mode; signal?: AbortSignal };
type Revision = { version: string; previous: string | null };
type Result = { markdown: string; version?: string; withdrawal?: 'restore' | 'remove' | 'none' };
type Operation = SubagentManageRequest extends infer Request
  ? Request extends SubagentManageRequest
    ? Omit<Request, 'confirmed'>
    : never
  : never;
const capacity = 128;

function verifyDescriptionUpdate(original: string, markdown: string) {
  const denied = () => new AppError('INVALID_INPUT', '仅支持更新原生角色描述。', 400);
  try {
    const description = readSubagentDescription(markdown);
    assertSafeRoleText(description);
    assertSafeRoleText(markdown);
    if (
      replaceSubagentDescription(original, description) !== markdown ||
      !parseNativeAgent(markdown)
    )
      throw denied();
  } catch {
    throw denied();
  }
}

export function createSubagentManager(host: Host, busy: Set<string>) {
  const revisions = new Map<string, Revision>();

  function remember(
    projectId: string,
    location: string,
    directories: readonly Directory[],
    file: BigIntStats,
    markdown: string,
    previous: string | null,
  ) {
    const binding = JSON.stringify([projectId, location]);
    const version = editVersion(binding, directories, file, markdown);
    revisions.delete(binding);
    const first = revisions.keys().next();
    if (revisions.size >= capacity && !first.done) revisions.delete(first.value);
    revisions.set(binding, { version, previous });
  }

  async function perform(input: Operation, request: Context): Promise<Result> {
    const { projectId, mode } = request;
    if (mode !== 'edit') throw new AppError('FORBIDDEN', '仅可在编辑模式管理项目原生角色。', 403);
    const root = host.resolveProjectRoot(projectId);
    if (!root) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    if (busy.has(root)) throw conflict();
    busy.add(root);
    let result: Result | undefined;
    try {
      const catalog = await listSubagents({
        projectId,
        mode,
        projectRoot: root,
        profiles: host.listProfiles(projectId),
      });
      const item = catalog.items.find(({ id }) => id === input.id);
      if (!item || item.source !== 'project_file' || !item.location.startsWith('.claude/agents/'))
        throw conflict();

      const { location, version: catalogVersion } = item;
      // The catalog path is display-redacted. Never resolve it unless it is
      // identical to the path used to compute this project-local identity.
      if (
        fingerprint(JSON.stringify([projectId, 'project_file', location])) !== item.id ||
        sensitiveProjectPath(location)
      )
        throw conflict();
      const path = location.split('/');
      const name = path.pop();
      if (!name || !name.endsWith('.md')) throw conflict();

      const binding = JSON.stringify([projectId, location]);
      const pinned: Directory[] = [];
      const guard = () => {
        if (request.signal?.aborted || host.resolveProjectRoot(projectId) !== root)
          throw conflict();
        checkPersonalOverlap(join(root, ...components));
        verifyPinned(pinned);
      };
      async function descend(dir: Directory, depth = 0): Promise<void> {
        pinned.push(dir);
        const next = path[depth];
        if (next !== undefined) {
          await withDirectory(dir, next, false, (child) => descend(child, depth + 1));
          return;
        }
        if (!name) throw conflict();
        const target = join(dir.access, name);
        await withRoleFile(target, async ({ markdown, info, verify }) => {
          assertSafeRoleText(markdown);
          const current = fingerprint(markdown);
          const version = editVersion(binding, pinned, info, markdown);
          const revision = revisions.get(binding);
          const canWithdraw = revision?.version === version;
          const validate = () => {
            guard();
            verify();
          };
          validate();
          if (current !== catalogVersion) throw conflict();
          if (input.action === 'read') {
            if (input.version !== current) throw conflict();
            result = {
              markdown,
              version,
              withdrawal: canWithdraw
                ? revision.previous === null
                  ? 'remove'
                  : 'restore'
                : 'none',
            };
            return;
          }
          if (input.version !== version) throw conflict();
          if (input.action === 'update') {
            verifyDescriptionUpdate(markdown, input.markdown);
            if (markdown === input.markdown) {
              result = { markdown };
              return;
            }
            await replaceRoleFile(target, input.markdown, info.mode, validate, (replaced) => {
              result = { markdown: input.markdown };
              remember(projectId, location, pinned, replaced, input.markdown, markdown);
            });
          } else {
            if (!canWithdraw) throw conflict();
            const previous = revision.previous;
            if (previous === null) {
              unlinkSync(target);
              result = { markdown: '' };
              revisions.delete(binding);
            } else {
              await replaceRoleFile(target, previous, info.mode, validate, () => {
                result = { markdown: previous };
                revisions.delete(binding);
              });
            }
          }
        });
      }
      await withProject(root, descend);
      if (!result) throw conflict();
      return result;
    } catch (error) {
      // Once a mutation commits, retries must never reapply the side effect.
      if (result && input.action !== 'read') return result;
      if (error instanceof AppError) throw error;
      throw conflict();
    } finally {
      busy.delete(root);
    }
  }

  async function updateDescription(
    { id, version, description }: { id: string; version: string; description: string },
    request: Context,
    approve: (metadata: { version: string; before: string; after: string }) => Promise<boolean>,
  ) {
    assertSafeRoleText(description);
    const current = await perform({ id, version, action: 'read' }, request);
    if (!current.version) throw conflict();
    const markdown = replaceSubagentDescription(current.markdown, description);
    verifyDescriptionUpdate(current.markdown, markdown);
    if (Buffer.byteLength(markdown) > subagentMarkdownLimit) throw conflict();
    if (markdown === current.markdown) return { version };
    const nextVersion = fingerprint(markdown);
    if (
      !(await approve({
        version: nextVersion,
        before: readSubagentDescription(current.markdown),
        after: description,
      }))
    )
      throw new AppError('FORBIDDEN', '用户未授权更新项目角色。', 403);
    await perform({ id, version: current.version, action: 'update', markdown }, request);
    return { version: nextVersion };
  }

  return {
    manage: (raw: unknown, request: Context) =>
      perform(subagentManageRequestSchema.parse(raw), request),
    remember,
    updateDescription,
  };
}

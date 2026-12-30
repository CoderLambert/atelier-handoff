/**
 * @file 注册代码片段工作台的 5 个按需 MCP 工具（snippet_list_packs / snippet_get_pack / snippet_validate / snippet_upsert / snippet_delete）。
 * @implementation 仅当用户提示词显式提及代码片段/补全模板或同会话延续调用时按需挂载；所有写入/删除均强制 requireManual 零信任人工审批、host.writeProject 写租约与审批前后 verifyCurrent + expectedSha256 防 TOCTOU，并对输出执行 redactSecrets 脱敏。
 * @updated 2026-12-30T05:17:00-08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  pluginSnippetItemSchema,
  snippetPackFileSchema,
  snippetPackIdSchema,
  snippetSourceLayerSchema,
  writableSnippetLayerSchema,
  type PluginSnippetItem,
} from '#shared/editor-extensions/index.js';
import type { SnippetService } from '#server/modules/editor-extensions/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const DELETE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const SNIPPET_ARCHITECT_ADVISOR_ID = 'snippet-architect';

export const SNIPPET_INTENT_PATTERN =
  /snippet|代码片段|代码模板|补全模板|片段包|code-snippets|\.atelier\/snippets|snippet[\s_-]?studio/iu;

export type SnippetToolHost = Pick<
  RunMcpToolHost,
  | 'run'
  | 'getCurrentRun'
  | 'projectId'
  | 'allowed'
  | 'verifyCurrent'
  | 'toolSignal'
  | 'approve'
  | 'writeProject'
  | 'listSessionUiTools'
  | 'lsp'
> & {
  readonly snippets?: SnippetService;
};

function resolveSnippetService(host: SnippetToolHost): SnippetService | undefined {
  if (host.snippets) return host.snippets;
  const lspWithSnippets = host.lsp as { readonly snippets?: SnippetService } | undefined;
  return lspWithSnippets?.snippets;
}

export function shouldRegisterSnippetTools(host: SnippetToolHost): boolean {
  const service = resolveSnippetService(host);
  if (!service) return false;
  if (!host.allowed('read') && !host.allowed('write')) return false;
  if (host.run.advisor?.id === SNIPPET_ARCHITECT_ADVISOR_ID) return true;
  if (SNIPPET_INTENT_PATTERN.test(host.run.prompt)) return true;
  const priorTools = host.listSessionUiTools?.() ?? [];
  return priorTools.some((t) => t.name.includes('snippet_'));
}

function redactDiagnosticText(value: string): string {
  return redactSecrets(value, 'diagnostic');
}

export function registerSnippetTools(host: SnippetToolHost, registration: ToolRegistration): void {
  if (!shouldRegisterSnippetTools(host)) return;
  const service = resolveSnippetService(host);
  if (!service) return;

  const { custom, mcpTools } = registration;
  const { projectId, allowed, verifyCurrent, toolSignal, approve, writeProject } = host;

  const assertWriteAllowed = (scope: 'user' | 'project'): void => {
    verifyCurrent();
    if (!allowed('write')) {
      throw new AppError('CAPABILITY_DENIED', '当前运行缺少写入权限。', 403);
    }
    if (scope === 'project' && !projectId) {
      throw new AppError('PROJECT_REQUIRED', '项目级代码片段写入必须在有效项目上下文中执行。', 400);
    }
  };

  const assertPostApprovalEdit = (): void => {
    verifyCurrent();
    const activeRun = host.getCurrentRun?.() ?? host.run;
    if (activeRun && activeRun.mode !== 'edit') {
      throw new AppError('CAPABILITY_DENIED', '当前运行已切换出编辑模式，已取消写入。', 403);
    }
  };

  const assertPackDiagnosticsClean = async (candidate: unknown): Promise<void> => {
    const validation = await service.validatePack(candidate, projectId);
    if (!validation.valid) {
      const errorDetails = [
        ...validation.schemaErrors,
        ...validation.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `${d.code}: ${d.message}`),
      ]
        .map(redactDiagnosticText)
        .join('; ');
      throw new AppError(
        'SNIPPET_VALIDATION_FAILED',
        `代码片段校验未通过，已阻止写入：${errorDetails}`,
        422,
      );
    }
  };

  const formatTargetPath = (scope: 'user' | 'project', packId: string): string =>
    scope === 'project'
      ? `.atelier/snippets/${packId}.json`
      : `$ATELIER_DATA_DIR/editor-extensions/snippets/${packId}.json`;

  mcpTools.push(
    custom(
      'snippet_list_packs',
      'List all available code snippet packs across project, user, plugin, and builtin layers, with optional layer or language filtering.',
      {
        layer: snippetSourceLayerSchema
          .optional()
          .describe('Optional source layer filter: project, user, plugin, or builtin.'),
        language: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe('Optional Monaco language ID filter (e.g. typescript, python, nginx, vue).'),
      },
      async ({ layer, language }) => {
        verifyCurrent();
        if (!allowed('read')) {
          throw new AppError('CAPABILITY_DENIED', '当前运行缺少读取权限。', 403);
        }
        const list = await service.listPacks(projectId);
        const filtered = list.packs.filter((p) => {
          if (layer && p.layer !== layer) return false;
          if (language && !p.languages.includes(language)) return false;
          return true;
        });
        return {
          revision: list.revision,
          count: filtered.length,
          packs: filtered.map((p) => ({
            id: p.id,
            name: p.name,
            layer: p.layer,
            languages: p.languages,
            snippetCount: p.snippetCount,
            enabled: p.enabled,
            readonly: p.readonly,
            sha256: p.sha256,
          })),
        };
      },
      { annotations: READ_ONLY_ANNOTATIONS },
    ),

    custom(
      'snippet_get_pack',
      'Read a snippet pack, sha256 digest, and live diagnostics. Pass includeBodies=false to fetch only the compact snippet index + expectedSha256 (saves ~85% tokens before patching), or filter with snippetIds.',
      {
        layer: snippetSourceLayerSchema.describe(
          'Source layer of the pack: project, user, plugin, or builtin.',
        ),
        packId: snippetPackIdSchema.describe(
          'Snippet pack identifier (e.g. react, nginx, my-api).',
        ),
        includeBodies: z
          .boolean()
          .optional()
          .describe(
            'When false, omits snippet body text and returns compact id/prefix/detail metadata + expectedSha256.',
          ),
        snippetIds: z
          .array(z.string().trim().min(1).max(64))
          .max(50)
          .optional()
          .describe('Optional subset of snippet IDs to return when inspecting specific items.'),
      },
      async ({ layer, packId, includeBodies = true, snippetIds }) => {
        verifyCurrent();
        if (!allowed('read')) {
          throw new AppError('CAPABILITY_DENIED', '当前运行缺少读取权限。', 403);
        }
        const detail = await service.getPack(layer, packId, projectId);
        const idFilter = snippetIds && snippetIds.length > 0 ? new Set(snippetIds) : null;
        const filteredSnippets = idFilter
          ? detail.pack.snippets.filter((item) => Boolean(item.id && idFilter.has(item.id)))
          : detail.pack.snippets;
        const snippets = includeBodies
          ? filteredSnippets
          : filteredSnippets.map((item) => ({
              id: item.id,
              prefix: item.prefix,
              detail: item.detail,
              ...(item.scope ? { scope: item.scope } : {}),
              ...(item.supportsSurround ? { supportsSurround: true } : {}),
              ...(item.imports && item.imports.length > 0 ? { imports: item.imports } : {}),
            }));
        return {
          layer: detail.layer,
          readonly: detail.readonly,
          sha256: detail.sha256,
          ...(detail.pluginId ? { pluginId: detail.pluginId } : {}),
          pack: {
            ...detail.pack,
            snippets,
          },
          diagnostics: detail.diagnostics.map((d) => ({
            ...d,
            message: redactDiagnosticText(d.message),
          })),
        };
      },
      { annotations: READ_ONLY_ANNOTATIONS },
    ),

    custom(
      'snippet_validate',
      'Validate a candidate Schema v2 snippet pack JSON (including declarative auto-imports) and run O(N) body diagnostics (unescaped JS templates, Nginx $vars, ReDoS transforms, scope mismatches, prefix conflicts) without writing to disk.',
      {
        pack: z
          .record(z.string(), z.unknown())
          .describe('Candidate SnippetPackFile v2 JSON object to validate.'),
      },
      async ({ pack }) => {
        verifyCurrent();
        if (!allowed('read')) {
          throw new AppError('CAPABILITY_DENIED', '当前运行缺少读取权限。', 403);
        }
        const result = await service.validatePack(pack, projectId);
        return {
          valid: result.valid,
          schemaErrors: result.schemaErrors.map(redactDiagnosticText),
          diagnostics: result.diagnostics.map((d) => ({
            ...d,
            message: redactDiagnosticText(d.message),
          })),
        };
      },
      { annotations: READ_ONLY_ANNOTATIONS },
    ),

    custom(
      'snippet_upsert',
      'Create or update a user-level or project-level Schema v2 snippet pack. Requires explicit manual user approval and rejects packs with schema or error-level body diagnostics.',
      {
        scope: writableSnippetLayerSchema.describe(
          'Target writable scope: user (global) or project (current workspace .atelier/snippets).',
        ),
        pack: snippetPackFileSchema.describe('Complete Schema v2 snippet pack JSON to save.'),
        expectedSha256: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .nullable()
          .optional()
          .describe(
            'Optimistic concurrency digest from snippet_get_pack (or null when creating a brand-new pack).',
          ),
        reason: registration.reason.describe(
          'Brief explanation of why this snippet pack is saved.',
        ),
      },
      async ({ scope, pack, expectedSha256, reason }, id) => {
        assertWriteAllowed(scope);
        await assertPackDiagnosticsClean(pack);

        // Pre-approval optimistic lock snapshot to eliminate TOCTOU across manual approval wait
        let existingBeforeApproval: Awaited<ReturnType<SnippetService['getPack']>> | null = null;
        try {
          existingBeforeApproval = await service.getPack(scope, pack.id, projectId);
        } catch (err) {
          const isNotFound =
            err instanceof AppError &&
            (err.code === 'SNIPPET_PACK_NOT_FOUND' || err.status === 404);
          if (!isNotFound) throw err;
        }
        const baseSha256 = existingBeforeApproval?.sha256 ?? null;
        if (expectedSha256 !== undefined && expectedSha256 !== baseSha256) {
          throw new AppError(
            'SNIPPET_CONFLICT',
            '代码片段文件已被其他操作修改，请重新读取后再保存。',
            409,
          );
        }

        const targetPath = formatTargetPath(scope, pack.id);
        const previewSummary = redactDiagnosticText(
          `${scope}/${pack.id} (${pack.snippets.length} snippets, languages: ${pack.languages.join(', ')})`,
        );

        await approve(
          {
            toolCallId: id,
            kind: 'write',
            reason: redactDiagnosticText(`Save snippet pack ${previewSummary}: ${reason}`),
            path: targetPath,
            requireManual: true,
          },
          toolSignal(),
        );

        assertPostApprovalEdit();
        const saved = await writeProject(async () => {
          verifyCurrent();
          return service.upsertPack({
            scope,
            ...(projectId ? { projectId } : {}),
            pack,
            expectedSha256: baseSha256,
          });
        });

        return {
          saved: true,
          layer: saved.layer,
          packId: saved.pack.id,
          sha256: saved.sha256,
          snippetCount: saved.pack.snippets.length,
          diagnostics: saved.diagnostics.map((d) => ({
            ...d,
            message: redactDiagnosticText(d.message),
          })),
        };
      },
      { annotations: WRITE_ANNOTATIONS },
    ),

    custom(
      'snippet_patch_items',
      'Token-efficient surgical update for an existing user/project snippet pack: upsert or remove specific snippet items by id without resending untouched snippets. Enforces diagnostics, optimistic lock, and manual approval.',
      {
        scope: writableSnippetLayerSchema.describe('Target writable scope: user or project.'),
        packId: snippetPackIdSchema.describe('Existing snippet pack ID to patch.'),
        expectedSha256: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .describe('Optimistic concurrency digest from snippet_get_pack.'),
        upsert: z
          .array(pluginSnippetItemSchema)
          .max(50)
          .optional()
          .describe('Snippet items to insert or replace by matching id.'),
        removeIds: z
          .array(z.string().trim().min(1).max(64))
          .max(50)
          .optional()
          .describe('Snippet item IDs to remove from the pack.'),
        reason: registration.reason.describe(
          'Brief explanation of why these snippet items change.',
        ),
      },
      async ({ scope, packId, expectedSha256, upsert = [], removeIds = [], reason }, id) => {
        assertWriteAllowed(scope);
        if (upsert.length === 0 && removeIds.length === 0) {
          throw new AppError('INVALID_INPUT', '请至少提供一个 upsert 片段或 removeIds 条目。', 400);
        }

        const existing = await service.getPack(scope, packId, projectId);
        if (existing.sha256 !== expectedSha256) {
          throw new AppError(
            'SNIPPET_CONFLICT',
            '代码片段文件已被其他操作修改，请重新读取后再保存。',
            409,
          );
        }

        const removeSet = new Set(removeIds);
        const upsertById = new Map<string, PluginSnippetItem>();
        const unkeyedUpserts: PluginSnippetItem[] = [];
        for (const item of upsert) {
          if (item.id) upsertById.set(item.id, item);
          else unkeyedUpserts.push(item);
        }
        const nextSnippets: PluginSnippetItem[] = [];
        for (const item of existing.pack.snippets) {
          if (item.id && removeSet.has(item.id)) continue;
          const replacement = item.id ? upsertById.get(item.id) : undefined;
          if (replacement && item.id) {
            nextSnippets.push(replacement);
            upsertById.delete(item.id);
          } else {
            nextSnippets.push(item);
          }
        }
        for (const added of upsertById.values()) {
          nextSnippets.push(added);
        }
        for (const added of unkeyedUpserts) {
          nextSnippets.push(added);
        }

        const candidatePack = { ...existing.pack, snippets: nextSnippets };
        await assertPackDiagnosticsClean(candidatePack);
        const targetPath = formatTargetPath(scope, packId);
        const summary = redactDiagnosticText(
          `Patch ${scope}/${packId} (+${upsert.length} upsert, -${removeIds.length} remove): ${reason}`,
        );

        await approve(
          {
            toolCallId: id,
            kind: 'write',
            reason: summary,
            path: targetPath,
            requireManual: true,
          },
          toolSignal(),
        );

        assertPostApprovalEdit();
        const saved = await writeProject(async () => {
          verifyCurrent();
          return service.upsertPack({
            scope,
            ...(projectId ? { projectId } : {}),
            pack: candidatePack,
            expectedSha256: existing.sha256,
          });
        });

        return {
          saved: true,
          layer: saved.layer,
          packId: saved.pack.id,
          sha256: saved.sha256,
          snippetCount: saved.pack.snippets.length,
          diagnostics: saved.diagnostics.map((d) => ({
            ...d,
            message: redactDiagnosticText(d.message),
          })),
        };
      },
      { annotations: WRITE_ANNOTATIONS },
    ),

    custom(
      'snippet_delete',
      'Delete an existing user-level or project-level snippet pack. Requires explicit manual user approval.',
      {
        scope: writableSnippetLayerSchema.describe('Target writable scope: user or project.'),
        packId: snippetPackIdSchema.describe('Snippet pack ID to delete.'),
        expectedSha256: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .optional()
          .describe('Optional optimistic concurrency digest from snippet_get_pack.'),
        reason: registration.reason.describe(
          'Brief explanation of why this snippet pack is deleted.',
        ),
      },
      async ({ scope, packId, expectedSha256, reason }, id) => {
        assertWriteAllowed(scope);

        const existingBeforeApproval = await service.getPack(scope, packId, projectId ?? undefined);
        if (!existingBeforeApproval) {
          throw new AppError('SNIPPET_NOT_FOUND', `未找到代码片段包 ${scope}/${packId}。`, 404);
        }
        const baseSha256 = existingBeforeApproval.sha256;
        if (expectedSha256 !== undefined && expectedSha256 !== baseSha256) {
          throw new AppError(
            'SNIPPET_CONFLICT',
            '代码片段包已被其他会话修改，请重新读取后再删除。',
            409,
          );
        }

        const targetPath = formatTargetPath(scope, packId);

        await approve(
          {
            toolCallId: id,
            kind: 'delete',
            reason: redactDiagnosticText(`Delete snippet pack ${scope}/${packId}: ${reason}`),
            path: targetPath,
            requireManual: true,
          },
          toolSignal(),
        );

        verifyCurrent();
        const activeRun = host.getCurrentRun?.() ?? host.run;
        if (activeRun && activeRun.mode !== 'edit') {
          throw new AppError('CAPABILITY_DENIED', '当前运行已切换出编辑模式，已取消删除。', 403);
        }
        const deleted = await writeProject(async () => {
          verifyCurrent();
          return service.deletePack({
            scope,
            ...(projectId ? { projectId } : {}),
            packId,
            expectedSha256: baseSha256,
          });
        });

        return deleted;
      },
      { annotations: DELETE_ANNOTATIONS },
    ),
  );
}

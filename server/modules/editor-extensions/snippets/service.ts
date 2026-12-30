/**
 * @file 提供代码片段四源合并、安全读写、乐观并发锁、诊断校验与 VS Code 双向导入导出核心服务。
 * @implementation 作为服务端代码片段单一事实源（SSOT），隔离 $ATELIER_DATA_DIR/editor-extensions/snippets 与项目 .atelier/snippets，并在变更后广播 SSE 刷新事件。
 * @updated 2026-12-30T15:15:00+08:00
 */
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  BUILTIN_SNIPPET_PACKS,
  diagnoseSnippetPack,
  exportToVsCodeSnippets,
  importVsCodeSnippets,
  snippetPackFileSchema,
  type PeerSnippetPackIndex,
  type ResolvedLanguageSnippets,
  type SnippetDeleteRequest,
  type SnippetDeleteResponse,
  type SnippetExportVscodeResponse,
  type SnippetImportVscodeRequest,
  type SnippetImportVscodeResponse,
  type SnippetPackDetail,
  type SnippetPackFile,
  type SnippetPackListResponse,
  type SnippetPackSourceLayer,
  type SnippetPackSummary,
  type SnippetUpsertRequest,
  type SnippetValidateResponse,
  type WritableSnippetLayer,
} from '#shared/editor-extensions/index.js';
import {
  assertValidPackFilename,
  computeSha256,
  deleteSnippetPackFileSafe,
  listSafeSnippetFiles,
  readSnippetPackFileSafe,
  resolveProjectSnippetsDir,
  resolveUserSnippetsDir,
  withPackWriteLock,
  writeSnippetPackFileSafe,
} from './fs-safety.js';
import { mergeSnippetPacksForLanguage, type LoadedSnippetPackRecord } from './merge.js';

export interface SnippetUpdatedEvent {
  readonly projectId: string | null;
  readonly layer: WritableSnippetLayer;
  readonly packId: string;
  readonly languages: readonly string[];
}

export interface SnippetServiceOptions {
  readonly dataDir: string;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly listPluginSnippetPacks?: (
    projectId: string | null,
  ) => Promise<readonly LoadedSnippetPackRecord[]>;
  readonly broadcast?: (event: SnippetUpdatedEvent) => void;
}

export interface SnippetListPacksOptions {
  readonly includeFirstDetail?: boolean;
  readonly initialLayer?: SnippetPackSourceLayer;
  readonly initialPackId?: string;
}

export interface SnippetService {
  listPacks(
    projectId?: string | null,
    options?: SnippetListPacksOptions,
  ): Promise<SnippetPackListResponse>;
  invalidateCache(projectId?: string | null): void;
  getPack(
    layer: SnippetPackSourceLayer,
    packId: string,
    projectId?: string | null,
  ): Promise<SnippetPackDetail>;
  resolveForLanguage(
    language: string,
    projectId?: string | null,
  ): Promise<ResolvedLanguageSnippets>;
  upsertPack(input: SnippetUpsertRequest): Promise<SnippetPackDetail>;
  deletePack(input: SnippetDeleteRequest): Promise<SnippetDeleteResponse>;
  validatePack(rawPack: unknown, projectId?: string | null): Promise<SnippetValidateResponse>;
  importVscode(input: SnippetImportVscodeRequest): Promise<SnippetImportVscodeResponse>;
  exportVscode(
    layer: SnippetPackSourceLayer,
    packId: string,
    projectId?: string | null,
  ): Promise<SnippetExportVscodeResponse>;
}

const BUILTIN_RECORDS: readonly LoadedSnippetPackRecord[] = BUILTIN_SNIPPET_PACKS.map((pack) => {
  const canonical = JSON.stringify(pack);
  return {
    layer: 'builtin',
    pack,
    sha256: computeSha256(canonical),
    readonly: true,
  };
});

function toSummary(record: LoadedSnippetPackRecord): SnippetPackSummary {
  return {
    id: record.pack.id,
    name: record.pack.name,
    ...(record.pack.description ? { description: record.pack.description } : {}),
    layer: record.layer,
    languages: record.pack.languages,
    snippetCount: record.pack.snippets.length,
    enabled: record.pack.enabled,
    readonly: record.readonly,
    sha256: record.sha256,
    ...(record.pluginId ? { pluginId: record.pluginId } : {}),
    ...(record.pack.tags && record.pack.tags.length > 0 ? { tags: record.pack.tags } : {}),
  };
}

function toPeerDiagnostics(
  records: readonly LoadedSnippetPackRecord[],
  excludeLayer?: SnippetPackSourceLayer,
  excludePackId?: string,
): readonly PeerSnippetPackIndex[] {
  return records
    .filter((r) => r.pack.enabled && !(r.layer === excludeLayer && r.pack.id === excludePackId))
    .map((r) => ({
      packId: r.pack.id,
      layer: r.layer,
      languages: r.pack.languages,
      snippets: r.pack.snippets,
    }));
}

function computeRevision(records: readonly LoadedSnippetPackRecord[]): string {
  const fingerprint = records
    .map((r) => `${r.layer}:${r.pluginId ?? ''}:${r.pack.id}:${r.sha256}`)
    .sort()
    .join('|');
  return computeSha256(fingerprint).slice(0, 16);
}

const PACK_CACHE_TTL_MS = 10_000;

export function createSnippetService(options: SnippetServiceOptions): SnippetService {
  const userDir = resolveUserSnippetsDir(options.dataDir);
  const packCache = new Map<
    string,
    { readonly records: readonly LoadedSnippetPackRecord[]; readonly expiresAt: number }
  >();
  const inFlightLoads = new Map<string, Promise<readonly LoadedSnippetPackRecord[]>>();

  function cacheKeyOf(projectId?: string | null): string {
    return projectId ?? '__global__';
  }

  function invalidateCache(projectId?: string | null): void {
    if (!projectId) {
      packCache.clear();
      return;
    }
    packCache.delete(cacheKeyOf(projectId));
  }

  function resolveWritableLocation(
    scope: WritableSnippetLayer,
    projectId?: string | null,
  ): { readonly baseRoot: string; readonly snippetsDir: string } {
    if (scope === 'user') {
      return { baseRoot: options.dataDir, snippetsDir: userDir };
    }
    if (!projectId) {
      throw new AppError('PROJECT_REQUIRED', '项目级代码片段操作必须指定 projectId。', 400);
    }
    const projectRoot = options.resolveProjectRoot(projectId);
    if (!projectRoot) {
      throw new AppError('PROJECT_NOT_FOUND', `未找到项目：${projectId}`, 404);
    }
    return {
      baseRoot: projectRoot,
      snippetsDir: resolveProjectSnippetsDir(projectRoot),
    };
  }

  async function loadDirectoryPacks(
    layer: WritableSnippetLayer,
    baseRoot: string,
    snippetsDir: string,
  ): Promise<LoadedSnippetPackRecord[]> {
    const files = await listSafeSnippetFiles(baseRoot, snippetsDir);
    const loaded: LoadedSnippetPackRecord[] = [];
    for (const file of files) {
      const read = await readSnippetPackFileSafe(baseRoot, file.filePath).catch(() => null);
      if (!read) continue;
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(read.raw);
      } catch {
        continue;
      }
      const result = snippetPackFileSchema.safeParse(parsedJson);
      if (!result.success) continue;
      loaded.push({
        layer,
        pack: result.data,
        sha256: read.sha256,
        readonly: false,
      });
    }
    return loaded;
  }

  async function loadAllPacksFresh(
    projectId?: string | null,
  ): Promise<readonly LoadedSnippetPackRecord[]> {
    const projectRoot = projectId ? options.resolveProjectRoot(projectId) : null;
    const [userPacks, projectPacks, pluginPacks] = await Promise.all([
      loadDirectoryPacks('user', options.dataDir, userDir),
      projectRoot
        ? loadDirectoryPacks('project', projectRoot, resolveProjectSnippetsDir(projectRoot))
        : Promise.resolve([] as LoadedSnippetPackRecord[]),
      options.listPluginSnippetPacks
        ? options.listPluginSnippetPacks(projectId ?? null).then((items) => [...items])
        : Promise.resolve([] as LoadedSnippetPackRecord[]),
    ]);
    return [...projectPacks, ...userPacks, ...pluginPacks, ...BUILTIN_RECORDS];
  }

  async function loadAllPacks(
    projectId?: string | null,
  ): Promise<readonly LoadedSnippetPackRecord[]> {
    const key = cacheKeyOf(projectId);
    const now = Date.now();
    const cached = packCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.records;
    }
    const existingFlight = inFlightLoads.get(key);
    if (existingFlight) {
      return existingFlight;
    }
    const promise = loadAllPacksFresh(projectId)
      .then((records) => {
        packCache.set(key, { records, expiresAt: Date.now() + PACK_CACHE_TTL_MS });
        return records;
      })
      .finally(() => {
        inFlightLoads.delete(key);
      });
    inFlightLoads.set(key, promise);
    return promise;
  }

  function buildPackDetail(
    records: readonly LoadedSnippetPackRecord[],
    found: LoadedSnippetPackRecord,
  ): SnippetPackDetail {
    const peers = toPeerDiagnostics(records, found.layer, found.pack.id);
    return {
      pack: found.pack,
      layer: found.layer,
      readonly: found.readonly,
      sha256: found.sha256,
      diagnostics: diagnoseSnippetPack(found.pack, peers),
      ...(found.pluginId ? { pluginId: found.pluginId } : {}),
    };
  }

  async function listPacks(
    projectId?: string | null,
    listOptions?: SnippetListPacksOptions,
  ): Promise<SnippetPackListResponse> {
    const records = await loadAllPacks(projectId);
    let initialDetail: SnippetPackDetail | undefined;
    if (listOptions?.includeFirstDetail && records.length > 0) {
      const target =
        (listOptions.initialPackId
          ? records.find(
              (r) =>
                r.pack.id === listOptions.initialPackId &&
                (!listOptions.initialLayer || r.layer === listOptions.initialLayer),
            )
          : undefined) ?? records[0];
      if (target) {
        initialDetail = buildPackDetail(records, target);
      }
    }
    return {
      revision: computeRevision(records),
      packs: records.map(toSummary),
      ...(initialDetail ? { initialDetail } : {}),
    };
  }

  async function getPack(
    layer: SnippetPackSourceLayer,
    packId: string,
    projectId?: string | null,
  ): Promise<SnippetPackDetail> {
    const records = await loadAllPacks(projectId);
    const found = records.find((r) => r.layer === layer && r.pack.id === packId);
    if (!found) {
      throw new AppError('SNIPPET_PACK_NOT_FOUND', `未找到代码片段包：${layer}/${packId}`, 404);
    }
    return buildPackDetail(records, found);
  }

  async function resolveForLanguage(
    language: string,
    projectId?: string | null,
  ): Promise<ResolvedLanguageSnippets> {
    const records = await loadAllPacks(projectId);
    const merged = mergeSnippetPacksForLanguage(language, records);
    return {
      language,
      revision: computeRevision(records),
      packs: merged.packs,
      totalSnippets: merged.totalSnippets,
    };
  }

  async function upsertPack(input: SnippetUpsertRequest): Promise<SnippetPackDetail> {
    const { baseRoot, snippetsDir } = resolveWritableLocation(input.scope, input.projectId);
    const filename = assertValidPackFilename(input.pack.id);
    const filePath = join(snippetsDir, filename);

    const written = await withPackWriteLock(filePath, async () => {
      const existing = await readSnippetPackFileSafe(baseRoot, filePath);
      if (input.expectedSha256 !== undefined) {
        const currentSha = existing?.sha256 ?? null;
        if (currentSha !== input.expectedSha256) {
          throw new AppError(
            'SNIPPET_CONFLICT',
            '代码片段包已被其他会话或外部修改，请刷新后重试。',
            409,
          );
        }
      }

      const stampedPack: SnippetPackFile = {
        ...input.pack,
        schemaVersion: 2,
      };
      const parsed = snippetPackFileSchema.parse(stampedPack);
      const serialized = `${JSON.stringify(parsed, null, 2)}\n`;
      const sha256 = await writeSnippetPackFileSafe(baseRoot, snippetsDir, filePath, serialized);
      return { pack: parsed, sha256 };
    });

    invalidateCache(input.scope === 'user' ? null : input.projectId);
    const records = await loadAllPacks(input.projectId);
    options.broadcast?.({
      projectId: input.projectId ?? null,
      layer: input.scope,
      packId: written.pack.id,
      languages: written.pack.languages,
    });

    const peers = toPeerDiagnostics(records, input.scope, written.pack.id);
    return {
      pack: written.pack,
      layer: input.scope,
      readonly: false,
      sha256: written.sha256,
      diagnostics: diagnoseSnippetPack(written.pack, peers),
    };
  }

  async function deletePack(input: SnippetDeleteRequest): Promise<SnippetDeleteResponse> {
    const { baseRoot, snippetsDir } = resolveWritableLocation(input.scope, input.projectId);
    const filename = assertValidPackFilename(input.packId);
    const filePath = join(snippetsDir, filename);

    const deleteResult = await withPackWriteLock(filePath, async () => {
      const existing = await readSnippetPackFileSafe(baseRoot, filePath);
      if (input.expectedSha256 !== undefined) {
        const currentSha = existing?.sha256 ?? null;
        if (currentSha !== input.expectedSha256) {
          throw new AppError(
            'SNIPPET_CONFLICT',
            '代码片段包已被其他会话或外部修改，请刷新后重试。',
            409,
          );
        }
      }
      let existingLanguages: readonly string[] = [];
      if (existing) {
        try {
          const parsed = snippetPackFileSchema.safeParse(JSON.parse(existing.raw));
          if (parsed.success) existingLanguages = parsed.data.languages;
        } catch {
          // Ignore malformed JSON on deletion.
        }
      }
      const removed = await deleteSnippetPackFileSafe(baseRoot, filePath);
      return { removed, languages: existingLanguages };
    });

    if (deleteResult.removed) {
      invalidateCache(input.scope === 'user' ? null : input.projectId);
      options.broadcast?.({
        projectId: input.projectId ?? null,
        layer: input.scope,
        packId: input.packId,
        languages: deleteResult.languages,
      });
    }

    return {
      deleted: deleteResult.removed,
      packId: input.packId,
      scope: input.scope,
    };
  }

  async function validatePack(
    rawPack: unknown,
    projectId?: string | null,
  ): Promise<SnippetValidateResponse> {
    const parsed = snippetPackFileSchema.safeParse(rawPack);
    if (!parsed.success) {
      const schemaErrors = parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`,
      );
      return {
        valid: false,
        schemaErrors,
        diagnostics: [],
      };
    }
    const records = await loadAllPacks(projectId);
    const peers = toPeerDiagnostics(records, undefined, parsed.data.id);
    const diagnostics = diagnoseSnippetPack(parsed.data, peers);
    const hasErrors = diagnostics.some((d) => d.severity === 'error');
    return {
      valid: !hasErrors,
      schemaErrors: [],
      diagnostics,
      pack: parsed.data,
    };
  }

  async function importVscode(
    input: SnippetImportVscodeRequest,
  ): Promise<SnippetImportVscodeResponse> {
    const imported = importVsCodeSnippets(input.jsonc, {
      packId: input.packId,
      name: input.packName,
      defaultLanguages: input.languages,
    });
    if (imported.pack.snippets.length === 0) {
      throw new AppError('VSCODE_IMPORT_EMPTY', '未从 .code-snippets 中解析到有效代码片段。', 422);
    }
    const saved = await upsertPack({
      scope: input.scope,
      projectId: input.projectId,
      pack: imported.pack,
      expectedSha256: input.expectedSha256,
    });
    return {
      ...saved,
      warnings: imported.diagnostics.map((d) => d.message),
    };
  }

  async function exportVscode(
    layer: SnippetPackSourceLayer,
    packId: string,
    projectId?: string | null,
  ): Promise<SnippetExportVscodeResponse> {
    const detail = await getPack(layer, packId, projectId);
    return {
      filename: `${packId}.code-snippets`,
      content: exportToVsCodeSnippets(detail.pack),
    };
  }

  return {
    listPacks,
    invalidateCache,
    getPack,
    resolveForLanguage,
    upsertPack,
    deletePack,
    validatePack,
    importVscode,
    exportVscode,
  };
}

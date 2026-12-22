/**
 * @file 通用声明式 Stdio LSP 适配器工厂与安全深度配置合并工具。
 * @implementation 基于 EditorExtensionManifest.launchSpec 统一封装 NearestRoot、L3 workspace -> L1 managed -> system toolchain PATH 探测链、defaultSettings 与 effectiveSettings 深度合并及 4 个正交 Hook 委托。
 * @updated 2026-12-22T04:00:00-08:00
 */
import type { EditorExtensionManifest, LspLaunchSpec } from '#shared/editor-extensions/index.js';
import { LANGUAGE_DESCRIPTORS, type LanguageDescriptor } from '#shared/lsp/index.js';
import { resolveManagedPackage, resolveWorkspaceNodePackage } from '../editor-extensions/index.js';
import { getLspAdapterHook } from './hooks/index.js';
import { findExecutableInDirs, findNearestRoot, type LspProbeEnv } from './probe-helpers.js';
import { resolveToolchainProbeDirs } from './toolchain-paths.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';

const FORBIDDEN_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function deepMergeSettings(
  base?: Readonly<Record<string, unknown>>,
  override?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (base) {
    for (const [key, value] of Object.entries(base)) {
      if (FORBIDDEN_MERGE_KEYS.has(key)) continue;
      result[key] = isPlainRecord(value) ? deepMergeSettings(value, undefined) : value;
    }
  }
  if (override) {
    for (const [key, value] of Object.entries(override)) {
      if (FORBIDDEN_MERGE_KEYS.has(key)) continue;
      const existing = result[key];
      if (isPlainRecord(existing) && isPlainRecord(value)) {
        result[key] = deepMergeSettings(existing, value);
      } else if (isPlainRecord(value)) {
        result[key] = deepMergeSettings(value, undefined);
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

function toTypedSettingsRecord(
  raw: Record<string, unknown>,
): Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined {
  const sections: Record<string, Readonly<Record<string, unknown>>> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isPlainRecord(value)) {
      sections[key] = value;
    }
  }
  return Object.keys(sections).length > 0 ? sections : undefined;
}

const DESCRIPTORS_BY_ID: ReadonlyMap<string, LanguageDescriptor> = (() => {
  const map = new Map<string, LanguageDescriptor>();
  for (const desc of LANGUAGE_DESCRIPTORS) {
    map.set(desc.lspLanguageId, desc);
  }
  for (const desc of LANGUAGE_DESCRIPTORS) {
    if (!map.has(desc.monacoLanguageId)) {
      map.set(desc.monacoLanguageId, desc);
    }
  }
  return map;
})();

function deriveLanguageMetadata(languages: readonly string[]): {
  readonly languageIds: readonly string[];
  readonly extensions: readonly string[];
  readonly filenames: readonly string[];
} {
  const languageIds: string[] = [];
  const extensions: string[] = [];
  const filenames: string[] = [];
  const seenLang = new Set<string>();
  const seenExt = new Set<string>();
  const seenFiles = new Set<string>();

  for (const lang of languages) {
    const desc = DESCRIPTORS_BY_ID.get(lang);
    const id = desc?.lspLanguageId ?? lang;
    if (!seenLang.has(id)) {
      seenLang.add(id);
      languageIds.push(id);
    }
    for (const ext of desc?.extensions ?? []) {
      if (!seenExt.has(ext)) {
        seenExt.add(ext);
        extensions.push(ext);
      }
    }
    for (const name of desc?.filenames ?? []) {
      if (!seenFiles.has(name)) {
        seenFiles.add(name);
        filenames.push(name);
      }
    }
  }
  return { languageIds, extensions, filenames };
}

export interface GenericLspAdapterContext {
  readonly dataDir?: string;
  readonly probe?: LspProbeEnv;
  readonly getSettings?: (projectId?: string) => Readonly<Record<string, unknown>>;
}

async function resolveDefaultSpawnCandidate(params: {
  readonly manifest: EditorExtensionManifest;
  readonly launchSpec: LspLaunchSpec;
  readonly serverId: string;
  readonly languageIds: readonly string[];
  readonly root: string;
  readonly projectRoot: string;
  readonly context?: GenericLspAdapterContext;
}): Promise<{
  readonly command: string;
  readonly args: readonly string[];
  readonly applyDefaultSettings: boolean;
} | null> {
  const { manifest, launchSpec, root, projectRoot, context } = params;
  const platform = context?.probe?.platform ?? process.platform;
  const strategy = launchSpec.probeStrategy ?? 'system';
  const probeDirs = resolveToolchainProbeDirs({
    strategy,
    root,
    projectRoot,
    ...(context?.probe ? { probe: context.probe } : {}),
  });

  // 1. L3 Workspace local Node package (strictly via resolveWorkspaceNodePackage)
  if (launchSpec.workspacePackage) {
    const searchRoots = projectRoot !== root ? [root, projectRoot] : [root];
    const workspacePkg = await resolveWorkspaceNodePackage(
      searchRoots,
      projectRoot,
      launchSpec.workspacePackage,
    );
    if (workspacePkg) {
      return {
        command: workspacePkg.command,
        args: [...workspacePkg.args, ...launchSpec.args],
        applyDefaultSettings: true,
      };
    }
  }

  const preManagedFallbacks = (launchSpec.fallbackBinaries ?? []).filter(
    (entry) => entry.beforeManaged !== false,
  );
  const postManagedFallbacks = (launchSpec.fallbackBinaries ?? []).filter(
    (entry) => entry.beforeManaged === false,
  );

  // For python virtualenvs (or when pre-managed binaries exist), probe primary + pre-managed binaries before managed fallback.
  if (strategy === 'python' || preManagedFallbacks.length > 0) {
    const primaryMatch = await findExecutableInDirs(launchSpec.binary, probeDirs, platform);
    if (primaryMatch) {
      return { command: primaryMatch, args: [...launchSpec.args], applyDefaultSettings: true };
    }
    for (const fallback of preManagedFallbacks) {
      const match = await findExecutableInDirs(fallback.binary, probeDirs, platform);
      if (match) {
        return {
          command: match,
          args: [...fallback.args],
          applyDefaultSettings: fallback.applyDefaultSettings !== false,
        };
      }
    }
  }

  // 2. L1 Managed package in $ATELIER_DATA_DIR
  if (context?.dataDir && (manifest.installable || manifest.packageSpec)) {
    const managed = await resolveManagedPackage(context.dataDir, manifest.id);
    if (managed) {
      return {
        command: managed.command,
        args: [...managed.args, ...launchSpec.args],
        applyDefaultSettings: true,
      };
    }
  }

  // 3. System toolchain PATH probe (when not already probed above)
  if (strategy !== 'python' && preManagedFallbacks.length === 0) {
    const systemMatch = await findExecutableInDirs(launchSpec.binary, probeDirs, platform);
    if (systemMatch) {
      return { command: systemMatch, args: [...launchSpec.args], applyDefaultSettings: true };
    }
  }

  for (const fallback of postManagedFallbacks) {
    const match = await findExecutableInDirs(fallback.binary, probeDirs, platform);
    if (match) {
      return {
        command: match,
        args: [...fallback.args],
        applyDefaultSettings: fallback.applyDefaultSettings !== false,
      };
    }
  }

  return null;
}

export function createGenericLspAdapter(
  manifest: EditorExtensionManifest,
  context?: GenericLspAdapterContext,
): LspServerAdapter {
  const launchSpec = manifest.launchSpec;
  if (!launchSpec) {
    throw new Error(`LSP manifest "${manifest.id}" is missing required launchSpec.`);
  }
  const serverId = manifest.lspServerId ?? manifest.id;
  const hook = getLspAdapterHook(launchSpec.hookId);
  const { languageIds, extensions, filenames } = deriveLanguageMetadata(manifest.languages);

  const applyDefaultSettingsByScope = new Map<string, boolean>();
  const scopeKey = (root: string, projectId?: string) => `${projectId ?? ''}::${root}`;

  const buildMergedSettings = (
    projectId?: string,
    includeDefaultSettings = true,
  ): Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined => {
    const userSettings = context?.getSettings?.(projectId);
    const merged = deepMergeSettings(
      includeDefaultSettings ? launchSpec.defaultSettings : undefined,
      userSettings,
    );
    return toTypedSettingsRecord(merged);
  };

  return {
    id: serverId,
    languageIds,
    extensions,
    ...(filenames.length > 0 ? { filenames } : {}),
    resolveRoot(absoluteFilePath, projectRoot) {
      if (hook?.resolveRootOverride) {
        return hook.resolveRootOverride({ absoluteFilePath, projectRoot, launchSpec });
      }
      return findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: launchSpec.rootMarkers,
        ...(launchSpec.excludeMarkers ? { excludeMarkers: launchSpec.excludeMarkers } : {}),
      });
    },

    async resolveSettings(root, _projectRoot, projectId) {
      const includeDefaults = applyDefaultSettingsByScope.get(scopeKey(root, projectId)) ?? true;
      return buildMergedSettings(projectId, includeDefaults) ?? null;
    },

    async resolveSpawn(
      root,
      projectRoot,
      absoluteFilePath,
      projectId,
    ): Promise<LspServerSpawnSpec | null> {
      const runtime = {
        ...(context?.dataDir ? { dataDir: context.dataDir } : {}),
        ...(context?.probe ? { probe: context.probe } : {}),
        ...(context?.getSettings ? { getSettings: context.getSettings } : {}),
      };

      let candidateSpec: LspServerSpawnSpec | null = null;
      if (!hook?.replacesDefaultProbe) {
        const probed = await resolveDefaultSpawnCandidate({
          manifest,
          launchSpec,
          serverId,
          languageIds,
          root,
          projectRoot,
          context,
        });
        if (probed) {
          applyDefaultSettingsByScope.set(scopeKey(root, projectId), probed.applyDefaultSettings);
          const mergedSettings = buildMergedSettings(projectId, probed.applyDefaultSettings);
          candidateSpec = {
            serverId,
            backend: 'stdio',
            languageIds,
            root,
            command: probed.command,
            args: probed.args,
            ...(launchSpec.initializationOptions
              ? { initializationOptions: launchSpec.initializationOptions }
              : {}),
            ...(mergedSettings ? { defaultSettings: mergedSettings } : {}),
          };
        }
      }

      let finalSpec = hook?.prepareSpawn
        ? await hook.prepareSpawn({
            manifest,
            launchSpec,
            root,
            projectRoot,
            ...(absoluteFilePath ? { absoluteFilePath } : {}),
            ...(projectId ? { projectId } : {}),
            candidateSpec,
            runtime,
          })
        : candidateSpec;

      if (!finalSpec) return null;

      if (hook?.enrichInitOptions) {
        const enrichedInit = await hook.enrichInitOptions({
          manifest,
          launchSpec,
          root,
          projectRoot,
          ...(projectId ? { projectId } : {}),
          spawnSpec: finalSpec,
          runtime,
        });
        if (enrichedInit !== undefined) {
          finalSpec = { ...finalSpec, initializationOptions: enrichedInit };
        }
      }

      return {
        ...finalSpec,
        ...(launchSpec.initializeTimeoutMs
          ? { initializeTimeoutMs: launchSpec.initializeTimeoutMs }
          : {}),
        ...(hook?.attachSessionBridge ? { attachSessionBridge: hook.attachSessionBridge } : {}),
      };
    },
  };
}

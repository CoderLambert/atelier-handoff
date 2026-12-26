/**
 * @file 通用声明式 Stdio LSP 适配器工厂。
 * @implementation 结合 generic-adapter-spawn.ts 的探测与配置合并逻辑以及 4 个正交具名 Hook 组装 LspServerAdapter。
 * @updated 2026-12-26T08:08:00-06:00
 */
import { extname } from 'node:path';
import {
  FORBIDDEN_CUSTOM_LSP_ENV_KEYS,
  type EditorExtensionManifest,
} from '#shared/editor-extensions/index.js';
import { getLspAdapterHook } from './hooks/index.js';
import {
  deepMergeSettings,
  deriveLanguageMetadata,
  resolveDefaultSpawnCandidate,
  toTypedSettingsRecord,
  type GenericLspAdapterContext,
} from './generic-adapter-spawn.js';
import { findNearestRoot } from './probe-helpers.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';

export { deepMergeSettings, type GenericLspAdapterContext };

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
  const { languageIds, extensions, filenames } = deriveLanguageMetadata(
    manifest.languages,
    launchSpec.extensions,
    launchSpec.filenames,
  );
  const isCustom = Boolean(manifest.custom || manifest.id.startsWith('custom.'));
  const sanitizedEnv: Record<string, string> | undefined = (() => {
    if (!launchSpec.env) return undefined;
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(launchSpec.env)) {
      if (FORBIDDEN_CUSTOM_LSP_ENV_KEYS.has(k.trim().toUpperCase())) continue;
      clean[k] = v;
    }
    return Object.keys(clean).length > 0 ? clean : undefined;
  })();
  const resolveLanguageId = (relativePath: string): string | null => {
    if (launchSpec.languageIdByExtension) {
      const ext = extname(relativePath).toLowerCase();
      for (const [k, v] of Object.entries(launchSpec.languageIdByExtension)) {
        if (k.toLowerCase() === ext) return v;
      }
    }
    return isCustom ? (languageIds[0] ?? null) : null;
  };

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
    ...(isCustom ? { priority: 150 } : {}),
    resolveRoot(absoluteFilePath, projectRoot) {
      if (hook?.resolveRootOverride) {
        return hook.resolveRootOverride({ absoluteFilePath, projectRoot, launchSpec });
      }
      return findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: launchSpec.rootMarkers,
        ...(launchSpec.excludeMarkers ? { excludeMarkers: launchSpec.excludeMarkers } : {}),
        ...(launchSpec.requireRootMarker ? { fallbackToProjectRoot: false } : {}),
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
            ...(sanitizedEnv ? { env: sanitizedEnv } : {}),
            ...(isCustom || launchSpec.languageIdByExtension ? { resolveLanguageId } : {}),
            ...(isCustom ? { allowExternalLocations: false } : {}),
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

/**
 * @file 定义通用 LSP 适配器的 4 个正交具名 Hook 契约（零循环导入）。
 * @implementation 仅允许从 ../types.js、../probe-helpers.js 与 #shared/editor-extensions 导类型，严禁导入 ../index.js。
 * @updated 2026-12-28T13:54:00-08:00
 */
import type { EditorExtensionManifest, LspLaunchSpec } from '#shared/editor-extensions/index.js';
import type { LspProbeEnv } from '../probe-helpers.js';
import type { LspServerSpawnSpec, LspSessionBridgeContext } from '../types.js';

export interface LspHookRuntimeContext {
  readonly dataDir?: string;
  readonly probe?: LspProbeEnv;
  readonly getSettings?: (projectId?: string) => Readonly<Record<string, unknown>>;
}

export interface LspAdapterHook {
  readonly replacesDefaultProbe?: boolean;
  resolveRootOverride?(params: {
    readonly absoluteFilePath: string;
    readonly projectRoot: string;
    readonly launchSpec: LspLaunchSpec;
  }): Promise<string | null>;

  prepareSpawn?(params: {
    readonly manifest: EditorExtensionManifest;
    readonly launchSpec: LspLaunchSpec;
    readonly root: string;
    readonly projectRoot: string;
    readonly absoluteFilePath?: string;
    readonly projectId?: string;
    readonly candidateSpec: LspServerSpawnSpec | null;
    readonly runtime: LspHookRuntimeContext;
  }): Promise<LspServerSpawnSpec | null>;

  enrichInitOptions?(params: {
    readonly manifest: EditorExtensionManifest;
    readonly launchSpec: LspLaunchSpec;
    readonly root: string;
    readonly projectRoot: string;
    readonly projectId?: string;
    readonly spawnSpec: LspServerSpawnSpec;
    readonly runtime: LspHookRuntimeContext;
  }): Promise<Readonly<Record<string, unknown>> | readonly unknown[] | undefined>;

  attachSessionBridge?(context: LspSessionBridgeContext): (() => void) | void;
}

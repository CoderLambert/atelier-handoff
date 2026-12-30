/**
 * @file 导出 server/modules/editor-extensions 领域统一接口。
 * @implementation 聚合双层配置存储、项目特征推荐探测器、安全入口解析器、零 npm Tarball 与 L2 工具链直装引擎及编辑器扩展生命周期协调服务。
 * @updated 2026-12-28T10:58:00-08:00
 */
import type { EditorExtensionService } from './service.js';
import type { SnippetService } from './snippets/index.js';
export {
  clearCliProbeCache,
  extractCliVersion,
  getCliProbeArgs,
  isKnownEmptyShimError,
  probeSystemCliHealth,
  type CliProbeResult,
  type ProbeSystemCliOptions,
} from './cli-probe.js';
export { clearRecommendationCache, detectRecommendedExtensions } from './recommender.js';
export {
  checkManagedPackageHealth,
  managedPackageDir,
  readInstallReceipt,
  readPackageJsonInfo,
  resolveExtensionExecutable,
  resolveManagedPackage,
  resolveSystemPathExecutable,
  resolveWorkspaceNodePackage,
  type InstallReceipt,
  type ManagedPackageHealth,
  type ResolvedExtensionExecutable,
} from './resolver.js';
export {
  createEditorExtensionService,
  type EditorExtensionLspBridge,
  type EditorExtensionService,
  type EditorExtensionServiceOptions,
} from './service.js';
export {
  createEditorExtensionSettingsStore,
  type EditorExtensionSettingsStore,
  type ResolvedExtensionState,
} from './settings-store.js';
export {
  assertSafeExternalHttpsUrl,
  extractTarGzSafely,
  installManagedExtensionPackage,
  resolveOptionalPlatformBinding,
  uninstallManagedExtensionPackage,
  verifySha512Integrity,
  type TarballInstallOptions,
} from './tarball-installer.js';
export {
  installViaGoToolchain,
  installViaUvToolchain,
  type GoToolchainInstallOptions,
  type ToolchainExecFn,
  type UvToolchainInstallOptions,
} from './toolchain-installer.js';
export {
  createCustomLspStore,
  customLspFingerprint,
  type CustomLspStore,
} from './custom-lsp-store.js';
export { testCustomLspServer } from './custom-lsp-tester.js';
export {
  assertSafeAncestorDirsNoSymlink,
  assertValidPackFilename,
  computeSha256,
  createSnippetService,
  deleteSnippetPackFileSafe,
  ensureSafeSnippetsDir,
  listSafeSnippetFiles,
  loadInstalledPluginSnippetPacks,
  mergeSnippetPacksForLanguage,
  readSnippetPackFileSafe,
  resolveProjectSnippetsDir,
  resolveUserSnippetsDir,
  SNIPPET_PACK_FILE_EXT,
  SNIPPET_PACK_MAX_FILE_BYTES,
  withPackWriteLock,
  writeSnippetPackFileSafe,
  type LoadedSnippetPackRecord,
  type SnippetService,
  type SnippetServiceOptions,
  type SnippetUpdatedEvent,
} from './snippets/index.js';

export interface EditorExtensionsHostServices {
  readonly editorExtensions?: EditorExtensionService;
  readonly snippets?: SnippetService;
}

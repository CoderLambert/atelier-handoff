/**
 * @file 工作台宿主能力桥接门面（显式重导出消毒函数、桥接单例与受权限守卫的 SDK 工厂）。
 * @implementation 保持既有导入路径兼容，具体实现已拆分至 workbench-sanitizers、workbench-bridge-registry 与 workbench-sdk-guard。
 * @updated 2026-12-26T06:55:00-08:00
 */
export {
  workbenchPluginBridge,
  type WorkbenchPluginBridgeProvider,
} from './workbench-bridge-registry';
export {
  sanitizeWorkbenchBrowserUrl,
  sanitizeWorkbenchFilePath,
  sanitizeWorkbenchGitRef,
  sanitizeWorkbenchTerminalCommand,
} from './workbench-sanitizers';
export {
  buildGuardedRawFileUrl,
  createCapabilityRunner,
  createGuardedWorkbenchSdk,
  wrapGuardedEditorExtensionsApi,
  type GuardedCapabilityRunner,
} from './workbench-sdk-guard';

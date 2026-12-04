/**
 * @file 导出工作台主进程 IPC 的可信来源守卫原语。
 * @implementation 复导出无 Electron 运行期依赖的来源校验函数，供主进程组合入口与宿主模块统一复用。
 * @updated 2026-12-03T22:48:00-06:00
 */
export {
  createTrustedIpcGuard,
  createTrustedSenderPredicate,
  isTrustedMainFrameSender,
} from './trusted-ipc-guard.mjs';

/**
 * @file extensions 领域模块根出口。
 * @implementation 统一向 HTTP 路由及其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  createExtensionService,
  publicExtension,
  publicPreviewEntries,
  type ExtensionServiceOptions,
} from './service.js';

/**
 * @file 导出宿主服务容器纯 Port 类型与容器工厂。
 * @implementation 作为 server/modules/plugins/host-services 子目录公共入口，保持零跨模块导入。
 * @updated 2026-12-17T04:05:00-08:00
 */
export * from './types.js';
export { createHostServiceContainer, type CreateHostServiceContainerOptions } from './container.js';

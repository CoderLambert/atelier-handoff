/**
 * @file 插件 Worker SDK 对 shared/security/url-guard 的受控单层桥接导出。
 * @implementation 通过单层相对路径引入 shared/security/url-guard，满足 shared/plugins 边界与禁止深层相对路径约束。
 * @updated 2026-12-26T01:56:00-08:00
 */
export {
  isCloudMetadataIpOrHost,
  isIpLiteralHost,
  isLoopbackOrLocalhostHost,
} from '../security/url-guard.js';

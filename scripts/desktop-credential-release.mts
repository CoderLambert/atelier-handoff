/**
 * @file 声明每个桌面发行目标所需的系统钥匙环原生模块。
 * @implementation Linux 打包和跨平台预览共同核对原生包名、绑定文件和许可证。
 * @updated 2026-11-29T01:52:00+08:00
 */
export const keyringPackage = '@napi-rs/keyring';
export const keyringNativeTargets = {
  'linux-x64': {
    name: '@napi-rs/keyring-linux-x64-gnu',
    binding: 'keyring.linux-x64-gnu.node',
  },
  'win32-x64': {
    name: '@napi-rs/keyring-win32-x64-msvc',
    binding: 'keyring.win32-x64-msvc.node',
  },
  'darwin-arm64': {
    name: '@napi-rs/keyring-darwin-arm64',
    binding: 'keyring.darwin-arm64.node',
  },
} as const;
export const keyringNativeLicense = 'LICENSE.third-party.md';

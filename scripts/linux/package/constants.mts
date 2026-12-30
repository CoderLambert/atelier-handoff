/**
 * @file Linux 发布包构建常量与固定版本/许可哈希清单。
 * @implementation 集中声明 Electron、ORM、SQLite、Node 许可、Shunt 网关二进制与文件过滤规则。
 * @updated 2026-12-29T18:46:00-08:00
 */
export const ELECTRON_VERSION = '45.4.1';
export const ORM_VERSION = '0.45.4';
// npm omits the Apache text; upstream tag 0.45.4 resolves to this commit.
export const ORM_LICENSE = {
  sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
  source:
    'https://raw.githubusercontent.com/drizzle-team/drizzle-orm/eab8bedbb65d5429c54e612ddbd88aa23091d398/LICENSE',
};
export const SQLITE_DRIVER_VERSION = '13.2.0';
export const SQLITE_NATIVE_BINDING = 'prebuilds/linux-x64.node';
// LICENSE from the official Node 26.13.1 distribution, never host /usr/share.
export const NODE_LICENSE_SHA256 =
  '8e603aa87c70d36e497004f0dec63111511cb61b7d65ace12e10ea791599286c';
// Audited GitHub Release asset: shunt-linux-x64 v0.66.2, x86_64-unknown-linux-gnu.
// This binary identity is pinned by SHA-256 from release SHA256SUMS.
export const SHUNT = {
  name: 'shunt-gateway',
  version: '0.66.2',
  path: 'resources/shunt/shunt',
  sha256: '13f6edc78adbc5f01f3204671953824b31d73535a78af01bdb5cf6a092cd076f',
  platform: 'linux',
  arch: 'x64',
  license: 'MIT OR Apache-2.0',
  attribution: 'Copyright (c) 2026 Passion Factory',
  source: {
    repository: 'https://github.com/pleaseai/shunt',
    tag: 'v0.66.2',
    commit: '3b2badce8521d519cad1c43804794f4d42e0e183',
  },
};
// Byte-for-byte copies from that pinned source, kept alongside npm supplements.
export const SHUNT_LICENSES = [
  {
    name: 'LICENSE-MIT',
    sha256: '00911484ad05ce7ea922b07e44b44c4076a75f1a3832fa2f56628783ded56c9b',
  },
  {
    name: 'LICENSE-APACHE',
    sha256: 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
  },
];
export const DEFAULT_EPOCH = 1795132800; // 2026-11-20T00:00:00Z
export const NATIVE_CLI = '@anthropic-ai/claude-agent-sdk-linux-x64';
export const FORBIDDEN_DIRECTORIES = new Set([
  'node_modules',
  'test',
  'tests',
  '__tests__',
  'spec',
  'example',
  'examples',
  'benchmark',
  'benchmarks',
  'bench',
  'docs',
  'doc',
  'coverage',
  '.data',
]);
export const LICENSE_NAME = /^(?:licen[cs]e|copying|notice|copyright)(?:[.-].*)?$/i;
export const PLAYWRIGHT_NOTICE = /^(?:ThirdPartyNotices\.txt|lib\/[^/]+\.LICENSE)$/;
export const CONFIG_NAME =
  /^\.?(?:tsconfig|eslint|prettier|prettierrc|oxfmt|oxfmtrc|oxlint|oxlintrc|rollup|webpack|vite|vitest|jest|gulp|grunt|babel)(?:[.-]|$)/i;
export const RELEASE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.json', '.node', '.wasm']);
export const RENDERER_EXTENSIONS = [
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.svg',
  '.png',
  '.webp',
  '.jpg',
  '.jpeg',
  '.woff',
  '.woff2',
  '.ttf',
  '.ico',
];
export const EXAMPLE_EXTENSIONS = [
  '.pdf',
  '.txt',
  '.md',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.svg',
  '.csv',
];
export const ELECTRON_FILES = [
  'electron',
  'chrome-sandbox',
  'chrome_crashpad_handler',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'icudtl.dat',
  'libffmpeg.so',
  'libvk_swiftshader.so',
  'libvulkan.so.1',
  'resources.pak',
  'snapshot_blob.bin',
  'v8_context_snapshot.bin',
  'vk_swiftshader_icd.json',
  'LICENSE',
  'LICENSES.chromium.html',
  'version',
];
export const SUPPLEMENTAL_LICENSES = [
  `drizzle-orm-${ORM_VERSION}`,
  'fastdom-1.0.12',
  'react-remove-scroll-bar-2.3.8',
  'rehype-katex-7.0.1',
  'remark-math-6.0.0',
  'standardwebhooks-1.1.1',
  'strictdom-1.0.1',
];

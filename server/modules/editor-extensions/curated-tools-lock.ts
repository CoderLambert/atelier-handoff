/**
 * @file 维护服务端编译期精品 LSP 工具锁表（离线强校验、支持多平台预编译直装与运行时引导）。
 * @implementation 驻留于 server/modules/editor-extensions/（零进入前端主包，随服务端编译进入发行产物），涵盖 22 个精品 LSP 服务与官方白名单产物元数据。
 * @updated 2026-12-22T04:47:00-08:00
 */
import type { ReleaseArtifactSpec } from './release-installer.js';

export type CuratedInstallChannel =
  | 'npm-tarball'
  | 'native-release'
  | 'toolchain-fallback'
  | 'system-runtime';

export type PlatformArchKey =
  | 'darwin-arm64'
  | 'darwin-x64'
  | 'linux-x64'
  | 'linux-arm64'
  | 'win32-x64';

export interface CuratedRuntimeGuidance {
  readonly requirement: string;
  readonly commands: Readonly<Record<'darwin' | 'linux' | 'win32', string>>;
  readonly docsUrl: string;
}

export interface CuratedToolLockEntry {
  readonly extensionId: string;
  readonly lspServerId: string;
  readonly installChannel: CuratedInstallChannel;
  readonly version: string;
  readonly homepage: string;
  readonly license: string;
  readonly npmPackage?: {
    readonly packageName: string;
    readonly binName: string;
    readonly entryRelativePath?: string;
  };
  readonly artifacts?: Readonly<Partial<Record<PlatformArchKey, ReleaseArtifactSpec>>>;
  readonly toolchain?: {
    readonly kind: 'go' | 'uv';
    readonly packageSpec: string;
    readonly binaryName: string;
  };
  readonly runtimeGuidance?: CuratedRuntimeGuidance;
}

export const CURATED_TOOLS_LOCK: readonly CuratedToolLockEntry[] = [
  {
    extensionId: 'lsp.typescript',
    lspServerId: 'typescript',
    installChannel: 'npm-tarball',
    version: '4.3.4',
    homepage: 'https://github.com/typescript-language-server/typescript-language-server',
    license: 'Apache-2.0',
    npmPackage: {
      packageName: 'typescript-language-server',
      binName: 'typescript-language-server',
      entryRelativePath: 'lib/cli.mjs',
    },
  },
  {
    extensionId: 'lsp.tailwindcss',
    lspServerId: 'tailwindcss',
    installChannel: 'npm-tarball',
    version: '0.14.16',
    homepage: 'https://github.com/tailwindlabs/tailwindcss-intellisense',
    license: 'MIT',
    npmPackage: {
      packageName: '@tailwindcss/language-server',
      binName: 'tailwindcss-language-server',
      entryRelativePath: 'bin/tailwindcss-language-server',
    },
  },
  {
    extensionId: 'lsp.python',
    lspServerId: 'python',
    installChannel: 'npm-tarball',
    version: '1.1.399',
    homepage: 'https://github.com/microsoft/pyright',
    license: 'MIT',
    npmPackage: {
      packageName: 'pyright',
      binName: 'pyright-langserver',
      entryRelativePath: 'langserver.index.js',
    },
  },
  {
    extensionId: 'lsp.ruff',
    lspServerId: 'ruff',
    installChannel: 'native-release',
    version: '0.11.4',
    homepage: 'https://github.com/astral-sh/ruff',
    license: 'MIT',
    toolchain: { kind: 'uv', packageSpec: 'ruff==0.11.4', binaryName: 'ruff' },
    artifacts: {
      'darwin-arm64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-aarch64-apple-darwin.tar.gz',
        sha256: '55a555097986e7cf0f84ce564f1638ac1da23eddf76d4b1b47489f3922cf8ae4',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'darwin-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-apple-darwin.tar.gz',
        sha256: '744d62f6d3b35b8a01c5e4d08cc8a61dba28d289747f20cf38d4945e152b9b5e',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'linux-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-unknown-linux-gnu.tar.gz',
        sha256: '69b9d9228ecadcffec970976e7d5c989064c2129ab03e606b3f96e588bcc1ffc',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'linux-arm64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-aarch64-unknown-linux-gnu.tar.gz',
        sha256: '6fbc86c6668dbf910d95722e15d0504e1dc40b4ed0a0270ed1d25d43e44aea80',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'win32-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-pc-windows-msvc.zip',
        sha256: 'b8b64b08a371e195fd76a9a4f38d30de9ca3c0151eea776d55c53324c3de4ea4',
        format: 'zip',
        binaryRelativePath: 'ruff.exe',
      },
    },
  },
  {
    extensionId: 'lsp.go',
    lspServerId: 'go',
    installChannel: 'toolchain-fallback',
    version: '0.18.1',
    homepage: 'https://pkg.go.dev/golang.org/x/tools/gopls',
    license: 'BSD-3-Clause',
    toolchain: {
      kind: 'go',
      packageSpec: 'golang.org/x/tools/gopls@v0.18.1',
      binaryName: 'gopls',
    },
    runtimeGuidance: {
      requirement: 'Go 1.22+',
      commands: {
        darwin: 'brew install go && go install golang.org/x/tools/gopls@latest',
        linux: 'sudo apt install -y golang-go && go install golang.org/x/tools/gopls@latest',
        win32: 'winget install GoLang.Go && go install golang.org/x/tools/gopls@latest',
      },
      docsUrl: 'https://go.dev/dl/',
    },
  },
  {
    extensionId: 'lsp.rust',
    lspServerId: 'rust',
    installChannel: 'native-release',
    version: '2025-03-31',
    homepage: 'https://github.com/rust-lang/rust-analyzer',
    license: 'MIT OR Apache-2.0',
    artifacts: {
      'darwin-arm64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-aarch64-apple-darwin.gz',
        sha256: 'ea1377e29560c2f139c3c7cddd286558b281a261ba6bbdfdb550e35c7be51fe2',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'darwin-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-apple-darwin.gz',
        sha256: '8a6016462a8aa9d33e764792e3653ca4f88066bfdaf60730e7986d51e73468e7',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'linux-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-unknown-linux-gnu.gz',
        sha256: '1df55b2fab3da2e73d0e33ddc2af12c55fa44093efe7f324a167572235d4440e',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'linux-arm64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-aarch64-unknown-linux-gnu.gz',
        sha256: 'f4636df7e101551e055b9cda39e3b23731f9b356151bc66030ea414e9a670c00',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'win32-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-pc-windows-msvc.zip',
        sha256: 'e464d7d0eef8f2197124c627078cd8bab323991de152bc2f5efa55c775faadaf',
        format: 'zip',
        binaryRelativePath: 'rust-analyzer.exe',
      },
    },
  },
  {
    extensionId: 'lsp.html',
    lspServerId: 'html',
    installChannel: 'npm-tarball',
    version: '4.10.0',
    homepage: 'https://github.com/hrsh7th/vscode-langservers-extracted',
    license: 'MIT',
    npmPackage: {
      packageName: 'vscode-langservers-extracted',
      binName: 'vscode-html-language-server',
      entryRelativePath: 'bin/vscode-html-language-server',
    },
  },
  {
    extensionId: 'lsp.css',
    lspServerId: 'css',
    installChannel: 'npm-tarball',
    version: '4.10.0',
    homepage: 'https://github.com/hrsh7th/vscode-langservers-extracted',
    license: 'MIT',
    npmPackage: {
      packageName: 'vscode-langservers-extracted',
      binName: 'vscode-css-language-server',
      entryRelativePath: 'bin/vscode-css-language-server',
    },
  },
  {
    extensionId: 'lsp.json',
    lspServerId: 'json',
    installChannel: 'npm-tarball',
    version: '4.10.0',
    homepage: 'https://github.com/hrsh7th/vscode-langservers-extracted',
    license: 'MIT',
    npmPackage: {
      packageName: 'vscode-langservers-extracted',
      binName: 'vscode-json-language-server',
      entryRelativePath: 'bin/vscode-json-language-server',
    },
  },
  {
    extensionId: 'lsp.yaml',
    lspServerId: 'yaml',
    installChannel: 'npm-tarball',
    version: '1.17.0',
    homepage: 'https://github.com/redhat-developer/yaml-language-server',
    license: 'MIT',
    npmPackage: {
      packageName: 'yaml-language-server',
      binName: 'yaml-language-server',
      entryRelativePath: 'bin/yaml-language-server',
    },
  },
  {
    extensionId: 'lsp.clangd',
    lspServerId: 'clangd',
    installChannel: 'native-release',
    version: '19.1.2',
    homepage: 'https://github.com/clangd/clangd',
    license: 'Apache-2.0 WITH LLVM-exception',
    artifacts: {
      'darwin-arm64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-mac-19.1.2.zip',
        sha256: 'd3b329b3f58602c57ca6501d255147af1bccad3691b1cb0c12c258fcd2da1be3',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'darwin-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-mac-19.1.2.zip',
        sha256: 'd3b329b3f58602c57ca6501d255147af1bccad3691b1cb0c12c258fcd2da1be3',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'linux-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-linux-19.1.2.zip',
        sha256: '7c09614eff857d590e4502ef516f035ff94cfb8b795de14ece5afbc53a206caf',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'win32-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-windows-19.1.2.zip',
        sha256: '5b6ceb0f85d63fa0c2c9aab31c29bebd41dc11da1f160ef21bc2fea93270a20d',
        format: 'zip',
        binaryRelativePath: 'bin/clangd.exe',
        stripComponents: 1,
      },
    },
  },
  {
    extensionId: 'lsp.java',
    lspServerId: 'java',
    installChannel: 'system-runtime',
    version: '1.45.0',
    homepage: 'https://github.com/eclipse-jdtls/eclipse.jdt.ls',
    license: 'EPL-2.0',
    runtimeGuidance: {
      requirement: 'JDK 17+ & jdtls',
      commands: {
        darwin: 'brew install openjdk@21 jdtls',
        linux: 'sudo apt install -y openjdk-21-jdk',
        win32: 'winget install EclipseAdoptium.Temurin.21.JDK',
      },
      docsUrl: 'https://adoptium.net/',
    },
  },
  {
    extensionId: 'lsp.vue',
    lspServerId: 'vue',
    installChannel: 'npm-tarball',
    version: '2.2.8',
    homepage: 'https://github.com/vuejs/language-tools',
    license: 'MIT',
    npmPackage: {
      packageName: '@vue/language-server',
      binName: 'vue-language-server',
      entryRelativePath: 'bin/vue-language-server.js',
    },
  },
  {
    extensionId: 'lsp.svelte',
    lspServerId: 'svelte',
    installChannel: 'npm-tarball',
    version: '0.17.14',
    homepage: 'https://github.com/sveltejs/language-tools',
    license: 'MIT',
    npmPackage: {
      packageName: 'svelte-language-server',
      binName: 'svelteserver',
      entryRelativePath: 'bin/server.js',
    },
  },
  {
    extensionId: 'lsp.zig',
    lspServerId: 'zig',
    installChannel: 'native-release',
    version: '0.14.0',
    homepage: 'https://github.com/zigtools/zls',
    license: 'MIT',
    artifacts: {
      'darwin-arm64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-aarch64-macos.tar.xz',
        sha256: 'dfb627e1f9603583678f552d8035a12dce878215c0a507b32d6f1b9d074d6c4d',
        format: 'tar.xz',
        binaryRelativePath: 'zls',
      },
      'darwin-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-macos.tar.xz',
        sha256: 'baee69e4645deeccb42970b4a01f573592209dc1cf72e32893c59ca06af511dc',
        format: 'tar.xz',
        binaryRelativePath: 'zls',
      },
      'linux-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-linux.tar.xz',
        sha256: '661f8d402ba3dc9b04b6e9bc3026495be7b838d2f18d148db2bd98bd699c1360',
        format: 'tar.xz',
        binaryRelativePath: 'zls',
      },
      'linux-arm64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-aarch64-linux.tar.xz',
        sha256: 'd85f4679af3961db149ead8a355eab4652c3e738eecaad69174cab5f1a1196cc',
        format: 'tar.xz',
        binaryRelativePath: 'zls',
      },
      'win32-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-windows.zip',
        sha256: '10bb73102bab4d2fa9fd00ef48ad84ff2332b91e7fc449de751676367fe7dfd2',
        format: 'zip',
        binaryRelativePath: 'zls.exe',
      },
    },
  },
  {
    extensionId: 'lsp.toml',
    lspServerId: 'toml',
    installChannel: 'native-release',
    version: '0.9.3',
    homepage: 'https://github.com/tamasfe/taplo',
    license: 'MIT',
    artifacts: {
      'darwin-arm64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-full-darwin-aarch64.gz',
        sha256: '0fb943582243a67520b06328a86979d5969fb7236066bf80876deae8fdda3a70',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'darwin-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-full-darwin-x86_64.gz',
        sha256: 'ef7d77acd988d5b5765fddb8c57e24c82d560b1a57529177626b6ffce1605673',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'linux-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-full-linux-x86_64.gz',
        sha256: '71d655dc3f69ce30454cfade92fdbe846c0ba4aa3afa68f3ff0d216966d0d3c2',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'linux-arm64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-full-linux-aarch64.gz',
        sha256: '404f8a7992f7702fd145d80c9791d482d431b42ee7445d498e812da139d3997e',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'win32-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-full-windows-x86_64.zip',
        sha256: '8e24648e698cb5c6443de240c36a82287d00cd5b98406f6cb18b06d9ddd46ba6',
        format: 'zip',
        binaryRelativePath: 'taplo.exe',
      },
    },
  },
  {
    extensionId: 'lsp.lua',
    lspServerId: 'lua',
    installChannel: 'native-release',
    version: '3.13.9',
    homepage: 'https://github.com/LuaLS/lua-language-server',
    license: 'MIT',
    artifacts: {
      'darwin-arm64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-darwin-arm64.tar.gz',
        sha256: '2ac04c39457a3d339876e88e0e0baff8183f610c48a5bfae5c437a0aa2d3b289',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'darwin-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-darwin-x64.tar.gz',
        sha256: '14e4558a2b7bf27d81a78a0559f91113abe73f01fc6cde77b3ccca713e3e22a7',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'linux-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-linux-x64.tar.gz',
        sha256: '17642b2154446c0a15c7f6d335242f071d6910ce1e76c7cd95a29b64dfae1348',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'linux-arm64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-linux-arm64.tar.gz',
        sha256: '0857343d82cdbc01ce2ed56b548358ec90c351f2d0db28c567d1198d531018df',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'win32-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-win32-x64.zip',
        sha256: '27e1a8ee603f8ca0f7db2b585aee2a7720616b98a9107bd2631e9fc685ba3553',
        format: 'zip',
        binaryRelativePath: 'bin/lua-language-server.exe',
      },
    },
  },
  {
    extensionId: 'lsp.prisma',
    lspServerId: 'prisma',
    installChannel: 'npm-tarball',
    version: '6.5.0',
    homepage: 'https://github.com/prisma/language-tools',
    license: 'Apache-2.0',
    npmPackage: {
      packageName: '@prisma/language-server',
      binName: 'prisma-language-server',
      entryRelativePath: 'dist/bin.js',
    },
  },
  {
    extensionId: 'lsp.bash',
    lspServerId: 'bash',
    installChannel: 'npm-tarball',
    version: '5.4.3',
    homepage: 'https://github.com/bash-lsp/bash-language-server',
    license: 'MIT',
    npmPackage: {
      packageName: 'bash-language-server',
      binName: 'bash-language-server',
      entryRelativePath: 'out/cli.js',
    },
  },
  {
    extensionId: 'lsp.dockerfile',
    lspServerId: 'dockerfile',
    installChannel: 'npm-tarball',
    version: '0.13.0',
    homepage: 'https://github.com/rcjsuen/dockerfile-language-server',
    license: 'MIT',
    npmPackage: {
      packageName: 'dockerfile-language-server-nodejs',
      binName: 'docker-langserver',
      entryRelativePath: 'lib/server.js',
    },
  },
  {
    extensionId: 'lsp.markdown',
    lspServerId: 'markdown',
    installChannel: 'native-release',
    version: '2024-12-18',
    homepage: 'https://github.com/artempyanykh/marksman',
    license: 'MIT',
    artifacts: {
      'darwin-arm64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-macos',
        sha256: '7e18803966231a33ee107d0d26f69b41f2f0dc1332c52dd9729c2e29fb77be83',
        format: 'raw',
        binaryRelativePath: 'marksman',
      },
      'darwin-x64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-macos',
        sha256: '7e18803966231a33ee107d0d26f69b41f2f0dc1332c52dd9729c2e29fb77be83',
        format: 'raw',
        binaryRelativePath: 'marksman',
      },
      'linux-x64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-linux-x64',
        sha256: 'b9cb666c643dfd9b699811fdfc445ed4c56be65c1d878c21d46847f0d7b0e475',
        format: 'raw',
        binaryRelativePath: 'marksman',
      },
      'linux-arm64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-linux-arm64',
        sha256: 'b8d6972a56f3f9b7bbbf7c77ef8998e3b66fa82fb03c01398e224144486c9e73',
        format: 'raw',
        binaryRelativePath: 'marksman',
      },
      'win32-x64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman.exe',
        sha256: '39de9df039c8b0d627ac5918a9d8792ad20fc49e2461d1f5c906975c016799ec',
        format: 'raw',
        binaryRelativePath: 'marksman.exe',
      },
    },
  },
  {
    extensionId: 'lsp.kotlin',
    lspServerId: 'kotlin',
    installChannel: 'system-runtime',
    version: '1.3.13',
    homepage: 'https://github.com/fwcd/kotlin-language-server',
    license: 'MIT',
    runtimeGuidance: {
      requirement: 'JDK 17+ & kotlin-language-server',
      commands: {
        darwin: 'brew install openjdk@21 kotlin-language-server',
        linux: 'sudo apt install -y openjdk-21-jdk',
        win32: 'winget install EclipseAdoptium.Temurin.21.JDK',
      },
      docsUrl: 'https://github.com/fwcd/kotlin-language-server/releases',
    },
  },
] as const;

const LOCK_BY_EXTENSION_ID = new Map<string, CuratedToolLockEntry>(
  CURATED_TOOLS_LOCK.map((entry) => [entry.extensionId, entry]),
);

export function listCuratedToolLockEntries(): readonly CuratedToolLockEntry[] {
  return CURATED_TOOLS_LOCK;
}

export function getCuratedToolLockEntry(extensionId: string): CuratedToolLockEntry | undefined {
  return LOCK_BY_EXTENSION_ID.get(extensionId);
}

export function resolveCuratedReleaseArtifact(
  extensionId: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): ReleaseArtifactSpec | null {
  const entry = LOCK_BY_EXTENSION_ID.get(extensionId);
  if (!entry || !entry.artifacts) return null;
  const key = `${platform}-${arch}` as PlatformArchKey;
  return entry.artifacts[key] ?? null;
}

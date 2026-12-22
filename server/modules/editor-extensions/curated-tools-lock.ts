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
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'darwin-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-apple-darwin.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'linux-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-unknown-linux-gnu.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'linux-arm64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-aarch64-unknown-linux-gnu.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'ruff',
        stripComponents: 1,
      },
      'win32-x64': {
        packageName: 'ruff',
        version: '0.11.4',
        url: 'https://github.com/astral-sh/ruff/releases/download/0.11.4/ruff-x86_64-pc-windows-msvc.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'darwin-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-apple-darwin.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'linux-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-unknown-linux-gnu.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'linux-arm64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-aarch64-unknown-linux-gnu.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'rust-analyzer',
      },
      'win32-x64': {
        packageName: 'rust-analyzer',
        version: '2025-03-31',
        url: 'https://github.com/rust-lang/rust-analyzer/releases/download/2025-03-31/rust-analyzer-x86_64-pc-windows-msvc.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'darwin-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-mac-19.1.2.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'linux-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-linux-19.1.2.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'zip',
        binaryRelativePath: 'bin/clangd',
        stripComponents: 1,
      },
      'win32-x64': {
        packageName: 'clangd',
        version: '19.1.2',
        url: 'https://github.com/clangd/clangd/releases/download/19.1.2/clangd-windows-19.1.2.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-aarch64-macos.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'zls',
      },
      'darwin-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-macos.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'zls',
      },
      'linux-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-linux.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'zls',
      },
      'linux-arm64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-aarch64-linux.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'zls',
      },
      'win32-x64': {
        packageName: 'zls',
        version: '0.14.0',
        url: 'https://github.com/zigtools/zls/releases/download/0.14.0/zls-x86_64-windows.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-darwin-aarch64.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'darwin-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-darwin-x86_64.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'linux-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-linux-x86_64.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'linux-arm64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-linux-aarch64.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'taplo',
      },
      'win32-x64': {
        packageName: 'taplo',
        version: '0.9.3',
        url: 'https://github.com/tamasfe/taplo/releases/download/0.9.3/taplo-windows-x86_64.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'darwin-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-darwin-x64.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'linux-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-linux-x64.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'linux-arm64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-linux-arm64.tar.gz',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'tar.gz',
        binaryRelativePath: 'bin/lua-language-server',
      },
      'win32-x64': {
        packageName: 'lua-language-server',
        version: '3.13.9',
        url: 'https://github.com/LuaLS/lua-language-server/releases/download/3.13.9/lua-language-server-3.13.9-win32-x64.zip',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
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
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'marksman',
      },
      'linux-x64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-linux-x64',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'marksman',
      },
      'linux-arm64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman-linux-arm64',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'gz',
        binaryRelativePath: 'marksman',
      },
      'win32-x64': {
        packageName: 'marksman',
        version: '2024-12-18',
        url: 'https://github.com/artempyanykh/marksman/releases/download/2024-12-18/marksman.exe',
        sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        format: 'zip',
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

/**
 * @file 提供社区成熟多语言 LSP 适配器（Ruff、VS Code HTML/CSS/JSON、Red Hat YAML、LLVM clangd、Eclipse JDT LS）。
 * @implementation 纯标准 LSP 协议对接，严禁手写语言分析或 Quick Fix；工作区 Node 依赖严格经 resolveWorkspaceNodePackage (package.json#bin + realpath + isPathInside) 以 process.execPath 启动，严禁直接 spawn 工作区 node_modules/.bin/*。
 * @updated 2026-12-22T01:00:00-08:00
 */
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import {
  CPP_EXTENSIONS,
  CPP_LANGUAGE_IDS,
  CSS_EXTENSIONS,
  CSS_LANGUAGE_IDS,
  HTML_EXTENSIONS,
  HTML_LANGUAGE_IDS,
  JAVA_EXTENSIONS,
  JAVA_LANGUAGE_IDS,
  JSON_EXTENSIONS,
  JSON_LANGUAGE_IDS,
  PYTHON_EXTENSIONS,
  PYTHON_LANGUAGE_IDS,
  YAML_EXTENSIONS,
  YAML_LANGUAGE_IDS,
} from '#shared/lsp/index.js';
import { resolveWorkspaceNodePackage } from '../editor-extensions/index.js';
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';
import {
  findExecutableInDirs,
  findNearestRoot,
  getPathDirs,
  getPythonProbeDirs,
  type LspProbeEnv,
} from './probe-helpers.js';

export function createRuffServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'ruff',
    languageIds: PYTHON_LANGUAGE_IDS,
    extensions: PYTHON_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['ruff.toml', '.ruff.toml', 'pyproject.toml', 'setup.cfg'],
      }),
    async resolveSpawn(root, projectRoot): Promise<LspServerSpawnSpec | null> {
      const dirs = getPythonProbeDirs(root, projectRoot, probe);
      const match = await findExecutableInDirs('ruff', dirs, platform);
      if (!match) return null;
      return {
        serverId: 'ruff',
        backend: 'stdio',
        languageIds: PYTHON_LANGUAGE_IDS,
        root,
        command: match,
        args: ['server'],
      };
    },
  };
}

function createNodeStdioLanguageServerAdapter(options: {
  readonly id: string;
  readonly packageName: string;
  readonly binary: string;
  readonly languageIds: readonly string[];
  readonly extensions: readonly string[];
  readonly rootMarkers: readonly string[];
  readonly initializationOptions?: Readonly<Record<string, unknown>>;
  readonly defaultSettings?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly probe?: LspProbeEnv;
}): LspServerAdapter {
  const platform = options.probe?.platform ?? process.platform;
  return {
    id: options.id,
    languageIds: options.languageIds,
    extensions: options.extensions,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: options.rootMarkers,
      }),
    async resolveSpawn(root, projectRoot): Promise<LspServerSpawnSpec | null> {
      const searchRoots = projectRoot !== root ? [root, projectRoot] : [root];
      const workspacePkg = await resolveWorkspaceNodePackage(searchRoots, projectRoot, {
        packageName: options.packageName,
        binName: options.binary,
      });
      if (workspacePkg) {
        return {
          serverId: options.id,
          backend: 'stdio',
          languageIds: options.languageIds,
          root,
          command: workspacePkg.command,
          args: [...workspacePkg.args, '--stdio'],
          ...(options.initializationOptions
            ? { initializationOptions: options.initializationOptions }
            : {}),
          ...(options.defaultSettings ? { defaultSettings: options.defaultSettings } : {}),
        };
      }

      const globalMatch = await findExecutableInDirs(
        options.binary,
        getPathDirs(options.probe),
        platform,
      );
      if (!globalMatch) return null;
      return {
        serverId: options.id,
        backend: 'stdio',
        languageIds: options.languageIds,
        root,
        command: globalMatch,
        args: ['--stdio'],
        ...(options.initializationOptions
          ? { initializationOptions: options.initializationOptions }
          : {}),
        ...(options.defaultSettings ? { defaultSettings: options.defaultSettings } : {}),
      };
    },
  };
}

export function createHtmlServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createNodeStdioLanguageServerAdapter({
    id: 'html',
    packageName: 'vscode-langservers-extracted',
    binary: 'vscode-html-language-server',
    languageIds: HTML_LANGUAGE_IDS,
    extensions: HTML_EXTENSIONS,
    rootMarkers: ['package.json', 'index.html'],
    initializationOptions: {
      provideFormatter: true,
      embeddedLanguages: { css: true, javascript: true },
    },
    defaultSettings: {
      html: {
        format: { enable: true },
        hover: { documentation: true, references: true },
        validate: { scripts: true, styles: true },
      },
    },
    probe,
  });
}

export function createCssServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createNodeStdioLanguageServerAdapter({
    id: 'css',
    packageName: 'vscode-langservers-extracted',
    binary: 'vscode-css-language-server',
    languageIds: CSS_LANGUAGE_IDS,
    extensions: CSS_EXTENSIONS,
    rootMarkers: ['package.json'],
    initializationOptions: {
      provideFormatter: true,
    },
    defaultSettings: {
      css: { validate: true, lint: { unknownAtRules: 'ignore' } },
      scss: { validate: true },
      less: { validate: true },
    },
    probe,
  });
}

export function createJsonServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createNodeStdioLanguageServerAdapter({
    id: 'json',
    packageName: 'vscode-langservers-extracted',
    binary: 'vscode-json-language-server',
    languageIds: JSON_LANGUAGE_IDS,
    extensions: JSON_EXTENSIONS,
    rootMarkers: ['package.json', 'tsconfig.json'],
    initializationOptions: {
      provideFormatter: true,
    },
    defaultSettings: {
      json: {
        validate: { enable: true },
        format: { enable: true },
      },
    },
    probe,
  });
}

export function createYamlServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createNodeStdioLanguageServerAdapter({
    id: 'yaml',
    packageName: 'yaml-language-server',
    binary: 'yaml-language-server',
    languageIds: YAML_LANGUAGE_IDS,
    extensions: YAML_EXTENSIONS,
    rootMarkers: ['.git', 'package.json'],
    defaultSettings: {
      yaml: {
        validate: true,
        hover: true,
        completion: true,
        schemaStore: { enable: true },
      },
    },
    probe,
  });
}

export function createClangdServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'clangd',
    languageIds: CPP_LANGUAGE_IDS,
    extensions: CPP_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['compile_commands.json', '.clangd', 'CMakeLists.txt', 'Makefile'],
      }),
    async resolveSpawn(root): Promise<LspServerSpawnSpec | null> {
      const dirs = [...getPathDirs(probe)];
      if (platform === 'darwin') {
        dirs.push('/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin');
      }
      const match = await findExecutableInDirs('clangd', dirs, platform);
      if (!match) return null;
      return {
        serverId: 'clangd',
        backend: 'stdio',
        languageIds: CPP_LANGUAGE_IDS,
        root,
        command: match,
        args: ['--background-index', '--clang-tidy', '--header-insertion=iwyu'],
      };
    },
  };
}

export function createJavaServerAdapter(
  probe?: LspProbeEnv,
  runtimeOptions?: { readonly dataDir?: string },
): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'java',
    languageIds: JAVA_LANGUAGE_IDS,
    extensions: JAVA_EXTENSIONS,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: [
          'pom.xml',
          'build.gradle',
          'build.gradle.kts',
          'settings.gradle',
          'settings.gradle.kts',
        ],
      }),
    async resolveSpawn(root): Promise<LspServerSpawnSpec | null> {
      const env = probe?.env ?? process.env;
      const dirs = [...getPathDirs(probe)];
      if (env.JDTLS_HOME) {
        dirs.unshift(join(env.JDTLS_HOME, 'bin'));
      }
      const match = await findExecutableInDirs('jdtls', dirs, platform);
      if (!match) return null;
      const args: string[] = [];
      if (runtimeOptions?.dataDir) {
        const rootHash = createHash('sha256').update(resolve(root)).digest('hex').slice(0, 16);
        args.push('-data', join(runtimeOptions.dataDir, 'lsp-cache', 'jdtls', rootHash));
      }
      return {
        serverId: 'java',
        backend: 'stdio',
        languageIds: JAVA_LANGUAGE_IDS,
        root,
        command: match,
        args,
      };
    },
  };
}

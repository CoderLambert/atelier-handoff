/**
 * @file 提供社区成熟多语言 LSP 适配器（Ruff、VS Code HTML/CSS/JSON、Red Hat YAML、LLVM clangd、Eclipse JDT LS）。
 * @implementation 纯标准 LSP 协议对接，严禁手写语言分析或 Quick Fix；统一探测项目本地依赖、虚拟环境与系统 PATH，注入各社区 LSP 推荐默认配置。
 * @updated 2026-12-21T22:02:00-08:00
 */
import { join } from 'node:path';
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
import type { LspServerAdapter, LspServerSpawnSpec } from './types.js';
import {
  findExecutableInDirs,
  findNearestRoot,
  getPathDirs,
  getPythonProbeDirs,
  type LspProbeEnv,
} from './probe-helpers.js';

function getNodeAndPathProbeDirs(root: string, projectRoot: string, probe?: LspProbeEnv): string[] {
  const dirs = [join(root, 'node_modules', '.bin')];
  if (projectRoot !== root) {
    dirs.push(join(projectRoot, 'node_modules', '.bin'));
  }
  dirs.push(...getPathDirs(probe));
  return dirs;
}

export function createRuffServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  const platform = probe?.platform ?? process.platform;
  return {
    id: 'ruff',
    languageIds: PYTHON_LANGUAGE_IDS,
    extensions: PYTHON_EXTENSIONS,
    priority: 95,
    resolveRoot: (absoluteFilePath, projectRoot) =>
      findNearestRoot({
        absoluteFilePath,
        projectRoot,
        includeMarkers: ['ruff.toml', '.ruff.toml', 'pyproject.toml', 'setup.py', 'requirements.txt'],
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
  readonly binary: string;
  readonly languageIds: readonly string[];
  readonly extensions: readonly string[];
  readonly rootMarkers: readonly string[];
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
      const dirs = getNodeAndPathProbeDirs(root, projectRoot, options.probe);
      const match = await findExecutableInDirs(options.binary, dirs, platform);
      if (!match) return null;
      return {
        serverId: options.id,
        backend: 'stdio',
        languageIds: options.languageIds,
        root,
        command: match,
        args: ['--stdio'],
        ...(options.defaultSettings ? { defaultSettings: options.defaultSettings } : {}),
      };
    },
  };
}

export function createHtmlServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
  return createNodeStdioLanguageServerAdapter({
    id: 'html',
    binary: 'vscode-html-language-server',
    languageIds: HTML_LANGUAGE_IDS,
    extensions: HTML_EXTENSIONS,
    rootMarkers: ['package.json', 'index.html'],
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
    binary: 'vscode-css-language-server',
    languageIds: CSS_LANGUAGE_IDS,
    extensions: CSS_EXTENSIONS,
    rootMarkers: ['package.json'],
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
    binary: 'vscode-json-language-server',
    languageIds: JSON_LANGUAGE_IDS,
    extensions: JSON_EXTENSIONS,
    rootMarkers: ['package.json', 'tsconfig.json'],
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

export function createJavaServerAdapter(probe?: LspProbeEnv): LspServerAdapter {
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
      return {
        serverId: 'java',
        backend: 'stdio',
        languageIds: JAVA_LANGUAGE_IDS,
        root,
        command: match,
        args: [],
      };
    },
  };
}

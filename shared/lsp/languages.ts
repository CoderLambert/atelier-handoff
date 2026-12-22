/**
 * @file 维护前后端共享的 LSP 语言标识与文件扩展名映射契约。
 * @implementation 零 Node 依赖纯逻辑模块，供服务端 LSP 适配器注册表与前端 Monaco 桥接共同消费，覆盖 TS/JS、Python、Go、Rust、HTML/CSS/JSON、YAML、C/C++ 与 Java，消除语言白名单漂移。
 * @updated 2026-12-21T21:58:00-08:00
 */

export const TS_JS_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
] as const;

export const PYTHON_EXTENSIONS = ['.py', '.pyi'] as const;
export const GO_EXTENSIONS = ['.go'] as const;
export const RUST_EXTENSIONS = ['.rs'] as const;
export const HTML_EXTENSIONS = ['.html', '.htm'] as const;
export const CSS_EXTENSIONS = ['.css', '.scss', '.less'] as const;
export const JSON_EXTENSIONS = ['.json', '.jsonc'] as const;
export const YAML_EXTENSIONS = ['.yml', '.yaml'] as const;
export const CPP_EXTENSIONS = [
  '.c',
  '.h',
  '.cc',
  '.cpp',
  '.cxx',
  '.hh',
  '.hpp',
  '.hxx',
] as const;
export const JAVA_EXTENSIONS = ['.java'] as const;

export const TS_JS_LANGUAGE_IDS = [
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
] as const;
export const PYTHON_LANGUAGE_IDS = ['python'] as const;
export const GO_LANGUAGE_IDS = ['go'] as const;
export const RUST_LANGUAGE_IDS = ['rust'] as const;
export const HTML_LANGUAGE_IDS = ['html'] as const;
export const CSS_LANGUAGE_IDS = ['css', 'scss', 'less'] as const;
export const JSON_LANGUAGE_IDS = ['json', 'jsonc'] as const;
export const YAML_LANGUAGE_IDS = ['yaml'] as const;
export const CPP_LANGUAGE_IDS = ['c', 'cpp'] as const;
export const JAVA_LANGUAGE_IDS = ['java'] as const;

export const BACKEND_LSP_LANGUAGE_IDS = [
  ...TS_JS_LANGUAGE_IDS,
  ...PYTHON_LANGUAGE_IDS,
  ...GO_LANGUAGE_IDS,
  ...RUST_LANGUAGE_IDS,
  ...HTML_LANGUAGE_IDS,
  ...CSS_LANGUAGE_IDS,
  ...JSON_LANGUAGE_IDS,
  ...YAML_LANGUAGE_IDS,
  ...CPP_LANGUAGE_IDS,
  ...JAVA_LANGUAGE_IDS,
] as const;

export const MONACO_BACKEND_LSP_LANGUAGES = [
  'typescript',
  'javascript',
  'html',
  'css',
  'scss',
  'less',
  'json',
  'yaml',
  'python',
  'go',
  'rust',
  'c',
  'cpp',
  'java',
] as const;

const MONACO_BACKEND_LSP_LANGUAGE_SET = new Set<string>(MONACO_BACKEND_LSP_LANGUAGES);

const EXTENSION_TO_LSP_LANGUAGE_ID: Readonly<Record<string, string>> = {
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascriptreact',
  '.py': 'python',
  '.pyi': 'python',
  '.html': 'html',
  '.htm': 'html',
  '.css': 'css',
  '.scss': 'scss',
  '.less': 'less',
  '.json': 'json',
  '.jsonc': 'jsonc',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.go': 'go',
  '.rs': 'rust',
  '.c': 'c',
  '.h': 'c',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cxx': 'cpp',
  '.hh': 'cpp',
  '.hpp': 'cpp',
  '.hxx': 'cpp',
  '.java': 'java',
};

function extractLowerExtension(filePath: string): string {
  const normalized = filePath.trim();
  const slashIdx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  const base = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

export function resolveLspLanguageId(filePath: string): string | null {
  const ext = extractLowerExtension(filePath);
  if (!ext) return null;
  return EXTENSION_TO_LSP_LANGUAGE_ID[ext] ?? null;
}

export function isBackendLspSupported(filePath?: string, monacoLanguage?: string): boolean {
  if (monacoLanguage && MONACO_BACKEND_LSP_LANGUAGE_SET.has(monacoLanguage.trim().toLowerCase())) {
    return true;
  }
  if (filePath && resolveLspLanguageId(filePath) !== null) {
    return true;
  }
  return false;
}

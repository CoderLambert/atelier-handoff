/**
 * @file 插件 bundle 产物的模块路径注释、esbuild __commonJS/__esm 路径键与换行符规范化纯函数。
 * @implementation 将 CRLF 统一为 LF，并仅整行改写「以 ../ 回溯开头且包含 node_modules/」的 esbuild 模块路径注释与 __commonJS/__esm 方法属性键，截断为从首个 node_modules/ 段起算的路径，使产物与依赖物理位置和平台换行符无关；其余内容逐字保留。决策依据见 docs/decisions/2026-12-23-plugin-bundle-path-canonicalization.md。
 * @updated 2026-12-27T04:26:00-06:00
 */

const OUTSIDE_BASE_DEPS_COMMENT_RE = /^\/\/ ((?:\.\.\/)+\S*node_modules\/\S.*)$/gm;
const OUTSIDE_BASE_DEPS_WRAPPER_KEY_RE =
  /(^|[ \t,{])"((?:\.\.\/)+[^"\s]*node_modules\/[^"\s]+)"(\([^)]*\)\s*\{)/gm;

function truncateToNodeModules(path: string): string {
  return path.slice(path.indexOf('node_modules/'));
}

/**
 * 规范化 bundle 文本中基准目录之外的依赖路径注释与 __commonJS/__esm 包装键，并统一换行符为 LF。
 *
 * esbuild 的模块路径注释与 __commonJS/__esm 键均以构建工作目录为基准（JS API 经 absWorkingDir 固定为仓根），
 * 当依赖解析到基准目录之外（例如临时检出环境把 node_modules 放在仓库外）时，
 * 注释与对象方法键会携带 `../../../<位置>/node_modules/...` 回溯噪音。本函数将这两类整行路径截断到
 * 首个 `node_modules/` 段并归一化 `\r\n` 为 `\n`，保证相同依赖版本下产物在任意工作树与平台逐字节稳定。
 *
 * 仅匹配整行注释或整行方法键且要求同时含 `../` 回溯与 `node_modules/`，插件自身源码路径
 * （如 `examples/plugins/<name>/src/...`）、`// Built by ...` banner 及内联代码字符串不受影响。
 */
export function canonicalizeBundleModuleComments(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(OUTSIDE_BASE_DEPS_COMMENT_RE, (_match, path: string) => {
      return `// ${truncateToNodeModules(path)}`;
    })
    .replace(
      OUTSIDE_BASE_DEPS_WRAPPER_KEY_RE,
      (_match, indent: string, path: string, suffix: string) => {
        return `${indent}"${truncateToNodeModules(path)}"${suffix}`;
      },
    );
}

/**
 * @file 插件 bundle 产物的模块路径注释规范化纯函数。
 * @implementation 仅整行改写「以 ../ 回溯开头且包含 node_modules/」的 esbuild 模块路径注释，
 *  截断为从首个 node_modules/ 段起算的路径，使产物与依赖的物理安装位置无关；其余内容逐字保留。
 *  决策依据见 docs/decisions/2026-12-23-plugin-bundle-path-canonicalization.md。
 * @updated 2026-12-23T00:00:00+08:00
 */

const OUTSIDE_BASE_DEPS_COMMENT_RE = /^\/\/ ((?:\.\.\/)+\S*node_modules\/\S.*)$/gm;

/**
 * 规范化 bundle 文本中基准目录之外的依赖路径注释。
 *
 * esbuild 的模块路径注释以构建工作目录为基准（JS API 经 absWorkingDir 固定为仓根），
 * 当依赖解析到基准目录之外（例如临时检出环境把 node_modules 放在仓库外）时，
 * 注释会携带 `../../../<位置>/node_modules/...` 回溯噪音。本函数将这类注释截断到
 * 首个 `node_modules/` 段，保证相同依赖版本下产物逐字节稳定。
 *
 * 仅匹配整行注释且要求同时含 `../` 回溯与 `node_modules/`，插件自身源码路径
 * （如 `examples/plugins/<name>/src/...`）与 `// Built by ...` banner 不受影响。
 */
export function canonicalizeBundleModuleComments(text: string): string {
  return text.replace(OUTSIDE_BASE_DEPS_COMMENT_RE, (_match, path: string) => {
    return `// ${path.slice(path.indexOf('node_modules/'))}`;
  });
}

/**
 * @file 声明插件源码导入 .css 文本样式表时的 TypeScript 模块类型。
 * @implementation 配合 scripts/build-plugins.mts 的 esbuild CSS 文本加载器，允许 TSX 插件直接 import styles from './styles.css'。
 * @updated 2026-12-18T13:20:00+08:00
 */
declare module '*.css' {
  const cssText: string;
  export default cssText;
}

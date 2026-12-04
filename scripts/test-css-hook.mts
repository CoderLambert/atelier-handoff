/**
 * @file 为前端 Node 单元测试提供 CSS 空模块加载钩子。
 * @implementation 拦截 Node ESM 测试运行器对 .css 文件的静态导入，避免功能区根出口携带样式副作用时在纯 Node 环境中报错。
 * @updated 2026-12-04T05:50:00-06:00
 */
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (url.replace(/[?#].*$/, '').endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: 'export default {};' };
    }
    return nextLoad(url, context);
  },
});

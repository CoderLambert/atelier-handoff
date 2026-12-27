/**
 * @file 注入与卸载 Code Explorer IDE 插件的全局样式表。
 * @implementation 通过 STYLE_ATTR 去重挂载 pluginStylesText，并在插件 deactivate 时回收 <style> 节点。
 * @updated 2026-12-26T19:15:00-08:00
 */
import { pluginStylesText as stylesText } from '../styles';
import { PLUGIN_ID, STYLE_ATTR } from '../types';

export function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    existing?.remove();
  };
}

let cleanupStyles: (() => void) | null = null;

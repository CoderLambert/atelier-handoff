/**
 * @file 提供 Tier 2 受信宿主扩展的同源 React / ReactDOM 单实例虚拟 ESM 模块路由（/api/plugins/runtime-shims/*.mjs）。
 * @implementation 从宿主启动期挂载的 globalThis.__ATELIER_PLUGIN_RUNTIME__ 重导出标准 React Hooks、ReactDOM Portal/flushSync 原语与 JSX 工厂，避免双实例崩溃。
 * @updated 2026-12-17T21:45:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { ATELIER_PLUGIN_RUNTIME_GLOBAL } from '#shared/plugins/index.js';
import type { RouteHandler } from '../types.js';

const RUNTIME_GUARD = `const rt = globalThis[${JSON.stringify(ATELIER_PLUGIN_RUNTIME_GLOBAL)}];
if (!rt) {
  throw new Error('Atelier plugin React runtime bridge is not initialized.');
}
`;

const REACT_SHIM_SOURCE = `${RUNTIME_GUARD}const React = rt.React;
export default React;
export const {
  Children,
  Component,
  Fragment,
  Profiler,
  PureComponent,
  StrictMode,
  Suspense,
  act,
  cache,
  cloneElement,
  createContext,
  createElement,
  createRef,
  forwardRef,
  isValidElement,
  lazy,
  memo,
  startTransition,
  use,
  useActionState,
  useCallback,
  useContext,
  useDebugValue,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  version,
} = React;
`;

const JSX_RUNTIME_SHIM_SOURCE = `${RUNTIME_GUARD}const jsxRuntime = rt.jsxRuntime;
export default jsxRuntime;
export const { Fragment, jsx, jsxs } = jsxRuntime;
`;

const JSX_DEV_RUNTIME_SHIM_SOURCE = `${RUNTIME_GUARD}const jsxDevRuntime = rt.jsxDevRuntime ?? rt.jsxRuntime;
export default jsxDevRuntime;
export const Fragment = jsxDevRuntime.Fragment;
export const jsxDEV = jsxDevRuntime.jsxDEV ?? jsxDevRuntime.jsx;
export const jsx = jsxDevRuntime.jsx ?? jsxDevRuntime.jsxDEV;
export const jsxs = jsxDevRuntime.jsxs ?? jsxDevRuntime.jsxDEV;
`;

const REACT_DOM_SHIM_SOURCE = `${RUNTIME_GUARD}const ReactDOM = rt.ReactDOM;
if (!ReactDOM) {
  throw new Error('Atelier plugin ReactDOM runtime bridge is not initialized.');
}
export default ReactDOM;
export const {
  createPortal,
  flushSync,
  preconnect,
  prefetchDNS,
  preinit,
  preinitModule,
  preload,
  preloadModule,
  requestFormReset,
  unstable_batchedUpdates,
  useFormState,
  useFormStatus,
  version,
} = ReactDOM;
`;

const SHIM_SOURCES: Readonly<Record<string, string>> = {
  'react.mjs': REACT_SHIM_SOURCE,
  'react-dom.mjs': REACT_DOM_SHIM_SOURCE,
  'jsx-runtime.mjs': JSX_RUNTIME_SHIM_SOURCE,
  'jsx-dev-runtime.mjs': JSX_DEV_RUNTIME_SHIM_SOURCE,
};

export function createPluginRuntimeShimRoute(): RouteHandler {
  return ({ res, parts, method }) => {
    if (
      parts.length !== 4 ||
      parts[0] !== 'api' ||
      parts[1] !== 'plugins' ||
      parts[2] !== 'runtime-shims'
    ) {
      return false;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      throw new AppError('METHOD_NOT_ALLOWED', '插件运行时桥接模块仅支持只读访问。', 405);
    }
    const filename = parts[3] ?? '';
    const source = SHIM_SOURCES[filename];
    if (!source) {
      throw new AppError('NOT_FOUND', '未找到请求的插件运行时桥接模块。', 404);
    }
    const body = Buffer.from(source, 'utf8');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Content-Length', body.length);
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.writeHead(200);
    res.end(method === 'HEAD' ? undefined : body);
    return true;
  };
}

/**
 * @file 在主渲染进程启动期安装宿主单实例 React / ReactDOM 运行时桥接对象。
 * @implementation 将宿主打包的 React、ReactDOM 与 react/jsx-runtime 冻结挂载至 globalThis.__ATELIER_PLUGIN_RUNTIME__（只读不可配置），供 /api/plugins/runtime-shims/*.mjs 虚拟模块重导出。
 * @updated 2026-12-17T21:48:00+08:00
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import { ATELIER_PLUGIN_RUNTIME_GLOBAL, type AtelierPluginReactRuntime } from '@shared/plugins';

export function installAtelierPluginReactRuntime(
  target: Record<string, unknown> = globalThis as Record<string, unknown>,
): AtelierPluginReactRuntime {
  const existing = target[ATELIER_PLUGIN_RUNTIME_GLOBAL] as AtelierPluginReactRuntime | undefined;
  if (existing) return existing;

  const runtime: AtelierPluginReactRuntime = Object.freeze({
    React,
    ReactDOM,
    jsxRuntime,
    jsxDevRuntime: jsxRuntime,
  });

  Object.defineProperty(target, ATELIER_PLUGIN_RUNTIME_GLOBAL, {
    value: runtime,
    writable: false,
    enumerable: false,
    configurable: false,
  });

  return runtime;
}

/**
 * @file 提供内置服务端插件的一站式声明工厂（defineServerPlugin）。
 * @implementation 将插件 ID 与停用门禁/回收钩子绑定到 PluginLifecycleService，供各领域模块对称注册而无需耦合设置层。
 * @updated 2026-12-17T11:45:00+08:00
 */
import type { BuiltinPluginId } from '#shared/plugins/index.js';
import type { PluginLifecycleHooks, PluginLifecycleService } from './types.js';

export interface ServerPluginDefinition extends PluginLifecycleHooks {
  readonly id: BuiltinPluginId | string;
}

export function defineServerPlugin<const D extends ServerPluginDefinition>(definition: D): D {
  return definition;
}

export function bindServerPlugins(
  lifecycle: PluginLifecycleService,
  definitions: readonly ServerPluginDefinition[],
): () => void {
  const disposers = definitions.map((def) =>
    lifecycle.registerHooks(def.id, {
      checkDisable: def.checkDisable,
      onDisabled: def.onDisabled,
    }),
  );
  return () => {
    for (const dispose of disposers) dispose();
  };
}

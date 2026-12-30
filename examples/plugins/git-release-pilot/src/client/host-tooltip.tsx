/**
 * @file 为 git-release-pilot 插件子组件提供宿主 AppTooltip 原语访问器。
 * @implementation 在插件 activate 时注入 sdk.ui.components.Tooltip 并在 deactivate 时清理，统一使用宿主 Radix Tooltip 替代原生 title。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type React from 'react';
import type { ComponentType } from 'react';
import type { AtelierHostSDK, AtelierHostTooltipProps } from '@atelier/plugin-sdk';

let registeredTooltip: ComponentType<AtelierHostTooltipProps> | null = null;

export function setPluginHostTooltip(sdk: AtelierHostSDK): void {
  registeredTooltip = sdk.ui.components.Tooltip as ComponentType<AtelierHostTooltipProps>;
}

export function clearPluginHostTooltip(): void {
  registeredTooltip = null;
}

export function HostTooltip(props: AtelierHostTooltipProps) {
  const Tooltip = registeredTooltip;
  if (!Tooltip) return props.children as React.ReactElement;
  return <Tooltip {...props} />;
}

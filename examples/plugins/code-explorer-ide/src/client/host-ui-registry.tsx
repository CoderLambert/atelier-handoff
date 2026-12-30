/**
 * @file 为 Code Explorer IDE 子组件提供宿主 Checkbox 与 Textarea 原语访问器。
 * @implementation 在插件 activate 时注入 sdk.ui.components 并在 deactivate 时清理，避免深层组件重复透传 sdk 即可统一复用宿主控件。
 * @updated 2026-12-29T22:45:00-08:00
 */
import type React from 'react';
import type { ComponentType } from 'react';
import type {
  AtelierHostCheckboxProps,
  AtelierHostSDK,
  AtelierHostTextareaProps,
  AtelierHostTooltipProps,
} from '@atelier/plugin-sdk';

interface RegisteredHostControls {
  readonly Checkbox: ComponentType<AtelierHostCheckboxProps>;
  readonly Textarea: ComponentType<AtelierHostTextareaProps>;
  readonly Tooltip: ComponentType<AtelierHostTooltipProps>;
}

let registeredControls: RegisteredHostControls | null = null;

export function setCodeExplorerHostUi(sdk: AtelierHostSDK): void {
  registeredControls = {
    Checkbox: sdk.ui.components.Checkbox as ComponentType<AtelierHostCheckboxProps>,
    Textarea: sdk.ui.components.Textarea as ComponentType<AtelierHostTextareaProps>,
    Tooltip: sdk.ui.components.Tooltip as ComponentType<AtelierHostTooltipProps>,
  };
}

export function clearCodeExplorerHostUi(): void {
  registeredControls = null;
}

export function HostCheckbox(props: AtelierHostCheckboxProps) {
  const Checkbox = registeredControls?.Checkbox;
  if (!Checkbox) return null;
  return <Checkbox {...props} />;
}

export function HostTextarea(props: AtelierHostTextareaProps) {
  const Textarea = registeredControls?.Textarea;
  if (!Textarea) return null;
  return <Textarea {...props} />;
}

export function HostTooltip(props: AtelierHostTooltipProps) {
  const Tooltip = registeredControls?.Tooltip;
  if (!Tooltip) return props.children as React.ReactElement;
  return <Tooltip {...props} />;
}

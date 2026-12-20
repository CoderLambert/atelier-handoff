/**
 * @file 为 Tier 2 受信宿主扩展提供类型安全的原生 Atelier UI 原语适配器集合。
 * @implementation 将宿主共享的 DiffBlock、CodeViewer、Button、Badge、Input、Switch 包装为满足 AtelierHostUiPrimitives 契约的冻结对象，避免双重类型断言并保持 shared 层零 React 依赖。
 * @updated 2026-12-18T22:45:00-08:00
 */
import type { ReactNode } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSwitchProps,
  AtelierHostUiPrimitives,
} from '@shared/plugins';
import { CodeEditor } from '@components/code/code-editor';
import { CodeViewer } from '@components/code/code-viewer';
import { SchemaViewer } from '@components/code/schema-viewer';
import { DiffBlock } from '@components/code/diff-block';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';

const NOOP_CHECKED_CHANGE = () => {};

function HostPluginButton({
  variant,
  size,
  type = 'button',
  disabled,
  className,
  title,
  'aria-label': ariaLabel,
  onClick,
  children,
}: AtelierHostButtonProps) {
  return (
    <Button
      variant={variant}
      size={size}
      type={type}
      disabled={disabled}
      className={className}
      title={title}
      aria-label={ariaLabel}
      onClick={onClick ? (event) => onClick(event) : undefined}
    >
      {children as ReactNode}
    </Button>
  );
}

function HostPluginBadge({ variant, className, children }: AtelierHostBadgeProps) {
  return (
    <Badge variant={variant} className={className}>
      {children as ReactNode}
    </Badge>
  );
}

function HostPluginInput({
  value,
  defaultValue,
  placeholder,
  type,
  disabled,
  readOnly,
  spellCheck,
  className,
  'aria-label': ariaLabel,
  onChange,
  onKeyDown,
}: AtelierHostInputProps) {
  return (
    <Input
      value={value}
      defaultValue={defaultValue}
      placeholder={placeholder}
      type={type}
      disabled={disabled}
      readOnly={readOnly}
      spellCheck={spellCheck}
      className={className}
      aria-label={ariaLabel}
      onChange={onChange ? (event) => onChange(event) : undefined}
      onKeyDown={onKeyDown ? (event) => onKeyDown(event) : undefined}
    />
  );
}

function HostPluginSwitch({
  checked = false,
  disabled,
  className,
  'aria-label': ariaLabel,
  onCheckedChange,
}: AtelierHostSwitchProps) {
  return (
    <Switch
      checked={checked}
      disabled={disabled}
      className={className}
      aria-label={ariaLabel}
      onCheckedChange={onCheckedChange ?? NOOP_CHECKED_CHANGE}
    />
  );
}

export const HOST_UI_COMPONENTS: Readonly<AtelierHostUiPrimitives> = Object.freeze({
  DiffBlock,
  CodeViewer,
  CodeEditor,
  SchemaViewer,
  Button: HostPluginButton,
  Badge: HostPluginBadge,
  Input: HostPluginInput,
  Switch: HostPluginSwitch,
});

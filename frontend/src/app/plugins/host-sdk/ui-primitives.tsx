/**
 * @file 为 Tier 2 受信宿主扩展提供类型安全的原生 Atelier UI 原语适配器集合。
 * @implementation 将宿主共享的 DiffBlock、CodeViewer、CodeEditor、SchemaViewer、FilePreview、Button、Badge、Input、Switch 包装为满足 AtelierHostUiPrimitives 契约的冻结对象，透传按钮选中状态并保持 shared 层零 React 依赖。
 * @updated 2027-01-01T01:40:00+08:00
 */
import {
  Fragment,
  lazy,
  Suspense,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostFilePreviewProps,
  AtelierHostInputProps,
  AtelierHostSplitPaneProps,
  AtelierHostCheckboxProps,
  AtelierHostSwitchProps,
  AtelierHostTextareaProps,
  AtelierHostTooltipProps,
  AtelierHostUiPrimitives,
} from '@shared/plugins';
import { CodeEditor } from '@components/code/code-editor';
import { CodeViewer } from '@components/code/code-viewer';
import { SchemaViewer } from '@components/code/schema-viewer';
import { DiffBlock } from '@components/code/diff-block';
import { LogStreamViewer } from '@components/log-stream';
import type { PreviewFile } from '@components/preview/file-utils';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Checkbox } from '@components/ui/checkbox';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

const LazyFilePreview = lazy(() => import('@components/preview/file'));

const NOOP_CHECKED_CHANGE = () => {};

function HostPluginFilePreview(props: AtelierHostFilePreviewProps) {
  const {
    id,
    name,
    url,
    text,
    bytes,
    size,
    mimeType,
    fileType,
    className,
    hideViewModeToggle,
    sourceLineMap,
    onLinkClick,
    resolveImageSrc,
    onError,
  } = props;
  const handleError = onError
    ? (err: { readonly code?: string; readonly message: string }) =>
        onError({ code: err.code, message: err.message })
    : undefined;

  let previewProps: PreviewFile;
  if (url !== undefined) {
    previewProps = {
      id,
      name,
      url,
      size: size ?? 0,
      ...(mimeType ? { mimeType } : {}),
      ...(fileType ? { fileType } : {}),
      ...(className ? { className } : {}),
      ...(hideViewModeToggle ? { hideViewModeToggle } : {}),
      ...(sourceLineMap ? { sourceLineMap } : {}),
      ...(onLinkClick ? { onLinkClick } : {}),
      ...(resolveImageSrc ? { resolveImageSrc } : {}),
      ...(handleError ? { onError: handleError } : {}),
    };
  } else if (bytes !== undefined) {
    previewProps = {
      id,
      name,
      bytes,
      mimeType: mimeType || 'application/octet-stream',
      ...(fileType ? { fileType } : {}),
      ...(className ? { className } : {}),
      ...(hideViewModeToggle ? { hideViewModeToggle } : {}),
      ...(sourceLineMap ? { sourceLineMap } : {}),
      ...(onLinkClick ? { onLinkClick } : {}),
      ...(resolveImageSrc ? { resolveImageSrc } : {}),
      ...(handleError ? { onError: handleError } : {}),
    };
  } else {
    previewProps = {
      id,
      name,
      text: text ?? '',
      ...(fileType ? { fileType } : {}),
      ...(className ? { className } : {}),
      ...(hideViewModeToggle ? { hideViewModeToggle } : {}),
      ...(sourceLineMap ? { sourceLineMap } : {}),
      ...(onLinkClick ? { onLinkClick } : {}),
      ...(resolveImageSrc ? { resolveImageSrc } : {}),
      ...(handleError ? { onError: handleError } : {}),
    };
  }

  return (
    <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">{name}</div>}>
      <LazyFilePreview {...previewProps} />
    </Suspense>
  );
}

function HostPluginButton({
  variant,
  size,
  type = 'button',
  disabled,
  className,
  title,
  'aria-label': ariaLabel,
  'aria-pressed': ariaPressed,
  onClick,
  children,
}: AtelierHostButtonProps) {
  const button = (
    <Button
      variant={variant}
      size={size}
      type={type}
      disabled={disabled}
      className={className}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      onClick={onClick ? (event) => onClick(event) : undefined}
    >
      {children as ReactNode}
    </Button>
  );
  return title ? <AppTooltip content={title}>{button}</AppTooltip> : button;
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

function HostPluginCheckbox({
  checked = false,
  indeterminate,
  disabled,
  className,
  title,
  'aria-label': ariaLabel,
  onCheckedChange,
}: AtelierHostCheckboxProps) {
  const checkbox = (
    <Checkbox
      checked={checked}
      indeterminate={indeterminate}
      disabled={disabled}
      className={className}
      aria-label={ariaLabel}
      onCheckedChange={onCheckedChange ?? NOOP_CHECKED_CHANGE}
    />
  );
  return title ? <AppTooltip content={title}>{checkbox}</AppTooltip> : checkbox;
}

function HostPluginTextarea({
  ref,
  value,
  defaultValue,
  placeholder,
  rows,
  disabled,
  readOnly,
  spellCheck,
  autoComplete,
  autoCorrect,
  autoCapitalize,
  className,
  style,
  'aria-label': ariaLabel,
  'aria-activedescendant': ariaActiveDescendant,
  onChange,
  onKeyDown,
  onScroll,
}: AtelierHostTextareaProps) {
  return (
    <Textarea
      ref={ref as Ref<HTMLTextAreaElement> | undefined}
      value={value}
      defaultValue={defaultValue}
      placeholder={placeholder}
      rows={rows}
      disabled={disabled}
      readOnly={readOnly}
      spellCheck={spellCheck}
      autoComplete={autoComplete}
      autoCorrect={autoCorrect}
      autoCapitalize={autoCapitalize}
      className={className}
      style={style as CSSProperties | undefined}
      aria-label={ariaLabel}
      aria-activedescendant={ariaActiveDescendant}
      onChange={onChange ? (event) => onChange(event) : undefined}
      onKeyDown={onKeyDown ? (event) => onKeyDown(event) : undefined}
      onScroll={onScroll ? (event) => onScroll(event) : undefined}
    />
  );
}

function HostPluginSplitPane({
  orientation,
  panes,
  className,
  onLayoutChanged,
}: AtelierHostSplitPaneProps) {
  const { t } = useUiTranslation('common');
  const isHorizontal = orientation === 'horizontal';
  const separatorClass = isHorizontal
    ? 'w-[5px] shrink-0 cursor-col-resize relative flex items-center justify-center bg-transparent before:content-[""] before:w-px before:h-full before:bg-[var(--ui-border)] hover:before:w-[2px] hover:before:bg-[var(--ui-primary)] focus-visible:outline-none focus-visible:before:w-[2px] focus-visible:before:bg-[var(--ui-primary)] transition-colors'
    : 'h-[5px] shrink-0 cursor-row-resize relative flex items-center justify-center bg-transparent before:content-[""] before:h-px before:w-full before:bg-[var(--ui-border)] hover:before:h-[2px] hover:before:bg-[var(--ui-primary)] focus-visible:outline-none focus-visible:before:h-[2px] focus-visible:before:bg-[var(--ui-primary)] transition-colors';

  return (
    <Group
      orientation={orientation}
      className={
        className ? `h-full w-full min-h-0 min-w-0 ${className}` : 'h-full w-full min-h-0 min-w-0'
      }
      onLayoutChanged={
        onLayoutChanged
          ? (sizes, meta) => {
              if (!meta.isUserInteraction) return;
              const fallback = panes.length > 0 ? 100 / panes.length : 100;
              const nextSizes = panes.map((pane) => {
                const measured = sizes[pane.id];
                return typeof measured === 'number' && Number.isFinite(measured)
                  ? measured
                  : (pane.defaultSize ?? fallback);
              });
              onLayoutChanged(nextSizes);
            }
          : undefined
      }
    >
      {panes.map((pane, idx) => (
        <Fragment key={pane.id}>
          {idx > 0 ? (
            <Separator
              id={`split-sep-${pane.id}`}
              className={separatorClass}
              aria-label={t(
                isHorizontal ? 'splitPane.resizeHorizontal' : 'splitPane.resizeVertical',
              )}
            />
          ) : null}
          <Panel
            id={pane.id}
            defaultSize={pane.defaultSize !== undefined ? `${pane.defaultSize}%` : undefined}
            minSize={`${pane.minSize ?? 15}%`}
            className="min-h-0 min-w-0 flex flex-col"
          >
            {pane.content as ReactNode}
          </Panel>
        </Fragment>
      ))}
    </Group>
  );
}

function HostPluginTooltip({
  content,
  side,
  align,
  sideOffset,
  children,
}: AtelierHostTooltipProps) {
  return (
    <AppTooltip content={content as ReactNode} side={side} align={align} sideOffset={sideOffset}>
      {children as ReactElement}
    </AppTooltip>
  );
}

export const HOST_UI_COMPONENTS: Readonly<AtelierHostUiPrimitives> = Object.freeze({
  DiffBlock,
  CodeViewer,
  CodeEditor,
  SchemaViewer,
  FilePreview: HostPluginFilePreview,
  LogStreamViewer,
  Button: HostPluginButton,
  Badge: HostPluginBadge,
  Input: HostPluginInput,
  Switch: HostPluginSwitch,
  Checkbox: HostPluginCheckbox,
  Textarea: HostPluginTextarea,
  Tooltip: HostPluginTooltip,
  SplitPane: HostPluginSplitPane,
});

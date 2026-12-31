/**
 * @file 在 MCP 目录和编辑器中选择工具使用方式。
 * @implementation 复用受控下拉选择器，共享服务禁选自动发现。
 * @updated 2026-12-31T17:42:00+08:00
 */
import { OptionsSelect } from '@components/options-select';
import { useUiTranslation } from '@/i18n';
import type { McpUsageMode } from './sharing';

export function McpUsageSelect({
  value,
  shared,
  disabled,
  name,
  onChange,
}: {
  value: McpUsageMode;
  shared: boolean;
  disabled: boolean;
  name?: string;
  onChange: (value: McpUsageMode) => void;
}) {
  const { t } = useUiTranslation('extensions');
  return (
    <OptionsSelect<McpUsageMode>
      aria-label={[name, t('extensionEditor.usage')].filter(Boolean).join(' ')}
      className={name ? 'ml-auto w-auto' : undefined}
      size={name ? 'sm' : 'default'}
      disabled={disabled}
      value={value}
      options={[
        { value: 'auto', label: t('extensionEditor.autoChat'), disabled: shared },
        { value: 'manual', label: t('extensionEditor.manualChat') },
        { value: 'disabled', label: t('common.disabled') },
      ]}
      onValueChange={onChange}
    />
  );
}

/**
 * @file 提供 MCP 扩展内联环境变量与自定义请求头的键值对可视化编辑器。
 * @implementation 支持逐行增删、值显隐切换及上限控制，并输出归一化 Record 供表单提交。
 * @updated 2026-12-08T04:32:00-06:00
 */
import { useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  EXTENSION_ARG_LENGTH_MAX,
  EXTENSION_ENV_NAME_MAX,
  EXTENSION_ENV_NAMES_MAX,
} from '@shared/extensions/extensions';
import { useUiTranslation } from '@/i18n';

export interface KeyValueRow {
  id: string;
  key: string;
  value: string;
}

let rowCounter = 0;
function nextRowId() {
  rowCounter += 1;
  return `kv-${rowCounter}`;
}

export function recordToKeyValueRows(record?: Record<string, string>): KeyValueRow[] {
  if (!record) return [];
  return Object.entries(record).map(([key, value]) => ({
    id: nextRowId(),
    key,
    value,
  }));
}

export function keyValueRowsToRecord(rows: KeyValueRow[]): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    result[key] = row.value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function McpKeyValueEditor({
  rows,
  disabled,
  keyPlaceholder,
  valuePlaceholder,
  onChange,
}: {
  rows: KeyValueRow[];
  disabled?: boolean;
  keyPlaceholder: string;
  valuePlaceholder: string;
  onChange: (next: KeyValueRow[]) => void;
}) {
  const { t } = useUiTranslation('extensions');
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  function updateRow(id: string, patch: Partial<Pick<KeyValueRow, 'key' | 'value'>>) {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function removeRow(id: string) {
    onChange(rows.filter((row) => row.id !== id));
  }

  function addRow() {
    if (rows.length >= EXTENSION_ENV_NAMES_MAX) return;
    onChange([...rows, { id: nextRowId(), key: '', value: '' }]);
  }

  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const isShown = revealed[row.id] === true;
        return (
          <div key={row.id} className="flex items-center gap-2">
            <Input
              className="w-2/5 font-mono text-xs"
              maxLength={EXTENSION_ENV_NAME_MAX}
              spellCheck={false}
              autoComplete="off"
              disabled={disabled}
              placeholder={keyPlaceholder}
              aria-label={keyPlaceholder}
              value={row.key}
              onChange={(event) => updateRow(row.id, { key: event.target.value })}
            />
            <Input
              className="flex-1 font-mono text-xs"
              type={isShown ? 'text' : 'password'}
              maxLength={EXTENSION_ARG_LENGTH_MAX}
              spellCheck={false}
              autoComplete="off"
              disabled={disabled}
              placeholder={valuePlaceholder}
              aria-label={valuePlaceholder}
              value={row.value}
              onChange={(event) => updateRow(row.id, { value: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={t(
                isShown ? 'extensionEditor.kvHideValue' : 'extensionEditor.kvShowValue',
              )}
              onClick={() => setRevealed((prev) => ({ ...prev, [row.id]: !isShown }))}
            >
              {isShown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label={t('extensionEditor.kvRemoveRow')}
              onClick={() => removeRow(row.id)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        );
      })}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || rows.length >= EXTENSION_ENV_NAMES_MAX}
          onClick={addRow}
        >
          <Plus data-icon="inline-start" aria-hidden="true" />
          {t('extensionEditor.kvAddRow')}
        </Button>
      </div>
    </div>
  );
}

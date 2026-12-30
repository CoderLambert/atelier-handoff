/**
 * @file 快捷命令参数列表行编辑器。
 * @implementation 复用 Input、Switch、Button 原语，支持动态增删与编辑 {{param}} 参数名、标签、默认值及必填开关。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface EditableParamRow {
  readonly key: string;
  name: string;
  label: string;
  defaultValue: string;
  required: boolean;
}

export function makeParamKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export interface QuickCommandParamRowsEditorProps {
  readonly params: readonly EditableParamRow[];
  readonly onAdd: () => void;
  readonly onUpdate: (key: string, patch: Partial<Omit<EditableParamRow, 'key'>>) => void;
  readonly onRemove: (key: string) => void;
}

export function QuickCommandParamRowsEditor({
  params,
  onAdd,
  onUpdate,
  onRemove,
}: QuickCommandParamRowsEditorProps) {
  const { t } = useUiTranslation('terminal');

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">
          {t('quickCommands.paramsTitle')}
        </span>
        <Button type="button" size="xs" variant="outline" onClick={onAdd}>
          <Plus className="size-3" aria-hidden="true" />
          <span>{t('quickCommands.paramAdd')}</span>
        </Button>
      </div>

      {params.length > 0 && (
        <div className="flex flex-col gap-2">
          {params.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-12 items-center gap-1.5 rounded-sm bg-muted/30 p-1.5"
            >
              <Input
                value={row.name}
                onChange={(event) => onUpdate(row.key, { name: event.target.value })}
                placeholder={t('quickCommands.paramNamePlaceholder')}
                className="col-span-3 h-7 font-mono text-xs"
              />
              <Input
                value={row.label}
                onChange={(event) => onUpdate(row.key, { label: event.target.value })}
                placeholder={t('quickCommands.paramLabelPlaceholder')}
                className="col-span-3 h-7 text-xs"
              />
              <Input
                value={row.defaultValue}
                onChange={(event) => onUpdate(row.key, { defaultValue: event.target.value })}
                placeholder={t('quickCommands.paramDefaultPlaceholder')}
                className="col-span-3 h-7 font-mono text-xs"
              />
              <label className="col-span-2 flex items-center justify-end gap-1.5 text-2xs text-muted-foreground">
                <span>{t('quickCommands.paramRequired')}</span>
                <Switch
                  checked={row.required}
                  onCheckedChange={(checked) => onUpdate(row.key, { required: checked })}
                />
              </label>
              <div className="col-span-1 flex justify-end">
                <AppTooltip content={t('quickCommands.paramRemove')}>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={t('quickCommands.paramRemove')}
                    onClick={() => onRemove(row.key)}
                  >
                    <Trash2 className="size-3" aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

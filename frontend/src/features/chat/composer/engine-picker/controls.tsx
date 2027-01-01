/**
 * @file 呈现引擎模型、工作台权限与工具范围。
 * @implementation 区分 Codex 原生权限、传统只读沙箱与纯文字引擎，展示分引擎文本限制，工作台工具与原生扩展分开授权。
 * @updated 2027-01-01T21:00:37+08:00
 */
import { useId } from 'react';
import { useUiTranslation } from '@/i18n';
import { localEngineNames } from '@shared/sessions/interop/local';
import type { InteropEngine } from '@shared/sessions/interop/http';
import { Field, FieldLabel, FieldDescription } from '@components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@components/ui/select';
import { visibleTools } from '../../interop/selection';

export const engineNames = { claude: 'Claude', ...localEngineNames } as const;

export function ModelField({
  entry,
  model,
  onChange,
  disabled,
}: {
  entry: InteropEngine;
  model: string | undefined;
  onChange: (model: string) => void;
  disabled?: boolean;
}) {
  const { t } = useUiTranslation('interop');
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t('model')}</FieldLabel>
      <Select disabled={disabled} value={model ?? ''} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={model || t('model')} />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {entry.models.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}

export function EngineTools({ entry, mode }: { entry: InteropEngine; mode: 'readonly' | 'edit' }) {
  const { t } = useUiTranslation('interop');
  const tools = visibleTools(entry, mode);
  if (entry.engine === 'claude') return <FieldDescription>{t('settings')}</FieldDescription>;
  if (entry.engine === 'opencode' || entry.engine === 'pi')
    return (
      <FieldDescription>
        {t(entry.engine === 'opencode' ? 'openCodeText' : 'piText')}
      </FieldDescription>
    );
  return (
    <div className="flex flex-col gap-2">
      {entry.nativePolicy !== 'codex' && <FieldDescription>{t('policy')}</FieldDescription>}
      {entry.pluginReads === true && <FieldDescription>{t('plugins')}</FieldDescription>}
      {tools.length ? (
        <details>
          <summary className="cursor-pointer text-sm">{t('tools')}</summary>
          <ul className="grid grid-cols-2 gap-1 pt-2 font-mono text-xs wrap-anywhere">
            {tools.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      ) : (
        <FieldDescription>
          {t(entry.engine === 'codex' ? 'codexNoHostTools' : 'none')}
        </FieldDescription>
      )}
    </div>
  );
}

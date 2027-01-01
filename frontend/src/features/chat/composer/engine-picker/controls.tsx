/**
 * @file 呈现引擎模型、工作台权限与工具范围。
 * @implementation 复用选择控件，只提供运行时报告的模型和当前档位允许的工具。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { useId } from 'react';
import { useUiTranslation } from '@/i18n';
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

export const engineNames = { claude: 'Claude', codex: 'Codex', acp: 'ACP' } as const;

export function Unavailable({ reason }: { reason?: string }) {
  const { t } = useUiTranslation('interop');
  switch (reason) {
    case 'missing_cli':
      return <p role="status">{t('missingCli')}</p>;
    case 'login_required':
      return <p role="status">{t('loginRequired')}</p>;
    case 'disabled':
      return <p role="status">{t('disabled')}</p>;
    case 'unsupported_version':
      return <p role="status">{t('unsupportedVersion')}</p>;
    case 'unsupported_profile':
      return <p role="status">{t('unsupportedProfile')}</p>;
    case 'profile_changed':
      return <p role="status">{t('profileChanged')}</p>;
    case 'no_models':
      return <p role="status">{t('noModels')}</p>;
    case 'mcp_conflict':
      return <p role="status">{t('mcpConflict')}</p>;
    case 'interop_peer_unavailable':
      return <p role="status">{t('interopPeerUnavailable')}</p>;

    default:
      return <p role="status">{t(reason === 'busy' ? 'probeBusy' : 'unavailable')}</p>;
  }
}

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
  return (
    <div className="flex flex-col gap-2">
      <FieldDescription>{t('policy')}</FieldDescription>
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
        <FieldDescription>{t('none')}</FieldDescription>
      )}
    </div>
  );
}

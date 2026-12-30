/**
 * @file 快捷命令执行前的内联 {{param}} 参数填写表单。
 * @implementation 支持回车提交、必填标记提示与错误反馈，复用 @components/ui/* 按钮、输入框与徽章原语。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { ArrowLeft, Play } from 'lucide-react';
import type {
  QuickCommandMode,
  TerminalQuickCommandWithBody,
} from '@shared/terminal/quick-commands';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface FillingParamsState {
  readonly item: TerminalQuickCommandWithBody;
  readonly mode: QuickCommandMode;
  readonly values: Record<string, string>;
  readonly error?: string;
}

export interface QuickCommandParamFillFormProps {
  readonly state: FillingParamsState;
  readonly pending: boolean;
  readonly onBack: () => void;
  readonly onChangeValue: (paramName: string, value: string) => void;
  readonly onSubmit: () => void;
}

export function QuickCommandParamFillForm({
  state,
  pending,
  onBack,
  onChangeValue,
  onSubmit,
}: QuickCommandParamFillFormProps) {
  const { t } = useUiTranslation('terminal');

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-1.5">
        <AppTooltip content={t('quickCommands.fillParamsBack')}>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={t('quickCommands.fillParamsBack')}
            onClick={onBack}
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
          </Button>
        </AppTooltip>
        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {t('quickCommands.fillParamsTitle', { label: state.item.label })}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {(state.item.params ?? []).map((param) => (
          <label key={param.name} className="flex flex-col gap-1">
            <span className="flex items-center gap-1 text-xs text-foreground">
              <span>{param.label}</span>
              <span className="font-mono text-2xs text-muted-foreground">{param.name}</span>
              {param.required && (
                <Badge variant="outline" className="px-1.5 py-0 text-2xs">
                  {t('quickCommands.paramRequired')}
                </Badge>
              )}
            </span>
            <Input
              value={state.values[param.name] ?? ''}
              onChange={(event) => onChangeValue(param.name, event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onSubmit();
                }
              }}
              placeholder={param.default ?? param.name}
              className="h-7 font-mono text-xs"
            />
          </label>
        ))}
      </div>

      {state.error && (
        <p role="alert" className="text-2xs text-destructive">
          {state.error}
        </p>
      )}

      <div className="flex justify-end gap-1.5 pt-1">
        <Button type="button" size="xs" variant="ghost" onClick={onBack}>
          {t('cancel')}
        </Button>
        <Button type="button" size="xs" disabled={pending} onClick={onSubmit}>
          <Play className="size-3" aria-hidden="true" />
          <span>{t('quickCommands.runNow')}</span>
        </Button>
      </div>
    </div>
  );
}

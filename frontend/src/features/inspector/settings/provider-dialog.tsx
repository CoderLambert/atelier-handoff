/**
 * @file 提供自定义模型提供方的新增与编辑弹窗表单。
 * @implementation 封装预设快捷填充、基础接入配置、密钥管理以及可折叠的高级协议与发现选项。
 * @updated 2026-12-04T06:28:00Z
 */
import type { FormEvent } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ProviderAuthScheme, ProviderDiscoveryMode, ProviderProtocol } from '@shared/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUiTranslation } from '@/i18n';
import { draftFromPreset, slugifyProviderId, type ProviderDraft } from '../provider-presets';

export interface ProviderEditorDialogProps {
  id: string;
  editingId: string | '__new__' | null;
  draft: ProviderDraft;
  advancedOpen: boolean;
  validationError: string;
  isSaving: boolean;
  providerSecrets?: Readonly<Record<string, boolean>>;
  onDraftChange: (next: ProviderDraft) => void;
  onToggleAdvanced: () => void;
  onClearValidationError: () => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}

export function ProviderEditorDialog({
  id,
  editingId,
  draft,
  advancedOpen,
  validationError,
  isSaving,
  providerSecrets,
  onDraftChange,
  onToggleAdvanced,
  onClearValidationError,
  onClose,
  onSubmit,
}: ProviderEditorDialogProps) {
  const { t } = useUiTranslation('inspector');
  const hasSavedSecret =
    editingId !== '__new__' && editingId !== null && Boolean(providerSecrets?.[editingId]);

  return (
    <Dialog open={editingId !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editingId === '__new__'
              ? t('settings.providersAdd')
              : t('settings.providerDialogEditTitle')}
          </DialogTitle>
          <DialogDescription>{t('settings.providerDialogHint')}</DialogDescription>
        </DialogHeader>

        {editingId === '__new__' ? (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                {t('settings.providerPresetsLabel')}
              </span>
              {(
                [
                  ['ark-plan', t('settings.providerPresetArkPlan')],
                  ['gemini', t('settings.providerPresetGemini')],
                  ['openai', t('settings.providerPresetOpenAI')],
                  ['deepseek', 'DeepSeek'],
                  ['zhipu', t('settings.providerPresetZhipu')],
                  ['openrouter', t('settings.providerPresetOpenRouter')],
                  ['litellm', 'LiteLLM'],
                  ['anthropic', t('settings.providerPresetAnthropic')],
                ] as const
              ).map(([presetKey, label]) => (
                <Button
                  key={presetKey}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onClearValidationError();
                    onDraftChange(draftFromPreset(presetKey));
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
            {draft.preset === 'ark-plan' ? (
              <p className="text-xs text-muted-foreground">
                {t('settings.providerPresetArkPlanHint')}
              </p>
            ) : null}
          </>
        ) : null}

        <form className="flex flex-col gap-3" onSubmit={onSubmit} noValidate>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium" htmlFor={`${id}-provider-name`}>
              {t('settings.providerName')}
            </label>
            <Input
              id={`${id}-provider-name`}
              className="field"
              value={draft.name}
              onChange={(event) => {
                const name = event.target.value;
                onDraftChange({
                  ...draft,
                  name,
                  ...(editingId === '__new__' && !draft.idTouched
                    ? { id: slugifyProviderId(name) }
                    : {}),
                });
              }}
              placeholder={t('settings.providerNamePlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium" htmlFor={`${id}-provider-url`}>
              {t('settings.providerBaseUrl')}
            </label>
            <Input
              id={`${id}-provider-url`}
              className="field"
              type="url"
              value={draft.baseUrl}
              onChange={(event) => onDraftChange({ ...draft, baseUrl: event.target.value })}
              placeholder={t('settings.providerBaseUrlPlaceholder')}
              autoComplete="off"
              spellCheck={false}
            />
            <p className="text-xs text-muted-foreground">{t('settings.providerBaseUrlHint')}</p>
          </div>

          {draft.authScheme !== 'none' ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-sm font-medium" htmlFor={`${id}-provider-key`}>
                  {t('settings.providerApiKey')}
                </label>
                {hasSavedSecret ? (
                  <div className="flex items-center gap-1.5">
                    {!draft.clearApiKey ? (
                      <Badge variant="secondary">{t('settings.providerApiKeySavedBadge')}</Badge>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-xs"
                      onClick={() =>
                        onDraftChange({
                          ...draft,
                          clearApiKey: !draft.clearApiKey,
                          apiKey: '',
                        })
                      }
                    >
                      {draft.clearApiKey
                        ? t('settings.providerApiKeyUndoClear')
                        : t('settings.providerApiKeyClear')}
                    </Button>
                  </div>
                ) : null}
              </div>
              <Input
                id={`${id}-provider-key`}
                className="field"
                type="password"
                disabled={draft.clearApiKey}
                value={draft.apiKey}
                onChange={(event) =>
                  onDraftChange({ ...draft, apiKey: event.target.value, clearApiKey: false })
                }
                placeholder={
                  hasSavedSecret && !draft.clearApiKey
                    ? t('settings.providerApiKeyKeepPlaceholder')
                    : t('settings.providerApiKeyPlaceholder')
                }
                autoComplete="new-password"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                {draft.clearApiKey
                  ? t('settings.providerApiKeyClearingHint')
                  : t('settings.providerApiKeyHint')}
              </p>
            </div>
          ) : null}

          {draft.discovery === 'static' ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-provider-models`}>
                {t('settings.providerModels')}
              </label>
              <Input
                id={`${id}-provider-models`}
                className="field"
                value={draft.modelsText}
                onChange={(event) => onDraftChange({ ...draft, modelsText: event.target.value })}
                placeholder={t('settings.providerModelsPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">{t('settings.providerModelsHint')}</p>
            </div>
          ) : null}

          <div className="border-t border-border pt-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="px-0"
              onClick={onToggleAdvanced}
            >
              {advancedOpen ? (
                <ChevronDown data-icon="inline-start" aria-hidden="true" />
              ) : (
                <ChevronRight data-icon="inline-start" aria-hidden="true" />
              )}
              {t('settings.providerAdvancedToggle')}
            </Button>

            {advancedOpen ? (
              <div className="mt-2 flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium" htmlFor={`${id}-provider-id`}>
                    {t('settings.providerId')}
                  </label>
                  <Input
                    id={`${id}-provider-id`}
                    className="field"
                    disabled={editingId !== '__new__' || isSaving}
                    value={draft.id}
                    onChange={(event) =>
                      onDraftChange({ ...draft, id: event.target.value, idTouched: true })
                    }
                    placeholder={t('settings.providerIdPlaceholder')}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="text-xs text-muted-foreground">{t('settings.providerIdHint')}</p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" htmlFor={`${id}-provider-protocol`}>
                      {t('settings.providerProtocol')}
                    </label>
                    <Select
                      value={draft.protocol}
                      onValueChange={(value) =>
                        onDraftChange({ ...draft, protocol: value as ProviderProtocol })
                      }
                    >
                      <SelectTrigger id={`${id}-provider-protocol`} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        <SelectGroup>
                          <SelectItem value="anthropic-messages">
                            {t('settings.providerProtocolAnthropic')}
                          </SelectItem>
                          <SelectItem value="deepseek">
                            {t('settings.providerProtocolDeepSeek')}
                          </SelectItem>
                          <SelectItem value="google-gemini">
                            {t('settings.providerProtocolGoogleGemini')}
                          </SelectItem>
                          <SelectItem value="openai-responses">
                            {t('settings.providerProtocolOpenAIResponses')}
                          </SelectItem>
                          <SelectItem value="openai-chat">
                            {t('settings.providerProtocolOpenAI')}
                          </SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" htmlFor={`${id}-provider-auth`}>
                      {t('settings.providerAuth')}
                    </label>
                    <Select
                      value={draft.authScheme}
                      onValueChange={(value) =>
                        onDraftChange({ ...draft, authScheme: value as ProviderAuthScheme })
                      }
                    >
                      <SelectTrigger id={`${id}-provider-auth`} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        <SelectGroup>
                          <SelectItem value="bearer">{t('settings.providerAuthBearer')}</SelectItem>
                          <SelectItem value="x-api-key">
                            {t('settings.providerAuthApiKey')}
                          </SelectItem>
                          <SelectItem value="none">{t('settings.providerAuthNone')}</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {draft.authScheme !== 'none' ? (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" htmlFor={`${id}-provider-env`}>
                      {t('settings.providerApiKeyEnv')}
                    </label>
                    <Input
                      id={`${id}-provider-env`}
                      className="field"
                      value={draft.apiKeyEnv}
                      onChange={(event) =>
                        onDraftChange({ ...draft, apiKeyEnv: event.target.value })
                      }
                      placeholder={t('settings.providerApiKeyEnvPlaceholder')}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t('settings.providerApiKeyEnvHint')}
                    </p>
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium" htmlFor={`${id}-provider-discovery`}>
                    {t('settings.providerDiscovery')}
                  </label>
                  <Select
                    value={draft.discovery}
                    onValueChange={(value) =>
                      onDraftChange({ ...draft, discovery: value as ProviderDiscoveryMode })
                    }
                  >
                    <SelectTrigger id={`${id}-provider-discovery`} className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper" align="end">
                      <SelectGroup>
                        <SelectItem value="openai-models">
                          {t('settings.providerDiscoveryOpenAI')}
                        </SelectItem>
                        <SelectItem value="google-models">
                          {t('settings.providerDiscoveryGoogle')}
                        </SelectItem>
                        <SelectItem value="shunt-routes">
                          {t('settings.providerDiscoveryShunt')}
                        </SelectItem>
                        <SelectItem value="static">
                          {t('settings.providerDiscoveryStatic')}
                        </SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}
          </div>

          {validationError ? (
            <p className="settings-error" role="alert">
              {validationError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>
              {t('settings.providersCancel')}
            </Button>
            <Button type="submit" size="sm" disabled={isSaving}>
              {t('settings.providersSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

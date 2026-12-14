/**
 * @file 提供自定义模型提供方的新增与编辑弹窗表单。
 * @implementation 封装预设快捷填充、基础接入配置、密钥管理、可选快速/子代理模型档位（含候选提示）以及可折叠的高级协议与发现选项。
 * @updated 2026-12-14T15:10:00+08:00
 */
import type { FormEvent } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ProviderAuthScheme, ProviderDiscoveryMode, ProviderProtocol } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import {
  draftFromPreset,
  PROVIDER_CATALOG,
  slugifyProviderId,
  type PresetCategory,
  type PresetKey,
  type ProviderDraft,
} from '../provider-presets';

export interface ProviderEditorDialogProps {
  id: string;
  editingId: string | '__new__' | null;
  draft: ProviderDraft;
  advancedOpen: boolean;
  validationError: string;
  isSaving: boolean;
  providerSecrets?: Readonly<Record<string, boolean>>;
  modelSuggestions?: readonly string[];
  onDraftChange: (next: ProviderDraft) => void;
  onToggleAdvanced: () => void;
  onClearValidationError: () => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}

const PRESET_CATEGORIES: readonly {
  id: PresetCategory;
  labelKey:
    | 'settings.providerPresetGroupChina'
    | 'settings.providerPresetGroupLocal'
    | 'settings.providerPresetGroupGlobal';
}[] = [
  { id: 'china', labelKey: 'settings.providerPresetGroupChina' },
  { id: 'local', labelKey: 'settings.providerPresetGroupLocal' },
  { id: 'global', labelKey: 'settings.providerPresetGroupGlobal' },
];

const PRESET_LABEL_KEYS = {
  'ark-plan': 'settings.providerPresetArkPlan',
  volcengine: 'settings.providerPresetVolcengine',
  dashscope: 'settings.providerPresetDashScope',
  zhipu: 'settings.providerPresetZhipu',
  deepseek: 'settings.providerPresetDeepSeek',
  ollama: 'settings.providerPresetOllama',
  litellm: 'settings.providerPresetLiteLLM',
  gemini: 'settings.providerPresetGemini',
  openai: 'settings.providerPresetOpenAI',
  openrouter: 'settings.providerPresetOpenRouter',
  anthropic: 'settings.providerPresetAnthropic',
} as const satisfies Record<PresetKey, string>;

const PRESET_HINT_KEYS = {
  'ark-plan': 'settings.providerPresetArkPlanHint',
  volcengine: 'settings.providerPresetVolcengineHint',
  dashscope: 'settings.providerPresetDashScopeHint',
  ollama: 'settings.providerPresetOllamaHint',
} as const;

export function ProviderEditorDialog({
  id,
  editingId,
  draft,
  advancedOpen,
  validationError,
  isSaving,
  providerSecrets,
  modelSuggestions,
  onDraftChange,
  onToggleAdvanced,
  onClearValidationError,
  onClose,
  onSubmit,
}: ProviderEditorDialogProps) {
  const { t } = useUiTranslation('inspector');
  const hasSavedSecret =
    editingId !== '__new__' && editingId !== null && Boolean(providerSecrets?.[editingId]);
  const suggestionsId = modelSuggestions?.length ? `${id}-provider-model-suggestions` : undefined;

  return (
    <Dialog open={editingId !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="w-[min(720px,calc(100%-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>
            {editingId === '__new__'
              ? t('settings.providersAdd')
              : t('settings.providerDialogEditTitle')}
          </DialogTitle>
          <DialogDescription>{t('settings.providerDialogHint')}</DialogDescription>
        </DialogHeader>

        {editingId === '__new__' ? (
          <div className="mb-5 flex flex-col gap-2.5 rounded-lg border border-border/80 bg-muted/35 p-3.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t('settings.providerPresetsLabel')}
            </span>
            <div className="flex flex-col gap-2">
              {PRESET_CATEGORIES.map(({ id: category, labelKey }) => {
                const items = PROVIDER_CATALOG.filter((entry) => entry.category === category);
                return (
                  <div
                    key={category}
                    className="grid grid-cols-1 gap-1.5 sm:grid-cols-[108px_1fr] sm:items-start"
                  >
                    <span className="text-xs text-muted-foreground sm:pt-1.5">{t(labelKey)}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {items.map((entry) => {
                        const active = draft.preset === entry.presetKey;
                        return (
                          <Button
                            key={entry.presetKey}
                            type="button"
                            size="sm"
                            variant={active ? 'secondary' : 'outline'}
                            className={active ? 'border border-primary/40 font-medium' : undefined}
                            onClick={() => {
                              onClearValidationError();
                              onDraftChange(draftFromPreset(entry.presetKey));
                            }}
                          >
                            {t(PRESET_LABEL_KEYS[entry.presetKey])}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {draft.preset && draft.preset in PRESET_HINT_KEYS ? (
              <p className="m-0 border-t border-border/60 pt-2 text-xs leading-relaxed text-muted-foreground">
                {t(PRESET_HINT_KEYS[draft.preset as keyof typeof PRESET_HINT_KEYS])}
              </p>
            ) : null}
          </div>
        ) : null}

        <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-start">
            <div className="flex flex-col gap-1.5 sm:col-span-5">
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

            <div className="flex flex-col gap-1.5 sm:col-span-7">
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
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {t('settings.providerBaseUrlHint')}
              </p>
            </div>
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
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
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
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {t('settings.providerModelsHint')}
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:items-start">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-provider-fast-model`}>
                {t('settings.providerFastModel')}
              </label>
              <Input
                id={`${id}-provider-fast-model`}
                className="field"
                list={suggestionsId}
                value={draft.fastModel}
                onChange={(event) => onDraftChange({ ...draft, fastModel: event.target.value })}
                placeholder={t('settings.providerFastModelPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {t('settings.providerFastModelHint')}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-provider-subagent-model`}>
                {t('settings.providerSubagentModel')}
              </label>
              <Input
                id={`${id}-provider-subagent-model`}
                className="field"
                list={suggestionsId}
                value={draft.subagentModel}
                onChange={(event) => onDraftChange({ ...draft, subagentModel: event.target.value })}
                placeholder={t('settings.providerSubagentModelPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                {t('settings.providerSubagentModelHint')}
              </p>
            </div>
          </div>

          {suggestionsId && modelSuggestions ? (
            <datalist id={suggestionsId}>
              {modelSuggestions.map((modelId) => (
                <option key={modelId} value={modelId} />
              ))}
            </datalist>
          ) : null}

          <div className="border-t border-border pt-2.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="-ml-2 h-8 px-2 text-muted-foreground hover:text-foreground"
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
              <div className="mt-2.5 flex flex-col gap-3.5 rounded-lg border border-border/70 bg-muted/20 p-3.5">
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:items-start">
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
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                      {t('settings.providerIdHint')}
                    </p>
                  </div>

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

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                      {t('settings.providerApiKeyEnvHint')}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {validationError ? (
            <p className="settings-error" role="alert">
              {validationError}
            </p>
          ) : null}

          <DialogFooter className="mt-1 border-t border-border pt-4">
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

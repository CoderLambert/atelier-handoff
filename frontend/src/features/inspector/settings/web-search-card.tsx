/**
 * @file 提供设置页「模型与网关」下的简洁联网搜索配置卡片（SearXNG / Tavily / Brave / 自动回退 / 模型托管）。
 * @implementation 默认折叠为单行模式选择与一键连通性测试，按需展开填写 SearXNG 地址、Tavily/Brave API Key、托管搜索提供商与域名偏好/屏蔽规则；密钥走独立 0600 凭证存储，不回传明文。
 * @updated 2026-12-03T23:10:00+08:00
 */
import { useId, useState, type FormEvent } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronRight, Loader2, Wifi } from 'lucide-react';
import {
  webSearchConfigSchema,
  type WebSearchConfig,
  type WebSearchProvider,
  type WebSearchSecretProvider,
} from '@shared/types';
import { parseWebSearchDomainInput, webSearchDomainListSchema } from '@shared/providers';
import type { HostedSearchProviderEntry } from '@/api/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
import { useTestWebSearch } from '@/use-query/settings/use-test-web-search';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import {
  AUTO_HOSTED_MODEL_VALUE,
  AUTO_HOSTED_PROVIDER_VALUE,
  buildHostedSearchModelOptions,
  buildHostedSearchOptions,
  type HostedSearchModelOption,
} from '../hosted-search-options';
import { errorMessage } from '../shared';

export function WebSearchSettingsCard({
  webSearch,
  webSearchSecrets,
  hostedSearchProviders,
  hostedSearchModels,
}: {
  webSearch?: WebSearchConfig;
  webSearchSecrets?: Partial<Record<WebSearchSecretProvider, boolean>>;
  hostedSearchProviders?: HostedSearchProviderEntry[];
  hostedSearchModels?: HostedSearchModelOption[];
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const mutation = useUpdateAppConfig();
  const testMutation = useTestWebSearch();
  const [provider, setProvider] = useState<WebSearchProvider>(webSearch?.provider ?? 'auto');
  const [searxngUrl, setSearxngUrl] = useState(webSearch?.searxngUrl ?? '');
  const [searchModel, setSearchModel] = useState(webSearch?.model ?? AUTO_HOSTED_MODEL_VALUE);
  const [hostedProviderId, setHostedProviderId] = useState(
    webSearch?.hostedProviderId ?? AUTO_HOSTED_PROVIDER_VALUE,
  );
  const [preferredDomainsInput, setPreferredDomainsInput] = useState(
    () => webSearch?.preferredDomains?.join(', ') ?? '',
  );
  const [blockedDomainsInput, setBlockedDomainsInput] = useState(
    () => webSearch?.blockedDomains?.join(', ') ?? '',
  );
  const [tavilyKey, setTavilyKey] = useState('');
  const [clearTavily, setClearTavily] = useState(false);
  const [braveKey, setBraveKey] = useState('');
  const [clearBrave, setClearBrave] = useState(false);
  const [expanded, setExpanded] = useState(
    () => (webSearch?.provider ?? 'auto') !== 'auto' && (webSearch?.provider ?? 'auto') !== 'model',
  );
  const [validationError, setValidationError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const showDetails =
    expanded || provider === 'searxng' || provider === 'tavily' || provider === 'brave';
  const showSearxng = provider === 'searxng' || (provider === 'auto' && expanded);
  const showTavily = provider === 'tavily' || (provider === 'auto' && expanded);
  const showBrave = provider === 'brave' || (provider === 'auto' && expanded);
  const showModelOverride = (provider === 'model' || provider === 'auto') && expanded;
  const showHostedProvider = provider === 'model' || provider === 'auto';
  const hostedOptions = buildHostedSearchOptions(
    hostedSearchProviders ?? [],
    t('settings.webSearchHostedProviderAuto'),
  );
  const modelOptions = hostedSearchModels ?? [];
  // Keep a saved model selectable even if it later disappears from the catalog.
  const savedModelMissing =
    searchModel !== AUTO_HOSTED_MODEL_VALUE &&
    !modelOptions.some((option) => option.value === searchModel);

  function buildValidatedDraft(nextProviderOverride?: WebSearchProvider): {
    webSearch: WebSearchConfig;
    webSearchSecrets: Partial<Record<WebSearchSecretProvider, string | null>>;
  } | null {
    const activeProvider = nextProviderOverride ?? provider;
    const trimmedUrl = searxngUrl.trim();
    const trimmedModel =
      searchModel.trim() && searchModel !== AUTO_HOSTED_MODEL_VALUE ? searchModel.trim() : '';
    const preferredRaw = parseWebSearchDomainInput(preferredDomainsInput);
    const blockedRaw = parseWebSearchDomainInput(blockedDomainsInput);

    if (
      (preferredRaw.length > 0 && !webSearchDomainListSchema.safeParse(preferredRaw).success) ||
      (blockedRaw.length > 0 && !webSearchDomainListSchema.safeParse(blockedRaw).success)
    ) {
      setValidationError(t('settings.webSearchInvalidDomains'));
      return null;
    }

    const explicitHostedProviderId =
      hostedProviderId.trim() && hostedProviderId !== AUTO_HOSTED_PROVIDER_VALUE
        ? hostedProviderId.trim()
        : '';
    const candidate = {
      provider: activeProvider,
      ...(trimmedUrl ? { searxngUrl: trimmedUrl } : {}),
      ...(trimmedModel ? { model: trimmedModel } : {}),
      ...(explicitHostedProviderId ? { hostedProviderId: explicitHostedProviderId } : {}),
      ...(preferredRaw.length > 0 ? { preferredDomains: preferredRaw } : {}),
      ...(blockedRaw.length > 0 ? { blockedDomains: blockedRaw } : {}),
    };
    const parsed = webSearchConfigSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(t('settings.webSearchInvalidUrl'));
      return null;
    }

    const secretUpdates: Partial<Record<WebSearchSecretProvider, string | null>> = {};
    if (clearTavily) secretUpdates.tavily = null;
    else if (tavilyKey.trim()) secretUpdates.tavily = tavilyKey.trim();
    if (clearBrave) secretUpdates.brave = null;
    else if (braveKey.trim()) secretUpdates.brave = braveKey.trim();

    return { webSearch: parsed.data, webSearchSecrets: secretUpdates };
  }

  async function save(event?: FormEvent, nextProviderOverride?: WebSearchProvider) {
    event?.preventDefault();
    setValidationError('');
    setSavedNotice(false);
    const draft = buildValidatedDraft(nextProviderOverride);
    if (!draft) return;

    try {
      await mutation.mutateAsync({
        webSearch: draft.webSearch,
        ...(Object.keys(draft.webSearchSecrets).length > 0
          ? { webSearchSecrets: draft.webSearchSecrets }
          : {}),
      });
      setPreferredDomainsInput(draft.webSearch.preferredDomains?.join(', ') ?? '');
      setBlockedDomainsInput(draft.webSearch.blockedDomains?.join(', ') ?? '');
      setTavilyKey('');
      setClearTavily(false);
      setBraveKey('');
      setClearBrave(false);
      setSavedNotice(true);
    } catch {
      // Mutation error is rendered below.
    }
  }

  async function runConnectivityTest() {
    setValidationError('');
    const draft = buildValidatedDraft();
    if (!draft) return;
    try {
      await testMutation.mutateAsync({
        webSearch: draft.webSearch,
        ...(Object.keys(draft.webSearchSecrets).length > 0
          ? { webSearchSecrets: draft.webSearchSecrets }
          : {}),
      });
    } catch {
      // Mutation error is rendered below.
    }
  }

  const testResult = testMutation.data;
  const testBackendLabel = testResult?.backend
    ? testResult.model
      ? `${testResult.backend} (${testResult.model})`
      : testResult.backend
    : provider;

  return (
    <fieldset className="settings-form-section" disabled={mutation.isPending}>
      <legend>{t('settings.webSearchTitle')}</legend>
      <p className="settings-section-description m-0">{t('settings.webSearchHint')}</p>

      <form className="mt-3 flex flex-col gap-3" onSubmit={(event) => void save(event)} noValidate>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-[220px] flex-1">
            <Select
              value={provider}
              onValueChange={(value) => {
                const next = value as WebSearchProvider;
                setProvider(next);
                setSavedNotice(false);
                setValidationError('');
                testMutation.reset();
                if (next === 'searxng' || next === 'tavily' || next === 'brave') {
                  setExpanded(true);
                } else if (next === 'model') {
                  setExpanded(false);
                  void save(undefined, next);
                } else {
                  void save(undefined, next);
                }
              }}
            >
              <SelectTrigger
                id={`${id}-web-search-provider`}
                aria-label={t('settings.webSearchProviderLabel')}
                className="w-full min-w-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  <SelectItem value="auto">{t('settings.webSearchProviderAuto')}</SelectItem>
                  <SelectItem value="searxng">{t('settings.webSearchProviderSearxng')}</SelectItem>
                  <SelectItem value="tavily">{t('settings.webSearchProviderTavily')}</SelectItem>
                  <SelectItem value="brave">{t('settings.webSearchProviderBrave')}</SelectItem>
                  <SelectItem value="model">{t('settings.webSearchProviderModel')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={testMutation.isPending || mutation.isPending}
            onClick={() => void runConnectivityTest()}
          >
            {testMutation.isPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Wifi data-icon="inline-start" aria-hidden="true" />
            )}
            {testMutation.isPending ? t('settings.webSearchTesting') : t('settings.webSearchTest')}
          </Button>
          {provider === 'auto' || provider === 'model' ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? (
                <ChevronDown data-icon="inline-start" aria-hidden="true" />
              ) : (
                <ChevronRight data-icon="inline-start" aria-hidden="true" />
              )}
              {expanded ? t('settings.gatewayCollapseHide') : t('settings.gatewayCollapseShow')}
            </Button>
          ) : null}
        </div>

        {testResult ? (
          <div
            className={
              testResult.ok
                ? 'flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-2.5 py-1.5 text-xs text-foreground'
                : 'flex items-center gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive'
            }
            role={testResult.ok ? 'status' : 'alert'}
            aria-live="polite"
          >
            {testResult.ok ? (
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>
              {testResult.ok
                ? t('settings.webSearchTestSuccess', {
                    backend: testBackendLabel,
                    latencyMs: testResult.latencyMs,
                    count: testResult.sourceCount,
                  })
                : t('settings.webSearchTestFailed', {
                    latencyMs: testResult.latencyMs,
                    message: testResult.message ?? '',
                  })}
            </span>
          </div>
        ) : testMutation.error ? (
          <p className="settings-error" role="alert">
            {errorMessage(testMutation.error)}
          </p>
        ) : null}

        {showDetails ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-3">
            {showSearxng ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium" htmlFor={`${id}-searxng-url`}>
                  {t('settings.webSearchSearxngUrl')}
                </label>
                <Input
                  id={`${id}-searxng-url`}
                  className="field"
                  type="url"
                  value={searxngUrl}
                  onChange={(event) => {
                    setSearxngUrl(event.target.value);
                    setSavedNotice(false);
                  }}
                  placeholder={t('settings.webSearchSearxngPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground">
                  {t('settings.webSearchSearxngHint')}
                </p>
              </div>
            ) : null}

            {showTavily ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-medium" htmlFor={`${id}-tavily-key`}>
                    {t('settings.webSearchTavilyKey')}
                  </label>
                  {webSearchSecrets?.tavily ? (
                    <div className="flex items-center gap-1.5">
                      {!clearTavily ? (
                        <Badge variant="secondary">{t('settings.providerApiKeySavedBadge')}</Badge>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => {
                          setClearTavily((flag) => !flag);
                          setTavilyKey('');
                          setSavedNotice(false);
                        }}
                      >
                        {clearTavily
                          ? t('settings.providerApiKeyUndoClear')
                          : t('settings.providerApiKeyClear')}
                      </Button>
                    </div>
                  ) : null}
                </div>
                <Input
                  id={`${id}-tavily-key`}
                  className="field"
                  type="password"
                  disabled={clearTavily}
                  value={tavilyKey}
                  onChange={(event) => {
                    setTavilyKey(event.target.value);
                    setClearTavily(false);
                    setSavedNotice(false);
                  }}
                  placeholder={
                    webSearchSecrets?.tavily && !clearTavily
                      ? t('settings.providerApiKeyKeepPlaceholder')
                      : t('settings.webSearchTavilyPlaceholder')
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                />
              </div>
            ) : null}

            {showBrave ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-medium" htmlFor={`${id}-brave-key`}>
                    {t('settings.webSearchBraveKey')}
                  </label>
                  {webSearchSecrets?.brave ? (
                    <div className="flex items-center gap-1.5">
                      {!clearBrave ? (
                        <Badge variant="secondary">{t('settings.providerApiKeySavedBadge')}</Badge>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() => {
                          setClearBrave((flag) => !flag);
                          setBraveKey('');
                          setSavedNotice(false);
                        }}
                      >
                        {clearBrave
                          ? t('settings.providerApiKeyUndoClear')
                          : t('settings.providerApiKeyClear')}
                      </Button>
                    </div>
                  ) : null}
                </div>
                <Input
                  id={`${id}-brave-key`}
                  className="field"
                  type="password"
                  disabled={clearBrave}
                  value={braveKey}
                  onChange={(event) => {
                    setBraveKey(event.target.value);
                    setClearBrave(false);
                    setSavedNotice(false);
                  }}
                  placeholder={
                    webSearchSecrets?.brave && !clearBrave
                      ? t('settings.providerApiKeyKeepPlaceholder')
                      : t('settings.webSearchBravePlaceholder')
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                />
              </div>
            ) : null}

            {showHostedProvider ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium" htmlFor={`${id}-hosted-provider`}>
                  {t('settings.webSearchHostedProvider')}
                </label>
                <Select
                  value={hostedProviderId}
                  onValueChange={(value) => {
                    setHostedProviderId(value);
                    setSavedNotice(false);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-hosted-provider`}
                    className="w-full min-w-0"
                    aria-label={t('settings.webSearchHostedProvider')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      {hostedOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {t('settings.webSearchHostedProviderHint')}
                </p>
              </div>
            ) : null}

            {showModelOverride ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium" htmlFor={`${id}-search-model`}>
                  {t('settings.webSearchModel')}
                </label>
                <Select
                  value={searchModel}
                  onValueChange={(value) => {
                    setSearchModel(value);
                    setSavedNotice(false);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-search-model`}
                    className="w-full min-w-0"
                    aria-label={t('settings.webSearchModel')}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      <SelectItem value={AUTO_HOSTED_MODEL_VALUE}>
                        {t('settings.webSearchModelAuto')}
                      </SelectItem>
                      {savedModelMissing ? (
                        <SelectItem value={searchModel}>{searchModel}</SelectItem>
                      ) : null}
                      {modelOptions.map((option) => (
                        <SelectItem
                          key={`${option.providerId}:${option.value}`}
                          value={option.value}
                        >
                          {option.label} · {option.providerName}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{t('settings.webSearchModelHint')}</p>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-preferred-domains`}>
                {t('settings.webSearchPreferredDomains')}
              </label>
              <Input
                id={`${id}-preferred-domains`}
                className="field"
                value={preferredDomainsInput}
                onChange={(event) => {
                  setPreferredDomainsInput(event.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.webSearchPreferredDomainsPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                {t('settings.webSearchPreferredDomainsHint')}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-blocked-domains`}>
                {t('settings.webSearchBlockedDomains')}
              </label>
              <Input
                id={`${id}-blocked-domains`}
                className="field"
                value={blockedDomainsInput}
                onChange={(event) => {
                  setBlockedDomainsInput(event.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.webSearchBlockedDomainsPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">
                {t('settings.webSearchBlockedDomainsHint')}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="text-xs text-muted-foreground" aria-live="polite">
                {savedNotice ? (
                  <span className="inline-flex items-center gap-1 text-foreground">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('settings.webSearchSaved')}
                  </span>
                ) : null}
              </div>
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {t('settings.webSearchSave')}
              </Button>
            </div>
          </div>
        ) : null}

        {validationError ? (
          <p className="settings-error" role="alert">
            {validationError}
          </p>
        ) : mutation.error ? (
          <p className="settings-error" role="alert">
            {errorMessage(mutation.error)}
          </p>
        ) : null}
      </form>
    </fieldset>
  );
}

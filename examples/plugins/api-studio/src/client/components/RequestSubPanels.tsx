/**
 * @file 渲染请求编辑器的新增子面板：Cookies（P2-02）、前置操作（P2-03）与单接口设置（P2-04）。
 * @implementation 复用 ParamGrid 编辑单接口 Cookies 并展示当前 URL 命中的 Cookie Jar；提供声明式无 eval 的前置操作编排（setVar / wait / runEndpoint）；提供超时、重定向、路径编码与 Cookie Jar 开关配置。
 * @updated 2026-12-19T07:35:00-08:00
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Cookie,
  Play,
  ShieldCheck,
  Sliders,
  Trash2,
  Variable,
} from 'lucide-react';
import { matchCookiesForUrl } from '../../shared/cookie-jar.js';
import { resolveTemplateString } from '../../shared/template.js';
import type {
  ApiCollection,
  ApiEndpoint,
  ApiEnvironment,
  CookieJarEntry,
  EndpointRequestSettings,
  PreProcessorStep,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import { ParamGrid } from './ParamGrid.js';
import type { HostUiKit } from './ui-types.js';

interface CookiesTabPanelProps {
  ep: ApiEndpoint;
  activeEnv: ApiEnvironment | null;
  cookieJar: readonly CookieJarEntry[];
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function CookiesTabPanel({
  ep,
  activeEnv,
  cookieJar,
  actions,
  ui,
  t,
}: CookiesTabPanelProps): React.ReactElement {
  const { Button } = ui;

  const resolvedPreviewUrl = useMemo(() => {
    const vars: Record<string, string> = {};
    if (activeEnv?.baseUrl) vars.baseUrl = activeEnv.baseUrl;
    for (const v of activeEnv?.variables ?? []) {
      if (v.enabled && !v.secret && v.key.trim()) {
        vars[v.key.trim()] = v.value;
      }
    }
    return resolveTemplateString(ep.url.trim(), { variables: vars });
  }, [ep.url, activeEnv]);

  const matchedJarCookies = useMemo(
    () => (ep.settings?.useCookieJar === false ? [] : matchCookiesForUrl(cookieJar, resolvedPreviewUrl)),
    [cookieJar, resolvedPreviewUrl, ep.settings?.useCookieJar],
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div className="as-param-section-head">
          <span>{t('cookiePerRequest')}</span>
          <span className="as-param-section-count">
            {(ep.cookies ?? []).filter((c) => c.enabled && c.key.trim()).length}
          </span>
        </div>
        <ParamGrid
          mode="query"
          rows={ep.cookies ?? []}
          activeEnv={activeEnv}
          t={t}
          onChangeRows={(nextRows) =>
            actions.updateActiveEndpoint((cur) => ({ ...cur, cookies: nextRows }))
          }
          ariaLabel={t('cookiesTab')}
        />
      </div>

      <div className="as-jar-preview-card">
        <div className="as-jar-preview-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Cookie size={13} aria-hidden="true" />
            <span>{t('cookieJarMatching')}</span>
            <span className="as-param-section-count">{matchedJarCookies.length}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => actions.setActiveModal('cookies')}
          >
            {t('cookieOpenManager')}
          </Button>
        </div>
        {matchedJarCookies.length === 0 ? (
          <div className="as-muted-note" style={{ fontSize: 12 }}>
            {t('cookieJarNoMatch')}
          </div>
        ) : (
          <div className="as-jar-preview-list">
            {matchedJarCookies.map((ck) => (
              <div key={ck.id} className="as-jar-preview-row">
                <code className="as-cookie-name">{ck.name}</code>
                <span className="as-cookie-path">
                  {ck.domain}
                  {ck.path}
                </span>
                <code className="as-cookie-val">••••••••</code>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface PreRequestTabPanelProps {
  ep: ApiEndpoint;
  collections: readonly ApiCollection[];
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function makeStepId(): string {
  return `pre-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function PreRequestTabPanel({
  ep,
  collections,
  actions,
  ui,
  t,
}: PreRequestTabPanelProps): React.ReactElement {
  const { Button, Input } = ui;
  const steps = ep.preProcessors ?? [];

  const selectableEndpoints = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [];
    for (const col of collections) {
      for (const item of col.endpoints) {
        if (item.id === ep.id) continue;
        list.push({
          id: item.id,
          label: `${col.name} / [${item.method}] ${item.name}`,
        });
      }
    }
    return list;
  }, [collections, ep.id]);

  const updateSteps = (updater: (cur: PreProcessorStep[]) => PreProcessorStep[]) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      preProcessors: updater(cur.preProcessors ?? []),
    }));
  };

  const addStep = (type: PreProcessorStep['type']) => {
    const id = makeStepId();
    if (type === 'setVar') {
      updateSteps((cur) => [
        ...cur,
        { id, enabled: true, type: 'setVar', targetVar: '', value: '', secret: false },
      ]);
    } else if (type === 'wait') {
      updateSteps((cur) => [...cur, { id, enabled: true, type: 'wait', delayMs: 300 }]);
    } else {
      updateSteps((cur) => [
        ...cur,
        {
          id,
          enabled: true,
          type: 'runEndpoint',
          endpointId: selectableEndpoints[0]?.id ?? '',
        },
      ]);
    }
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    updateSteps((cur) => {
      const target = index + delta;
      if (target < 0 || target >= cur.length) return cur;
      const next = [...cur];
      const [moved] = next.splice(index, 1);
      if (moved) next.splice(target, 0, moved);
      return next;
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="as-prereq-header">
        <span className="as-muted-note">{t('preReqTitle')}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Button type="button" variant="outline" size="xs" onClick={() => addStep('setVar')}>
            <Variable size={11} aria-hidden="true" />
            <span>{t('preReqAddSetVar')}</span>
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => addStep('wait')}>
            <Clock size={11} aria-hidden="true" />
            <span>{t('preReqAddWait')}</span>
          </Button>
          <Button type="button" variant="outline" size="xs" onClick={() => addStep('runEndpoint')}>
            <Play size={11} aria-hidden="true" />
            <span>{t('preReqAddRunEndpoint')}</span>
          </Button>
        </div>
      </div>

      {steps.length === 0 ? (
        <div className="as-empty" style={{ padding: '24px 14px' }}>
          <p>{t('preReqEmpty')}</p>
        </div>
      ) : (
        <div className="as-prereq-list">
          {steps.map((step, idx) => (
            <div key={step.id} className="as-prereq-card" data-enabled={step.enabled}>
              <div className="as-prereq-card-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={step.enabled}
                    onChange={() =>
                      updateSteps((cur) =>
                        cur.map((s) => (s.id === step.id ? { ...s, enabled: !s.enabled } : s)),
                      )
                    }
                    aria-label={`${t('preReqToggleStep')} ${idx + 1}`}
                  />
                  <span className="as-prereq-index as-tabular">#{idx + 1}</span>
                  <span className="as-prereq-type-label">
                    {step.type === 'setVar'
                      ? t('preReqSetVarLabel')
                      : step.type === 'wait'
                        ? t('preReqWaitLabel')
                        : t('preReqRunEndpointLabel')}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className="as-icon-btn"
                    disabled={idx === 0}
                    onClick={() => moveStep(idx, -1)}
                    aria-label={t('preReqMoveUp')}
                  >
                    <ArrowUp size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="as-icon-btn"
                    disabled={idx === steps.length - 1}
                    onClick={() => moveStep(idx, 1)}
                    aria-label={t('preReqMoveDown')}
                  >
                    <ArrowDown size={11} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="as-icon-btn"
                    onClick={() => updateSteps((cur) => cur.filter((s) => s.id !== step.id))}
                    aria-label={t('preReqDeleteStep')}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="as-prereq-card-body">
                {step.type === 'setVar' && (
                  <div className="as-prereq-setvar-grid">
                    <Input
                      value={step.targetVar}
                      onChange={(e) =>
                        updateSteps((cur) =>
                          cur.map((s) =>
                            s.id === step.id && s.type === 'setVar'
                              ? { ...s, targetVar: e.target.value }
                              : s,
                          ),
                        )
                      }
                      placeholder={t('preReqVarNamePlaceholder')}
                      spellCheck={false}
                    />
                    <Input
                      value={step.value}
                      onChange={(e) =>
                        updateSteps((cur) =>
                          cur.map((s) =>
                            s.id === step.id && s.type === 'setVar'
                              ? { ...s, value: e.target.value }
                              : s,
                          ),
                        )
                      }
                      placeholder={t('preReqVarValuePlaceholder')}
                      spellCheck={false}
                    />
                    <label className="as-cookie-flag-chk">
                      <input
                        type="checkbox"
                        checked={Boolean(step.secret)}
                        onChange={(e) =>
                          updateSteps((cur) =>
                            cur.map((s) =>
                              s.id === step.id && s.type === 'setVar'
                                ? { ...s, secret: e.target.checked }
                                : s,
                            ),
                          )
                        }
                      />
                      <span>{t('preReqSecretFlag')}</span>
                    </label>
                  </div>
                )}

                {step.type === 'wait' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="number"
                      className="as-select as-tabular"
                      min={0}
                      max={5000}
                      step={50}
                      value={String(step.delayMs)}
                      onChange={(e) => {
                        const n = Math.max(0, Math.min(5000, Number(e.target.value) || 0));
                        updateSteps((cur) =>
                          cur.map((s) =>
                            s.id === step.id && s.type === 'wait' ? { ...s, delayMs: n } : s,
                          ),
                        );
                      }}
                      style={{ width: 110 }}
                    />
                    <span className="as-muted-note">ms (0 – 5000)</span>
                  </div>
                )}

                {step.type === 'runEndpoint' && (
                  <select
                    className="as-select"
                    value={step.endpointId}
                    onChange={(e) =>
                      updateSteps((cur) =>
                        cur.map((s) =>
                          s.id === step.id && s.type === 'runEndpoint'
                            ? { ...s, endpointId: e.target.value }
                            : s,
                        ),
                      )
                    }
                    aria-label={t('preReqSelectEndpoint')}
                    style={{ width: '100%' }}
                  >
                    <option value="">{t('preReqSelectEndpoint')}</option>
                    {selectableEndpoints.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface RequestSettingsTabPanelProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function RequestSettingsTabPanel({
  ep,
  actions,
  ui,
  t,
}: RequestSettingsTabPanelProps): React.ReactElement {
  const { Switch } = ui;
  const settings = ep.settings ?? {};
  const [timeoutDraft, setTimeoutDraft] = useState<string>(
    settings.timeoutMs !== undefined ? String(settings.timeoutMs) : '',
  );

  useEffect(() => {
    setTimeoutDraft(settings.timeoutMs !== undefined ? String(settings.timeoutMs) : '');
  }, [ep.id, settings.timeoutMs]);

  const updateSettings = (patch: Partial<EndpointRequestSettings>) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      settings: { ...(cur.settings ?? {}), ...patch },
    }));
  };

  const commitTimeoutDraft = (rawInput: string) => {
    const raw = rawInput.trim();
    if (!raw) {
      updateSettings({ timeoutMs: undefined });
      setTimeoutDraft('');
      return;
    }
    const n = Number(raw);
    if (Number.isFinite(n)) {
      const clamped = Math.max(500, Math.min(9000, Math.trunc(n)));
      updateSettings({ timeoutMs: clamped });
      setTimeoutDraft(String(clamped));
    } else {
      setTimeoutDraft(settings.timeoutMs !== undefined ? String(settings.timeoutMs) : '');
    }
  };

  return (
    <div className="as-settings-panel">
      <div className="as-param-section-head" style={{ marginBottom: 4 }}>
        <Sliders size={12} aria-hidden="true" />
        <span>{t('settingsTitle')}</span>
      </div>

      <div className="as-settings-row">
        <div className="as-settings-meta">
          <div className="as-settings-label">{t('settingsTimeout')}</div>
          <div className="as-settings-desc">{t('settingsTimeoutHint')}</div>
        </div>
        <input
          type="number"
          className="as-select as-tabular"
          min={500}
          max={9000}
          step={100}
          value={timeoutDraft}
          placeholder="8500"
          aria-label={t('settingsTimeout')}
          onChange={(e) => setTimeoutDraft(e.target.value)}
          onBlur={(e) => commitTimeoutDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitTimeoutDraft(timeoutDraft);
            }
          }}
          style={{ width: 110 }}
        />
      </div>

      <div className="as-settings-row">
        <div className="as-settings-meta">
          <div className="as-settings-label">{t('settingsFollowRedirects')}</div>
          <div className="as-settings-desc">{t('settingsFollowRedirectsHint')}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {settings.followRedirects !== false && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span className="as-muted-note">{t('settingsMaxRedirects')}</span>
              <input
                type="number"
                className="as-select as-tabular"
                min={0}
                max={10}
                value={String(settings.maxRedirects ?? 5)}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(10, Math.trunc(Number(e.target.value) || 0)));
                  updateSettings({ maxRedirects: n });
                }}
                style={{ width: 64 }}
              />
            </label>
          )}
          <Switch
            checked={settings.followRedirects !== false}
            onCheckedChange={(checked) => updateSettings({ followRedirects: checked })}
            aria-label={t('settingsFollowRedirects')}
          />
        </div>
      </div>

      <div className="as-settings-row">
        <div className="as-settings-meta">
          <div className="as-settings-label">{t('settingsEncodePath')}</div>
          <div className="as-settings-desc">{t('settingsEncodePathHint')}</div>
        </div>
        <Switch
          checked={settings.encodePath !== false}
          onCheckedChange={(checked) => updateSettings({ encodePath: checked })}
          aria-label={t('settingsEncodePath')}
        />
      </div>

      <div className="as-settings-row">
        <div className="as-settings-meta">
          <div className="as-settings-label">{t('settingsUseCookieJar')}</div>
          <div className="as-settings-desc">{t('settingsUseCookieJarHint')}</div>
        </div>
        <Switch
          checked={settings.useCookieJar !== false}
          onCheckedChange={(checked) => updateSettings({ useCookieJar: checked })}
          aria-label={t('settingsUseCookieJar')}
        />
      </div>

      <div className="as-settings-row">
        <div className="as-settings-meta">
          <div className="as-settings-label">{t('settingsStrictAdditional')}</div>
          <div className="as-settings-desc">{t('settingsStrictAdditionalHint')}</div>
        </div>
        <Switch
          checked={Boolean(settings.strictAdditionalProperties)}
          onCheckedChange={(checked) => updateSettings({ strictAdditionalProperties: checked })}
          aria-label={t('settingsStrictAdditional')}
        />
      </div>

      <div className="as-settings-ssl-note">
        <ShieldCheck size={13} aria-hidden="true" />
        <span>{t('settingsSslNote')}</span>
      </div>
    </div>
  );
}

/**
 * @file 渲染环境变量与加密 Secret 管理弹窗。
 * @implementation 支持环境增删、变量编辑、宿主加密库 Secret 写入以及 .env / Postman 环境批量导入导出。
 * @updated 2026-12-29T22:28:00-08:00
 */
import React, { useEffect, useState } from 'react';
import { Copy, Download, Lock, Plus, Trash2, Upload } from 'lucide-react';
import {
  buildEnvironmentDownloadFilename,
  exportEnvironmentAsDotEnv,
  exportEnvironmentAsPostmanJson,
} from '../../../shared/exporters.js';
import { parseEnvironmentImport } from '../../../shared/importers.js';
import type { ApiEnvironment, EnvVariable } from '../../../shared/types.js';
import type { StudioModalSharedProps } from './types.js';

export function EnvModal({
  store,
  actions,
  sdk,
  ui,
  t,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button, Input } = ui;
  const [selectedEnvId, setSelectedEnvId] = useState<string>(
    store.activeEnvId ?? store.environments[0]?.id ?? '',
  );
  const [newEnvName, setNewEnvName] = useState('');
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const [envImportOpen, setEnvImportOpen] = useState(false);
  const [envImportText, setEnvImportText] = useState('');
  const [envImportBusy, setEnvImportBusy] = useState(false);

  useEffect(() => {
    setSelectedEnvId(store.activeEnvId ?? store.environments[0]?.id ?? '');
    setEnvImportOpen(false);
    setEnvImportText('');
    setEnvImportBusy(false);
    setSecretDrafts({});
  }, [store.projectId, store.activeEnvId, store.environments]);

  const currentEnv =
    store.environments.find((e) => e.id === selectedEnvId) ?? store.environments[0] ?? null;

  const updateEnv = (envId: string, updater: (env: ApiEnvironment) => ApiEnvironment) => {
    const next = store.environments.map((e) => (e.id === envId ? updater(e) : e));
    void actions.saveEnvironments(next, store.activeEnvId);
  };

  const handleAddEnv = () => {
    const name = newEnvName.trim();
    if (!name) return;
    const env: ApiEnvironment = {
      id: `env-${Date.now().toString(36)}`,
      name,
      baseUrl: 'http://127.0.0.1:3000',
      variables: [
        {
          id: `var-base-${Date.now().toString(36)}`,
          key: 'baseUrl',
          value: 'http://127.0.0.1:3000',
          secret: false,
          enabled: true,
        },
      ],
      updatedAt: new Date().toISOString(),
    };
    setNewEnvName('');
    setSelectedEnvId(env.id);
    void actions.saveEnvironments([...store.environments, env], env.id);
  };

  const handleDuplicateEnv = () => {
    if (!currentEnv) return;
    const now = Date.now().toString(36);
    const copy: ApiEnvironment = {
      ...currentEnv,
      id: `env-${now}`,
      name: `${currentEnv.name} Copy`,
      variables: currentEnv.variables.map((v, idx) => ({
        ...v,
        id: `var-${now}-${idx}`,
        value: v.secret ? '' : v.value,
        hasSecret: false,
      })),
      updatedAt: new Date().toISOString(),
    };
    setSelectedEnvId(copy.id);
    void actions.saveEnvironments([...store.environments, copy], copy.id);
  };

  const handleDeleteEnv = async () => {
    if (!currentEnv || store.environments.length <= 1) return;
    for (const v of currentEnv.variables) {
      if (v.secret && v.key.trim()) {
        await actions.deleteEnvSecret(currentEnv.id, v.key.trim()).catch(() => undefined);
      }
    }
    const next = store.environments.filter((e) => e.id !== currentEnv.id);
    const nextActive =
      store.activeEnvId === currentEnv.id ? (next[0]?.id ?? null) : store.activeEnvId;
    setSelectedEnvId(next[0]?.id ?? '');
    await actions.saveEnvironments(next, nextActive);
  };

  const handleExportEnv = (format: 'dotenv' | 'postman') => {
    if (!currentEnv || typeof document === 'undefined' || typeof URL === 'undefined') return;
    const content =
      format === 'dotenv'
        ? exportEnvironmentAsDotEnv(currentEnv)
        : exportEnvironmentAsPostmanJson(currentEnv);
    const filename = buildEnvironmentDownloadFilename(currentEnv.name, format);
    const mime =
      format === 'dotenv' ? 'text/plain;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    sdk.ui.toast({
      message: `${t('envExported')} (${filename})`,
      tone: 'success',
      durationMs: 2200,
    });
  };

  const handleImportEnvMerge = async () => {
    if (!currentEnv || !envImportText.trim() || envImportBusy) return;
    setEnvImportBusy(true);
    try {
      const parsed = parseEnvironmentImport(envImportText);
      const now = Date.now().toString(36);
      const existingByKey = new Map(
        currentEnv.variables.map((v) => [v.key.trim().toLowerCase(), v]),
      );
      const mergedVars: EnvVariable[] = [...currentEnv.variables];
      const secretsToStore: Array<{ key: string; value: string }> = [];

      parsed.variables.forEach((incoming, idx) => {
        const normKey = incoming.key.trim().toLowerCase();
        const prev = existingByKey.get(normKey);
        const isSecret = incoming.secret || Boolean(prev?.secret);
        if (isSecret && incoming.value) {
          secretsToStore.push({ key: incoming.key, value: incoming.value });
        }
        if (prev) {
          const targetIdx = mergedVars.findIndex((v) => v.id === prev.id);
          if (targetIdx >= 0) {
            mergedVars[targetIdx] = {
              ...prev,
              key: incoming.key,
              value: isSecret ? '' : incoming.value,
              secret: isSecret,
              hasSecret: isSecret ? Boolean(incoming.value) || prev.hasSecret : false,
              enabled: incoming.enabled,
            };
          }
        } else {
          const created: EnvVariable = {
            id: `var-imp-${now}-${idx}`,
            key: incoming.key,
            value: isSecret ? '' : incoming.value,
            secret: isSecret,
            hasSecret: isSecret ? Boolean(incoming.value) : false,
            enabled: incoming.enabled,
          };
          mergedVars.push(created);
          existingByKey.set(normKey, created);
        }
      });

      const nextEnvs = store.environments.map((e) =>
        e.id === currentEnv.id
          ? { ...e, variables: mergedVars, updatedAt: new Date().toISOString() }
          : e,
      );
      await actions.saveEnvironments(nextEnvs, store.activeEnvId);
      for (const sec of secretsToStore) {
        await actions.setEnvSecret(currentEnv.id, sec.key, sec.value);
      }

      setEnvImportText('');
      setEnvImportOpen(false);
      sdk.ui.toast({
        message: `${t('envImportSuccess')} (${parsed.variables.length})`,
        tone: 'success',
        durationMs: 2400,
      });
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setEnvImportBusy(false);
    }
  };

  return renderModalShell(
    t('envModalTitle'),
    <>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {store.environments.map((env) => (
          <button
            key={env.id}
            type="button"
            className="as-icon-btn"
            data-active={currentEnv?.id === env.id}
            onClick={() => setSelectedEnvId(env.id)}
          >
            <span>{env.name}</span>
          </button>
        ))}
        <Input
          value={newEnvName}
          placeholder={t('envNamePlaceholder')}
          spellCheck={false}
          className="h-7 w-32 text-xs"
          onChange={(e) => setNewEnvName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddEnv();
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={!newEnvName.trim()}
          onClick={handleAddEnv}
        >
          <Plus size={11} aria-hidden="true" />
          <span>{t('addEnv')}</span>
        </Button>
      </div>

      {currentEnv && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="as-env-toolbar">
            <div className="as-env-toolbar-group">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setEnvImportOpen((prev) => !prev)}
              >
                <Upload size={11} aria-hidden="true" />
                <span>{t('envImportToggle')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => handleExportEnv('dotenv')}
              >
                <Download size={11} aria-hidden="true" />
                <span>{t('envExportDotEnv')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => handleExportEnv('postman')}
              >
                <Download size={11} aria-hidden="true" />
                <span>{t('envExportPostman')}</span>
              </Button>
            </div>
            <div className="as-env-toolbar-group">
              <Button type="button" variant="outline" size="xs" onClick={handleDuplicateEnv}>
                <Copy size={11} aria-hidden="true" />
                <span>{t('envDuplicate')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={store.environments.length <= 1}
                onClick={() => void handleDeleteEnv()}
              >
                <Trash2 size={11} aria-hidden="true" />
                <span>{t('envDelete')}</span>
              </Button>
            </div>
          </div>

          {envImportOpen && (
            <div className="as-env-import-box">
              <ui.Textarea
                className="as-textarea"
                rows={5}
                spellCheck={false}
                value={envImportText}
                placeholder={t('envImportPlaceholder')}
                onChange={(e) => setEnvImportText(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setEnvImportOpen(false);
                    setEnvImportText('');
                  }}
                >
                  {t('close')}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="xs"
                  disabled={envImportBusy || !envImportText.trim()}
                  onClick={() => void handleImportEnvMerge()}
                >
                  {t('envImportApply')}
                </Button>
              </div>
            </div>
          )}

          <div className="as-kv-grid">
            {currentEnv.variables.map((v: EnvVariable) => {
              const draftKey = `${currentEnv.id}:${v.id}`;
              return (
                <div key={v.id} className="as-kv-row">
                  <ui.Checkbox
                    checked={v.enabled}
                    aria-label={`Enable ${v.key || 'variable'}`}
                    onCheckedChange={(checked) =>
                      updateEnv(currentEnv.id, (env) => ({
                        ...env,
                        variables: env.variables.map((row) =>
                          row.id === v.id ? { ...row, enabled: checked } : row,
                        ),
                      }))
                    }
                  />
                  <Input
                    value={v.key}
                    placeholder="KEY"
                    spellCheck={false}
                    className="h-7 w-32 font-mono text-xs"
                    onChange={(e) =>
                      updateEnv(currentEnv.id, (env) => ({
                        ...env,
                        variables: env.variables.map((row) =>
                          row.id === v.id ? { ...row, key: e.target.value } : row,
                        ),
                      }))
                    }
                  />
                  {v.secret ? (
                    <>
                      <Input
                        type="password"
                        value={secretDrafts[draftKey] ?? ''}
                        placeholder={
                          v.hasSecret
                            ? t('envSecretStoredPlaceholder')
                            : t('envSecretEnterPlaceholder')
                        }
                        className="h-7 flex-1 font-mono text-xs"
                        onChange={(e) =>
                          setSecretDrafts((prev) => ({ ...prev, [draftKey]: e.target.value }))
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={!v.key.trim() || !(secretDrafts[draftKey] ?? '').trim()}
                        onClick={() => {
                          void (async () => {
                            const val = secretDrafts[draftKey] ?? '';
                            if (!v.key.trim() || !val.trim()) return;
                            await actions.setEnvSecret(currentEnv.id, v.key.trim(), val);
                            setSecretDrafts((prev) => ({ ...prev, [draftKey]: '' }));
                            sdk.ui.toast({
                              message: `Encrypted secret "${v.key}" saved`,
                              tone: 'success',
                              durationMs: 2000,
                            });
                          })();
                        }}
                      >
                        <Lock size={11} aria-hidden="true" />
                        <span>{t('envSaveSecret')}</span>
                      </Button>
                    </>
                  ) : (
                    <Input
                      value={v.value}
                      placeholder="Value"
                      spellCheck={false}
                      className="h-7 flex-1 font-mono text-xs"
                      onChange={(e) =>
                        updateEnv(currentEnv.id, (env) => ({
                          ...env,
                          variables: env.variables.map((row) =>
                            row.id === v.id ? { ...row, value: e.target.value } : row,
                          ),
                        }))
                      }
                    />
                  )}
                  <label
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5 }}
                  >
                    <ui.Checkbox
                      checked={v.secret}
                      onCheckedChange={(checked) =>
                        updateEnv(currentEnv.id, (env) => ({
                          ...env,
                          variables: env.variables.map((row) =>
                            row.id === v.id
                              ? {
                                  ...row,
                                  secret: checked,
                                  value: checked ? '' : row.value,
                                }
                              : row,
                          ),
                        }))
                      }
                    />
                    <span>{t('envSecretLabel')}</span>
                  </label>
                  <button
                    type="button"
                    className="as-icon-btn"
                    aria-label={`Delete ${v.key || 'variable'}`}
                    onClick={() => {
                      if (v.secret && v.key.trim()) {
                        void actions.deleteEnvSecret(currentEnv.id, v.key.trim());
                      }
                      updateEnv(currentEnv.id, (env) => ({
                        ...env,
                        variables: env.variables.filter((row) => row.id !== v.id),
                      }));
                    }}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>

          <div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() =>
                updateEnv(currentEnv.id, (env) => ({
                  ...env,
                  variables: [
                    ...env.variables,
                    {
                      id: `var-${Date.now().toString(36)}`,
                      key: '',
                      value: '',
                      secret: false,
                      enabled: true,
                    },
                  ],
                }))
              }
            >
              <Plus size={11} aria-hidden="true" />
              <span>{t('addVar')}</span>
            </Button>
          </div>
        </div>
      )}
    </>,
    true,
  );
}

/**
 * @file 请求编辑器的一体化胶囊地址栏组件：Method 选择、BaseURL 芯片/绑定浮层、Path 输入框、拆分发送按钮与拆分保存/另存为用例按钮。
 * @implementation 从 RequestEditor.tsx 拆分的单一职责子组件，内聚地址栏浮层的开关、Esc 焦点恢复与点击外部关闭逻辑。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React, { useEffect, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Activity,
  ChevronDown,
  Copy,
  FlaskConical,
  Gauge,
  Link2,
  Loader2,
  Save,
  Send,
  Unlink2,
} from 'lucide-react';
import { buildRedactedCurl } from '../../../shared/redaction.js';
import { mergeEndpointBaseUrl, splitEndpointBaseUrl } from '../../../shared/template.js';
import { HTTP_METHODS, type HttpMethod } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, RequestTabState } from '../../store.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

export interface ServerChoice {
  label: string;
  prefix: string;
  displayUrl: string;
}

interface RequestUrlBarProps {
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  primaryBaseUrl: string;
  activeEnvBaseUrl: string;
  serverChoices: ServerChoice[];
  urlSplit: ReturnType<typeof splitEndpointBaseUrl>;
  chipDisplayUrl: string;
}

export function RequestUrlBar({
  activeTab,
  actions,
  sdk,
  ui,
  t,
  primaryBaseUrl,
  activeEnvBaseUrl,
  serverChoices,
  urlSplit,
  chipDisplayUrl,
}: RequestUrlBarProps): React.ReactElement {
  const { Button } = ui;
  const ep = activeTab.endpoint;
  const [basePopoverOpen, setBasePopoverOpen] = useState(false);
  const [sendMenuOpen, setSendMenuOpen] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [saveCasePromptOpen, setSaveCasePromptOpen] = useState(false);
  const [caseNameDraft, setCaseNameDraft] = useState('');

  const saveWrapRef = useRef<HTMLDivElement | null>(null);
  const saveCaretRef = useRef<HTMLButtonElement | null>(null);
  const baseWrapRef = useRef<HTMLDivElement | null>(null);
  const baseTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sendWrapRef = useRef<HTMLDivElement | null>(null);
  const sendCaretRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!saveMenuOpen && !saveCasePromptOpen) return;
    const onDown = (e: MouseEvent) => {
      if (saveWrapRef.current && !saveWrapRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
        setSaveCasePromptOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSaveMenuOpen(false);
        setSaveCasePromptOpen(false);
        saveCaretRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [saveMenuOpen, saveCasePromptOpen]);

  useEffect(() => {
    if (!basePopoverOpen && !sendMenuOpen) return;
    const onDocMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (basePopoverOpen && baseWrapRef.current && !baseWrapRef.current.contains(target)) {
        setBasePopoverOpen(false);
      }
      if (sendMenuOpen && sendWrapRef.current && !sendWrapRef.current.contains(target)) {
        setSendMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (basePopoverOpen) {
          setBasePopoverOpen(false);
          baseTriggerRef.current?.focus();
        }
        if (sendMenuOpen) {
          setSendMenuOpen(false);
          sendCaretRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [basePopoverOpen, sendMenuOpen]);

  const handleCopyCurlFromSendMenu = async () => {
    setSendMenuOpen(false);
    const curl = buildRedactedCurl(ep, ep.url);
    try {
      await navigator.clipboard.writeText(curl);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: curl, tone: 'info', durationMs: 3600 });
    }
  };

  const handleSelectBasePrefix = (prefix: string) => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      const nextPath = currentSplit.bound
        ? currentSplit.pathPart
        : cur.url.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]+/u, '');
      return {
        ...cur,
        url: mergeEndpointBaseUrl(prefix, nextPath || '/'),
      };
    });
  };

  const handleDetachBaseUrl = () => {
    setBasePopoverOpen(false);
    actions.updateActiveEndpoint((cur) => {
      const currentSplit = splitEndpointBaseUrl(cur.url, primaryBaseUrl);
      if (!currentSplit.bound) return cur;
      const expandedBase =
        currentSplit.basePrefix === '{{baseUrl}}' ? activeEnvBaseUrl : currentSplit.basePrefix;
      return {
        ...cur,
        url: expandedBase
          ? mergeEndpointBaseUrl(expandedBase, currentSplit.pathPart)
          : currentSplit.pathPart || '/',
      };
    });
  };

  return (
    <div className="as-url-bar">
      <div className="as-url-capsule">
        <StudioSelect
          size="sm"
          ariaLabel="HTTP Method"
          triggerClassName="as-capsule-method"
          dataMethod={ep.method}
          value={ep.method}
          options={HTTP_METHODS.map((m) => ({ value: m, label: m, dataMethod: m }))}
          onChange={(val) =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              method: val as HttpMethod,
            }))
          }
        />

        <span className="as-capsule-sep" aria-hidden="true" />

        {urlSplit.bound ? (
          <div className="as-baseurl-wrap" ref={baseWrapRef}>
            <HostTooltip content={t('baseUrlChipTooltip')}>
              <button
                ref={baseTriggerRef}
                type="button"
                className="as-baseurl-chip"
                onClick={() => setBasePopoverOpen((v) => !v)}
                aria-expanded={basePopoverOpen}
              >
                <span className="as-baseurl-chip-text font-mono">{chipDisplayUrl}</span>
                <ChevronDown size={11} aria-hidden="true" />
              </button>
            </HostTooltip>

            {basePopoverOpen && (
              <div
                className="as-baseurl-popover"
                role="dialog"
                aria-label={t('baseUrlPopoverTitle')}
              >
                <div className="as-baseurl-popover-title">{t('baseUrlPopoverTitle')}</div>
                {serverChoices.length === 0 ? (
                  <div className="as-wand-empty">{t('baseUrlNoServers')}</div>
                ) : (
                  serverChoices.map((srv) => (
                    <button
                      key={srv.prefix}
                      type="button"
                      className="as-baseurl-option"
                      data-active={
                        urlSplit.basePrefix === srv.prefix || chipDisplayUrl === srv.displayUrl
                      }
                      onClick={() => handleSelectBasePrefix(srv.prefix)}
                    >
                      <span className="as-baseurl-option-label">{srv.label}</span>
                      <code className="as-baseurl-option-url">{srv.displayUrl}</code>
                    </button>
                  ))
                )}
                <div className="as-dropdown-sep" role="separator" />
                <button type="button" className="as-baseurl-action" onClick={handleDetachBaseUrl}>
                  <Unlink2 size={12} aria-hidden="true" />
                  <span>{t('baseUrlDetach')}</span>
                </button>
              </div>
            )}
          </div>
        ) : serverChoices.length > 0 ? (
          <div className="as-baseurl-wrap" ref={baseWrapRef}>
            <HostTooltip content={t('baseUrlBindEnv')}>
              <button
                ref={baseTriggerRef}
                type="button"
                className="as-baseurl-bind-btn"
                onClick={() => setBasePopoverOpen((v) => !v)}
                aria-expanded={basePopoverOpen}
                aria-label={t('baseUrlBindEnv')}
              >
                <Link2 size={12} aria-hidden="true" />
              </button>
            </HostTooltip>

            {basePopoverOpen && (
              <div
                className="as-baseurl-popover"
                role="dialog"
                aria-label={t('baseUrlPopoverTitle')}
              >
                <div className="as-baseurl-popover-title">{t('baseUrlPopoverTitle')}</div>
                {serverChoices.map((srv) => (
                  <button
                    key={srv.prefix}
                    type="button"
                    className="as-baseurl-option"
                    onClick={() => handleSelectBasePrefix(srv.prefix)}
                  >
                    <span className="as-baseurl-option-label">{srv.label}</span>
                    <code className="as-baseurl-option-url">{srv.displayUrl}</code>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        <input
          type="text"
          value={urlSplit.bound ? urlSplit.pathPart : ep.url}
          spellCheck={false}
          placeholder={
            urlSplit.bound
              ? t('urlPathPlaceholder')
              : 'https://api.example.com/v1/users or {{baseUrl}}/items'
          }
          aria-label="Request URL"
          className="as-capsule-input font-mono"
          onChange={(e) => {
            const rawVal = e.target.value;
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              url: urlSplit.bound ? mergeEndpointBaseUrl(urlSplit.basePrefix, rawVal) : rawVal,
            }));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !activeTab.sending && ep.url.trim()) {
              e.preventDefault();
              void actions.sendActiveRequest();
            }
          }}
        />
      </div>

      {/* Split Send Button (Primary Send + Dropdown for SSE / Copy cURL) */}
      <div className="as-split-send" ref={sendWrapRef}>
        <Button
          type="button"
          variant="default"
          size="sm"
          className="as-split-send-main"
          disabled={activeTab.sending || !ep.url.trim()}
          onClick={() => void actions.sendActiveRequest()}
        >
          {activeTab.sending ? (
            <Loader2 size={13} className="as-spin" aria-hidden="true" />
          ) : (
            <Send size={13} aria-hidden="true" />
          )}
          <span>{activeTab.sending ? t('sending') : t('send')}</span>
        </Button>
        <HostTooltip content={t('sendMenuAria')}>
          <button
            ref={sendCaretRef}
            type="button"
            className="as-split-send-caret"
            disabled={!ep.url.trim()}
            aria-expanded={sendMenuOpen}
            aria-haspopup="menu"
            aria-label={t('sendMenuAria')}
            onClick={() => setSendMenuOpen((v) => !v)}
          >
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        </HostTooltip>

        {sendMenuOpen && (
          <div className="as-dropdown-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="as-dropdown-item"
              onClick={() => {
                setSendMenuOpen(false);
                actions.openSseFromEndpoint(ep);
              }}
            >
              <Activity size={13} aria-hidden="true" />
              <span>{t('sseStreamCurrent')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="as-dropdown-item"
              onClick={() => {
                setSendMenuOpen(false);
                actions.setActiveModal('load-test');
              }}
            >
              <Gauge size={13} aria-hidden="true" />
              <span>{t('loadTestAction')}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="as-dropdown-item"
              onClick={() => void handleCopyCurlFromSendMenu()}
            >
              <Copy size={13} aria-hidden="true" />
              <span>{t('copyCurl')}</span>
            </button>
          </div>
        )}
      </div>

      <div className="as-split-save" ref={saveWrapRef}>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="as-split-save-main"
          onClick={() => void actions.saveActiveEndpoint()}
        >
          <Save size={13} aria-hidden="true" />
          <span>{activeTab.activeCaseId ? t('saveUpdateCaseAction') : t('save')}</span>
        </Button>
        <HostTooltip content={t('saveMenuAria')}>
          <button
            ref={saveCaretRef}
            type="button"
            className="as-split-save-caret"
            aria-expanded={saveMenuOpen || saveCasePromptOpen}
            aria-haspopup="menu"
            aria-label={t('saveMenuAria')}
            onClick={() => {
              setSaveCasePromptOpen(false);
              setSaveMenuOpen((v) => !v);
            }}
          >
            <ChevronDown size={12} aria-hidden="true" />
          </button>
        </HostTooltip>

        {saveMenuOpen && (
          <div className="as-dropdown-menu" role="menu">
            <button
              type="button"
              role="menuitem"
              className="as-dropdown-item"
              onClick={() => {
                setSaveMenuOpen(false);
                void actions.saveActiveEndpoint();
              }}
            >
              <Save size={13} aria-hidden="true" />
              <span>
                {activeTab.activeCaseId ? t('saveUpdateCaseAction') : t('saveEndpointAction')}
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="as-dropdown-item"
              onClick={() => {
                setSaveMenuOpen(false);
                setCaseNameDraft(
                  activeTab.activeCaseName ? `${activeTab.activeCaseName} Copy` : '',
                );
                setSaveCasePromptOpen(true);
              }}
            >
              <FlaskConical size={13} aria-hidden="true" />
              <span>{t('saveAsCaseAction')}</span>
            </button>
          </div>
        )}

        {saveCasePromptOpen && (
          <form
            className="as-save-case-popover"
            role="dialog"
            aria-label={t('saveAsCaseTitle')}
            onSubmit={(e) => {
              e.preventDefault();
              if (!caseNameDraft.trim()) return;
              const name = caseNameDraft.trim();
              setSaveCasePromptOpen(false);
              setCaseNameDraft('');
              void actions.saveActiveAsCase(name);
            }}
          >
            <div className="as-baseurl-popover-title">{t('saveAsCaseTitle')}</div>
            <input
              type="text"
              className="as-design-cell-input"
              aria-label={t('saveAsCasePlaceholder')}
              autoFocus
              value={caseNameDraft}
              placeholder={t('saveAsCasePlaceholder')}
              onChange={(e) => setCaseNameDraft(e.target.value)}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginTop: 6 }}>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setSaveCasePromptOpen(false);
                  saveCaretRef.current?.focus();
                }}
              >
                {t('cancel')}
              </Button>
              <Button type="submit" variant="default" size="xs" disabled={!caseNameDraft.trim()}>
                {t('saveAsCaseConfirm')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

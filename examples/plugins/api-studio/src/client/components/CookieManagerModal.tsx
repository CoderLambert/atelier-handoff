/**
 * @file 全局 Cookie Jar 管理器弹窗（P2-02）。
 * @implementation 支持按域名分组查看与搜索已保存 Cookie、新增/启停/删除单条 Cookie、按域名或全量清空、值默认掩码并支持单条明文显隐。
 * @updated 2026-12-19T07:31:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Cookie, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react';
import type { CookieJarEntry } from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController } from '../store.js';
import type { HostUiKit } from './ui-types.js';

interface CookieManagerModalProps {
  cookies: readonly CookieJarEntry[];
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onClose: () => void;
}

export function CookieManagerModal({
  cookies,
  actions,
  ui,
  t,
  onClose,
}: CookieManagerModalProps): React.ReactElement {
  const { Button, Input } = ui;
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [domain, setDomain] = useState('');
  const [path, setPath] = useState('/');
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [secure, setSecure] = useState(false);
  const [httpOnly, setHttpOnly] = useState(false);
  const [saving, setSaving] = useState(false);

  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cookies;
    return cookies.filter(
      (c) =>
        c.domain.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.path.toLowerCase().includes(q),
    );
  }, [cookies, search]);

  const groupedByDomain = useMemo(() => {
    const map = new Map<string, CookieJarEntry[]>();
    for (const item of filtered) {
      const list = map.get(item.domain) ?? [];
      list.push(item);
      map.set(item.domain, list);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [filtered]);

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domain.trim() || !name.trim() || saving) return;
    setSaving(true);
    try {
      await actions.upsertCookie({
        domain: domain.trim(),
        path: path.trim() || '/',
        name: name.trim(),
        value,
        secure,
        httpOnly,
        enabled: true,
      });
      setName('');
      setValue('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="as-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="as-modal as-modal-lg"
        role="dialog"
        aria-modal="true"
        aria-label={t('cookieManagerTitle')}
      >
        <div className="as-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cookie size={15} aria-hidden="true" />
            <span>{t('cookieManagerTitle')}</span>
            <span className="as-cookie-count-pill as-tabular">{cookies.length}</span>
          </div>
          <button
            type="button"
            className="as-icon-btn"
            onClick={onClose}
            aria-label={t('close')}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="as-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="as-muted-note" style={{ margin: 0 }}>
            {t('cookieManagerHint')}
          </p>

          {/* Add Cookie Form */}
          <form className="as-cookie-add-form" onSubmit={(e) => void handleAdd(e)}>
            <Input
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder={`${t('cookieDomain')} (e.g. api.example.com)`}
              spellCheck={false}
            />
            <Input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={t('cookiePath')}
              spellCheck={false}
            />
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('cookieName')}
              spellCheck={false}
            />
            <Input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t('cookieValue')}
              spellCheck={false}
            />
            <label className="as-cookie-flag-chk">
              <input
                type="checkbox"
                checked={secure}
                onChange={(e) => setSecure(e.target.checked)}
              />
              <span>Secure</span>
            </label>
            <label className="as-cookie-flag-chk">
              <input
                type="checkbox"
                checked={httpOnly}
                onChange={(e) => setHttpOnly(e.target.checked)}
              />
              <span>HttpOnly</span>
            </label>
            <Button
              type="submit"
              variant="default"
              size="xs"
              disabled={!domain.trim() || !name.trim() || saving}
            >
              <Plus size={12} aria-hidden="true" />
              <span>{t('cookieAdd')}</span>
            </Button>
          </form>

          {/* Search & Clear All */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Input
              aria-label={t('cookieSearchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('cookieSearchPlaceholder')}
              className="flex-1"
              spellCheck={false}
            />
            {search.trim() !== '' && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                aria-label={t('clearSearch')}
                onClick={() => setSearch('')}
              >
                <X size={12} aria-hidden="true" />
              </Button>
            )}
            {cookies.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => void actions.clearCookies()}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>{t('cookieClearAll')}</span>
              </Button>
            )}
          </div>

          {/* Grouped Cookie List */}
          <div className="as-cookie-groups">
            {groupedByDomain.length === 0 ? (
              <div className="as-empty" style={{ padding: '20px 12px' }}>
                {cookies.length > 0 && search.trim() !== '' ? (
                  <>
                    <p>{t('noMatchingEndpoints')}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setSearch('')}
                    >
                      {t('clearSearch')}
                    </Button>
                  </>
                ) : (
                  <p>{t('cookieJarEmpty')}</p>
                )}
              </div>
            ) : (
              groupedByDomain.map(([dom, list]) => (
                <div key={dom} className="as-cookie-domain-group">
                  <div className="as-cookie-domain-head">
                    <span className="as-cookie-domain-title">
                      {dom} <span className="as-tabular">({list.length})</span>
                    </span>
                    <button
                      type="button"
                      className="as-link-btn"
                      onClick={() => void actions.clearCookies(dom)}
                    >
                      {t('cookieClearDomain')}
                    </button>
                  </div>
                  <div className="as-cookie-list">
                    {list.map((ck) => {
                      const revealed = revealedIds.has(ck.id);
                      return (
                        <div key={ck.id} className="as-cookie-row" data-enabled={ck.enabled}>
                          <input
                            type="checkbox"
                            checked={ck.enabled}
                            onChange={() =>
                              void actions.upsertCookie({
                                ...ck,
                                enabled: !ck.enabled,
                              })
                            }
                            aria-label={`${t('cookieToggleEnabled')} ${ck.name}`}
                          />
                          <div className="as-cookie-main">
                            <div className="as-cookie-top">
                              <code className="as-cookie-name">{ck.name}</code>
                              <span className="as-cookie-path">{ck.path}</span>
                              {ck.secure && <span className="as-cookie-badge">Secure</span>}
                              {ck.httpOnly && <span className="as-cookie-badge">HttpOnly</span>}
                              {ck.sameSite && (
                                <span className="as-cookie-badge">SameSite={ck.sameSite}</span>
                              )}
                            </div>
                            <div className="as-cookie-val-row">
                              <code className="as-cookie-val">
                                {revealed ? ck.value || '(empty)' : '••••••••••••'}
                              </code>
                              {ck.expires && (
                                <span className="as-cookie-exp as-tabular">
                                  Exp: {ck.expires.slice(0, 19).replace('T', ' ')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="as-cookie-actions">
                            <button
                              type="button"
                              className="as-icon-btn"
                              onClick={() => toggleReveal(ck.id)}
                              title={t('cookieRevealValue')}
                              aria-label={t('cookieRevealValue')}
                            >
                              {revealed ? (
                                <EyeOff size={12} aria-hidden="true" />
                              ) : (
                                <Eye size={12} aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              className="as-icon-btn"
                              onClick={() => void actions.deleteCookie(ck.id)}
                              title={t('tryItRemoveRow')}
                              aria-label={`Delete cookie ${ck.name}`}
                            >
                              <Trash2 size={12} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

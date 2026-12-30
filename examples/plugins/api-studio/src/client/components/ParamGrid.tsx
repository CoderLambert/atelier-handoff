/**
 * @file 渲染对标 Apifox 的无边框 4 列参数表格组件（参数名 | 参数值 | 类型 | 说明）。
 * @implementation 统一复用于 Path 参数、Query 参数与 Headers 编辑器；Query/Headers 支持末尾自动追加幽灵行（无需手动点 + Add Row），Path 参数键名只读且标红星必填；所有参数值单元格内置动态值魔棒弹出面板（{{$uuid}} / {{$timestamp}} / {{$isoTimestamp}} / {{$randomInt}} 与当前环境变量，Secret 自动打码）。
 * @updated 2026-12-29T22:45:00-08:00
 */
import { StudioSelect } from './StudioSelect.js';
import React, { useEffect, useRef, useState } from 'react';
import { Lock, Trash2, Wand2 } from 'lucide-react';
import {
  PARAM_VALUE_TYPES,
  type ApiEnvironment,
  type KeyValueRow,
  type ParamValueType,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { HostUiKit } from './ui-types.js';
import { HostTooltip } from '../host-tooltip.js';

export type ParamGridMode = 'path' | 'query' | 'header';

interface ParamGridProps {
  mode: ParamGridMode;
  rows: KeyValueRow[];
  activeEnv: ApiEnvironment | null;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onChangeRows?: (nextRows: KeyValueRow[]) => void;
  onUpdatePathParam?: (
    key: string,
    patch: Partial<Pick<KeyValueRow, 'value' | 'type' | 'description'>>,
  ) => void;
  ariaLabel?: string;
}

const BUILTIN_DYNAMIC_VARS = [
  { token: '{{$uuid}}', label: '$uuid', hint: 'UUID v4' },
  { token: '{{$timestamp}}', label: '$timestamp', hint: 'Unix (s)' },
  { token: '{{$isoTimestamp}}', label: '$isoTimestamp', hint: 'ISO 8601' },
  { token: '{{$randomInt}}', label: '$randomInt', hint: '0..9999' },
] as const;

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ParamGrid({
  mode,
  rows,
  activeEnv,
  ui,
  t,
  onChangeRows,
  onUpdatePathParam,
  ariaLabel,
}: ParamGridProps): React.ReactElement {
  const [wandRowKey, setWandRowKey] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const wandTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const cellInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pendingFocusRef = useRef<{ rowId: string; field: 'key' | 'value' | 'description' } | null>(
    null,
  );
  const isPath = mode === 'path';

  useEffect(() => {
    if (!wandRowKey) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setWandRowKey(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const triggerKey = wandRowKey;
        setWandRowKey(null);
        if (triggerKey) {
          wandTriggerRefs.current[triggerKey]?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [wandRowKey]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const input = cellInputRefs.current[`${pending.rowId}:${pending.field}`];
    if (input) {
      pendingFocusRef.current = null;
      input.focus();
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }, [rows]);

  const envVars = (activeEnv?.variables ?? []).filter((v) => v.enabled && v.key.trim());
  const hasBaseUrlVar =
    Boolean(activeEnv?.baseUrl) && !envVars.some((v) => v.key.trim() === 'baseUrl');

  const updateRow = (rowId: string, patch: Partial<KeyValueRow>) => {
    if (!onChangeRows) return;
    onChangeRows(rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const removeRow = (rowId: string) => {
    if (!onChangeRows) return;
    onChangeRows(rows.filter((r) => r.id !== rowId));
  };

  const appendGhostRow = (
    patch: Partial<KeyValueRow>,
    focusField: 'key' | 'value' | 'description',
  ) => {
    if (!onChangeRows) return;
    const newId = makeRowId(mode);
    const nextRow: KeyValueRow = {
      id: newId,
      key: '',
      value: '',
      enabled: true,
      type: 'string',
      description: '',
      ...patch,
    };
    pendingFocusRef.current = { rowId: newId, field: focusField };
    onChangeRows([...rows, nextRow]);
  };

  const insertToken = (rowKey: string, token: string, isGhost: boolean) => {
    if (isPath && onUpdatePathParam) {
      const target = rows.find((r) => r.key === rowKey);
      const current = target?.value ?? '';
      onUpdatePathParam(rowKey, { value: current ? `${current}${token}` : token });
    } else if (isGhost) {
      appendGhostRow({ value: token }, 'value');
    } else {
      const target = rows.find((r) => r.id === rowKey);
      const current = target?.value ?? '';
      updateRow(rowKey, { value: current ? `${current}${token}` : token });
    }
    setWandRowKey(null);
  };

  const renderWandPopover = (rowKey: string, isGhost: boolean) => {
    if (wandRowKey !== rowKey) return null;
    return (
      <div ref={popoverRef} className="as-wand-popover" role="dialog" aria-label={t('wandTooltip')}>
        <div className="as-wand-group-title">{t('wandBuiltins')}</div>
        <div className="as-wand-list">
          {BUILTIN_DYNAMIC_VARS.map((item) => (
            <button
              key={item.token}
              type="button"
              className="as-wand-item"
              onClick={() => insertToken(rowKey, item.token, isGhost)}
            >
              <code className="as-wand-token">{item.token}</code>
              <span className="as-wand-hint">{item.hint}</span>
            </button>
          ))}
        </div>

        <div className="as-wand-group-title">{t('wandEnvVars')}</div>
        <div className="as-wand-list">
          {hasBaseUrlVar && activeEnv?.baseUrl && (
            <button
              type="button"
              className="as-wand-item"
              onClick={() => insertToken(rowKey, '{{baseUrl}}', isGhost)}
            >
              <code className="as-wand-token">{'{{baseUrl}}'}</code>
              <span className="as-wand-hint">{activeEnv.baseUrl}</span>
            </button>
          )}
          {envVars.length === 0 && !hasBaseUrlVar ? (
            <div className="as-wand-empty">{t('wandNoEnvVars')}</div>
          ) : (
            envVars.map((v) => {
              const token = `{{${v.key.trim()}}}`;
              return (
                <button
                  key={v.id}
                  type="button"
                  className="as-wand-item"
                  onClick={() => insertToken(rowKey, token, isGhost)}
                >
                  <code className="as-wand-token">
                    {v.secret && <Lock size={10} aria-hidden="true" />}
                    {token}
                  </code>
                  <span className="as-wand-hint">{v.secret ? '•••' : v.value || '(empty)'}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  const keyPlaceholder =
    mode === 'header' ? t('paramGhostHeaderPlaceholder') : t('paramGhostKeyPlaceholder');

  return (
    <div className="as-param-grid-wrap" role="region" aria-label={ariaLabel}>
      <table className="as-param-grid">
        <thead>
          <tr>
            <th className="as-pg-col-check" aria-label={t('tryItEnableRow')} />
            <th className="as-pg-col-key">{t('paramColName')}</th>
            <th className="as-pg-col-val">{t('paramColValue')}</th>
            <th className="as-pg-col-type">{t('paramColType')}</th>
            <th className="as-pg-col-desc">{t('paramColDesc')}</th>
            {!isPath && <th className="as-pg-col-act" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowKey = isPath ? row.key : row.id;
            const rowType: ParamValueType = row.type ?? 'string';
            return (
              <tr key={rowKey} className="as-pg-row" data-disabled={!row.enabled}>
                <td className="as-pg-cell as-pg-col-check">
                  {isPath ? (
                    <HostTooltip content={t('docRequired')}>
                      <span className="as-pg-dot" aria-hidden="true" />
                    </HostTooltip>
                  ) : (
                    <ui.Checkbox
                      className="as-pg-checkbox"
                      checked={row.enabled}
                      aria-label={t('tryItEnableRow')}
                      onCheckedChange={(checked) => updateRow(row.id, { enabled: checked })}
                    />
                  )}
                </td>

                <td className="as-pg-cell as-pg-col-key">
                  {isPath ? (
                    <HostTooltip
                      content={row.description ? `${row.key}: ${row.description}` : row.key}
                    >
                      <div className="as-pg-path-key">
                        <span className="font-mono">{row.key}</span>
                        {row.required !== false && (
                          <span className="as-path-param-req" aria-hidden="true">
                            *
                          </span>
                        )}
                      </div>
                    </HostTooltip>
                  ) : (
                    <input
                      ref={(el) => {
                        cellInputRefs.current[`${row.id}:key`] = el;
                      }}
                      type="text"
                      spellCheck={false}
                      className="as-pg-input font-mono"
                      value={row.key}
                      placeholder={keyPlaceholder}
                      aria-label={t('paramColName')}
                      onChange={(e) => updateRow(row.id, { key: e.target.value })}
                    />
                  )}
                </td>

                <td className="as-pg-cell as-pg-col-val">
                  <div className="as-pg-val-wrap">
                    <input
                      ref={(el) => {
                        cellInputRefs.current[`${row.id}:value`] = el;
                      }}
                      type="text"
                      spellCheck={false}
                      className="as-pg-input font-mono"
                      value={row.value}
                      placeholder={t('tryItValuePlaceholder')}
                      aria-label={isPath ? `Path param ${row.key}` : t('paramColValue')}
                      onChange={(e) => {
                        if (isPath && onUpdatePathParam) {
                          onUpdatePathParam(row.key, { value: e.target.value });
                        } else {
                          updateRow(row.id, { value: e.target.value });
                        }
                      }}
                    />
                    <HostTooltip content={t('wandTooltip')}>
                      <button
                        ref={(el) => {
                          wandTriggerRefs.current[rowKey] = el;
                        }}
                        type="button"
                        className="as-pg-wand-btn"
                        data-active={wandRowKey === rowKey}
                        aria-label={t('wandTooltip')}
                        onClick={() => setWandRowKey((prev) => (prev === rowKey ? null : rowKey))}
                      >
                        <Wand2 size={11} aria-hidden="true" />
                      </button>
                    </HostTooltip>
                    {renderWandPopover(rowKey, false)}
                  </div>
                </td>

                <td className="as-pg-cell as-pg-col-type">
                  <StudioSelect
                    size="xs"
                    className="as-cselect--block"
                    ariaLabel={t('paramColType')}
                    value={rowType}
                    options={PARAM_VALUE_TYPES.map((tp) => ({ value: tp, label: tp }))}
                    onChange={(val) => {
                      const nextType = val as ParamValueType;
                      if (isPath && onUpdatePathParam) {
                        onUpdatePathParam(row.key, { type: nextType });
                      } else {
                        updateRow(row.id, { type: nextType });
                      }
                    }}
                  />
                </td>

                <td className="as-pg-cell as-pg-col-desc">
                  <input
                    ref={(el) => {
                      cellInputRefs.current[`${row.id}:description`] = el;
                    }}
                    type="text"
                    className="as-pg-input"
                    value={row.description ?? ''}
                    placeholder={t('paramDescPlaceholder')}
                    aria-label={t('paramColDesc')}
                    onChange={(e) => {
                      if (isPath && onUpdatePathParam) {
                        onUpdatePathParam(row.key, { description: e.target.value });
                      } else {
                        updateRow(row.id, { description: e.target.value });
                      }
                    }}
                  />
                </td>

                {!isPath && (
                  <td className="as-pg-cell as-pg-col-act">
                    <HostTooltip content={t('tryItRemoveRow')}>
                      <button
                        type="button"
                        className="as-pg-del-btn"
                        aria-label={t('tryItRemoveRow')}
                        onClick={() => removeRow(row.id)}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </HostTooltip>
                  </td>
                )}
              </tr>
            );
          })}

          {/* Auto-append trailing ghost row for Query & Header tables */}
          {!isPath && (
            <tr className="as-pg-row as-pg-ghost-row">
              <td className="as-pg-cell as-pg-col-check">
                <span className="as-pg-ghost-dot" aria-hidden="true" />
              </td>
              <td className="as-pg-cell as-pg-col-key">
                <input
                  type="text"
                  spellCheck={false}
                  className="as-pg-input font-mono"
                  value=""
                  placeholder={keyPlaceholder}
                  aria-label={keyPlaceholder}
                  onChange={(e) => {
                    if (e.target.value) {
                      appendGhostRow({ key: e.target.value }, 'key');
                    }
                  }}
                />
              </td>
              <td className="as-pg-cell as-pg-col-val">
                <div className="as-pg-val-wrap">
                  <input
                    type="text"
                    spellCheck={false}
                    className="as-pg-input font-mono"
                    value=""
                    placeholder={t('tryItValuePlaceholder')}
                    aria-label={t('paramColValue')}
                    onChange={(e) => {
                      if (e.target.value) {
                        appendGhostRow({ value: e.target.value }, 'value');
                      }
                    }}
                  />
                  <HostTooltip content={t('wandTooltip')}>
                    <button
                      ref={(el) => {
                        wandTriggerRefs.current.__ghost__ = el;
                      }}
                      type="button"
                      className="as-pg-wand-btn"
                      data-active={wandRowKey === '__ghost__'}
                      aria-label={t('wandTooltip')}
                      onClick={() =>
                        setWandRowKey((prev) => (prev === '__ghost__' ? null : '__ghost__'))
                      }
                    >
                      <Wand2 size={11} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                  {renderWandPopover('__ghost__', true)}
                </div>
              </td>
              <td className="as-pg-cell as-pg-col-type">
                <span className="as-pg-ghost-type">string</span>
              </td>
              <td className="as-pg-cell as-pg-col-desc">
                <input
                  type="text"
                  className="as-pg-input"
                  value=""
                  placeholder={t('paramDescPlaceholder')}
                  aria-label={t('paramColDesc')}
                  onChange={(e) => {
                    if (e.target.value) {
                      appendGhostRow({ description: e.target.value }, 'description');
                    }
                  }}
                />
              </td>
              <td className="as-pg-cell as-pg-col-act" />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

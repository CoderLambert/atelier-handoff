/**
 * @file 渲染接口级 Mock 高级期望规则面板（条件匹配、自定义状态码/延迟/响应头与 Faker 动态数据）。
 * @implementation 支持为当前接口添加、启停、编辑与删除 MockExpectationRule，匹配 query/header/body 条件并支持 {{$uuid}} / {{$randomEmail}} 等 Faker 表达式，保存后自动同步到本地 Mock Server。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import type {
  KeyValueRow,
  MockExpectationRule,
  MockMatchCondition,
  MockMatchLocation,
  MockMatchOperator,
} from '../../shared/types.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, RequestTabState } from '../store.js';
import type { HostUiKit } from './ui-types.js';
import { StudioSelect } from './StudioSelect.js';
import { HostTooltip } from '../host-tooltip.js';

interface MockExpectationsPanelProps {
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function MockExpectationsPanel({
  activeTab,
  actions,
  ui,
  t,
}: MockExpectationsPanelProps): React.ReactElement {
  const { Button, Input, Switch, Badge } = ui;
  const ep = activeTab.endpoint;
  const rules: MockExpectationRule[] = ep.mockRules ?? [];

  const updateRules = (updater: (prev: MockExpectationRule[]) => MockExpectationRule[]) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      mockRules: updater(cur.mockRules ?? []),
    }));
  };

  const handleAddRule = () => {
    const nextRule: MockExpectationRule = {
      id: makeId('mrule'),
      name: `Rule ${rules.length + 1}`,
      enabled: true,
      conditions: [
        {
          id: makeId('mcond'),
          location: 'query',
          key: 'mode',
          operator: 'equals',
          value: 'mock',
        },
      ],
      statusCode: 200,
      delayMs: 0,
      headers: [],
      body: JSON.stringify(
        {
          id: '{{$uuid}}',
          name: '{{$randomName}}',
          email: '{{$randomEmail}}',
          timestamp: '{{$isoTimestamp}}',
        },
        null,
        2,
      ),
    };
    updateRules((prev) => [...prev, nextRule]);
  };

  const updateRule = (ruleId: string, patch: Partial<MockExpectationRule>) => {
    updateRules((prev) => prev.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)));
  };

  const deleteRule = (ruleId: string) => {
    updateRules((prev) => prev.filter((r) => r.id !== ruleId));
  };

  const addCondition = (ruleId: string) => {
    const cond: MockMatchCondition = {
      id: makeId('mcond'),
      location: 'query',
      key: '',
      operator: 'equals',
      value: '',
    };
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId ? { ...r, conditions: [...(r.conditions ?? []), cond] } : r,
      ),
    );
  };

  const updateCondition = (ruleId: string, condId: string, patch: Partial<MockMatchCondition>) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              conditions: (r.conditions ?? []).map((c) =>
                c.id === condId ? { ...c, ...patch } : c,
              ),
            }
          : r,
      ),
    );
  };

  const removeCondition = (ruleId: string, condId: string) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? { ...r, conditions: (r.conditions ?? []).filter((c) => c.id !== condId) }
          : r,
      ),
    );
  };

  const addHeader = (ruleId: string) => {
    const row: KeyValueRow = {
      id: makeId('mhdr'),
      key: '',
      value: '',
      enabled: true,
    };
    updateRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, headers: [...(r.headers ?? []), row] } : r)),
    );
  };

  const updateHeader = (ruleId: string, hdrId: string, patch: Partial<KeyValueRow>) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              headers: (r.headers ?? []).map((h) => (h.id === hdrId ? { ...h, ...patch } : h)),
            }
          : r,
      ),
    );
  };

  const removeHeader = (ruleId: string, hdrId: string) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId ? { ...r, headers: (r.headers ?? []).filter((h) => h.id !== hdrId) } : r,
      ),
    );
  };

  return (
    <div className="as-mock-rules">
      <div className="as-endpoint-mock-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <strong>{t('mockRulesTitle')}</strong>
          <Badge variant="secondary" className="as-tabular">
            {rules.length}
          </Badge>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {activeTab.dirty && (
            <Button
              type="button"
              variant="default"
              size="xs"
              onClick={() => void actions.saveActiveEndpoint()}
            >
              <Save size={11} aria-hidden="true" />
              <span>{t('save')}</span>
            </Button>
          )}
          <Button type="button" variant="outline" size="xs" onClick={handleAddRule}>
            <Plus size={11} aria-hidden="true" />
            <span>{t('mockRulesAddBtn')}</span>
          </Button>
        </div>
      </div>

      <p className="as-endpoint-mock-hint">{t('mockRuleFakerHint')}</p>

      {rules.length === 0 ? (
        <div className="as-endpoint-mock-hint">{t('mockRulesEmpty')}</div>
      ) : (
        <div className="as-mock-rules-list">
          {rules.map((rule) => (
            <div key={rule.id} className="as-mock-rule-card" data-enabled={rule.enabled}>
              <div className="as-mock-rule-head">
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}
                >
                  <Switch
                    checked={rule.enabled}
                    onCheckedChange={(checked) => updateRule(rule.id, { enabled: checked })}
                  />
                  <Input
                    value={rule.name}
                    placeholder={t('mockRuleNamePlaceholder')}
                    onChange={(e) => updateRule(rule.id, { name: e.target.value })}
                    className="h-7 text-xs"
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <label className="as-mock-inline-field">
                    <span>{t('mockRuleStatusLabel')}</span>
                    <input
                      type="number"
                      min={100}
                      max={599}
                      className="as-mock-num-input"
                      value={rule.statusCode}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          statusCode: Math.max(100, Math.min(599, Number(e.target.value) || 200)),
                        })
                      }
                    />
                  </label>
                  <label className="as-mock-inline-field">
                    <span>{t('mockRuleDelayLabel')}</span>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={50}
                      className="as-mock-num-input"
                      value={rule.delayMs ?? 0}
                      onChange={(e) =>
                        updateRule(rule.id, {
                          delayMs: Math.max(0, Math.min(5000, Number(e.target.value) || 0)),
                        })
                      }
                    />
                  </label>
                  <HostTooltip content={t('mockRuleDelete')}>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t('mockRuleDelete')}
                      onClick={() => deleteRule(rule.id)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  </HostTooltip>
                </div>
              </div>

              <div className="as-mock-section">
                <div className="as-mock-section-head">
                  <span>{t('mockRuleConditionsLabel')}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => addCondition(rule.id)}
                  >
                    <Plus size={11} aria-hidden="true" />
                    <span>{t('mockRuleAddCondition')}</span>
                  </Button>
                </div>
                {(rule.conditions ?? []).map((cond) => (
                  <div key={cond.id} className="as-mock-cond-row">
                    <StudioSelect
                      size="xs"
                      ariaLabel="Match location"
                      value={cond.location}
                      options={[
                        { value: 'query', label: 'Query' },
                        { value: 'header', label: 'Header' },
                        { value: 'body', label: 'JSON Body' },
                      ]}
                      onChange={(val) =>
                        updateCondition(rule.id, cond.id, {
                          location: val as MockMatchLocation,
                        })
                      }
                    />
                    <Input
                      value={cond.key}
                      placeholder="key / a.b"
                      onChange={(e) => updateCondition(rule.id, cond.id, { key: e.target.value })}
                      className="h-7 text-xs"
                    />
                    <StudioSelect
                      size="xs"
                      ariaLabel="Match operator"
                      value={cond.operator}
                      options={[
                        { value: 'equals', label: 'equals' },
                        { value: 'contains', label: 'contains' },
                        { value: 'exists', label: 'exists' },
                      ]}
                      onChange={(val) =>
                        updateCondition(rule.id, cond.id, {
                          operator: val as MockMatchOperator,
                        })
                      }
                    />
                    {cond.operator !== 'exists' && (
                      <Input
                        value={cond.value}
                        placeholder="value"
                        onChange={(e) =>
                          updateCondition(rule.id, cond.id, { value: e.target.value })
                        }
                        className="h-7 text-xs"
                      />
                    )}
                    <button
                      type="button"
                      className="as-icon-btn"
                      onClick={() => removeCondition(rule.id, cond.id)}
                      aria-label={t('delete')}
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="as-mock-section">
                <div className="as-mock-section-head">
                  <span>{t('mockRuleHeadersLabel')}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => addHeader(rule.id)}
                  >
                    <Plus size={11} aria-hidden="true" />
                    <span>{t('mockRuleAddHeader')}</span>
                  </Button>
                </div>
                {(rule.headers ?? []).map((hdr) => (
                  <div key={hdr.id} className="as-mock-cond-row">
                    <Input
                      value={hdr.key}
                      placeholder="X-Custom-Header"
                      onChange={(e) => updateHeader(rule.id, hdr.id, { key: e.target.value })}
                      className="h-7 text-xs"
                    />
                    <Input
                      value={hdr.value}
                      placeholder="value or {{$uuid}}"
                      onChange={(e) => updateHeader(rule.id, hdr.id, { value: e.target.value })}
                      className="h-7 text-xs"
                    />
                    <button
                      type="button"
                      className="as-icon-btn"
                      onClick={() => removeHeader(rule.id, hdr.id)}
                      aria-label={t('delete')}
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="as-mock-section">
                <div className="as-mock-section-head">
                  <span>{t('mockRuleBodyLabel')}</span>
                </div>
                <ui.Textarea
                  className="as-textarea font-mono"
                  rows={4}
                  value={rule.body}
                  onChange={(e) => updateRule(rule.id, { body: e.target.value })}
                  spellCheck={false}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

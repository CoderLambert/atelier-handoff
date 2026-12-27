/**
 * @file 渲染 API Studio 后置提取规则（Extractions）与响应断言规则（Assertions）编辑面板。
 * @implementation 支持 JSONPath/Header/Status 变量提取（含加密 Secret 标记）与状态码/字段断言配置。
 * @updated 2026-12-26T19:56:00-08:00
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type {
  ApiEndpoint,
  AssertionType,
  AssertionRule,
  ExtractionRule,
} from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';

export interface RequestRulesPanelProps {
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  makeRowId: (prefix: string) => string;
}

export function RequestRulesPanel({
  ep,
  actions,
  ui,
  t,
  makeRowId,
}: RequestRulesPanelProps): React.ReactElement {
  const { Button, Input } = ui;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Post-Response Extractions */}
      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>
          Post-Response Extractions (JSONPath / Header → Active Env)
        </div>
        <div className="as-kv-grid">
          {ep.extractions.map((rule: ExtractionRule) => (
            <div key={rule.id} className="as-kv-row">
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map((r) =>
                      r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                    ),
                  }))
                }
              />
              <StudioSelect
                size="xs"
                ariaLabel="Extraction source"
                value={rule.source}
                options={[
                  { value: 'jsonpath', label: 'JSONPath' },
                  { value: 'header', label: 'Header' },
                  { value: 'status', label: 'Status' },
                ]}
                onChange={(val) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map((r) =>
                      r.id === rule.id ? { ...r, source: val as ExtractionRule['source'] } : r,
                    ),
                  }))
                }
              />
              <Input
                value={rule.expression}
                placeholder="$.data.token"
                className="h-7 flex-1 font-mono text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map((r) =>
                      r.id === rule.id ? { ...r, expression: e.target.value } : r,
                    ),
                  }))
                }
              />
              <Input
                value={rule.targetVar}
                placeholder="targetVar"
                className="h-7 w-28 font-mono text-xs"
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.map((r) =>
                      r.id === rule.id ? { ...r, targetVar: e.target.value } : r,
                    ),
                  }))
                }
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11 }}>
                <input
                  type="checkbox"
                  checked={Boolean(rule.secret)}
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      extractions: cur.extractions.map((r) =>
                        r.id === rule.id ? { ...r, secret: e.target.checked } : r,
                      ),
                    }))
                  }
                />
                <span>Secret</span>
              </label>
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('tryItRemoveRow')}
                title={t('tryItRemoveRow')}
                onClick={() =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    extractions: cur.extractions.filter((r) => r.id !== rule.id),
                  }))
                }
              >
                <Trash2 size={11} aria-hidden="true" />
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="as-icon-btn"
              onClick={() =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  extractions: [
                    ...cur.extractions,
                    {
                      id: makeRowId('ext'),
                      enabled: true,
                      source: 'jsonpath',
                      expression: '$.data.token',
                      targetVar: 'token',
                      secret: true,
                    },
                  ],
                }))
              }
            >
              <Plus size={11} />
              <span>Add Extraction</span>
            </button>
          </div>
        </div>
      </div>

      {/* Assertions */}
      <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>Assertions</div>
        <div className="as-kv-grid">
          {ep.assertions.map((rule: AssertionRule) => (
            <div key={rule.id} className="as-kv-row">
              <input
                type="checkbox"
                checked={rule.enabled}
                onChange={(e) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map((r) =>
                      r.id === rule.id ? { ...r, enabled: e.target.checked } : r,
                    ),
                  }))
                }
              />
              <StudioSelect
                size="xs"
                ariaLabel="Assertion type"
                value={rule.type}
                options={[
                  { value: 'status', label: 'Status ==' },
                  { value: 'jsonpath-exists', label: 'JSONPath Exists' },
                  { value: 'jsonpath-equals', label: 'JSONPath ==' },
                  { value: 'jsonpath-contains', label: 'JSONPath Contains' },
                  { value: 'latency-lt', label: 'Latency < (ms)' },
                ]}
                onChange={(val) =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.map((r) =>
                      r.id === rule.id ? { ...r, type: val as AssertionType } : r,
                    ),
                  }))
                }
              />
              {rule.type.startsWith('jsonpath') && (
                <Input
                  value={rule.expression ?? ''}
                  placeholder="$.code"
                  className="h-7 flex-1 font-mono text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      assertions: cur.assertions.map((r) =>
                        r.id === rule.id ? { ...r, expression: e.target.value } : r,
                      ),
                    }))
                  }
                />
              )}
              {rule.type !== 'jsonpath-exists' && (
                <Input
                  value={rule.expected}
                  placeholder={rule.type === 'status' ? '200' : 'expected'}
                  className="h-7 w-28 font-mono text-xs"
                  onChange={(e) =>
                    actions.updateActiveEndpoint((cur) => ({
                      ...cur,
                      assertions: cur.assertions.map((r) =>
                        r.id === rule.id ? { ...r, expected: e.target.value } : r,
                      ),
                    }))
                  }
                />
              )}
              <button
                type="button"
                className="as-icon-btn"
                aria-label={t('tryItRemoveRow')}
                title={t('tryItRemoveRow')}
                onClick={() =>
                  actions.updateActiveEndpoint((cur) => ({
                    ...cur,
                    assertions: cur.assertions.filter((r) => r.id !== rule.id),
                  }))
                }
              >
                <Trash2 size={11} aria-hidden="true" />
              </button>
            </div>
          ))}
          <div>
            <button
              type="button"
              className="as-icon-btn"
              onClick={() =>
                actions.updateActiveEndpoint((cur) => ({
                  ...cur,
                  assertions: [
                    ...cur.assertions,
                    { id: makeRowId('asr'), enabled: true, type: 'status', expected: '200' },
                  ],
                }))
              }
            >
              <Plus size={11} />
              <span>Add Assertion</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

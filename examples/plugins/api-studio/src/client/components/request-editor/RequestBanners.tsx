/**
 * @file 请求编辑器顶部状态提示条集合：规格漂移横幅、当前用例横幅与 {{var}} 模板变量预览芯片。
 * @implementation 从 RequestEditor.tsx 拆分的单一职责展示组件，保持原有类名与回调逻辑等价。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { AlertTriangle, FlaskConical, Lock } from 'lucide-react';
import {
  revertEndpointToSpec,
  syncEndpointToSpec,
  type EndpointSpecDrift,
} from '../../../shared/spec-drift.js';
import type { TemplateToken } from '../../../shared/template.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, RequestTabState } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

interface RequestBannersProps {
  activeTab: RequestTabState;
  specDrift: EndpointSpecDrift;
  templateTokens: TemplateToken[];
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function RequestBanners({
  activeTab,
  specDrift,
  templateTokens,
  actions,
  ui,
  t,
}: RequestBannersProps): React.ReactElement {
  const { Button } = ui;
  return (
    <>
      {/* Spec Drift Banner */}
      {specDrift.hasDrift && (
        <div className="as-drift-banner" role="status">
          <div className="as-drift-head">
            <AlertTriangle size={13} aria-hidden="true" />
            <span>{t('specDriftTitle')}</span>
            <div className="as-drift-items">
              {specDrift.items.slice(0, 6).map((item) => (
                <span
                  key={`${item.location}-${item.kind}-${item.name}`}
                  className="as-drift-chip"
                  data-kind={item.kind}
                >
                  {item.kind === 'added_in_debug' ? '+' : '-'}
                  {item.location}:{item.name}
                </span>
              ))}
              {specDrift.items.length > 6 && (
                <span className="as-drift-chip">+{specDrift.items.length - 6}</span>
              )}
            </div>
          </div>
          <div className="as-drift-actions">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => actions.updateActiveEndpoint((cur) => revertEndpointToSpec(cur))}
            >
              {t('specDriftRevertBtn')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => actions.updateActiveEndpoint((cur) => syncEndpointToSpec(cur))}
            >
              {t('specDriftSyncBtn')}
            </Button>
          </div>
        </div>
      )}

      {/* Active Case Banner */}
      {activeTab.activeCaseId && (
        <div className="as-case-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <FlaskConical size={12} aria-hidden="true" />
            <span>
              {t('caseBannerLabel')}: <strong>{activeTab.activeCaseName}</strong>
            </span>
          </div>
          <button type="button" className="as-link-btn" onClick={() => actions.exitActiveCase()}>
            {t('caseExitBtn')}
          </button>
        </div>
      )}

      {/* Highlighted {{var}} Chips with Hover Resolved Preview */}
      {templateTokens.length > 0 && (
        <div className="as-var-chips" aria-label="Template Variables">
          {templateTokens.map((tok) => (
            <HostTooltip key={tok.name} content={`${tok.raw} → ${tok.preview}`}>
              <span className="as-var-chip" data-resolved={tok.resolved}>
                {tok.isSecret && <Lock size={9} aria-hidden="true" />}
                <span>{tok.raw}</span>
                <span style={{ opacity: 0.75 }}>→ {tok.preview.slice(0, 32)}</span>
              </span>
            </HostTooltip>
          ))}
        </div>
      )}
    </>
  );
}

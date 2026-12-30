/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseHeaderBar.tsx
 * @implementation 渲染响应视图顶部标题栏、契约校验开关、预期状态码选择器与分栏方向切换按钮。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import { Columns2, Rows2 } from 'lucide-react';
import type { ApiEndpoint, EndpointResponseDoc } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

interface ResponseHeaderBarProps {
  ep: ApiEndpoint;
  validationEnabled: boolean;
  expectedStatus: string;
  statusOptions: EndpointResponseDoc[];
  splitDirection: 'horizontal' | 'vertical';
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function ResponseHeaderBar({
  ep,
  validationEnabled,
  expectedStatus,
  statusOptions,
  splitDirection,
  actions,
  ui,
  t,
}: ResponseHeaderBarProps): React.ReactElement {
  const { Switch } = ui;

  return (
    <div className="as-resp-header-bar">
      <div className="as-resp-header-left">
        <span className="as-resp-header-title">{t('respHeaderTitle')}</span>
        <label className="as-resp-validate-toggle">
          <Switch
            checked={validationEnabled}
            onCheckedChange={(checked) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                validationEnabled: checked,
              }))
            }
            aria-label={t('respValidateToggle')}
          />
          <span>{t('respValidateToggle')}</span>
        </label>
        {(statusOptions.length > 0 || ep.responseSchema) && (
          <StudioSelect
            size="xs"
            ariaLabel={t('respExpectedStatusLabel')}
            disabled={!validationEnabled}
            value={expectedStatus}
            options={[
              { value: 'auto', label: t('respStatusAuto') },
              ...statusOptions.map((item) => ({
                value: item.statusCode,
                label: item.description ? item.description : `HTTP ${item.statusCode}`,
                badge: item.statusCode,
              })),
            ]}
            onChange={(val) =>
              actions.updateActiveEndpoint((cur) => ({
                ...cur,
                expectedResponseStatus: val,
              }))
            }
          />
        )}
      </div>

      <div className="as-resp-header-right">
        <HostTooltip
          content={splitDirection === 'vertical' ? t('splitHorizontal') : t('splitVertical')}
        >
          <button
            type="button"
            className="as-icon-btn"
            style={{ height: 22, padding: '0 6px' }}
            onClick={actions.toggleSplitDirection}
            aria-label="Toggle Split Layout"
          >
            {splitDirection === 'vertical' ? (
              <Columns2 size={12} aria-hidden="true" />
            ) : (
              <Rows2 size={12} aria-hidden="true" />
            )}
          </button>
        </HostTooltip>
      </div>
    </div>
  );
}

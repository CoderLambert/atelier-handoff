/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseSchemaPanel.tsx
 * @implementation 渲染 OpenAPI 响应 Schema 校验结果与宿主 SchemaViewer 预览。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import type { HttpResponseRecord } from '../../../shared/types.js';
import type { HostUiKit } from '../ui-types.js';

interface ResponseSchemaPanelProps {
  resp: HttpResponseRecord;
  activeSchema: Record<string, unknown> | undefined;
  ui: HostUiKit;
}

export function ResponseSchemaPanel({
  resp,
  activeSchema,
  ui,
}: ResponseSchemaPanelProps): React.ReactElement {
  const { SchemaViewer } = ui;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {resp.schemaValidation?.violations.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {resp.schemaValidation.violations.map((v, idx) => (
            <div key={`${v.path}-${idx}`} className="as-schema-violation-item">
              <code>{v.path}</code> ({v.kind}): {v.message}
            </div>
          ))}
        </div>
      ) : resp.schemaValidation?.checked ? (
        <div className="as-schema-valid-banner">
          ✓ Response matches OpenAPI response schema
          {resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : ''}.
        </div>
      ) : !activeSchema ? (
        <div style={{ color: 'var(--ui-muted-foreground)' }}>
          No OpenAPI response schema attached to this endpoint.
        </div>
      ) : null}

      {activeSchema && (
        <SchemaViewer
          schema={activeSchema}
          contentType={resp.contentType?.split(';')[0]?.trim() || 'application/json'}
          defaultExpandDepth={2}
          maxHeightClassName="max-h-80"
        />
      )}
    </div>
  );
}

/**
 * @file 渲染单接口标签页内置的 Mock 预览视图。
 * @implementation 展示当前接口对应的本地 Mock 访问路径、启停本地 Mock 服务按钮、基于 OpenAPI Schema 自动生成的响应示例预览，以及一键在调试模式中请求本地 Mock 的快捷入口。
 * @updated 2026-12-19T06:30:00-08:00
 */
import React, { useMemo, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { Copy, Play, Radio, Square } from 'lucide-react';
import { buildSchemaRootDoc } from '../../shared/data-models.js';
import { generateExampleFromSchema } from '../../shared/schema-engine.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { MockExpectationsPanel } from './MockExpectationsPanel.js';
import type { HostUiKit } from './ui-types.js';

interface EndpointMockViewProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

function extractMockPathname(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '/';
  const withoutTpl = trimmed.replace(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u, '');
  if (withoutTpl.startsWith('/')) {
    return withoutTpl.split(/[?#]/u)[0] || '/';
  }
  try {
    return new URL(trimmed).pathname || '/';
  } catch {
    return withoutTpl.startsWith('/') ? withoutTpl : `/${withoutTpl}`;
  }
}

export function EndpointMockView({
  store,
  activeTab,
  actions,
  sdk,
  ui,
  t,
}: EndpointMockViewProps): React.ReactElement {
  const { Button, Badge, CodeViewer } = ui;
  const [busy, setBusy] = useState(false);
  const ep = activeTab.endpoint;
  const pathname = extractMockPathname(ep.url);
  const mockBase = store.mock.baseUrl ?? 'http://127.0.0.1:4010';
  const fullMockUrl = `${mockBase.replace(/\/+$/u, '')}${pathname}`;

  const mockColId = activeTab.collectionId ?? store.activeCollectionId ?? '';
  const activeMockSchemaMap = mockColId ? store.schemaMapByCollection?.[mockColId] : undefined;
  const previewJson = useMemo(() => {
    const first2xx = ep.docMeta?.responses?.find((r) => /^2\d\d$/u.test(r.statusCode));
    if (first2xx?.example !== undefined) {
      return typeof first2xx.example === 'string'
        ? first2xx.example
        : JSON.stringify(first2xx.example, null, 2);
    }
    const schema = first2xx?.schema ?? ep.responseSchema;
    if (schema) {
      const rootDoc = activeMockSchemaMap ? buildSchemaRootDoc(activeMockSchemaMap) : undefined;
      return JSON.stringify(generateExampleFromSchema(schema, rootDoc), null, 2);
    }
    return JSON.stringify({ ok: true, endpoint: ep.name, path: pathname }, null, 2);
  }, [ep.docMeta?.responses, ep.responseSchema, ep.name, pathname, activeMockSchemaMap]);

  const handleToggleMock = async () => {
    setBusy(true);
    try {
      if (store.mock.running) {
        await actions.stopMockServer();
      } else {
        await actions.startMockServer();
      }
    } catch (err) {
      sdk.ui.toast({
        message: err instanceof Error ? err.message : String(err),
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyMockUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullMockUrl);
      sdk.ui.toast({ message: t('copied'), tone: 'success', durationMs: 1800 });
    } catch {
      sdk.ui.toast({ message: fullMockUrl, tone: 'info' });
    }
  };

  const handleDebugWithMock = () => {
    actions.updateActiveEndpoint((cur) => ({ ...cur, url: fullMockUrl }));
    actions.setTabSubView(activeTab.tabId, 'debug');
  };

  return (
    <div className="as-endpoint-mock">
      <div className="as-endpoint-mock-card">
        <div className="as-endpoint-mock-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Radio size={15} aria-hidden="true" />
            <strong>{t('endpointMockTitle')}</strong>
            <Badge variant={store.mock.running ? 'default' : 'secondary'}>
              {store.mock.running ? `${t('mockOn')} :${store.mock.port}` : t('mockOff')}
            </Badge>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Button
              type="button"
              variant={store.mock.running ? 'outline' : 'default'}
              size="xs"
              disabled={busy}
              onClick={() => void handleToggleMock()}
            >
              {store.mock.running ? (
                <Square size={11} aria-hidden="true" />
              ) : (
                <Play size={11} aria-hidden="true" />
              )}
              <span>{store.mock.running ? t('stopMock') : t('startMock')}</span>
            </Button>
            {store.mock.running && (
              <Button type="button" variant="outline" size="xs" onClick={handleDebugWithMock}>
                <Play size={11} aria-hidden="true" />
                <span>{t('endpointMockTestBtn')}</span>
              </Button>
            )}
          </div>
        </div>

        {!store.mock.running && (
          <p className="as-endpoint-mock-hint">{t('endpointMockNotRunning')}</p>
        )}

        <div className="as-endpoint-mock-url-row">
          <span className="as-method" data-method={ep.method}>
            {ep.method}
          </span>
          <code className="as-endpoint-mock-url">{fullMockUrl}</code>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => void handleCopyMockUrl()}
          >
            <Copy size={11} aria-hidden="true" />
            <span>{t('copyUrl')}</span>
          </Button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{t('endpointMockPreviewLabel')}</div>
          <CodeViewer
            code={previewJson}
            language="json"
            showLineNumbers
            wrapLines
            maxHeightClassName="max-h-96"
          />
        </div>

        <MockExpectationsPanel activeTab={activeTab} actions={actions} ui={ui} t={t} />
      </div>
    </div>
  );
}

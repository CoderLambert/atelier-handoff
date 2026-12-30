/**
 * @file 渲染 API Studio 请求体编辑面板（JSON/GraphQL/Form-Data/URL-Encoded/Binary/Raw）。
 * @implementation 支持 GraphQL Schema Explorer 联动、multipart 文件上传与大小校验、以及表单键值行管理。
 * @updated 2026-12-29T23:35:00-08:00
 */
import React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { MAX_UPLOAD_FILE_BYTES, type ApiEndpoint, type BodyMode } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type {
  ApiStudioStoreController,
  ApiStudioStoreState,
  RequestTabState,
} from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import {
  BinaryBodyPane,
  FormDataBodyPane,
  FormUrlEncodedBodyPane,
  type ReadFileAsBase64Fn,
} from './body-panel/FormBodyPanes.js';
import { GraphqlBodyPane } from './body-panel/GraphqlBodyPane.js';

export interface RequestBodyPanelProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState;
  ep: ApiEndpoint;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  gqlExplorerOpen: boolean;
  setGqlExplorerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  makeRowId: (prefix: string) => string;
}

const BODY_MODES: BodyMode[] = [
  'none',
  'json',
  'graphql',
  'form-data',
  'form-urlencoded',
  'binary',
  'text',
];

export function RequestBodyPanel({
  store,
  activeTab,
  ep,
  actions,
  sdk,
  ui,
  t,
  gqlExplorerOpen,
  setGqlExplorerOpen,
  makeRowId,
}: RequestBodyPanelProps): React.ReactElement {
  const readFileAsBase64: ReadFileAsBase64Fn = (file, onLoaded) => {
    if (file.size > MAX_UPLOAD_FILE_BYTES) {
      sdk.ui.toast({ message: t('formDataSizeLimitError'), tone: 'error', durationMs: 3000 });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = res.indexOf(',');
      const base64Data = commaIdx >= 0 ? res.slice(commaIdx + 1) : res;
      onLoaded({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  };

  const selectBodyMode = (mode: BodyMode) => {
    actions.updateActiveEndpoint((cur) => ({
      ...cur,
      method: mode === 'graphql' && cur.method === 'GET' ? 'POST' : cur.method,
      body: {
        ...cur.body,
        mode,
        ...(mode === 'graphql' && !cur.body.graphql
          ? { graphql: { query: '', variables: '' } }
          : {}),
      },
    }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
      <div
        className="as-body-mode-group"
        role="radiogroup"
        aria-label={t('tabBody')}
        onKeyDown={(e) => {
          const idx = BODY_MODES.indexOf(ep.body.mode);
          if (idx < 0) return;
          let nextIdx = -1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown')
            nextIdx = (idx + 1) % BODY_MODES.length;
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
            nextIdx = (idx - 1 + BODY_MODES.length) % BODY_MODES.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = BODY_MODES.length - 1;
          if (nextIdx >= 0) {
            const nextMode = BODY_MODES[nextIdx];
            if (!nextMode) return;
            e.preventDefault();
            selectBodyMode(nextMode);
            const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
            btns[nextIdx]?.focus();
          }
        }}
      >
        {BODY_MODES.map((mode) => {
          const active = ep.body.mode === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              className="as-body-mode-btn"
              data-active={active ? 'true' : 'false'}
              onClick={() => selectBodyMode(mode)}
            >
              {mode === 'graphql' ? 'GraphQL' : mode}
            </button>
          );
        })}
      </div>

      {ep.body.mode === 'graphql' ? (
        <GraphqlBodyPane
          store={store}
          activeTab={activeTab}
          ep={ep}
          actions={actions}
          ui={ui}
          t={t}
          gqlExplorerOpen={gqlExplorerOpen}
          setGqlExplorerOpen={setGqlExplorerOpen}
        />
      ) : ep.body.mode === 'json' || ep.body.mode === 'text' || ep.body.mode === 'raw' ? (
        <ui.Textarea
          className="as-textarea"
          spellCheck={false}
          value={ep.body.content}
          placeholder={ep.body.mode === 'json' ? '{\n  "key": "value"\n}' : 'Raw body…'}
          onChange={(e) =>
            actions.updateActiveEndpoint((cur) => ({
              ...cur,
              body: { ...cur.body, content: e.target.value },
            }))
          }
        />
      ) : ep.body.mode === 'form-urlencoded' ? (
        <FormUrlEncodedBodyPane ep={ep} actions={actions} ui={ui} makeRowId={makeRowId} />
      ) : ep.body.mode === 'form-data' ? (
        <FormDataBodyPane
          ep={ep}
          actions={actions}
          ui={ui}
          t={t}
          makeRowId={makeRowId}
          readFileAsBase64={readFileAsBase64}
        />
      ) : ep.body.mode === 'binary' ? (
        <BinaryBodyPane ep={ep} actions={actions} t={t} readFileAsBase64={readFileAsBase64} />
      ) : (
        <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 11.5 }}>
          This request does not have a body.
        </div>
      )}
    </div>
  );
}

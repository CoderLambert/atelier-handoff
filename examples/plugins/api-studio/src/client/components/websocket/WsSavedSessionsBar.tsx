/**
 * @file examples/plugins/api-studio/src/client/components/websocket/WsSavedSessionsBar.tsx
 * @implementation 渲染 WebSocket 调试工作台的已保存会话选择栏与内联保存面板。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import { BookmarkPlus, Check, Trash2, X } from 'lucide-react';
import type { ApiCollection } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';
import type { HostUiKit } from '../ui-types.js';
import type { SavedSessionOption } from '../websocket-modal/ws-format.js';
import { HostTooltip } from '../../host-tooltip.js';

interface WsSavedSessionsBarProps {
  collections: ApiCollection[];
  savedSessionOptions: SavedSessionOption[];
  selectedSessionKey: string;
  selectedSavedOption: SavedSessionOption | null;
  isActiveSocket: boolean;
  savingSession: boolean;
  savePanelOpen: boolean;
  saveName: string;
  saveCollectionId: string;
  urlInput: string;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onLoadSession: (compositeKey: string) => void;
  onDeleteSelectedSession: () => void;
  onToggleSavePanel: () => void;
  onCloseSavePanel: () => void;
  onChangeSaveName: (val: string) => void;
  onChangeSaveCollectionId: (val: string) => void;
  onSaveSession: () => void;
}

export function WsSavedSessionsBar({
  collections,
  savedSessionOptions,
  selectedSessionKey,
  selectedSavedOption,
  isActiveSocket,
  savingSession,
  savePanelOpen,
  saveName,
  saveCollectionId,
  urlInput,
  ui,
  t,
  onLoadSession,
  onDeleteSelectedSession,
  onToggleSavePanel,
  onCloseSavePanel,
  onChangeSaveName,
  onChangeSaveCollectionId,
  onSaveSession,
}: WsSavedSessionsBarProps): React.ReactElement {
  const { Button, Input } = ui;

  return (
    <>
      <div className="as-ws-saved-bar">
        <StudioSelect
          size="sm"
          ariaLabel={t('wsSavedSessionsLabel')}
          value={selectedSessionKey}
          disabled={isActiveSocket}
          options={[
            { value: '', label: t('wsSavedSessionsNone') },
            ...savedSessionOptions.map((opt) => ({
              value: opt.compositeKey,
              label: `${opt.collectionName} / ${opt.session.name}`,
            })),
          ]}
          onChange={onLoadSession}
        />

        {selectedSavedOption && (
          <HostTooltip content={t('wsDeleteSession')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={isActiveSocket || savingSession}
              onClick={onDeleteSelectedSession}
              aria-label={t('wsDeleteSession')}
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          </HostTooltip>
        )}

        <button
          type="button"
          className="as-icon-btn"
          aria-expanded={savePanelOpen}
          onClick={onToggleSavePanel}
        >
          <BookmarkPlus size={11} aria-hidden="true" />
          <span>{t('wsSaveSessionBtn')}</span>
        </button>
      </div>

      {savePanelOpen && (
        <div className="as-ws-save-panel">
          <Input
            value={saveName}
            onChange={(e) => onChangeSaveName(e.target.value)}
            placeholder={t('wsSessionNamePlaceholder')}
            aria-label={t('wsSessionNamePlaceholder')}
            className="h-7 flex-1 text-xs"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && urlInput.trim()) {
                e.preventDefault();
                onSaveSession();
              }
            }}
          />
          {collections.length > 0 && (
            <StudioSelect
              size="xs"
              ariaLabel={t('wsTargetCollectionLabel')}
              value={saveCollectionId}
              options={collections.map((c) => ({ value: c.id, label: c.name }))}
              onChange={onChangeSaveCollectionId}
            />
          )}
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={savingSession || !urlInput.trim()}
            onClick={onSaveSession}
          >
            <Check size={11} aria-hidden="true" />
            <span>{t('wsConfirmSaveSession')}</span>
          </Button>
          <button
            type="button"
            className="as-tryit-del-btn"
            aria-label={t('close')}
            onClick={onCloseSavePanel}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
